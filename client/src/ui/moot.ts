import type { Game } from '../contracts.ts';
import type { SelfView, View } from '../../../shared/protocol.ts';
import { icon } from './art.ts';
import { button, el } from './dom.ts';
import { ballotRows, evidenceText } from './rules.ts';

export function mootAccess(self: Pick<SelfView, 'id' | 'status' | 'evidence'>) {
  const watching = self.status !== 'living';
  return {
    watching,
    showable: watching ? [] : self.evidence,
    canVote: (target: string) => !watching && target !== self.id,
  };
}

function sameRoll(previous: View, view: View) {
  return previous.players.length === view.players.length && view.players.every((p, i) => {
    const old = previous.players[i]!;
    return old.id === p.id && old.status === p.status && old.name === p.name;
  });
}

export function moot(game: Game, look: () => void, changeTab: () => void) {
  const panel = el('div', 'moot');
  const book = el('section', 'plank ledger');
  const publicBook = el('div', 'traces');
  const privateBook = el('div', 'traces');
  const pages = el('div', 'pages');
  pages.append(privateBook, publicBook);
  book.append(el('h3', '', 'Evidence'), pages);
  const voting = el('section', 'plank voting');
  const rule = el('div', 'muted');
  const votes = el('div', 'votes');
  const heading = el('h3');
  voting.append(heading, rule, votes);
  const lookButton = button('Look around', look, 'look');
  let page: 'evidence' | 'vote' | undefined;
  if (game.touch) {
    const tabs = el('nav', 'tabs');
    const evidence = button('Evidence', () => select('evidence'));
    const vote = button('Vote', () => select('vote'));
    function select(tab: 'evidence' | 'vote') {
      page = tab;
      book.hidden = tab !== 'evidence';
      voting.hidden = tab !== 'vote';
      evidence.setAttribute('aria-pressed', String(!book.hidden));
      vote.setAttribute('aria-pressed', String(!voting.hidden));
    }
    tabs.append(evidence, vote, lookButton);
    tabs.addEventListener('click', changeTab);
    panel.append(tabs, book, voting);
    select('evidence');
  } else panel.append(book, voting, lookButton);
  let previous: View | undefined;
  const buttons = new Map<string, HTMLButtonElement>();
  function update(view: View) {
    const { self, shown, players, ballots } = view;
    const changed = !previous || previous.round !== view.round || previous.day !== view.day ||
      previous.self.status !== self.status || !sameRoll(previous, view);
    if (changed || previous!.shown.length !== shown.length) {
      publicBook.replaceChildren(el('div', 'eyebrow', 'Shown at the moot'));
      if (!shown.length) publicBook.append(el('p', 'muted', 'No traces shown yet.'));
      for (const { by, evidence } of shown) {
        const item = el('p');
        item.append(el('strong', '', `${players.find(p => p.id === by)?.name} · `), evidenceText(evidence));
        publicBook.append(item);
      }
    }
    if (changed || previous!.self.evidence.length !== self.evidence.length) {
      const focused = privateBook.contains(document.activeElement);
      const { watching, showable } = mootAccess(self);
      privateBook.replaceChildren(el('div', 'eyebrow', watching ? 'Wisp' : 'Only you'));
      if (watching) privateBook.append(el('p', 'muted', 'The dead can only watch.'));
      else if (!showable.length) privateBook.append(el('p', 'muted', 'No traces in your keeping.'));
      for (const e of showable) {
        const item = el('p', '', evidenceText(e));
        const show = button('Show', () => game.send({ t: 'show-evidence', id: e.id }), 'small primary');
        show.setAttribute('aria-label', `Show: ${evidenceText(e)}`);
        item.append(show);
        privateBook.append(item);
      }
      if (focused) (privateBook.querySelector('button') ?? votes.querySelector<HTMLButtonElement>('button[aria-disabled="false"]') ?? lookButton).focus();
    }
    if (changed || players.some(p => previous!.ballots[p.id] !== ballots[p.id])) {
      const options = ballotRows(players, ballots, self.id);
      const access = mootAccess(self);
      if (changed) {
        const needed = Math.floor((options.length - 1) / 2) + 1;
        heading.textContent = access.watching ? 'Ballots' : 'Set your candle';
        votes.tabIndex = pages.tabIndex = access.watching ? 0 : -1;
        rule.textContent = access.watching ? `${needed} to banish` : `${needed} to banish · Vote freely`;
        votes.replaceChildren();
        buttons.clear();
      }
      for (const { name, target, voters, mine } of options) {
        let row = buttons.get(target);
        if (!row) {
          const canVote = access.canVote(target);
          row = button('', () => { if (canVote) game.send({ t: 'vote', ballot: target }); }, 'ballot');
          row.setAttribute('aria-disabled', String(!canVote));
          row.disabled = !canVote;
          votes.append(row);
          buttons.set(target, row);
        }
        const who = el('bdi', '', target === self.id ? `${name} (you)` : name);
        const lights = el('span', 'candles');
        for (const voter of voters) {
          const candle = icon('candle');
          const tooltip = document.createElementNS('http://www.w3.org/2000/svg', 'title');
          tooltip.textContent = voter;
          candle.append(tooltip);
          lights.append(candle);
        }
        const tally = el('span', 'tally', `${mine ? 'Yours · ' : ''}${voters.length}`);
        row.setAttribute('aria-pressed', String(mine));
        row.replaceChildren(who, lights, tally);
        if (voters.length) row.append(el('span', 'voters', voters.join(', ')));
      }
    }
    previous = view;
  }
  return { panel, lookButton, update, get page() { return page; } };
}
