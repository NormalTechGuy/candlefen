import { randomBytes, randomInt } from 'node:crypto';
import { INPUT_DT, MAX_SEATS, MIN_SEATS, REJOIN_GRACE_SECONDS } from '../shared/constants.ts';
import type { ClientMsg, MoveInput, ServerMsg } from '../shared/protocol.ts';
import { act, createRound } from '../shared/rules.ts';
import type { Round } from '../shared/rules.ts';
import { Bot, BotSpeech, simulate } from './bots.ts';
import { decode } from './messages.ts';
import { channel, viewFor } from './view.ts';
import type { BotTable } from './bots.ts';
import type { Seat } from './view.ts';

const alphabet = 'BCDFGHJKLMNPQRSTVWXZ';
const names = ['Nettle', 'Doss', 'Brier', 'Rill', 'Brindle', 'Sedge', 'Fallow', 'Rook', 'Clove', 'Thatch'];
const burst = 6;
const messageRate = 80;
const entropy = () => randomBytes(4).readUInt32LE();

interface Member extends Seat {
  peer: Peer | null;
  token: string | null;
  expires: number;
  joined: number;
  motionAt: number;
  credit: number;
}

export class Peer {
  room: Room | null = null;
  member: Member | null = null;
  private last = 0;
  private messages = messageRate;
  private chats = 3;
  readonly send: (msg: ServerMsg) => void;

  constructor(send: (msg: ServerMsg) => void) {
    this.send = send;
  }

  accept(raw: string, now: number): ClientMsg | null {
    const elapsed = now - this.last;
    this.last = now;
    this.messages = Math.min(messageRate, this.messages + elapsed * messageRate);
    this.chats = Math.min(3, this.chats + elapsed);
    if (this.messages < 1) return null;
    this.messages--;
    const msg = decode(raw);
    if (!msg) this.send({ t: 'error', code: 'bad-message', text: 'That message could not be read.' });
    if (msg?.t === 'chat') {
      if (this.chats < 1) return null;
      this.chats--;
    }
    return msg;
  }
}

class Room implements BotTable {
  readonly code: string;
  tick = 0;
  seats = MIN_SEATS;
  host = '';
  roster: Member[] = [];
  round: Round | null = null;
  roundNumber = 0;
  bots: (Bot | null)[] = [];
  readonly speech = new BotSpeech();
  emptySince = Infinity;
  private serial = 0;
  private handoverAt = Infinity;
  private clock: number;

  constructor(code: string, now: number) {
    this.code = code;
    this.clock = now;
  }

  private add(name: string, now: number, bot: boolean): Member {
    const member: Member = {
      id: `p${++this.serial}`, name, bot, connected: false, peer: null, token: null,
      expires: 0, joined: now, motionAt: now, credit: burst, ackSeq: 0,
    };
    this.roster.push(member);
    this.bots.push(null);
    return member;
  }

  join(peer: Peer, msg: Extract<ClientMsg, { t: 'join' }>, now: number): void {
    let member = msg.token ? this.roster.find(m => m.token === msg.token && m.expires > now) : undefined;
    if (!member) {
      if (this.round) {
        peer.send({ t: 'error', code: 'in-progress', text: 'The round has already begun.' });
        return;
      }
      if (this.roster.length >= MAX_SEATS) {
        peer.send({ t: 'error', code: 'room-full', text: 'All the seats are taken.' });
        return;
      }
      member = this.add(msg.name.trim(), now, false);
      this.seats = Math.max(this.seats, this.roster.length);
    } else if (member.peer) {
      // A page reload can beat the previous socket's close event.
      member.peer.member = null;
      member.peer.room = null;
    }
    const index = this.roster.indexOf(member);
    this.bots[index] = null;
    member.bot = false;
    member.connected = true;
    member.peer = peer;
    member.joined = now;
    member.expires = Infinity;
    member.token ??= randomBytes(24).toString('base64url');
    peer.member = member;
    peer.room = this;
    this.emptySince = Infinity;
    if (!this.host) this.host = member.id;
    if (this.host === member.id) this.handoverAt = Infinity;
    peer.send({ t: 'welcome', id: member.id, room: this.code, token: member.token });
    this.snapshot();
  }

  leave(member: Member, now: number): void {
    member.connected = false;
    member.peer = null;
    member.bot = true;
    member.expires = now + REJOIN_GRACE_SECONDS;
    if (this.round) this.bots[this.roster.indexOf(member)] = new Bot(entropy());
    if (this.host === member.id) this.handoverAt = now + 15;
    if (!this.roster.some(m => m.connected)) this.emptySince = now;
  }

  private expire(now: number): void {
    if (now >= this.handoverAt) {
      let oldest: Member | null = null;
      for (const m of this.roster) if (m.connected && (!oldest || m.joined < oldest.joined)) oldest = m;
      this.host = oldest?.id ?? '';
      this.handoverAt = Infinity;
    }
    for (let i = this.roster.length - 1; i >= 0; i--) {
      const m = this.roster[i]!;
      if (m.expires > now) continue;
      m.token = null;
      if (!this.round) {
        this.roster.splice(i, 1);
        this.bots.splice(i, 1);
      }
    }
  }

  private start(now: number): void {
    const available = names.filter(name => !this.roster.some(m => m.name === name));
    while (this.roster.length < this.seats) {
      const name = available.splice(randomInt(available.length), 1)[0]!;
      this.add(name, now, true);
    }
    this.roundNumber++;
    this.round = createRound(this.roster.map(m => m.id), entropy());
    for (const p of this.round.players) {
      const m = this.roster[p.seat]!;
      p.ackSeq = m.ackSeq;
      if (m.bot) this.bots[p.seat] = new Bot(entropy());
    }
  }

  private move(member: Member, i: number, inputs: MoveInput[], now: number): void {
    const p = this.round?.players[i];
    if (!p || (this.round?.phase === 'moot' && p.status === 'living') || this.round?.phase === 'over') {
      for (const input of inputs) member.ackSeq = Math.max(member.ackSeq, input.seq, p?.ackSeq ?? 0);
      if (p) p.ackSeq = member.ackSeq;
      return;
    }
    member.credit = Math.min(burst, member.credit + (now - member.motionAt) / INPUT_DT);
    member.motionAt = now;
    let n = 0;
    let seq = p.ackSeq;
    for (const input of inputs) {
      if (input.seq <= seq) continue;
      if (member.credit < 1 - 1e-8) break;
      member.credit--;
      seq = input.seq;
      inputs[n++] = input;
    }
    if (n) {
      inputs.length = n;
      act(this.round!, p, { t: 'move', inputs });
      member.ackSeq = p.ackSeq;
    }
  }

  private chat = (i: number, text: string): void => {
    for (let j = 0; j < this.roster.length; j++) {
      const receiver = this.roster[j]!;
      const heard = channel(this.round, i, j);
      if (!heard) continue;
      if (receiver.peer) receiver.peer.send({ t: 'chat', from: this.roster[i]!.id, channel: heard, text });
      else if (this.round && i !== j && heard !== 'wisp') {
        this.bots[j]?.hear(text, receiver.name, this.round.phase, this.round.remaining);
      }
    }
  };

  handle(member: Member, msg: Exclude<ClientMsg, { t: 'join' }>, now: number): void {
    const i = this.roster.indexOf(member);
    if ((msg.t === 'start' || msg.t === 'seats' || msg.t === 'again') && member.id !== this.host) {
      member.peer!.send({ t: 'error', code: 'not-allowed', text: 'Only the host can do that.' });
      return;
    }
    switch (msg.t) {
      case 'seats':
        if (!this.round && msg.count >= this.roster.length) this.seats = msg.count;
        break;
      case 'start':
        if (!this.round) this.start(now);
        break;
      case 'again':
        if (this.round?.outcome) {
          for (const p of this.round.players) this.roster[p.seat]!.ackSeq = p.ackSeq;
          this.round = null;
          this.expire(now);
          this.bots.fill(null);
        }
        break;
      case 'move': this.move(member, i, msg.inputs, now); break;
      case 'chat': this.chat(i, msg.text.trim()); break;
      case 'rtc': {
        const j = this.roster.findIndex(m => m.id === msg.to);
        // Listening to the moot is one-way for wisps; negotiation still needs replies.
        if (j >= 0 && i !== j && (this.round?.phase === 'moot' || channel(this.round, i, j))) {
          this.roster[j]!.peer?.send({ t: 'rtc', from: member.id, data: msg.data });
        }
        break;
      }
      default: if (this.round) act(this.round, this.round.players[i]!, msg);
    }
    this.events();
  }

  private events(): void {
    if (!this.round) return;
    for (const { event, to } of this.round.events) {
      for (const m of this.roster) if (!to || m.id === to) m.peer?.send({ t: 'event', event });
    }
    this.round.events.length = 0;
  }

  advanceTo(now: number, speed: number): void {
    const dt = (now - this.clock) * speed;
    this.clock = now;
    this.expire(now);
    if (!this.round || this.round.outcome) {
      this.speech.time += dt;
      return;
    }
    simulate(this, dt, this.chat);
    this.events();
  }

  snapshot(): void {
    this.tick++;
    for (let i = 0; i < this.roster.length; i++) this.roster[i]!.peer?.send(viewFor(this, i));
  }
}

/** The transport supplies monotonic real seconds. Only game simulation uses the speed multiplier. */
export class Rooms {
  private live = new Map<string, Room>();
  private speed: number;

  constructor(speed = 1) {
    this.speed = speed;
  }

  receive(peer: Peer, raw: string, now: number): void {
    const msg = peer.accept(raw, now);
    if (!msg) return;
    if (msg.t === 'join' && !peer.room) {
      let code = msg.room.toUpperCase();
      if (!code) {
        do {
          code = '';
          for (let i = 0; i < 5; i++) code += alphabet[randomInt(alphabet.length)];
        } while (this.live.has(code));
        this.live.set(code, new Room(code, now));
      }
      const room = this.live.get(code);
      if (!room || now - room.emptySince >= REJOIN_GRACE_SECONDS) {
        peer.send({ t: 'error', code: 'no-room', text: 'No room has that code.' });
        return;
      }
      room.advanceTo(now, this.speed);
      room.join(peer, msg, now);
    } else if (peer.room && peer.member && msg.t !== 'join') {
      peer.room.advanceTo(now, this.speed);
      peer.room.handle(peer.member, msg, now);
    } else peer.send({ t: 'error', code: 'not-allowed', text: 'Join one room at a time.' });
  }

  disconnect(peer: Peer, now: number): void {
    if (!peer.room || !peer.member) return;
    peer.room.advanceTo(now, this.speed);
    peer.room.leave(peer.member, now);
    peer.room = null;
    peer.member = null;
  }

  tick(now: number): void {
    for (const [code, room] of this.live) {
      if (now - room.emptySince >= REJOIN_GRACE_SECONDS) this.live.delete(code);
      else {
        room.advanceTo(now, this.speed);
        room.snapshot();
      }
    }
  }
}
