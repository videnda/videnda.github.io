// Keys, backup and information.
import { merge, readBackup, replaceWith, writeBackup } from './library.js';
import { isClientId } from './signin.js';
import { h, outside } from './dom.js';

export function settingsView(app) {
  const { settings } = app;
  const backupMessage = h('p', { class: 'status', role: 'status' });
  const say = (text, bad = false) => { backupMessage.textContent = text; backupMessage.classList.toggle('bad', bad); };

  function keyForm({ name, label, help, type, check, wrong }) {
    const state = h('p', { class: 'status', role: 'status' });
    const input = h('input', { type, 'aria-label': label, autocomplete: 'off', spellcheck: 'false' });
    const remove = h('button', { type: 'button', class: 'quiet', onclick: () => { settings.write(name, ''); show(); } }, 'Remove');
    const show = () => {
      const saved = Boolean(settings.read(name));
      state.classList.remove('bad');
      state.textContent = saved ? 'Saved in this browser.' : 'Not set.';
      remove.disabled = !saved;
    };
    show();
    return h('form', { onsubmit: (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!check(value)) {
        state.textContent = wrong;
        state.classList.add('bad');
        return;
      }
      settings.write(name, value);
      input.value = '';
      show();
    } }, h('h3', {}, label), h('p', {}, help), h('div', { class: 'row' }, input, h('button', {}, 'Save'), remove), state);
  }

  function exportFile() {
    const url = URL.createObjectURL(new Blob([writeBackup(app.lib)], { type: 'application/json' }));
    h('a', { href: url, download: `videnda-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    say('Backup exported. It holds your feeds, channels, saved and watched videos, but no keys.');
  }

  const restore = (action, done) => async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      const backup = readBackup(await file.text());
      if (!action(backup)) return;
      app.save();
      say(done);
    } catch (error) {
      say(error.message, true);
    }
  };
  const addBackup = restore((backup) => { app.lib = merge(app.lib, backup); return true; },
    'Backup added. Where both had a value, the most recent change was kept.');
  const goBack = restore((backup) => {
    if (!confirm('Replace your feeds, channels, saved and watched videos with this backup? Changes made since then are undone.')) return false;
    app.lib = replaceWith(app.lib, backup);
    return true;
  }, 'Your library is now as it was in this backup.');
  const fileButton = (text, action) => h('label', { class: 'button quiet' }, text,
    h('input', { type: 'file', accept: '.json,application/json', class: 'hidden-file', onchange: action }));

  const storageState = h('span', {});
  const showStorage = async () => {
    const safe = await navigator.storage?.persisted?.().catch(() => false);
    storageState.textContent = safe ? 'The browser has agreed to keep this data.' : 'The browser may clear this data if it runs short of space.';
  };

  return {
    title: 'Settings',
    ready: showStorage,
    element: h('div', {}, h('h1', {}, 'Settings'),
      h('section', {}, h('h2', {}, 'Keys'),
        keyForm({
          name: settings.apiKey, label: 'YouTube API key', type: 'password', help: 'Loads videos and channel names. Sent only to Google.',
          check: (value) => /^[\w-]{20,}$/.test(value), wrong: 'This does not look like an API key.',
        }),
        keyForm({
          name: settings.clientId, label: 'Google client ID', type: 'text', help: 'Only for "Check for new subscriptions". Never enter the client secret.',
          check: isClientId, wrong: 'This is not a client ID. It should end in .apps.googleusercontent.com.',
        })),
      h('section', {}, h('h2', {}, 'Backup'),
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: exportFile }, 'Export'), fileButton('Add a backup', addBackup), fileButton('Go back to a backup', goBack)),
        h('p', { class: 'status' }, '"Add" keeps the most recent change of each item. "Go back" undoes everything changed since the backup.'),
        backupMessage),
      h('section', {}, h('h2', {}, 'Storage on this device'),
        h('p', {}, storageState, ' ', h('button', { type: 'button', class: 'quiet', onclick: async () => { await navigator.storage?.persist?.(); showStorage(); } }, 'Ask to keep it')),
        h('p', {}, `Details of ${app.catalogue.videos.size} videos are stored, for at most 30 days. `,
          h('button', { type: 'button', class: 'quiet', onclick: async () => { await app.catalogue.clear(); app.render(); app.notify('Video details cleared. They load again when needed.'); } }, 'Clear them'))),
      h('section', {}, h('h2', {}, 'About'),
        h('p', {}, 'Videnda has no server. Your data stays in this browser. Videos and their details come from YouTube, under ',
          outside('https://www.youtube.com/t/terms', "YouTube's terms"), ' and ', outside('https://policies.google.com/privacy', "Google's privacy policy"), '. You can withdraw its access in your ',
          outside('https://myaccount.google.com/connections', 'Google account'), '.'))),
  };
}
