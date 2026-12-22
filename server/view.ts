import { LANTERN_OIL_SECONDS, SIGHT_RANGE, VOICE_RANGE, waxGoal } from '../shared/constants.ts';
import { seatPosition } from '../shared/layout.ts';
import type { PlayerView, ServerMsg, View } from '../shared/protocol.ts';
import { canSnuff, distanceSq } from '../shared/rules.ts';
import type { Round } from '../shared/rules.ts';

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
}

export function channel(r: Round | null, a: number, b: number): Extract<ServerMsg, { t: 'chat' }>['channel'] | null {
  if (!r || r.phase === 'over') return 'lobby';
  const from = r.players[a]!;
  const to = r.players[b]!;
  if (from.status !== 'living') return to.status === 'living' ? null : 'wisp';
  if (to.status !== 'living') return null;
  if (r.phase === 'moot') return 'moot';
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
  let target: string | null = null;
  let nearest = Infinity;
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
    const d = distanceSq(p, me);
    if (full || (p.status === 'living' && d <= SIGHT_RANGE ** 2)) {
      other.pos = { x: p.x, z: p.z, yaw: p.yaw, moving: p.movingUntil > r.time };
      other.lantern = p.lantern;
      other.working = p.working || p.crouchingUntil > r.time;
    }
    if (hollow && d < nearest && canSnuff(r, me, p)) {
      target = p.id;
      nearest = d;
    }
  }
  const pos = me ?? players[index]!.pos!;
  return {
    t: 'view', tick, phase: r?.phase ?? 'lobby', remaining: r && !r.outcome ? r.remaining : null,
    day: r?.day ?? 0, seats, host, wax: r?.wax ?? 0, waxGoal: r?.goal ?? waxGoal(seats), players,
    self: {
      id: own.id, side: me?.side ?? null, status: me?.status ?? 'living', x: pos.x, z: pos.z,
      ackSeq: me?.ackSeq ?? own.ackSeq, oil: me?.oil ?? LANTERN_OIL_SECONDS,
      residue: me?.residue ?? [], errand: me?.errand ?? null, evidence: me?.evidence ?? [],
      canSnuff: target, snuffUsed: hollow && !!r?.victim, flickerUsed: me?.flickerUsed ?? false,
    },
    traces: r && me ? (full ? r.traces : r.traces.filter(trace =>
      (r.phase !== 'night' || trace.id !== `t${r.day}`) && distanceSq(trace, me) <= SIGHT_RANGE ** 2)) : [],
    litLamps: r?.litLamps ?? [], shown: r?.shown ?? [], ballots: r?.ballots ?? {}, outcome: r?.outcome ?? null,
  };
}
