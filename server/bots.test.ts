import { expect, test } from 'vitest';
import { BREATHS_PER_NIGHT, EMBER_COST, GATHER_AFTER_SECONDS, GATHER_BELL_SECONDS, LAMP_RADIUS, PHASE_SECONDS } from '../shared/constants.ts';
import { LAMPS, PLACES, placeAt } from '../shared/layout.ts';
import { advance, createRound, distanceSq } from '../shared/rules.ts';
import { Bot, BotSpeech, simulate } from './bots.ts';
import type { BotTable } from './bots.ts';
import { channel, viewFor } from './view.ts';

const full = process.env.CANDLEFEN_BALANCE === '1';
const trials = full ? 200 : 15;

function village(seats: number, trial: number) {
  const seed = Math.imul(trial, 0x967a889b);
  const roster = Array.from({ length: seats }, (_, i) => ({
    id: `p${i}`, name: `Villager ${i}`, connected: false, bot: true, ackSeq: 0,
  }));
  const round = createRound(roster.map(s => s.id), seed);
  const table: BotTable = { seats, tick: 0, host: roster[0]!.id, roster, round, roundNumber: 1,
    speech: new BotSpeech(),
    bots: roster.map((_, i) => new Bot(seed ^ Math.imul(i + 1, 0x19cd57a1))) };
  const lines: string[] = [];
  function chat(i: number, text: string) {
    lines.push(text);
    for (let j = 0; j < seats; j++) {
      if (i !== j && channel(round, i, j)) table.bots[j]?.hear(text, roster[j]!.name, round.phase, round.remaining);
    }
  }
  return { table, round, chat, lines };
}

test.each([5, 7, 10])(`%i seats: ${trials} seeded villages reach a verdict or dawn win`, seats => {
  let fen = 0;
  let nights = 0;
  let lost = 0;
  let traces = 0;
  let found = 0;
  let shown = 0;
  const times: number[] = [];
  for (let trial = 1; trial <= trials; trial++) {
    const { table, round, chat } = village(seats, trial);
    while (!round.outcome && round.day <= 12) {
      const phase = round.phase;
      do simulate(table, 1, chat); while (round.phase === phase);
      const current = round.traces.find(t => t.id === `t${round.day - 1}`);
      if (phase === 'day' && current) {
        traces++;
        if (current.taken) found++;
      } else if (phase === 'moot' && current && round.shown.some(e => e.evidence.id === current.id)) shown++;
      else if (phase === 'night') {
        nights++;
        if (round.events.some(e => e.event.kind === 'dawn' && e.event.lost.length)) lost++;
      }
      round.events.length = 0;
    }
    expect(round.outcome, `stalled trial ${trial}`).not.toBeNull();
    times.push(round.time);
    if (round.outcome?.winner === 'fen') fen++;
  }
  times.sort((a, b) => a - b);
  const median = (times[Math.floor(trials / 2)]! + times[Math.floor((trials - 1) / 2)]!) / 120;
  console.info(`${seats} seats: Fenfolk ${fen}/${trials}, Hollow ${trials - fen}/${trials}; median ${median.toFixed(2)} min; ${lost}/${nights} nights with a snuff; ${traces} searchable traces, ${found} taken by dusk, ${shown} shown at the next moot.`);
  expect(found).toBeGreaterThan(0);
  expect(shown).toBeGreaterThan(0);
  if (full) {
    expect(Math.max(fen, trials - fen) / trials).toBeLessThanOrEqual(0.6);
    expect(median).toBeGreaterThanOrEqual(9);
    expect(median).toBeLessThanOrEqual(14);
  }
}, 60000);

test('a room suppresses both exact lines and reused patterns for three minutes', () => {
  const room = new BotSpeech();
  expect(room.allow('Where did you go, Sedge?', 'Where did you go, {}?')).toBe(true);
  room.time = 179;
  expect(room.allow('Where did you go, Fallow?', 'Where did you go, {}?')).toBe(false);
  expect(room.allow('Where did you go, Sedge?')).toBe(false);
  expect(new BotSpeech().allow('Where did you go, Sedge?')).toBe(true);
  room.time = 180;
  expect(room.allow('Where did you go, Fallow?', 'Where did you go, {}?')).toBe(true);
});

test('no moot repeats a line or reuses a question with a different name across 50 seeded rounds', () => {
  let mootsWithSpeech = 0;
  for (let trial = 1; trial <= 50; trial++) {
    const { table, round, chat } = village(5 + trial % 6, trial);
    const patterns = new Set<string>();
    let day = 0;
    function listen(i: number, text: string) {
      if (round.phase === 'moot') {
        if (day !== round.day) {
          patterns.clear();
          mootsWithSpeech++;
          day = round.day;
        }
        const pattern = text.replace(/Villager \d+/g, 'name').replace(/\d+/g, 'number');
        expect(patterns.has(pattern), `trial ${trial}, day ${day}: ${text}`).toBe(false);
        patterns.add(pattern);
      }
      chat(i, text);
    }
    for (let s = 0; s < 3600 && !round.outcome; s++) simulate(table, 1, listen);
    expect(round.outcome).not.toBeNull();
  }
  expect(mootsWithSpeech).toBeGreaterThan(50);
});

test('workers share a station without standing on a human, visit other workplaces and gather before the deadline', () => {
  const { table, round, chat } = village(7, 9);
  const site = PLACES.find(p => p.id === 'ferry')!.station!;
  table.bots[0] = null;
  table.roster[0]!.bot = false;
  table.roster[0]!.connected = true;
  Object.assign(round.players[0]!, site);
  round.players[0]!.errand!.done = true;
  const workers = round.players.slice(1);
  for (const p of workers) p.errand!.place = 'ferry';
  const visited = new Set<string>();
  while (round.phase === 'day') {
    simulate(table, 1, chat);
    for (const p of workers) {
      if (p.working) {
        for (const other of round.players) if (other !== p && (other.working || !other.seat)) {
          expect(distanceSq(p, other)).toBeGreaterThan(0.4);
        }
      }
      const id = placeAt(p.x, p.z);
      if (p.errand?.done && id && id !== 'moothouse' && id !== 'ferry') visited.add(p.id);
    }
  }
  expect(visited.size).toBeGreaterThan(2);
  expect(round.pendingWax).toBe(workers.filter(p => p.side === 'fen').length);
  expect(round.time).toBeLessThan(PHASE_SECONDS.day);
});

test('Fenfolk give humans time to search and do not chase a taken trace', () => {
  const { table, round, chat } = village(5, 17);
  const who = round.players.find(p => p.side === 'fen')!;
  table.bots = table.bots.map((b, i) => i === who.seat ? b : null);
  for (const p of round.players) Object.assign(p, { x: -32, z: -21 });
  Object.assign(who, { x: 4, z: 39 });
  who.errand!.done = true;
  simulate(table, 29, chat);
  round.traces.push({ id: 'old', taken: true, x: who.x, z: who.z });
  round.traces.push({ id: 'new', taken: false, x: who.x, z: who.z, residue: 'beeswax', heading: 1 });
  simulate(table, 1, chat);
  expect(who.evidence).toEqual([]);
  simulate(table, 42, chat);
  expect(who.evidence.map(e => e.id)).toEqual(['new']);
});

test('a named villager answers a recent audible question from their own observations', () => {
  const { table, round, chat, lines } = village(5, 19);
  const who = round.players.find(p => p.side === 'fen')!;
  const bot = table.bots[who.seat]!;
  table.bots = table.bots.map((b, i) => i === who.seat ? b : null);
  simulate(table, 40, chat);
  const work = PLACES.find(p => p.id === who.errand!.place)!;
  advance(round, round.remaining);
  chat((who.seat + 1) % 5, `Where were you, ${table.roster[who.seat]!.name}?`);
  simulate(table, 4, chat);
  expect(lines.at(-1)).toContain(work.name);
  expect(bot.phase).toBe('moot');
});

test('two witnesses of the same tally phrase it differently and never repeat it when asked twice', () => {
  const { table, round } = village(5, 5);
  const reports = new Set<string>();
  for (const p of round.players) {
    p.errand!.done = true;
    p.errand!.place = 'ferry';
  }
  for (const seat of [0, 1]) {
    const bot = new Bot(73);
    const lines: string[] = [];
    const think = () => bot.think(viewFor(table, seat), () => {}, line => lines.push(line));
    round.remaining = PHASE_SECONDS.day;
    think();
    for (const site of PLACES) {
      if (site.station && site.id !== 'ferry') {
        Object.assign(round.players[seat]!, site.station);
        think();
      }
    }
    for (let n = 0; n < 2; n++) {
      bot.hear(`What notches, Villager ${seat}?`, table.roster[seat]!.name, 'day', round.remaining);
      round.remaining -= 3;
      think();
    }
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('no notches');
    reports.add(lines[0]!);
  }
  expect(reports.size).toBe(2);
});

test('a Fenfolk walker leaves the shelter of a dying lamp instead of waiting out the night', () => {
  const { table, round, chat } = village(7, 2);
  const who = round.players.find(p => p.side === 'fen')!;
  table.bots = table.bots.map((b, i) => i === who.seat ? b : null);
  advance(round, GATHER_AFTER_SECONDS + GATHER_BELL_SECONDS + PHASE_SECONDS.moot);
  simulate(table, 12, chat);
  const lamp = LAMPS.find(l => round.litLamps.includes(l.id) && distanceSq(who, l) < LAMP_RADIUS ** 2)!;
  expect(lamp).toBeDefined();
  round.shelter[lamp.id] = 1;
  simulate(table, 8, chat);
  expect(round.litLamps).not.toContain(lamp.id);
  expect(distanceSq(who, lamp)).toBeGreaterThan(LAMP_RADIUS ** 2);
});

test.each(['fen', 'hollow'] as const)('a %s wisp gathers over the water and breathes for its own side', side => {
  const { table, round, chat } = village(7, 4);
  const wisp = round.players.find(p => p.side === side)!;
  wisp.status = 'banished';
  table.bots = table.bots.map((b, i) => i === wisp.seat ? b : null);
  simulate(table, 100, chat);
  expect(wisp.embers).toBeGreaterThanOrEqual(EMBER_COST * BREATHS_PER_NIGHT);
  advance(round, round.remaining);
  const initial = round.litLamps.length;
  simulate(table, 15, chat);
  expect(wisp.breaths).toBeGreaterThan(0);
  if (side === 'fen') expect(round.litLamps.length).toBeGreaterThan(initial);
  else expect(round.litLamps.length).toBeLessThanOrEqual(initial);
});

test('villagers do not all vote at once and a complete vote closes the moot early', () => {
  const { table, round, chat } = village(10, 17);
  advance(round, GATHER_AFTER_SECONDS + GATHER_BELL_SECONDS);
  const start = round.time;
  const cast = new Set<number>();
  while (round.phase === 'moot') {
    const before = Object.keys(round.ballots).length;
    simulate(table, 1, chat);
    if (Object.keys(round.ballots).length > before) cast.add(round.time);
  }
  expect(cast.size).toBeGreaterThan(3);
  expect(round.time - start).toBeLessThan(PHASE_SECONDS.moot);
});
