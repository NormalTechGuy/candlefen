import { CHAT_MAX, MAX_SEATS, MIN_SEATS, NAME_MAX } from '../shared/constants.ts';
import type { ClientMsg, MoveInput } from '../shared/protocol.ts';

export const MESSAGE_BYTES = 32768;
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(v);
const printable = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0
  && v.length <= max && !/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(v);

function movement(v: unknown): v is MoveInput {
  return object(v) && finite(v.seq) && Number.isSafeInteger(v.seq) && v.seq > 0
    && finite(v.forward) && Math.abs(v.forward) <= 1 && finite(v.right) && Math.abs(v.right) <= 1
    && finite(v.yaw) && Math.abs(v.yaw) <= 1e6 && typeof v.run === 'boolean';
}

function signal(v: unknown): boolean {
  if (!object(v) || typeof v.key !== 'string' || v.key.length > 64 || !v.key) return false;
  if ((v.kind !== 'ready' || v.reply !== undefined) && (typeof v.reply !== 'string' || !v.reply || v.reply.length > 64)) return false;
  switch (v.kind) {
    case 'ready':
      if (typeof v.sending !== 'boolean') return false;
      break;
    case 'bye': break;
    case 'description': {
      const d = v.description;
      if (!object(d) || (d.type !== 'offer' && d.type !== 'answer') || typeof d.sdp !== 'string') return false;
      if (Object.keys(d).some(k => k !== 'type' && k !== 'sdp')) return false;
      break;
    }
    case 'ice': {
      const c = v.candidate;
      if (!object(c) || typeof c.candidate !== 'string') return false;
      if (c.sdpMid != null && typeof c.sdpMid !== 'string') return false;
      if (c.sdpMLineIndex != null && !Number.isSafeInteger(c.sdpMLineIndex)) return false;
      if (c.usernameFragment != null && typeof c.usernameFragment !== 'string') return false;
      if (Object.keys(c).some(k => !['candidate', 'sdpMid', 'sdpMLineIndex', 'usernameFragment'].includes(k))) return false;
      break;
    }
    default: return false;
  }
  return Object.keys(v).every(k => k === 'kind' || k === 'key' || k === 'reply'
    || (v.kind === 'ready' && k === 'sending') || (v.kind === 'ice' && k === 'candidate')
    || (v.kind === 'description' && k === 'description'));
}

function valid(m: unknown): m is ClientMsg {
  if (!object(m)) return false;
  switch (m.t) {
    case 'join': return typeof m.room === 'string' && printable(m.name, NAME_MAX)
      && (m.token === undefined || typeof m.token === 'string');
    case 'seats': return finite(m.count) && Number.isInteger(m.count) && m.count >= MIN_SEATS && m.count <= MAX_SEATS;
    case 'start': case 'again': return true;
    case 'move': return Array.isArray(m.inputs) && m.inputs.length > 0 && m.inputs.length <= 12 && m.inputs.every(movement);
    case 'lantern': return typeof m.on === 'boolean';
    case 'errand': return typeof m.active === 'boolean';
    case 'take-trace': case 'show-evidence': return id(m.id);
    case 'snuff': return id(m.target);
    case 'flicker': return id(m.lamp);
    case 'breathe': return id(m.lamp) && (m.kind === 'kindle' || m.kind === 'draw');
    case 'vote': return id(m.ballot);
    case 'chat': return printable(m.text, CHAT_MAX);
    case 'rtc': return id(m.to) && signal(m.data);
    default: return false;
  }
}

export function decode(raw: string): ClientMsg | null {
  if (Buffer.byteLength(raw) > MESSAGE_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return valid(parsed) ? parsed : null;
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
}
