// The user's own machine photos. Kept in IndexedDB so they work with no signal, synced to a private table.
const KEEP = 720;

export async function shrink(file) {
  // Redrawing also strips location and other hidden details from the photo.
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const f = Math.min(1, KEEP / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/jpeg', 0.75);
}

const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export function createPhotos({ client = null, userId }) {
  const all = new Map(); // exercise id -> { id, data, updated_at, state: 'ok' | 'put' | 'del' }
  let dbp = null, running = null;
  const open = () => (dbp ||= (() => { const r = indexedDB.open(`gym-photos-${userId}`, 1); r.onupgradeneeded = () => r.result.createObjectStore('p', { keyPath: 'id' }); return req(r); })());
  const write = async (rec) => { if (client) try { (await open()).transaction('p', 'readwrite').objectStore('p').put(rec); } catch { /* memory only */ } };
  const erase = async (id) => { all.delete(id); if (client) try { (await open()).transaction('p', 'readwrite').objectStore('p').delete(id); } catch { /* memory only */ } };

  async function load() {
    if (!client) return;
    try { for (const r of await req((await open()).transaction('p').objectStore('p').getAll())) if (!all.has(r.id)) all.set(r.id, r); } catch { /* memory only */ }
  }
  const change = (id, data, state) => {
    const rec = { id, data, updated_at: new Date().toISOString(), state: client ? state : 'ok' };
    if (!client && state === 'del') { all.delete(id); return Promise.resolve(); }
    all.set(id, rec);
    return write(rec).then(() => sync()).catch(() => {});
  };

  // Resolves true if any picture changed.
  function sync() {
    if (!client) return Promise.resolve(false);
    return (running = (running || Promise.resolve()).catch(() => {}).then(run));
  }
  async function run() {
    const table = () => client.from('exercise_photos');
    for (const rec of [...all.values()].filter((r) => r.state !== 'ok')) {
      const { error } = rec.state === 'put'
        ? await table().upsert({ id: rec.id, user_id: userId, data: rec.data, updated_at: rec.updated_at })
        : await table().delete().eq('id', rec.id);
      if (error) throw error;
      if (all.get(rec.id) !== rec) continue; // changed again while uploading
      if (rec.state === 'del') await erase(rec.id);
      else { rec.state = 'ok'; await write(rec); }
    }
    const { data: list, error } = await table().select('id, updated_at').eq('user_id', userId);
    if (error) throw error;
    let changed = false;
    const remote = new Map(list.map((r) => [r.id, Date.parse(r.updated_at)]));
    for (const r of [...all.values()]) if (r.state === 'ok' && !remote.has(r.id)) { await erase(r.id); changed = true; }
    for (const [id, at] of remote) {
      const mine = all.get(id);
      if (mine && (mine.state !== 'ok' || Date.parse(mine.updated_at) === at)) continue;
      const { data: rows, error: e } = await table().select('id, data, updated_at').eq('id', id);
      if (e) throw e;
      if (!rows[0] || all.get(id) !== mine) continue;
      const rec = { ...rows[0], state: 'ok' };
      all.set(id, rec); await write(rec); changed = true;
    }
    return changed;
  }

  return {
    load, sync,
    get: (id) => { const r = all.get(id); return r && r.state !== 'del' ? r.data : null; },
    set: (id, data) => change(id, data, 'put'),
    remove: (id) => change(id, '', 'del'),
    get pending() { return [...all.values()].filter((r) => r.state !== 'ok').length; },
    clear: async () => { all.clear(); try { (await dbp)?.close(); indexedDB.deleteDatabase(`gym-photos-${userId}`); } catch { /* nothing stored */ } },
  };
}
