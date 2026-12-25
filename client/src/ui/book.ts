import { MAX_SEATS, MIN_SEATS, NAME_MAX, hollowCount } from '../../../shared/constants.ts';
import type { View } from '../../../shared/protocol.ts';
import type { Game } from '../contracts.ts';
import { timber, wordmark } from './art.ts';
import { button, el, field, label, status } from './dom.ts';
import { sideName } from './rules.ts';

export interface RoomPage {
  page: HTMLElement;
  update(view: View): void;
}

function book(style: string) {
  const page = el('section', `book ${style}`);
  const sheet = el('div', 'sheet');
  page.append(timber(), sheet);
  return { page, sheet };
}

export function title(game: Game, settings: () => void, code: string) {
  const { page, sheet } = book('title');
  const heading = el('h1');
  heading.setAttribute('aria-label', 'Candlefen');
  heading.append(wordmark());
  const name = field('Your name', NAME_MAX, 'Enter a name');
  name.required = true;
  name.setAttribute('autocomplete', 'nickname');
  const room = field('Room code', 12, 'MNRFK');
  room.className = 'room-code';
  room.value = code;
  room.oninput = () => { room.value = room.value.trim().toUpperCase(); };
  const form = el('form', 'entry');
  const error = status('error');
  const joining = status('muted');
  function join(create: boolean) {
    if (!name.value.trim()) {
      error.textContent = 'Tell the village your name first.';
      name.focus();
      return;
    }
    const key = create ? '' : room.value.trim().toUpperCase();
    if (!create && !/^[BCDFGHJKLMNPQRSTVWXZ]{5}$/.test(key)) {
      error.textContent = 'Use the five letters from your host’s room code.';
      room.focus();
      return;
    }
    error.textContent = '';
    joining.textContent = create ? 'Making room…' : 'Joining the village…';
    make.disabled = enter.disabled = true;
    game.send({ t: 'join', name: name.value.trim(), room: key });
  }
  const make = button('Create room', () => join(true), 'primary', 'candle');
  const enter = button('Join', () => join(false), '', 'arrow');
  const row = el('div', 'join');
  row.append(room, enter);
  const byCode = el('div', 'by-code');
  byCode.append(el('div', 'eyebrow', 'Join by code'), row);
  const invite = Boolean(code);
  if (invite) {
    enter.className = 'primary';
    make.className = '';
  }
  form.onsubmit = event => { event.preventDefault(); };
  form.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (!enter.disabled) join(!room.value && event.target === name && !invite);
  };
  form.append(label('Your name', name), invite ? byCode : make, el('div', 'divider', 'or'), invite ? make : byCode, error, joining);
  const foot = el('footer');
  foot.append(button('Settings', settings, 'quiet', 'settings'));
  sheet.append(heading, el('p', 'subtitle', 'Social deduction  ·  5–10 seats'), form, foot);
  return {
    page,
    error(text: string) {
      joining.textContent = '';
      error.textContent = text;
      make.disabled = enter.disabled = false;
    },
  };
}

function roster(view: View, reveal: boolean) {
  const list = el('ol', 'roster');
  for (const p of view.players) {
    const row = el('li', 'row');
    const name = el('bdi', '', p.name);
    const tags = [];
    if (p.id === view.self.id) tags.push('You');
    if (reveal) {
      if (p.status !== 'living') tags.push(p.status);
    } else {
      if (p.id === view.host) tags.push('Host');
      if (p.bot) tags.push('Bot');
      else if (!p.connected) tags.push('Away');
    }
    row.append(name, el('span', 'muted', tags.join(' · ')));
    if (reveal && p.side) row.append(el('strong', p.side, sideName[p.side]));
    list.append(row);
  }
  return list;
}

export function lobby(game: Game, code: string, mic: HTMLElement, openSettings: () => void) {
  const { page, sheet } = book('lobby');
  const link = new URL(location.pathname, location.origin);
  link.searchParams.set('room', code);
  const heading = el('div', 'row');
  const copied = status('muted');
  const backup = field('Invitation link', link.href.length, '');
  backup.readOnly = true;
  backup.hidden = true;
  const share = game.touch && typeof navigator.share === 'function';
  const copy = button(share ? 'Share link' : 'Copy link', async () => {
    if (share) {
      try {
        await navigator.share({ title: 'Candlefen', url: link.href });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(link.href);
      copied.textContent = 'Link copied.';
    } catch {
      copied.textContent = 'Copy this link to invite friends.';
      backup.hidden = false;
      backup.value = link.href;
      backup.select();
    }
  }, '', 'copy');
  heading.append(el('h2', 'code', code), copy);
  const people = el('div');
  const count = el('select');
  count.onchange = () => game.send({ t: 'seats', count: Number(count.value) });
  const seats = label('Seats', count);
  const summary = el('div', 'muted');
  const line = el('div', 'row seat-count');
  line.append(seats, summary);
  const start = button('Start round', () => game.send({ t: 'start' }), 'primary', 'candle');
  const wait = el('p', 'muted');
  const guests = game.touch ? el('div', 'guests') : sheet;
  const setup = game.touch ? el('div', 'setup') : sheet;
  if (game.touch) sheet.append(guests, setup);
  guests.append(el('div', 'eyebrow', 'Room code'), heading);
  if (['localhost', '127.0.0.1', '[::1]'].includes(link.hostname)) {
    guests.append(el('p', 'muted', 'This link only works on this computer. Open the network address shown where you started the game, then copy the link there.'));
  }
  guests.append(copied, backup, people);
  setup.append(line, mic, start, wait,
    button('Settings', openSettings, 'quiet', 'settings'));
  let previous: View | undefined;
  return {
    page,
    update(view: View) {
      if (previous && previous.seats === view.seats && previous.host === view.host && previous.players.length === view.players.length &&
        view.players.every((p, i) => {
          const old = previous!.players[i]!;
          return p.id === old.id && p.connected === old.connected && p.bot === old.bot && p.name === old.name;
        })) return;
      previous = view;
      people.replaceChildren(el('h3', '', `Here in the fen · ${view.players.length}`), roster(view, false));
      const host = view.host === view.self.id;
      const bots = view.seats - view.players.filter(p => !p.bot).length;
      count.replaceChildren();
      for (let i = Math.max(view.players.length, MIN_SEATS); i <= MAX_SEATS; i++) count.append(new Option(String(i), String(i)));
      count.value = String(view.seats);
      count.disabled = start.hidden = !host;
      wait.hidden = host;
      wait.textContent = `Waiting for ${view.players.find(p => p.id === view.host)?.name ?? 'the host'} to begin.`;
      summary.textContent = `${hollowCount(view.seats)} Hollow · ${bots ? `${bots} bot${bots === 1 ? ' fills' : 's fill'} open seats` : 'All seats filled'}`;
    },
  };
}

export function ending(game: Game, view: View, history: string[]) {
  const { page, sheet } = book('ending');
  const outcome = view.outcome!;
  const reason = {
    'candle-complete': 'At dawn the Great Candle burned full. The Hush sank back beneath the boards.',
    'hollow-banished': 'The last Hollow went into the fen. No borrowed voices remain.',
    'hollow-parity': 'Too few true voices remain. The Hush speaks for the village now.',
  };
  const again = button('Play again', () => game.send({ t: 'again' }), 'primary', 'candle');
  const wait = el('p', 'muted', 'The host can call another round.');
  const story = el('ol', 'chronicle');
  for (const event of history.slice(-4)) story.append(el('li', '', event));
  sheet.append(el('div', 'eyebrow', `Round ${view.round} · Day ${view.day} · Wax ${Math.min(view.wax, view.waxGoal)} / ${view.waxGoal}`),
    el('h2', outcome.winner, `${sideName[outcome.winner]} win`), el('p', 'story', reason[outcome.reason]),
    story, roster(view, true), again, wait);
  return { page, update(v: View) {
    again.hidden = v.host !== v.self.id;
    wait.hidden = !again.hidden;
  } };
}
