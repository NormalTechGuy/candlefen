import { CHAT_MAX } from '../../../shared/constants.ts';
import type { ServerMsg, View } from '../../../shared/protocol.ts';
import type { Game } from '../contracts.ts';
import { button, el, field, status } from './dom.ts';
import { keyName } from './rules.ts';

const channels = { near: 'Nearby', wisp: 'Wisps', lobby: 'Lobby', moot: 'Moot' };

type Line = { speaker: string; channel: string; text: string };
type Entry = Line | { divider: string };

export class ChatHistory {
  readonly entries: Entry[] = [];

  startRound(round: number) {
    this.append({ divider: `Round ${round}` });
  }

  append(line: Entry) {
    if (this.entries.length === 80) this.entries.shift();
    this.entries.push(line);
  }

  get preview() {
    const last = this.entries.at(-1);
    return last && 'speaker' in last ? last : null;
  }
}

function renderMessage(line: Entry) {
  if ('divider' in line) return el('div', 'divider', line.divider);
  const row = el('p');
  row.append(el('span', 'muted', `${line.channel} · `), el('bdi', '', line.speaker), ': ', line.text);
  return row;
}

export function chat(game: Game, open: () => void, close: () => void) {
  const box = el('section', 'chat');
  const launch = button('', open, 'chat-button', 'chat');
  const key = el('span');
  launch.append(key);
  const log = el('div', 'chat-log');
  log.setAttribute('role', 'log');
  log.tabIndex = 0;
  const history = new ChatHistory();
  const preview = status('chat-preview');
  const entry = field('Message', CHAT_MAX, 'Say something…');
  const form = el('form');
  const channel = el('span', 'eyebrow');
  const send = el('button', 'primary small', 'Send');
  const done = button('Close', close, 'small');
  const header = el('header', 'row');
  header.append(channel, done);
  const line = el('div', 'join');
  line.append(entry, send);
  form.append(header, line);
  box.append(preview, log, form, launch);
  form.onsubmit = event => {
    event.preventDefault();
    const text = entry.value.trim();
    if (text) game.send({ t: 'chat', text });
    entry.value = '';
    close();
  };
  function clear() {
    box.classList.remove('recent');
  }
  let timer = 0;
  let recipient = '';
  let active = false;
  return {
    box, entry,
    startRound(round: number) {
      history.startRound(round);
      preview.replaceChildren();
      log.replaceChildren();
      clear();
    },
    update(view: View, writing: boolean, voting: boolean) {
      const lobby = view.phase === 'lobby' || view.phase === 'over';
      const next = lobby ? channels.lobby : view.self.status !== 'living' ? channels.wisp : view.phase === 'moot' ? channels.moot : channels.near;
      if (recipient !== next || active !== writing) {
        if (recipient !== next) {
          entry.value = '';
          clear();
        }
        recipient = next;
        active = writing;
        channel.textContent = `To ${next}`;
        box.classList.toggle('writing', writing);
        form.hidden = !writing;
        if (writing) {
          log.replaceChildren(...history.entries.map(renderMessage));
          log.scrollTop = log.scrollHeight;
        }
      }
      const caption = game.touch ? next : `${keyName(game.settings.keys.chat)} · ${next}`;
      if (key.textContent !== caption) key.textContent = caption;
      box.classList.toggle('social', lobby);
      box.classList.toggle('at-moot', voting);
      launch.hidden = writing || (!voting && !lobby);
    },
    push(message: Extract<ServerMsg, { t: 'chat' }>, view: View) {
      const speaker = view.players.find(p => p.id === message.from)?.name ?? 'Visitor';
      // A wisp can overhear the living moot. Receiving it never changes the reply channel.
      const channel = message.channel === 'moot' && view.self.status !== 'living' ? 'Moot (living)' : channels[message.channel];
      history.append({ speaker, channel, text: message.text });
      const line = history.preview!;
      const heading = el('div');
      heading.append(el('span', 'muted', `${line.channel} · `), el('bdi', '', line.speaker));
      preview.replaceChildren(heading, el('p', '', line.text));
      if (active) {
        const scroll = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
        log.append(renderMessage(line));
        if (log.childElementCount > 80) log.firstElementChild!.remove();
        if (scroll) log.scrollTop = log.scrollHeight;
      }
      box.classList.add('recent');
      clearTimeout(timer);
      timer = window.setTimeout(clear, 7000);
    },
    scrollToEnd() { log.scrollTop = log.scrollHeight; },
    dispose() { clearTimeout(timer); },
  };
}
