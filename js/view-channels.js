// The screen for importing channels, sorting them into feeds, and managing the feeds.
import { addFeed, feedsOf, followedChannels, isFollowed, listFeeds, moveFeed } from './library.js';
import { createClient, parseChannel, parseTakeout } from './youtube.js';
import { loadSignIn, signIn } from './signin.js';
import { h, link, plain } from './dom.js';

export function channelsView(app, startFilter) {
  const picked = new Set();
  let lastPicked = null;
  const message = h('p', { class: 'status', role: 'status' });
  const missing = h('div', {});
  const rows = h('ul', { class: 'channels' });
  const feedsBox = h('ul', { class: 'feed-list' });
  const pickedText = h('strong', {});
  const filterText = h('input', { type: 'search', placeholder: 'Find a channel', 'aria-label': 'Find a channel', oninput: () => drawChannels() });
  const filterFeed = h('select', { 'aria-label': 'Show', onchange: () => drawChannels() });
  const target = h('select', { 'aria-label': 'Feed' });
  const signInButton = h('button', { type: 'button', disabled: true, onclick: checkSubscriptions }, 'Check for new subscriptions');
  const say = (text, bad = false) => { message.textContent = text; message.classList.toggle('bad', bad); };

  // ---------- Import ----------

  async function checkSubscriptions() {
    signInButton.disabled = true;
    say('Waiting for the Google window…');
    try {
      const token = await signIn(app.settings.read(app.settings.clientId));
      say('Reading your subscriptions…');
      const found = await createClient({ token }).listSubscriptions();
      app.change([['settings', 'lastSignIn'], new Date().toISOString()]);
      const added = follow(found.map(({ id }) => id));
      await loadNames();
      say(`${found.length} subscriptions found, ${added} new.${added ? ' New channels are in Unsorted.' : ''}`);
      showMissing(found.length ? followedChannels(app.lib).filter((id) => !found.some((channel) => channel.id === id)) : []);
      if (added) filterFeed.value = 'unsorted';
      draw();
    } catch (error) {
      say(error.message, true);
    } finally {
      signInButton.disabled = false;
    }
  }

  async function importTakeout(event) {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    const found = parseTakeout(await file.text());
    if (!found.length) return say('No channels found in this file. Choose subscriptions.csv from the Takeout archive.', true);
    app.change(...found.filter(({ label }) => label).map(({ id, label }) => [['channels', id, 'label'], label]));
    const added = follow(found.map(({ id }) => id));
    say(`${found.length} channels found, ${added} new.`);
    draw();
    await loadNames();
  }

  async function addOne(event) {
    event.preventDefault();
    const input = event.target.elements.channel;
    const wanted = parseChannel(input.value);
    if (!wanted) return say('Enter a channel address or an @handle.', true);
    try {
      const { channels } = await app.client().resolveChannels([wanted]);
      if (!channels.length) return say('YouTube does not know this channel.', true);
      follow([channels[0].id]);
      await loadNames();
      say(`${channels[0].title} added.`);
      input.value = '';
      draw();
    } catch (error) {
      say(error.message, true);
    }
  }

  function follow(ids) {
    const added = [...new Set(ids)].filter((id) => !isFollowed(app.lib, id));
    if (added.length) app.change(...added.map((id) => [['channels', id, 'followed'], true]));
    return added.length;
  }

  async function loadNames() {
    try {
      await app.catalogue.ensureChannels(app.client(), followedChannels(app.lib));
      drawChannels();
    } catch (error) {
      say(error.message, true);
    }
  }

  /** Channels in Videnda that are no longer among the subscriptions. The owner decides. */
  function showMissing(ids) {
    missing.replaceChildren(...(ids.length ? [
      h('div', { class: 'reminder' },
        h('p', {}, `No longer in your subscriptions: ${ids.map((id) => app.channelName(id)).join(', ')}.`),
        h('button', { type: 'button', class: 'quiet', onclick: () => { unfollow(ids); missing.replaceChildren(); } }, 'Remove from Videnda'), ' ',
        h('button', { type: 'button', class: 'quiet', onclick: () => missing.replaceChildren() }, 'Keep'))] : []));
  }

  function unfollow(ids) {
    app.change(...ids.map((id) => [['channels', id, 'followed'], false]));
    ids.forEach((id) => picked.delete(id));
    draw();
  }

  // ---------- Feeds ----------

  function newFeed(event) {
    event.preventDefault();
    const input = event.target.elements.name;
    const name = input.value.trim();
    if (!name) return;
    const id = addFeed(app.lib, name);
    app.save();
    input.value = '';
    draw();
    target.value = id;
  }

  function drawFeeds() {
    const feeds = listFeeds(app.lib);
    feedsBox.replaceChildren(...feeds.map(({ id, name }, i) => {
      const input = h('input', { type: 'text', value: name, 'aria-label': `Name of ${name}`, maxlength: '60', onchange: () => {
        if (input.value.trim()) app.change([['feeds', id, 'name'], input.value.trim()]);
        draw();
      } });
      const move = (step) => { moveFeed(app.lib, id, step); app.save(); draw(); };
      return h('li', {}, input,
        h('button', { type: 'button', class: 'quiet', disabled: i === 0, 'aria-label': `Move ${name} up`, onclick: () => move(-1) }, '↑'),
        h('button', { type: 'button', class: 'quiet', disabled: i === feeds.length - 1, 'aria-label': `Move ${name} down`, onclick: () => move(1) }, '↓'),
        h('button', { type: 'button', class: 'quiet', onclick: () => {
          if (!confirm(`Delete the feed "${name}"? Its channels stay in Videnda.`)) return;
          app.change([['feeds', id, 'deleted'], true]);
          draw();
        } }, 'Delete'));
    }));
    const choice = [filterFeed.value || startFilter, target.value];
    filterFeed.replaceChildren(...[['', 'All channels'], ['unsorted', 'Unsorted'], ...feeds.map((feed) => [feed.id, feed.name])].map(([value, text]) => h('option', { value }, text)));
    target.replaceChildren(...feeds.map((feed) => h('option', { value: feed.id }, feed.name)));
    const restore = (select, value) => { if ([...select.options].some((option) => option.value === value)) select.value = value; };
    restore(filterFeed, choice[0]);
    restore(target, choice[1]);
  }

  // ---------- Sorting ----------

  function shownChannels() {
    const words = plain(filterText.value.trim());
    return followedChannels(app.lib)
      .map((id) => ({ id, name: app.channelName(id), feeds: feedsOf(app.lib, id) }))
      .filter(({ name, feeds }) => plain(name).includes(words)
        && (!filterFeed.value || (filterFeed.value === 'unsorted' ? !feeds.length : feeds.includes(filterFeed.value))))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }

  function drawChannels() {
    const names = new Map(listFeeds(app.lib).map((feed) => [feed.id, feed.name]));
    const channels = shownChannels();
    rows.replaceChildren(...channels.map(({ id, name, feeds }, i) => {
      const picture = app.catalogue.channels.get(id)?.thumbnail;
      const box = h('input', { type: 'checkbox', checked: picked.has(id), 'aria-label': `Select ${name}`, onclick: (event) => {
        // Shift and click selects everything in between.
        const from = channels.findIndex((channel) => channel.id === lastPicked);
        const range = event.shiftKey && from >= 0 ? channels.slice(Math.min(from, i), Math.max(from, i) + 1) : [channels[i]];
        range.forEach((channel) => (box.checked ? picked.add(channel.id) : picked.delete(channel.id)));
        lastPicked = id;
        if (range.length > 1) drawChannels();
        else drawPicked();
      } });
      return h('li', {}, h('label', { class: 'pick' }, box, picture ? h('img', { src: picture, alt: '', loading: 'lazy' }) : null, h('span', {}, name)),
        h('span', { class: 'tags' }, feeds.map((feed) => h('span', { class: 'tag' }, names.get(feed)))),
        link(`#/channel/${id}`, 'Videos'));
    }));
    if (!channels.length) rows.append(h('li', {}, followedChannels(app.lib).length ? 'No channels match.' : 'No channels yet.'));
    drawPicked();
  }

  function drawPicked() {
    pickedText.textContent = `${picked.size} selected`;
    bar.classList.toggle('active', picked.size > 0);
  }

  function assign(on) {
    if (!picked.size) return say('Select one or more channels first.', true);
    if (!target.value) return say('Create a feed first.', true);
    app.change(...[...picked].map((id) => [['channels', id, 'feeds', target.value], on]));
    const name = target.selectedOptions[0].textContent;
    app.notify(`${picked.size} ${on ? 'added to' : 'removed from'} ${name}`);
    picked.clear();
    drawChannels();
  }

  const bar = h('div', { class: 'bar' }, pickedText, target,
    h('button', { type: 'button', onclick: () => assign(true) }, 'Add to feed'),
    h('button', { type: 'button', class: 'quiet', onclick: () => assign(false) }, 'Remove from feed'),
    h('button', { type: 'button', class: 'quiet', onclick: () => { shownChannels().forEach(({ id }) => picked.add(id)); drawChannels(); } }, 'Select all shown'),
    h('button', { type: 'button', class: 'quiet', onclick: () => { picked.clear(); drawChannels(); } }, 'Clear'),
    h('button', { type: 'button', class: 'quiet', onclick: () => {
      if (picked.size && confirm(`Remove ${picked.size} channel${picked.size > 1 ? 's' : ''} from Videnda? Your YouTube subscriptions do not change.`)) unfollow([...picked]);
    } }, 'Remove from Videnda'));

  function draw() {
    drawFeeds();
    drawChannels();
  }

  const element = h('div', {},
    h('h1', {}, 'Channels'),
    h('section', {}, h('h2', {}, 'Import'),
      h('div', { class: 'row' }, signInButton,
        h('label', { class: 'button quiet' }, 'Import a Takeout file', h('input', { type: 'file', accept: '.csv,text/csv', class: 'hidden-file', onchange: importTakeout }))),
      h('form', { class: 'row', onsubmit: addOne },
        h('input', { type: 'text', name: 'channel', 'aria-label': 'Channel address or handle', placeholder: 'Channel address or @handle', autocomplete: 'off' }),
        h('button', { class: 'quiet' }, 'Add channel')),
      message, missing),
    h('section', {}, h('h2', {}, 'Feeds'), feedsBox,
      h('form', { class: 'row', onsubmit: newFeed },
        h('input', { type: 'text', name: 'name', 'aria-label': 'Name of the new feed', placeholder: 'New feed', maxlength: '60', autocomplete: 'off' }),
        h('button', {}, 'Create feed'))),
    h('section', {}, h('h2', {}, 'Sort channels'), h('div', { class: 'row' }, filterText, filterFeed), bar, rows));

  draw();
  return {
    title: 'Channels',
    element,
    async ready() {
      if (followedChannels(app.lib).length && app.settings.read(app.settings.apiKey)) loadNames();
      if (!app.settings.read(app.settings.clientId)) return say('To use "Check for new subscriptions", add your Google client ID in Settings.');
      try {
        await loadSignIn(); // must be ready before the tap, or the browser blocks the window
        signInButton.disabled = false;
      } catch (error) {
        say(error.message, true);
      }
    },
  };
}
