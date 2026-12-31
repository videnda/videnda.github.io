// Small helpers for building the page. Text is always added as text, never as HTML,
// so a video title can never run code.

/** h('button', { class: 'x', onclick: f }, 'Text', otherElement) */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else if (name in element && name !== 'list' && typeof value !== 'string') element[name] = value;
    else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

export const link = (href, text, props = {}) => h('a', { href, ...props }, text);
export const outside = (href, text) => link(href, text, { target: '_blank', rel: 'noopener' });

/** A labelled tick box. `action` receives true or false. */
export const toggle = (text, checked, action) => h('label', { class: 'toggle' },
  h('input', { type: 'checkbox', checked, onchange: (event) => action(event.target.checked) }), text);

export function formatLength(seconds) {
  if (!seconds) return '';
  const two = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

export function formatAge(time, now = Date.now()) {
  const date = new Date(time);
  const minutes = Math.floor((now - date.getTime()) / 60000);
  if (Number.isNaN(minutes)) return '';
  if (minutes < 0) return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (24 * 60));
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** For searching: ignores capitals and accents. */
export const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
