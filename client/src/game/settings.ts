import type { Action, Settings } from '../contracts.ts';

const defaults: Settings = {
  sensitivity: 1, fov: 72, headBob: true, captions: true,
  reducedFlicker: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  textScale: 1, quality: 'high', master: 0.8, voice: 1, microphone: false,
  keys: {
    forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', run: 'ShiftLeft',
    interact: 'KeyE', lantern: 'KeyF', role: 'KeyR', chat: 'KeyT', menu: 'Escape',
  },
};
const actions = Object.keys(defaults.keys) as Action[];
const keyCode = /^(?:Key[A-Z]|Digit\d|F(?:[1-9]|1\d|2[0-4])|Numpad(?:\d|Add|Subtract|Divide|Multiply|Decimal|Enter|Equal|Comma)|Arrow(?:Up|Left|Right|Down)|(?:Alt|Shift|Control|Meta)(?:Left|Right)|Space|Backspace|Tab|Enter|Escape|CapsLock|Home|End|PageUp|PageDown|Insert|Delete|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|IntlBackslash|IntlRo|IntlYen|Semicolon|Quote|Comma|Period|Slash)$/;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Bindings are a unit: partially applying a bad swap can leave an action unreachable. */
export function validateSettings(value: unknown, base: Settings = defaults): Settings {
  const result = { ...base, keys: { ...base.keys } };
  if (!object(value)) return result;
  const number = (key: keyof Settings, min: number, max: number) => {
    const v = value[key];
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : base[key] as number;
  };
  result.sensitivity = number('sensitivity', 0.2, 3);
  result.fov = number('fov', 55, 95);
  result.textScale = number('textScale', 1, 1.5);
  result.master = number('master', 0, 1);
  result.voice = number('voice', 0, 1);
  for (const key of ['microphone', 'captions', 'headBob', 'reducedFlicker'] as const) {
    if (typeof value[key] === 'boolean') result[key] = value[key];
  }
  const quality = value.quality;
  if (quality === 'low' || quality === 'medium' || quality === 'high') result.quality = quality;
  if (object(value.keys)) {
    const keys = { ...base.keys };
    for (const key of actions) {
      const code = value.keys[key];
      if (code === undefined) continue;
      if (typeof code !== 'string' || !keyCode.test(code)) return result;
      keys[key] = code;
    }
    if (new Set(Object.values(keys)).size === actions.length) result.keys = keys;
  }
  return result;
}

const storageKey = 'candlefen.settings';
export function initialSettings(touch: boolean, saved: unknown): Settings {
  return validateSettings(saved, touch ? { ...defaults, quality: 'low' } : defaults);
}

export function loadSettings(touch: boolean): Settings {
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
  } catch {
    // Private browsing may block storage; malformed saved JSON is also non-fatal.
  }
  return initialSettings(touch, saved);
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // Keep applying changes for the lifetime of this page when storage is unavailable.
  }
}
