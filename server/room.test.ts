import { expect, test } from 'vitest';
import {
  BREATHS_PER_NIGHT, EMBER_COST, EMBERS_AFLOAT, GATHER_AFTER_SECONDS, GATHER_BELL_SECONDS,
  HUNT_SENSE_RANGE, INPUT_DT, NAME_MAX, PHASE_SECONDS, REJOIN_GRACE_SECONDS, RUN_SPEED,
  SIGHT_RANGE, VOICE_RANGE, WISP_SPEED,
} from '../shared/constants.ts';
import { LAMPS, PLACES, seatPosition } from '../shared/layout.ts';
import type { ClientMsg, ServerMsg, View } from '../shared/protocol.ts';
import { decode, MESSAGE_BYTES } from './messages.ts';
import { Peer, Rooms } from './room.ts';

class Client {
  stream: string[] = [];
  peer = new Peer(msg => this.stream.push(JSON.stringify(msg)));
  readonly rooms: Rooms;

  constructor(rooms: Rooms, room = '', token?: string, now = 0) {
    this.rooms = rooms;
    this.send({ t: 'join', room, token, name: 'Juniper' }, now);
  }

  send(msg: ClientMsg, now = 0): void {
    this.rooms.receive(this.peer, JSON.stringify(msg), now);
  }

  messages(): ServerMsg[] {
    return this.stream.map(line => JSON.parse(line) as ServerMsg);
  }

  get welcome() {
    return this.messages().find(m => m.t === 'welcome')!;
  }

  get view(): View {
    return this.messages().findLast(m => m.t === 'view')!;
  }
}

function fullRoom(count = 5) {
  const rooms = new Rooms();
  const host = new Client(rooms);
  host.send({ t: 'seats', count });
  const clients = [host];
  while (clients.length < count) clients.push(new Client(rooms, host.welcome.room));
  host.send({ t: 'start' });
  rooms.tick(0);
  const round = host.peer.room!.round!;
  const fen = round.players.filter(p => p.side === 'fen');
  const hollow = round.players.filter(p => p.side === 'hollow');
  return { rooms, clients, round, fen, hollow, host };
}

const moot = GATHER_AFTER_SECONDS + GATHER_BELL_SECONDS;
const night = moot + PHASE_SECONDS.moot;
const ready = { kind: 'ready', sending: false, key: '03af8b08-b84f-4a78-8769-625f27bc11ea' };

test('only an empty code creates; lobby seat count, capacity and host actions are authoritative', () => {
  const rooms = new Rooms();
  for (const unknown of ['BCDFG', '../', ' ', 'CABIN']) {
    expect(new Client(rooms, unknown).messages()).toMatchObject([{ t: 'error', code: 'no-room' }]);
  }
  const host = new Client(rooms);
  const code = host.welcome.room;
  expect(code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{5}$/);
  const other = new Client(rooms, code.toLowerCase(), 'unrecognised');
  expect(other.view.host).toBe(host.welcome.id);
  other.send({ t: 'seats', count: 10 });
  other.send({ t: 'start' });
  expect(other.messages().slice(-2)).toMatchObject([{ code: 'not-allowed' }, { code: 'not-allowed' }]);
  // Friends past the chosen count get a seat; only the tenth is the last.
  for (let i = 0; i < 4; i++) new Client(rooms, code);
  expect(host.view.seats).toBe(6);
  const packed = new Client(rooms).welcome.room;
  for (let i = 0; i < 9; i++) expect(new Client(rooms, packed).welcome.room).toBe(packed);
  expect(new Client(rooms, packed).messages()).toMatchObject([{ code: 'room-full' }]);
  host.send({ t: 'seats', count: 8 });
  host.send({ t: 'start' });
  rooms.tick(0);
  expect(host.view.players.filter(p => p.bot)).toHaveLength(2);
  expect(new Client(rooms, code, 'wrong').messages()).toMatchObject([{ code: 'in-progress' }]);
  expect(other.stream.join()).not.toContain(host.welcome.token);
});

test('disconnected hosts cede to the longest continuously connected member; empty rooms expire', () => {
  const rooms = new Rooms();
  const first = new Client(rooms);
  const code = first.welcome.room;
  const second = new Client(rooms, code, undefined, 1);
  const third = new Client(rooms, code, undefined, 2);
  rooms.disconnect(second.peer, 3);
  const back = new Client(rooms, code, second.welcome.token, 4);
  rooms.disconnect(first.peer, 5);
  rooms.tick(19.9);
  expect(back.view.host).toBe(first.welcome.id);
  rooms.tick(20);
  expect(back.view.host).toBe(third.welcome.id);
  rooms.disconnect(third.peer, 21);
  rooms.disconnect(back.peer, 22);
  rooms.tick(22 + REJOIN_GRACE_SECONDS);
  expect(new Client(rooms, code, back.welcome.token, 22 + REJOIN_GRACE_SECONDS).messages()).toMatchObject([{ code: 'no-room' }]);
});

test('a host page reload within 15 real seconds keeps control through the old handover time', () => {
  const rooms = new Rooms(5);
  const host = new Client(rooms);
  const identity = host.welcome;
  const guest = new Client(rooms, identity.room);
  rooms.disconnect(host.peer, 1);
  const back = new Client(rooms, identity.room, identity.token, 15);
  back.send({ t: 'seats', count: 8 }, 17);
  rooms.tick(17);
  expect(guest.view).toMatchObject({ host: identity.id, seats: 8 });
});

test('a mid-vote bot preserves the ballot and seat; rejoin restores control, not host privileges', () => {
  const { rooms, clients, host, round } = fullRoom();
  const now = moot;
  const other = clients[1]!;
  const identity = host.welcome;
  host.send({ t: 'vote', ballot: other.welcome.id }, now);
  rooms.disconnect(host.peer, now + 1);
  rooms.tick(now + 65);
  expect(other.view.players[0]).toMatchObject({ connected: false, bot: true });
  expect(round.ballots[identity.id]).toBe(other.welcome.id);
  const rejoined = new Client(rooms, identity.room, identity.token, now + 66);
  expect(rejoined.view).toMatchObject({ host: other.welcome.id, phase: 'moot', self: { id: identity.id } });
  expect(rejoined.view.players[0]).toMatchObject({ connected: true, bot: false });
  rejoined.send({ t: 'vote', ballot: 'empty-chair' }, now + 67);
  expect(round.ballots[identity.id]).toBe('empty-chair');
  rooms.disconnect(rejoined.peer, now + 68);
  const expired = new Client(rooms, identity.room, identity.token, now + 68 + REJOIN_GRACE_SECONDS);
  expect(expired.messages()).toMatchObject([{ t: 'error', code: 'in-progress' }]);
});

test('a bot holds the dropped seat through day and the human resumes from its ackSeq', () => {
  const rooms = new Rooms();
  const host = new Client(rooms);
  const visitor = new Client(rooms, host.welcome.room);
  host.send({ t: 'start' });
  rooms.disconnect(visitor.peer, 0);
  rooms.tick(55);
  const back = new Client(rooms, visitor.welcome.room, visitor.welcome.token, 55);
  expect(back.view.self.id).toBe(visitor.welcome.id);
  expect(back.view.round).toBe(1);
  expect(back.view.self.ackSeq).toBeGreaterThan(0);
  expect(back.view.self.errand?.done).toBe(true);
});

test('move floods and replays cannot spend more than elapsed real inputs plus a small burst', () => {
  const rooms = new Rooms(10);
  const c = new Client(rooms);
  const input = (seq: number) => ({ seq, forward: 1, right: 0, yaw: 0, run: true });
  c.send({ t: 'move', inputs: [input(1)] });
  rooms.tick(0);
  expect(c.view.self.ackSeq).toBe(1);
  c.send({ t: 'start' });
  rooms.tick(0);
  const start = c.view.self;
  for (let n = 0; n < 25; n++) {
    c.send({ t: 'move', inputs: Array.from({ length: 10 }, (_, i) => input(n * 10 + 2 + i)) });
  }
  rooms.tick(0);
  const flooded = c.view.self;
  expect(start.z - flooded.z).toBeCloseTo(6 * RUN_SPEED * INPUT_DT);
  expect(flooded.ackSeq).toBe(7);
  c.send({ t: 'move', inputs: [input(7), input(6), input(260), input(261), input(262)] }, 2 * INPUT_DT);
  rooms.tick(2 * INPUT_DT);
  expect(c.view.self.ackSeq).toBe(261);
  expect(flooded.z - c.view.self.z).toBeCloseTo(2 * RUN_SPEED * INPUT_DT);
  expect(c.view.remaining).toBeCloseTo(PHASE_SECONDS.day - 20 * INPUT_DT);
  c.send({ t: 'move', inputs: [input(300)] }, PHASE_SECONDS.day / 10);
  rooms.tick(PHASE_SECONDS.day / 10);
  expect(c.view.phase).toBe('moot');
  expect(c.view.self).toMatchObject({ ackSeq: 300, x: start.x, z: start.z });
});

test('reject invalid fields, unknown actions, oversized or binary-shaped payloads, and cap message rate', () => {
  const malformed = [null, 1, { t: 'join', room: '', name: 'x'.repeat(NAME_MAX + 1) },
    { t: 'join', room: '', name: 'x\u0000' }, { t: 'seats', count: 6.5 }, { t: 'seats', count: 11 },
    { t: 'move', inputs: [{ seq: 1, run: true, yaw: 0, forward: 2, right: 0 }] },
    { t: 'move', inputs: [] }, { t: 'move', inputs: [{ seq: -1 }] }, { t: 'vote', ballot: [] },
    { t: 'lantern', on: 1 }, { t: 'errand', active: 'false' }, { t: 'flicker', lamp: null },
    { t: 'take-trace' }, { t: 'show-evidence' }, { t: 'snuff' }, { t: 'chat', text: '  ' },
    { t: 'breathe', lamp: 'moot-south', kind: 'other' }, { t: 'breathe', kind: 'draw' },
    { t: 'rtc', to: 'p2', data: { ...ready, payload: 'other' } }, { t: 'admin' }];
  for (const msg of malformed) expect(decode(JSON.stringify(msg))).toBeNull();
  expect(decode('{')).toBeNull();
  expect(decode(JSON.stringify({ t: 'start', extra: 'a'.repeat(MESSAGE_BYTES) }))).toBeNull();
  const rooms = new Rooms();
  const c = new Client(rooms);
  c.stream.length = 0;
  for (let i = 0; i < 500; i++) rooms.receive(c.peer, '{', 0);
  expect(c.stream.length).toBeGreaterThan(0);
  expect(c.stream.length).toBeLessThan(500);
  c.send({ t: 'start' }, 1);
  rooms.tick(1);
  expect(c.view.phase).toBe('day');
});

test('voice signalling validates listen-only readiness, session descriptions and ICE', () => {
  const session = { key: ready.key, reply: '94908729-8bde-4100-9582-8ab0806b731b' };
  const signal = (data: unknown) => decode(JSON.stringify({ t: 'rtc', to: 'p2', data }));
  for (const data of [
    ready, { ...ready, ...session, sending: true }, { ...session, kind: 'bye' },
    { ...session, kind: 'description', description: { type: 'offer', sdp: 'v=0' } },
    { ...session, kind: 'ice', candidate: { candidate: '', sdpMid: '0', sdpMLineIndex: 0 } },
  ]) expect(signal(data)).toEqual({ t: 'rtc', to: 'p2', data });
  for (const data of [
    { kind: 'ready', key: ready.key }, { ...session, kind: 'bye', sending: true },
    { ...session, kind: 'description', description: { type: 'answer', sdp: 1 } },
    { ...session, kind: 'ice', candidate: { candidate: '', sdpMid: [] } },
  ]) expect(signal(data)).toBeNull();
});

test('a serialized Fenfolk stream conceals roles, current-night deaths, culprit and false work', () => {
  const { rooms, clients, round, fen, hollow } = fullRoom(7);
  const viewer = clients[fen[0]!.seat]!;
  const attacker = hollow[0]!;
  const partner = hollow[1]!;
  const victim = fen[1]!;
  const site = PLACES.find(p => p.id === attacker.errand!.place)!.station!;
  for (const p of [attacker, fen[0]!]) Object.assign(p, site);
  const culprit = clients[attacker.seat]!;
  culprit.send({ t: 'errand', active: true });
  rooms.tick(1);
  expect(viewer.view.players[attacker.seat]!.working).toBe(true);
  rooms.tick(10);
  expect(culprit.view.self.errand?.done).toBe(true);
  expect(viewer.view.wax).toBe(0);
  expect(culprit.view.players[partner.seat]!.side).toBe('hollow');
  expect(culprit.view.players[victim.seat]!.side).toBeUndefined();
  Object.assign(fen[0]!, seatPosition(fen[0]!.seat, 7));
  rooms.tick(moot);
  rooms.tick(night);
  for (const p of [attacker, victim]) Object.assign(p, { x: 0, z: 2 });
  culprit.send({ t: 'snuff', target: victim.id }, night);
  culprit.send({ t: 'snuff', target: victim.id }, night);
  const confirmations = clients.flatMap(c => c.messages().filter(m => m.t === 'event' && m.event.kind === 'you-snuffed')
    .map(() => c.welcome.id));
  expect(confirmations).toEqual([attacker.id]);
  rooms.tick(night + 2);
  expect(round.traces).toHaveLength(1);
  expect(viewer.view.traces).toEqual([]);
  expect(viewer.view.players[victim.seat]).toMatchObject({ status: 'living', pos: null, working: false, lantern: false });
  expect(viewer.view.self.snuffUsed).toBe(false);
  const wisp = clients[victim.seat]!;
  expect(wisp.messages()).toContainEqual({ t: 'event', event: { kind: 'snuffed-you' } });
  expect(wisp.view.players.every(p => p.pos && p.side)).toBe(true);
  expect(wisp.view.traces).toHaveLength(1);
  const dawn = night + PHASE_SECONDS.night;
  rooms.tick(dawn);
  expect(viewer.view.players[victim.seat]).toMatchObject({ status: 'snuffed', pos: null });
  expect(viewer.view.traces).toHaveLength(1);
  expect(viewer.stream.join('\n')).not.toMatch(/hollow|culprit|pendingWax|snuffed-you|errand-done|departure/);
  for (const msg of viewer.messages()) {
    if (msg.t !== 'view') continue;
    expect(msg.embers).toEqual([]);
    expect(msg.self).toMatchObject({ embers: 0, breathsLeft: 0 });
    expect(msg).not.toHaveProperty('shelter');
    for (const p of msg.players) {
      expect(p).not.toHaveProperty('side');
      expect(p).not.toHaveProperty('embers');
    }
  }
  const trace = viewer.view.traces[0]!;
  culprit.send({ t: 'take-trace', id: trace.id }, dawn);
  rooms.tick(dawn + 0.5);
  expect(viewer.view.players[attacker.seat]!.working).toBe(true);
  expect(viewer.view.shown).toEqual([]);
  for (const c of clients) expect(c.view.traces).toEqual([{ id: trace.id, x: trace.x, z: trace.z, taken: true }]);
  rooms.tick(dawn + 1.1);
  expect(viewer.view.players[attacker.seat]!.working).toBe(false);
  expect(culprit.view.self.evidence).toHaveLength(1);
});

test('a wisp crosses a moot on the same movement budget with no change in a living player’s stream', () => {
  const { rooms, clients, fen } = fullRoom(7);
  const walker = fen[0]!;
  const ghost = clients[walker.seat]!;
  const observer = clients[fen[1]!.seat]!;
  walker.status = 'snuffed';
  Object.assign(walker, { x: -8, z: 0 });
  fen[2]!.status = 'banished';
  fen[2]!.embers = 3;
  rooms.tick(moot);
  const before = observer.view;
  expect(ghost.view.self.x).toBe(-8);
  expect(ghost.view.embers).toHaveLength(EMBERS_AFLOAT);
  expect(ghost.view.players[fen[2]!.seat]!.embers).toBe(3);
  expect(ghost.view.players[fen[1]!.seat]!).not.toHaveProperty('embers');
  let seq = 0;
  const walk = () => Array.from({ length: 6 }, () => ({ seq: ++seq, yaw: -Math.PI / 2, run: false, forward: 1, right: 0 }));
  ghost.send({ t: 'move', inputs: walk() }, moot);
  ghost.send({ t: 'move', inputs: walk() }, moot);
  rooms.tick(moot);
  expect(ghost.view.self.ackSeq).toBe(6);
  expect(ghost.view.self.x).toBeCloseTo(-8 + 6 * INPUT_DT * WISP_SPEED);
  for (let i = 1; i <= 24; i++) ghost.send({ t: 'move', inputs: walk() }, moot + i * 0.1);
  rooms.tick(moot + 2.4);
  expect(ghost.view.self.x).toBeGreaterThan(7);
  expect(ghost.view.self.ackSeq).toBe(seq);
  expect(observer.view).toEqual({ ...before, remaining: observer.view.remaining, tick: observer.view.tick });
  expect(observer.view.players[walker.seat]!.pos).toBeNull();
  for (const msg of observer.messages()) if (msg.t === 'view') {
    expect(msg.embers).toEqual([]);
    for (const p of msg.players) expect(p).not.toHaveProperty('embers');
  }
  rooms.tick(night);
  expect(ghost.view.self.breathsLeft).toBe(BREATHS_PER_NIGHT);
  expect(ghost.view.self.x).toBeGreaterThan(7);
});

test('banishment starts at the seat and a valid breath reveals only changed light to the living', () => {
  const { rooms, clients, fen, round } = fullRoom(7);
  const target = fen[0]!;
  const ghost = clients[target.seat]!;
  const observer = clients[fen[1]!.seat]!;
  rooms.tick(moot);
  for (const c of clients) if (c !== ghost) c.send({ t: 'vote', ballot: target.id }, moot);
  rooms.tick(night);
  const seat = seatPosition(target.seat, 7);
  expect(ghost.view.self).toMatchObject({ status: 'banished', x: seat.x, z: seat.z });
  const lamp = LAMPS.find(l => !round.litLamps.includes(l.id))!;
  Object.assign(target, { x: lamp.x, z: lamp.z, embers: EMBER_COST });
  rooms.tick(night);
  const before = observer.view;
  const messages = observer.stream.length;
  ghost.send({ t: 'breathe', kind: 'kindle', lamp: lamp.id }, night);
  rooms.tick(night);
  expect(observer.stream.length).toBe(messages + 1);
  expect(observer.view).toEqual({ ...before, tick: observer.view.tick, litLamps: [...before.litLamps, lamp.id] });
  expect(ghost.view.self).toMatchObject({ embers: 0, breathsLeft: BREATHS_PER_NIGHT - 1 });
  expect(observer.view.players[target.seat]!).not.toHaveProperty('embers');
});

test('a stand-in bot snuffing sends no confirmation to a human, including on rejoin', () => {
  const { rooms, clients, fen, hollow } = fullRoom(7);
  const attacker = hollow[0]!;
  const client = clients[attacker.seat]!;
  const identity = client.welcome;
  const late = night + PHASE_SECONDS.night - 12;
  rooms.tick(late);
  for (const witness of fen.slice(1)) Object.assign(witness, { x: 4, z: 39 });
  Object.assign(attacker, { x: 0, z: 2 });
  Object.assign(fen[0]!, { x: 1, z: 2 });
  rooms.disconnect(client.peer, late);
  rooms.tick(late + 1);
  expect(fen[0]!.status).toBe('snuffed');
  const back = new Client(rooms, identity.room, identity.token, late + 2);
  expect(back.view.self.snuffUsed).toBe(true);
  for (const c of [...clients, back]) expect(c.stream.join()).not.toContain('you-snuffed');
});

test('a distant scent discloses only an eighth-turn heading and stays stale for twelve seconds', () => {
  const { rooms, clients, fen, hollow } = fullRoom(7);
  const hunter = clients[hollow[0]!.seat]!;
  rooms.tick(night);
  Object.assign(hollow[0]!, { x: 0, z: 2 });
  for (const p of fen) Object.assign(p, { x: 4, z: 40 });
  Object.assign(fen[0]!, { x: 1, z: 2 - HUNT_SENSE_RANGE - 4 });
  rooms.tick(night + 0.1);
  expect(hunter.view.self.hunt).toEqual({ state: 'distant', heading: 0, age: expect.closeTo(0.1) });
  Object.assign(fen[0]!, { x: 10, z: 1 });
  rooms.tick(night + 11.9);
  expect(hunter.view.self.hunt).toEqual({ state: 'distant', heading: 0, age: expect.closeTo(11.9) });
  rooms.tick(night + 12);
  expect(hunter.view.self.hunt).toEqual({ state: 'distant', heading: -Math.PI / 2, age: 0 });
  expect(hunter.view.self.canSnuff).toBeNull();
  expect(clients[fen[0]!.seat]!.view.self.hunt).toBeNull();
});

test('hunt chooses the nearest living Fenfolk and prioritizes lantern, lamp, range, then readiness', () => {
  const { rooms, clients, round, fen, hollow } = fullRoom(7);
  const attacker = hollow[0]!;
  const hunter = clients[attacker.seat]!;
  const prey = fen[0]!;
  const holder = clients[prey.seat]!;
  expect(hunter.view.self.hunt).toBeNull();
  rooms.tick(night);
  for (const f of fen) Object.assign(f, { x: 4, z: 40 });
  Object.assign(attacker, { x: 0, z: 2 });
  Object.assign(prey, { x: 0, z: 2 + HUNT_SENSE_RANGE });
  rooms.tick(night);
  expect(hunter.view.self.hunt).toMatchObject({ target: prey.id });
  const lamp = LAMPS.find(l => round.litLamps.includes(l.id))!;
  for (const f of fen) Object.assign(f, { x: -lamp.x, z: -lamp.z });
  Object.assign(attacker, { x: lamp.x - 1, z: lamp.z - 3 });
  Object.assign(prey, { x: lamp.x - 1, z: lamp.z });
  holder.send({ t: 'lantern', on: true }, night);
  rooms.tick(night);
  expect(hunter.view.self.hunt).toEqual({ target: prey.id, state: 'lantern' });
  holder.send({ t: 'lantern', on: false }, night);
  rooms.tick(night);
  expect(hunter.view.self.hunt?.state).toBe('lamp');
  for (const f of fen) Object.assign(f, { x: 4, z: 40 });
  Object.assign(attacker, { x: 0, z: 2 });
  Object.assign(prey, { x: 3, z: 2 });
  rooms.tick(night);
  expect(hunter.view.self.hunt?.state).toBe('far');
  expect(hunter.view.self.canSnuff).toBeNull();
  Object.assign(fen[1]!, { x: 1, z: 2 });
  rooms.tick(night);
  expect(hunter.view.self.hunt).toEqual({ target: fen[1]!.id, state: 'ready' });
  expect(hunter.view.self.canSnuff).toBe(fen[1]!.id);
  hunter.send({ t: 'snuff', target: fen[1]!.id }, night);
  rooms.tick(night);
  for (const c of clients) expect(c.view.self.hunt).toBeNull();
  for (const f of fen) {
    for (const m of clients[f.seat]!.messages()) if (m.t === 'view') expect(m.self.hunt).toBeNull();
  }
});

test('snuffing is silent through a workplace wall, ready and effective through the door', () => {
  const { rooms, clients, fen, hollow } = fullRoom();
  const attacker = hollow[0]!;
  const victim = fen[0]!;
  const client = clients[attacker.seat]!;
  rooms.tick(night);
  Object.assign(attacker, { x: -33, z: -16.2 });
  Object.assign(victim, { x: -33, z: -14.8 });
  rooms.tick(night);
  expect(client.view.self.hunt).toEqual({ target: victim.id, state: 'far' });
  expect(client.view.self.canSnuff).toBeNull();
  const count = client.stream.length;
  client.send({ t: 'snuff', target: victim.id }, night);
  expect(client.stream).toHaveLength(count);
  expect(victim.status).toBe('living');
  attacker.x = victim.x = -31;
  rooms.tick(night);
  expect(client.view.self.hunt).toEqual({ target: victim.id, state: 'ready' });
  expect(client.view.self.canSnuff).toBe(victim.id);
  client.send({ t: 'snuff', target: victim.id }, night);
  expect(victim.status).toBe('snuffed');
});

test('notches include partial work and Hollow work without disclosing identities; closing is a second clock', () => {
  const { rooms, clients, fen, hollow, round } = fullRoom(7);
  const worker = fen[0]!;
  const bluffer = hollow[0]!;
  const watcher = clients[worker.seat]!;
  const station = PLACES.find(p => p.id === 'ferry')!.station!;
  expect(watcher.view.notches).toBeNull();
  for (const p of [worker, bluffer]) {
    Object.assign(p, station);
    p.errand!.place = 'ferry';
    clients[p.seat]!.send({ t: 'errand', active: true });
  }
  rooms.tick(2);
  expect(watcher.view.notches).toEqual({ place: 'ferry', count: 2 });
  clients[worker.seat]!.send({ t: 'errand', active: false }, 2);
  rooms.tick(GATHER_AFTER_SECONDS);
  expect(round.pendingWax).toBe(0);
  expect(watcher.view.notches).toEqual({ place: 'ferry', count: 2 });
  expect(watcher.view.gathering).toEqual({ inside: 5, living: 7 });
  expect(watcher.view.closing).toBeNull();
  clients[worker.seat]!.send({ t: 'errand', active: true }, GATHER_AFTER_SECONDS);
  rooms.tick(GATHER_AFTER_SECONDS + 6);
  expect(watcher.view.closing).toEqual({ why: 'gathered', seconds: GATHER_BELL_SECONDS });
  expect(watcher.view.remaining).toBe(PHASE_SECONDS.day - GATHER_AFTER_SECONDS - 6);
  const moot = GATHER_AFTER_SECONDS + 6 + GATHER_BELL_SECONDS;
  rooms.tick(moot);
  expect(watcher.view.gathering).toBeNull();
  expect(watcher.view.notches).toBeNull();
  for (const c of clients) c.send({ t: 'vote', ballot: 'empty-chair' }, moot);
  rooms.tick(moot + 1);
  expect(watcher.view.closing?.why).toBe('settled');
  expect(watcher.view.remaining).toBe(PHASE_SECONDS.moot - 1);
});

test('wisps hear living moot speakers but cannot answer; signalling crosses both ways only at moot', () => {
  const { rooms, clients, fen } = fullRoom(7);
  const speaker = clients[fen[0]!.seat]!;
  const ghost = clients[fen[1]!.seat]!;
  const listener = clients[fen[2]!.seat]!;
  fen[1]!.status = 'snuffed';
  fen[2]!.status = 'banished';
  for (const time of [1, moot, night]) {
    rooms.tick(time);
    const livingStart = speaker.stream.length;
    const ghostStart = ghost.stream.length;
    speaker.send({ t: 'rtc', to: ghost.welcome.id, data: ready }, time);
    ghost.send({ t: 'rtc', to: speaker.welcome.id, data: ready }, time);
    if (time === moot) {
      expect(speaker.messages().slice(livingStart)).toEqual([{ t: 'rtc', from: ghost.welcome.id, data: ready }]);
      expect(ghost.messages().slice(ghostStart)).toEqual([{ t: 'rtc', from: speaker.welcome.id, data: ready }]);
    } else {
      expect(speaker.stream.length).toBe(livingStart);
      expect(ghost.stream.length).toBe(ghostStart);
    }
    speaker.send({ t: 'chat', text: `Speak ${time}` }, time);
    ghost.send({ t: 'chat', text: `Whisper ${time}` }, time);
    expect(listener.messages().at(-1)).toMatchObject({ t: 'chat', channel: 'wisp', text: `Whisper ${time}` });
  }
  for (const c of [ghost, listener]) {
    expect(c.messages().filter(m => m.t === 'chat' && m.from === speaker.welcome.id))
      .toEqual([{ t: 'chat', channel: 'moot', text: `Speak ${moot}`, from: speaker.welcome.id }]);
  }
  for (const c of clients) if (c !== ghost && c !== listener) {
    expect(c.messages().some(m => m.t === 'chat' && (m.from === ghost.welcome.id || m.channel === 'wisp'))).toBe(false);
  }
});

test('chat and rtc share proximity and death boundaries; night refusals reveal nothing', () => {
  const { rooms, clients, round, fen, hollow } = fullRoom(7);
  const sender = fen[0]!;
  const victim = fen[1]!;
  const other = fen[2]!;
  const attacker = hollow[0]!;
  const from = clients[sender.seat]!;
  const to = clients[victim.seat]!;
  const rtc = { t: 'rtc', to: victim.id, data: ready } as const;
  const chat = { t: 'chat', text: 'Is that you?' } as const;
  Object.assign(sender, { x: 0, z: 0 });
  Object.assign(victim, { x: 0, z: VOICE_RANGE });
  from.send(chat);
  from.send(rtc);
  expect(to.messages().slice(-2)).toMatchObject([{ t: 'chat', channel: 'near' }, { t: 'rtc', from: sender.id }]);
  victim.z += 0.1;
  const before = to.stream.length;
  from.send(chat);
  const notHeard = from.stream.length;
  from.send(rtc);
  expect(to.stream).toHaveLength(before);
  const refusal = from.stream.slice(notHeard);
  expect(refusal).toEqual([]);
  victim.errand!.done = true;
  rooms.tick(PHASE_SECONDS.day);
  victim.z = SIGHT_RANGE + 10;
  from.send(chat, PHASE_SECONDS.day);
  from.send(rtc, PHASE_SECONDS.day);
  expect(to.messages().slice(-2)).toMatchObject([{ t: 'chat', channel: 'moot' }, { t: 'rtc' }]);
  rooms.tick(night);
  for (const p of [attacker, victim, sender]) Object.assign(p, { x: 0, z: 0 });
  clients[attacker.seat]!.send({ t: 'snuff', target: victim.id }, night);
  const after = from.stream.length;
  const wispStart = to.stream.length;
  from.send(rtc, night);
  expect(from.stream.slice(after)).toEqual(refusal);
  expect(to.stream).toHaveLength(wispStart);
  other.status = 'banished';
  to.send({ t: 'rtc', to: sender.id, data: ready }, night);
  to.send(chat, night);
  expect(from.stream).toHaveLength(after);
  expect(clients[other.seat]!.messages().at(-1)).toMatchObject({ t: 'chat', channel: 'wisp' });
  to.send({ t: 'rtc', to: other.id, data: ready }, night);
  expect(clients[other.seat]!.messages().at(-1)).toMatchObject({ t: 'rtc' });
  expect(round.victim).toBe(victim.id);
});

test('living sight cuts off for distant people and traces, not for wisps', () => {
  const { rooms, clients, fen, round } = fullRoom();
  const viewer = clients[fen[0]!.seat]!;
  const wisp = fen[1]!;
  wisp.status = 'banished';
  Object.assign(fen[0]!, { x: 0, z: 0 });
  Object.assign(fen[2]!, { x: 0, z: SIGHT_RANGE + 1 });
  round.traces.push({ id: 'old', x: 0, z: SIGHT_RANGE + 1, taken: false, residue: 'beeswax', heading: 0 });
  rooms.tick(1);
  expect(viewer.view.players[fen[2]!.seat]!.pos).toBeNull();
  expect(viewer.view.players[wisp.seat]!).toMatchObject({ pos: null, side: 'fen' });
  expect(viewer.view.traces).toEqual([]);
  expect(clients[wisp.seat]!.view.traces).toHaveLength(1);
  fen[0]!.z = 1;
  rooms.tick(2);
  expect(viewer.view.players[fen[2]!.seat]!.pos).not.toBeNull();
  expect(viewer.view.traces).toHaveLength(1);
});

test('lobby and over connect everyone; only the host can reset, with no role or ballot carryover', () => {
  const rooms = new Rooms();
  const host = new Client(rooms);
  const guest = new Client(rooms, host.welcome.room);
  host.send({ t: 'chat', text: 'Welcome' });
  expect(guest.messages().at(-1)).toMatchObject({ t: 'chat', channel: 'lobby' });
  host.send({ t: 'start' });
  const r = host.peer.room!.round!;
  r.pendingWax = r.goal;
  r.players[1]!.status = 'banished';
  const dawn = PHASE_SECONDS.day + PHASE_SECONDS.moot + PHASE_SECONDS.night;
  rooms.tick(dawn);
  expect(host.view.phase).toBe('over');
  expect(host.view.round).toBe(1);
  expect(host.view.players.every(p => p.side)).toBe(true);
  guest.send({ t: 'chat', text: 'I knew it' }, dawn);
  expect(host.messages().at(-1)).toMatchObject({ t: 'chat', channel: 'lobby' });
  guest.send({ t: 'again' }, dawn);
  expect(guest.messages().at(-1)).toMatchObject({ code: 'not-allowed' });
  host.send({ t: 'again' }, dawn);
  rooms.tick(dawn);
  expect(host.view).toMatchObject({ phase: 'lobby', self: { side: null }, ballots: {}, outcome: null });
  expect(host.view.players).toHaveLength(2);
  host.send({ t: 'start' }, dawn);
  rooms.tick(dawn);
  expect(guest.view).toMatchObject({ round: 2, phase: 'day', day: 1, wax: 0, self: { status: 'living' } });
});
