// Saves events in this browser only (IndexedDB).

let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('bedamu', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('events', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = undefined; reject(req.error); };
  });
  return opening;
}

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('bedamu');
export const onOtherTabChange = fn => { if (channel) channel.onmessage = fn; };

// Runs work(store, setResult) in one transaction; resolves once it is really saved.
async function run(mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('events', mode);
    let result;
    tx.oncomplete = () => {
      if (mode === 'readwrite') channel?.postMessage('changed');
      resolve(result);
    };
    tx.onabort = () => reject(tx.error || new Error('Could not save'));
    work(tx.objectStore('events'), v => { result = v; });
  });
}

export const allEvents = () => run('readonly', (s, set) => { s.getAll().onsuccess = e => set(e.target.result); });
export const getEvent = id => run('readonly', (s, set) => { s.get(id).onsuccess = e => set(e.target.result); });
export const putEvent = event => run('readwrite', s => { s.put(event); });
export const removeEvent = id => run('readwrite', s => { s.delete(id); });

// Reads the newest copy and writes it back in one step, so two tabs can't overwrite each other.
export const changeEvent = (id, edit) => run('readwrite', (s, set) => {
  s.get(id).onsuccess = e => {
    const event = e.target.result;
    if (!event) return;
    edit(event);
    event.updatedAt = Date.now();
    s.put(event);
    set(event);
  };
});

// Imports a backup. For an event that already exists, the newer copy wins.
export const importEvents = events => run('readwrite', (s, set) => {
  let saved = 0;
  set(0);
  for (const event of events) {
    s.get(event.id).onsuccess = e => {
      const mine = e.target.result;
      if (mine && mine.updatedAt >= event.updatedAt) return;
      s.put(event);
      set(++saved);
    };
  }
});
