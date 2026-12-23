import { BREATHS_PER_NIGHT, HUNT_SENSE_RANGE, LANTERN_OIL_SECONDS, SIGHT_RANGE, VOICE_RANGE, waxGoal } from '../shared/constants.ts';
import { placeAt, seatPosition } from '../shared/layout.ts';
import type { PlayerView, SelfView, ServerMsg, View } from '../shared/protocol.ts';
import { canSnuff, distanceSq, protectedByLamp } from '../shared/rules.ts';
import type { Player, Round } from '../shared/rules.ts';

export interface Seat {
  id: string;
  name: string;
  bot: boolean;
  connected: boolean;
  ackSeq: number;
}

export interface Table {
  tick: number;
  seats: number;
  host: string;
  roster: Seat[];
  round: Round | null;
  roundNumber: number;
}

export function channel(r: Round | null, a: number, b: number): Extract<ServerMsg, { t: 'chat' }>['channel'] | null {
  if (!r || r.phase === 'over') return 'lobby';
  const from = r.players[a]!;
  const to = r.players[b]!;
  if (from.status !== 'living') return to.status === 'living' ? null : 'wisp';
  if (r.phase === 'moot') return 'moot';
  if (to.status !== 'living') return null;
  return distanceSq(from, to) <= VOICE_RANGE ** 2 ? 'near' : null;
}

/** A transient projection. Send synchronously; never spread server-side player or seat records. */
export function viewFor(table: Table, index: number): View {
  const { tick, seats, host, roster, round: r } = table;
  const own = roster[index]!;
  const me = r?.players[index];
  const wisp = me && me.status !== 'living';
  const hollow = me?.side === 'hollow';
  const full = wisp || r?.phase === 'over';
  const hunting = hollow && !wisp && r?.phase === 'night' && !r.victim;
  let prey: Player | null = null;
  let nearest = HUNT_SENSE_RANGE ** 2;
  const place = r?.phase === 'day' && me ? placeAt(me.x, me.z) : null;
  const notches = place && place !== 'moothouse' ? { place, count: 0 } : null;
  const players: PlayerView[] = [];
  for (let i = 0; i < roster.length; i++) {
    const s = roster[i]!;
    const other: PlayerView = {
      id: s.id, name: s.name, seat: i, bot: s.bot, connected: s.connected,
      status: 'living', pos: null, lantern: false, working: false,
    };
    players.push(other);
    if (!r || !me) {
      other.pos = { ...seatPosition(i, seats), moving: false };
      continue;
    }
    const p = r.players[i]!;
    if (full || p.status === 'banished' || (hollow && p.side === 'hollow')) other.side = p.side;
    if (full || p.id !== r.victim) other.status = p.status;
    if (wisp && p.status !== 'living') other.embers = p.embers;
    const d = distanceSq(p, me);
    if (full || (p.status === 'living' && d <= SIGHT_RANGE ** 2)) {
      other.pos = { x: p.x, z: p.z, yaw: p.yaw, moving: p.movingUntil > r.time };
      other.lantern = p.lantern;
      other.working = p.working || p.crouchingUntil > r.time;
    }
    if (notches && p.errand?.place === place && p.errand.progress > 0) notches.count++;
    if (hunting && p.status === 'living' && p.side === 'fen' && d <= nearest && (!prey || d < nearest)) {
      prey = p;
      nearest = d;
    }
  }
  let hunt: SelfView['hunt'] = hunting && me?.scent
    ? { state: 'distant', heading: me.scent.heading, age: r.time - me.scent.measuredAt } : null;
  if (prey && me && r) {
    hunt = { target: prey.id, state: prey.lantern ? 'lantern' : protectedByLamp(r.litLamps, prey)
      ? 'lamp' : canSnuff(r, me, prey) ? 'ready' : 'far' };
  }
  const pos = me ?? players[index]!.pos!;
  return {
    t: 'view', tick, phase: r?.phase ?? 'lobby', remaining: r && !r.outcome ? r.remaining : null,
    day: r?.day ?? 0, seats, host, wax: r?.wax ?? 0, waxGoal: r?.goal ?? waxGoal(seats), players,
    round: table.roundNumber, closing: r?.closing ?? null, gathering: r?.gathering ?? null, notches,
    embers: wisp && r ? r.embers : [],
    self: {
      id: own.id, side: me?.side ?? null, status: me?.status ?? 'living', x: pos.x, z: pos.z,
      ackSeq: me?.ackSeq ?? own.ackSeq, oil: me?.oil ?? LANTERN_OIL_SECONDS,
      residue: me?.residue ?? [], errand: me?.errand ?? null, evidence: me?.evidence ?? [],
      hunt, canSnuff: hunt?.state === 'ready' ? hunt.target : null,
      snuffUsed: hollow && !!r?.victim, flickerUsed: me?.flickerUsed ?? false,
      embers: wisp ? me.embers : 0,
      breathsLeft: wisp && r?.phase === 'night' ? BREATHS_PER_NIGHT - me.breaths : 0,
    },
    traces: r && me ? (full ? r.traces : r.traces.filter(trace =>
      (r.phase !== 'night' || trace.id !== `t${r.day}`) && distanceSq(trace, me) <= SIGHT_RANGE ** 2)) : [],
    litLamps: r?.litLamps ?? [], shown: r?.shown ?? [], ballots: r?.ballots ?? {}, outcome: r?.outcome ?? null,
  };
}
