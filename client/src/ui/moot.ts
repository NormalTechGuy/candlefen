import type { Game } from '../contracts.ts';
import type { View } from '../../../shared/protocol.ts';
import { icon } from './art.ts';
import { button, el } from './dom.ts';
import { ballotRows, evidenceText } from './rules.ts';

function sameRoll(previous: View, view: View) {
  return previous.players.length === view.players.length && view.players.every((p, i) => {
    const old = previous.players[i]!;
    return old.id === p.id && old.status === p.status && old.name === p.name;
  });
}

export function moot(game: Game, look: () => void) {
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
  voting.append(el('h3', '', 'Set your candle'), rule, votes);
  const lookButton = button('Look around', look, 'look');
  panel.append(book, voting, lookButton);
  let previous: View | undefined;
  const buttons = new Map<string, HTMLButtonElement>();
  function update(view: View) {
    const { self, shown, players, ballots } = view;
    const spectator = self.status !== 'living';
    const changed = !previous || !sameRoll(previous, view);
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
      privateBook.replaceChildren(el('div', 'eyebrow', 'Only you'));
      if (spectator) privateBook.append(el('p', 'muted', 'Wisps watch without speaking.'));
      else if (!self.evidence.length) privateBook.append(el('p', 'muted', 'No traces in your keeping.'));
      else for (const e of self.evidence) {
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
      if (changed) {
        const needed = Math.floor((options.length - 1) / 2) + 1;
        rule.textContent = spectator ? `Wisp · ${needed} to banish` : `${needed} to banish · Vote freely`;
        votes.replaceChildren();
        buttons.clear();
      }
      for (const { name, target, voters, mine } of options) {
        const canVote = !spectator && target !== self.id;
        let row = buttons.get(target);
        if (!row) {
          row = button('', () => { if (canVote) game.send({ t: 'vote', ballot: target }); }, 'ballot');
          row.setAttribute('aria-disabled', String(!canVote));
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
  return { panel, lookButton, update };
}
