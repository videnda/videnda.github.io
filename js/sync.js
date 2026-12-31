// Keeps this device and the private file on GitHub the same.
//
// Every round reads the file, combines it with this device's data, and writes the result back
// only if something is new. The file is never replaced by a copy that has not first been
// combined with it, and never touched if it could not be understood.
import { merge, readBackup, writeFile } from './library.js';

const TRIES = 5;
const SIZE_WARNING = 700 * 1024; // GitHub's simple reading stops at 1 MB

/**
 * One round. `getLocal` returns this device's library and `keep` stores the combined one.
 * Returns { wrote, size }.
 */
export async function syncOnce(remote, getLocal, keep, wait = pause) {
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    if (attempt) await wait(300 * 2 ** attempt * (0.5 + Math.random())); // so that two devices do not collide again
    const { text, version, size } = await remote.read();
    let combined = getLocal();
    if (text !== null) {
      let theirs;
      try {
        theirs = readBackup(text);
      } catch (error) {
        throw new Error(`The sync file could not be used, so nothing was changed. ${error.message}`);
      }
      combined = merge(combined, theirs);
      keep(combined);
      if (writeFile(combined) === writeFile(theirs)) return { wrote: false, size };
    }
    const file = writeFile(combined);
    if (await remote.write(file, version)) return { wrote: true, size: file.length };
  }
  throw new Error('Another device keeps changing the sync file. Sync continues later by itself.');
}

/**
 * Decides when to sync: when the app opens or comes back into view, a little after a change,
 * and when it is hidden. `connect` returns the remote, or null if sync is not set up.
 */
export function createSync({ connect, getLocal, keep, onState, delay = 15000, retry = 300000, recent = 60000, now = Date.now }) {
  const state = { on: false, busy: false, waiting: false, last: null, problem: '', warning: '' };
  let timer;
  let running = null;
  let checked = false; // that the repository is private, once each time the app is opened

  const show = (changes) => { Object.assign(state, changes); onState({ ...state }); };

  /** Something changed on this device. Changes close together are sent as one. */
  function changed() {
    if (!connect()) return;
    show({ on: true, waiting: true });
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  }

  /** Never runs twice at the same time. A change made during a round starts another one. */
  function run() {
    clearTimeout(timer);
    running ??= round().finally(() => {
      running = null;
      if (state.waiting) timer = setTimeout(run, state.problem ? retry : delay);
    });
    return running;
  }

  async function round() {
    const remote = connect();
    if (!remote) return show({ on: false, waiting: false, problem: '', warning: '' });
    show({ on: true, busy: true, waiting: false });
    try {
      // Two open tabs take turns.
      const work = async () => {
        if (!checked) await remote.check();
        checked = true;
        return syncOnce(remote, getLocal, keep);
      };
      const { size } = globalThis.navigator?.locks ? await navigator.locks.request('videnda-sync', work) : await work();
      show({
        busy: false, last: now(), problem: '',
        warning: size > SIZE_WARNING ? 'The sync file is getting large. Ask for older watched marks to be tidied up before it reaches 1 MB.' : '',
      });
    } catch (error) {
      show({ busy: false, waiting: true, problem: error.message });
    }
  }

  /** The app came into view: sync unless that was done a moment ago. */
  const seen = () => { if (connect() && (state.waiting || !(state.last > now() - recent))) run(); };
  /** The app is being left: send what is waiting. If the browser cuts this short, it is sent next time. */
  const hidden = () => { if (state.waiting && connect()) run(); };

  return { run, changed, seen, hidden, state: () => ({ ...state }) };
}

const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });
