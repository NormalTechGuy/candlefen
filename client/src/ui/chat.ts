import { CHAT_MAX } from '../../../shared/constants.ts';
import type { ServerMsg, View } from '../../../shared/protocol.ts';
import type { Game } from '../contracts.ts';
import { button, el, field } from './dom.ts';
import { keyName } from './rules.ts';

const channels = { near: 'Nearby', wisp: 'Wisps', lobby: 'Lobby', moot: 'Moot' };

export function chat(game: Game, open: () => void, close: () => void) {
  const box = el('section', 'chat');
  const launch = button('', open, 'chat-button', 'chat');
  const key = el('span');
  launch.append(key);
  const log = el('div', 'chat-log');
  log.setAttribute('role', 'log');
  log.tabIndex = 0;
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
  box.append(log, form, launch);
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
        log.tabIndex = writing ? 0 : -1;
        log.scrollTop = log.scrollHeight;
      }
      const caption = `${keyName(game.settings.keys.chat)} · ${next}`;
      if (key.textContent !== caption) key.textContent = caption;
      box.classList.toggle('social', lobby);
      box.classList.toggle('at-moot', voting);
      launch.hidden = writing || (!voting && !lobby);
    },
    push(message: Extract<ServerMsg, { t: 'chat' }>, view: View) {
      const row = el('p');
      const name = view.players.find(p => p.id === message.from)?.name ?? 'Visitor';
      row.append(el('span', 'muted', `${channels[message.channel]} · `), el('bdi', '', name), ': ', message.text);
      const scroll = !active || log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
      log.append(row);
      if (log.childElementCount > 80) log.firstElementChild!.remove();
      box.classList.add('recent');
      if (scroll) log.scrollTop = log.scrollHeight;
      clearTimeout(timer);
      timer = window.setTimeout(clear, 7000);
    },
    dispose() { clearTimeout(timer); },
  };
}
