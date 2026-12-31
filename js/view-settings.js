// Keys, backup and information.
import { merge, readBackup, replaceWith, writeBackup } from './library.js';
import { createRemote, isToken, parseRepository } from './github.js';
import { isClientId } from './signin.js';
import { formatAge, h, outside } from './dom.js';

export function settingsView(app) {
  const { settings } = app;
  const backupMessage = h('p', { class: 'status', role: 'status' });
  const say = (text, bad = false) => { backupMessage.textContent = text; backupMessage.classList.toggle('bad', bad); };

  function keyForm({ read, write, label, help, type, check, wrong }) {
    const state = h('p', { class: 'status', role: 'status' });
    const input = h('input', { type, 'aria-label': label, autocomplete: 'off', spellcheck: 'false' });
    const remove = h('button', { type: 'button', class: 'quiet', onclick: () => { write(''); show(); } }, 'Remove');
    const show = () => {
      const saved = Boolean(read());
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
      write(value);
      input.value = '';
      show();
    } }, h('h3', {}, label), h('p', {}, help), h('div', { class: 'row' }, input, h('button', {}, 'Save'), remove), state);
  }

  // ---------- Sync ----------

  const syncState = h('p', { class: 'status', role: 'status' });
  const syncBox = h('div', {});
  function showSync(state = app.sync.state()) {
    syncState.classList.toggle('bad', Boolean(state.problem || state.warning));
    syncState.textContent = state.problem || state.warning
      || (state.busy ? 'Syncing…' : state.waiting ? 'Changes will be sent in a few seconds.' : state.last ? `Synced ${formatAge(state.last)}.` : '');
  }

  function drawSync() {
    const repository = settings.read(settings.syncRepository);
    if (repository && settings.read(settings.syncToken)) {
      syncBox.replaceChildren(
        h('p', {}, 'On, with the private repository ', outside(`https://github.com/${repository}`, repository), '.'),
        h('div', { class: 'row' },
          h('button', { type: 'button', onclick: () => app.sync.run() }, 'Sync now'),
          h('button', { type: 'button', class: 'quiet', onclick: () => {
            if (!confirm('Turn off sync on this device? Your data stays here and on GitHub.')) return;
            settings.write(settings.syncToken, '');
            app.sync.run();
            drawSync();
          } }, 'Turn off on this device')));
      return showSync();
    }
    syncBox.replaceChildren(h('form', { onsubmit: turnOn },
      h('p', {}, 'Shares feeds, saved and watched videos between your devices, through a file in your own private GitHub repository. Enter the same two things on each device.'),
      h('div', { class: 'row' }, h('input', { type: 'text', name: 'repository', 'aria-label': 'Private repository', placeholder: 'Private repository: owner/name', value: repository, autocomplete: 'off', spellcheck: 'false' })),
      h('div', { class: 'row' },
        h('input', { type: 'password', name: 'token', 'aria-label': 'GitHub token', placeholder: 'Token, starting with github_pat_', autocomplete: 'off' }),
        h('button', {}, 'Turn on sync'))));
    syncState.textContent = '';
  }

  async function turnOn(event) {
    event.preventDefault();
    const { repository: repositoryInput, token: tokenInput } = event.target.elements;
    const repository = parseRepository(repositoryInput.value);
    const token = tokenInput.value.trim();
    const refuse = (text) => { syncState.textContent = text; syncState.classList.add('bad'); };
    if (!repository) return refuse('Enter the repository as owner/name.');
    if (!isToken(token)) return refuse('This is not a fine-grained token. It should start with github_pat_.');
    syncState.classList.remove('bad');
    syncState.textContent = 'Checking…';
    try {
      await createRemote({ repository, token }).check();
    } catch (error) {
      return refuse(error.message);
    }
    settings.write(settings.syncRepository, repository);
    settings.write(settings.syncToken, token);
    drawSync();
    app.sync.run();
  }

  drawSync();
  app.onSyncState = showSync;

  // ---------- Backup ----------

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
          read: () => settings.read(settings.apiKey), write: (value) => settings.write(settings.apiKey, value), label: 'YouTube API key', type: 'password', help: 'Loads videos and channel names. Sent only to Google.',
          check: (value) => /^[\w-]{20,}$/.test(value), wrong: 'This does not look like an API key.',
        }),
        keyForm({
          read: app.clientId, write: (value) => app.change([['settings', 'googleClientId'], value]), label: 'Google client ID', type: 'text', help: 'Only for "Check for new subscriptions". Never enter the client secret.',
          check: isClientId, wrong: 'This is not a client ID. It should end in .apps.googleusercontent.com.',
        })),
      h('section', {}, h('h2', {}, 'Sync'), syncBox, syncState),
      h('section', {}, h('h2', {}, 'Backup'),
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: exportFile }, 'Export'), fileButton('Add a backup', addBackup), fileButton('Go back to a backup', goBack)),
        h('p', { class: 'status' }, '"Add" keeps the most recent change of each item. "Go back" undoes everything changed since the backup.'),
        backupMessage),
      h('section', {}, h('h2', {}, 'Storage on this device'),
        h('p', {}, storageState, ' ', h('button', { type: 'button', class: 'quiet', onclick: async () => { await navigator.storage?.persist?.(); showStorage(); } }, 'Ask to keep it')),
        h('p', {}, `Details of ${app.catalogue.videos.size} videos are stored, for at most 30 days. `,
          h('button', { type: 'button', class: 'quiet', onclick: async () => { await app.catalogue.clear(); app.render(); app.notify('Video details cleared. They load again when needed.'); } }, 'Clear them'))),
      h('section', {}, h('h2', {}, 'About'),
        h('p', {}, 'Videnda has no server. Your data stays in this browser and, if you turn on sync, in your own private GitHub repository. Videos and their details come from YouTube, under ',
          outside('https://www.youtube.com/t/terms', "YouTube's terms"), ' and ', outside('https://policies.google.com/privacy', "Google's privacy policy"), '. You can withdraw its access in your ',
          outside('https://myaccount.google.com/connections', 'Google account'), '.'))),
  };
}
