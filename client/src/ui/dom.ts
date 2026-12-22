import { icon } from './art.ts';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, style = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (style) node.className = style;
  if (text) node.textContent = text;
  return node;
}

export function button(text: string, activate: () => void, style = '', glyph?: Parameters<typeof icon>[0]) {
  const node = el('button', style, text);
  node.type = 'button';
  node.onclick = activate;
  if (glyph) node.prepend(icon(glyph));
  return node;
}

export function field(title: string, max: number, placeholder: string) {
  const entry = el('input');
  entry.type = 'text';
  entry.placeholder = placeholder;
  entry.maxLength = max;
  entry.autocomplete = 'off';
  entry.spellcheck = false;
  entry.setAttribute('aria-label', title);
  return entry;
}

export function label(text: string, control: HTMLElement) {
  const node = el('label', 'field');
  node.append(el('span', 'eyebrow', text), control);
  return node;
}

export function status(style: string) {
  const node = el('div', style);
  node.setAttribute('role', 'status');
  return node;
}
