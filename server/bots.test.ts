import { expect, test } from 'vitest';
import { createRound } from '../shared/rules.ts';
import { Bot, simulate } from './bots.ts';
import type { BotTable } from './bots.ts';

const silent = () => {};

test.each([5, 7, 10])('%i seats: 200 seeded villages reach a verdict or dawn win', seats => {
  const roster = Array.from({ length: seats }, (_, i) => ({
    id: `p${i}`, name: `Villager ${i}`, connected: false, bot: true, ackSeq: 0,
  }));
  let fen = 0;
  let traces = 0;
  let found = 0;
  let shown = 0;
  for (let trial = 1; trial <= 200; trial++) {
    const seed = Math.imul(trial, 0x967a889b);
    const round = createRound(roster.map(s => s.id), seed);
    const table: BotTable = { seats, tick: 0, host: roster[0]!.id, roster, round,
      bots: roster.map((_, i) => new Bot(seed ^ Math.imul(i + 1, 0x19cd57a1))) };
    for (let day = 0; day < 12 && !round.outcome; day++) {
      const newest = round.traces.at(-1);
      const available = newest?.id === `t${round.day - 1}`;
      simulate(table, round.remaining, silent);
      if (available) {
        traces++;
        if (!round.traces.includes(newest)) found++;
      }
      simulate(table, round.remaining, silent);
      if (available && round.shown.some(entry => entry.evidence.id === newest.id)) shown++;
      simulate(table, round.remaining, silent);
      round.events.length = 0;
    }
    expect(round.outcome, `stalled seed ${seed}`).not.toBeNull();
    if (round.outcome?.winner === 'fen') fen++;
  }
  console.info(`${seats} seats: Fenfolk ${fen}/200, Hollow ${200 - fen}/200; ${traces} searchable traces, ${found} taken by dusk, ${shown} shown at the next moot.`);
  expect(found).toBeGreaterThan(0);
  expect(shown).toBeGreaterThan(0);
}, 60000);
