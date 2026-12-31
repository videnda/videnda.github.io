// Keeps things in this browser.
// - The library and the keys: localStorage (small, and must be safe at once).
// - YouTube data: IndexedDB (larger, and can always be fetched again).
import { clean, merge, emptyLibrary } from './library.js';

const LIBRARY = 'videnda.library';

export const settings = {
  apiKey: 'videnda.youtubeKey',
  clientId: 'videnda.googleClientId', // before sync existed; now kept in the library
  syncRepository: 'videnda.syncRepository',
  syncToken: 'videnda.syncToken',
  read: (name) => localStorage.getItem(name) ?? '',
  write: (name, value) => (value ? localStorage.setItem(name, value) : localStorage.removeItem(name)),
};

export function loadLibrary() {
  const text = localStorage.getItem(LIBRARY);
  if (!text) return emptyLibrary();
  try {
    return clean(JSON.parse(text));
  } catch {
    // Keep the unreadable copy instead of overwriting it.
    localStorage.setItem(`${LIBRARY}.unreadable`, text);
    return emptyLibrary();
  }
}

/** Combines with what is stored first, so that a second open tab loses nothing. */
export function saveLibrary(lib) {
  const combined = merge(loadLibrary(), lib);
  localStorage.setItem(LIBRARY, JSON.stringify(combined));
  return combined;
}

export function onLibraryChangedElsewhere(action) {
  window.addEventListener('storage', (event) => {
    if (event.key === LIBRARY) action();
  });
}

// ---------- YouTube data ----------

const STORES = ['channels', 'lists', 'videos'];

/** If the browser refuses storage, the app still works but fetches everything again next time. */
export async function openCache() {
  let db;
  try {
    db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('videnda', 1);
      request.onupgradeneeded = () => STORES.forEach((name) => request.result.createObjectStore(name, { keyPath: 'id' }));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('blocked'));
    });
  } catch {
    return { load: async () => ({ channels: [], lists: [], videos: [] }), write: async () => {}, clear: async () => {} };
  }

  const run = (mode, work) => new Promise((resolve, reject) => {
    const transaction = db.transaction(STORES, mode);
    const result = work((name) => transaction.objectStore(name));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });

  return {
    async load() {
      const requests = await run('readonly', (store) => STORES.map((name) => [name, store(name).getAll()]));
      return Object.fromEntries(requests.map(([name, request]) => [name, request.result]));
    },
    /** put: { videos: [...] }, remove: { videos: [ids] } */
    write: (put, remove = {}) => run('readwrite', (store) => {
      for (const [name, items] of Object.entries(put)) items.forEach((item) => store(name).put(item));
      for (const [name, ids] of Object.entries(remove)) ids.forEach((id) => store(name).delete(id));
    }),
    clear: () => run('readwrite', (store) => STORES.forEach((name) => store(name).clear())),
  };
}
