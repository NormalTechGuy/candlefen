import type { Action, Game, Settings } from '../contracts.ts';
import { button, el, status } from './dom.ts';
import { actionList, actions, keyName, rebind } from './rules.ts';

export interface Preferences {
  panel: HTMLElement;
  back: HTMLButtonElement;
  refresh(): void;
  bind(event: KeyboardEvent): boolean;
}

type Slider = 'sensitivity' | 'fov' | 'textScale' | 'master' | 'voice';
const sliders: [Slider, string, number, number, number][] = [
  ['sensitivity', 'Mouse sensitivity', .2, 3, .05], ['fov', 'Field of view', 55, 95, 1],
  ['textScale', 'Text size', 1, 1.5, .1], ['master', 'Master volume', 0, 1, .01], ['voice', 'Voice volume', 0, 1, .01],
];
const toggles = { captions: 'Sound captions', headBob: 'Head bob', reducedFlicker: 'Reduce flicker' };

export function microphone(enabled: boolean, toggle: (on: boolean) => void) {
  const panel = el('div', 'microphone');
  const line = el('label', 'row', 'Microphone');
  const check = el('input');
  check.type = 'checkbox';
  check.setAttribute('role', 'switch');
  check.disabled = !window.isSecureContext;
  check.onchange = () => toggle(check.checked);
  const explanation = el('p', 'muted');
  line.append(check);
  panel.append(line, explanation);
  function sync(on: boolean) {
    check.checked = on && !check.disabled;
    if (check.disabled) {
      explanation.textContent = 'Your browser only allows a microphone on an https link. You can still listen and use text chat.';
    } else {
      explanation.textContent = on ? 'Your voice carries nearby, at the moot or among wisps.' : 'You can hear others. They cannot hear you.';
    }
  }
  sync(enabled);
  return { panel, sync };
}

export function preferences(game: Game, mic: HTMLElement, close: () => void) {
  const panel = el('section', 'plank preferences');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Settings');
  const header = el('header', 'row');
  const back = button('Done', close, 'primary');
  header.append(el('h2', '', 'Settings'), back);
  const fields = el('div', 'setting-fields');
  const controls = el('div', 'controls');
  const feedback = status('settings-help');
  const sync: ((settings: Readonly<Settings>) => void)[] = [];
  for (const [key, label, min, max, step] of sliders) {
    const name = game.touch && key === 'sensitivity' ? 'Look speed' : label;
    const line = el('label', 'slider');
    const range = el('input');
    const value = el('output');
    Object.assign(range, { type: 'range', min, max, step });
    range.setAttribute('aria-label', name);
    range.oninput = () => game.updateSettings({ [key]: range.valueAsNumber });
    sync.push(s => {
      range.valueAsNumber = s[key];
      value.value = key === 'sensitivity' ? `${s[key].toFixed(2)}×` : key === 'fov' ? `${s[key]}°` : `${Math.round(s[key] * 100)}%`;
      range.setAttribute('aria-valuetext', value.value);
    });
    line.append(name, range, value);
    fields.append(line);
  }
  const quality = el('select');
  for (const key of ['low', 'medium', 'high']) quality.append(new Option(key, key));
  quality.onchange = () => game.updateSettings({ quality: quality.value as Settings['quality'] });
  sync.push(s => { quality.value = s.quality; });
  const select = el('label', 'row', 'Graphics quality');
  select.append(quality);
  fields.append(select);
  for (const key of Object.keys(toggles) as (keyof typeof toggles)[]) {
    const line = el('label', 'row', toggles[key]);
    const check = el('input');
    check.type = 'checkbox';
    check.onchange = () => game.updateSettings({ [key]: check.checked });
    sync.push(s => { check.checked = s[key]; });
    line.append(check);
    fields.append(line);
  }
  fields.append(mic);
  let binding: Action | null = null;
  function refresh() {
    for (const update of sync) update(game.settings);
  }
  if (!game.touch) for (const action of actionList) {
    const line = el('div', 'row', actions[action]);
    const bind = button('', () => {
      binding = binding === action ? null : action;
      feedback.textContent = binding ? `Press a key for ${actions[action]}. Click again to cancel.` : '';
      refresh();
    }, 'bind');
    sync.push(s => {
      bind.textContent = binding === action ? 'Cancel' : keyName(s.keys[action]);
      bind.setAttribute('aria-label', `${actions[action]}: ${bind.textContent}`);
      bind.setAttribute('aria-pressed', String(binding === action));
    });
    line.append(bind);
    controls.append(line);
  }
  const body = el('div', 'columns');
  body.append(fields);
  if (!game.touch) {
    controls.append(el('p', 'muted', 'Select a key to rebind. Esc opens the menu.'));
    body.append(controls);
  }
  panel.append(header, feedback, body);
  refresh();
  return {
    panel, back, refresh,
    bind(event: KeyboardEvent) {
      if (!binding) return false;
      const code = event.code;
      if (event.repeat) return true;
      if (code === 'Tab' || (code === 'Escape' && binding !== 'menu')) {
        binding = null;
        feedback.textContent = 'Binding cancelled.';
        refresh();
        return true;
      }
      const result = rebind(game.settings.keys, binding, code);
      if (typeof result === 'string') {
        feedback.textContent = result;
      } else {
        game.updateSettings({ keys: result });
        feedback.textContent = game.settings.keys[binding] === code
          ? `${actions[binding]} is now ${keyName(code)}.` : 'This key can’t be used. Choose another.';
      }
      binding = null;
      refresh();
      return true;
    },
  };
}
