// Local-first store. Every change lands on the phone first, then queues for Supabase,
// so a dead spot in the gym never loses a set.
import { EXERCISES, ROUTINES } from './plan.js';

export const TABLES = ['exercises', 'routines', 'workouts', 'workout_sets', 'body_entries', 'settings'];
const PAGE = 1000;

const empty = () => Object.fromEntries(TABLES.map((t) => [t, []]));
export const uid = () => crypto.randomUUID();

// Sessions can be written by someone else, so only well-formed ones reach the screen.
const UUID = /^[0-9a-f-]{36}$/i;
const whole = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export function cleanRoutine(r) {
  const items = (Array.isArray(r.items) ? r.items : [])
    .filter((i) => i && UUID.test(i.exercise_id) && Array.isArray(i.reps) && i.reps.length)
    .slice(0, 40)
    .map((i) => ({ exercise_id: i.exercise_id, reps: i.reps.slice(0, 12).map((n) => whole(n, 1, 200, 10)), rest: whole(i.rest, 10, 900, 90) }));
  return { ...r, items };
}

export function createStore({ client = null, userId, onStatus = () => {} }) {
  const key = `gym:${userId}`;
  const persist = !!client;
  let data = empty();
  let queue = [];
  let flushing = null;
  let failed = null;
  let journal = null; // changes made while a pull is in progress

  const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  if (persist) {
    data = { ...empty(), ...read(`${key}:data`, {}) };
    queue = read(`${key}:queue`, []);
  }
  const save = () => {
    if (!persist) return;
    try {
      localStorage.setItem(`${key}:queue`, JSON.stringify(queue));
      localStorage.setItem(`${key}:data`, JSON.stringify(data));
    } catch { failed = 'Phone storage is full'; }
  };
  const status = () => onStatus({ pending: queue.length, failed, online: navigator.onLine });

  function applyLocal(target, op) {
    const rows = target[op.table];
    const i = rows.findIndex((r) => r.id === op.id);
    if (op.type === 'put') { if (i >= 0) rows[i] = op.row; else rows.push(op.row); }
    else {
      if (i >= 0) rows.splice(i, 1);
      if (op.table === 'workouts') target.workout_sets = target.workout_sets.filter((s) => s.workout_id !== op.id);
    }
  }

  function enqueue(op) {
    applyLocal(data, op);
    if (journal) journal.push(op);
    if (persist) {
      // Collapse repeat edits of one row that are still waiting (but never the one in flight).
      const last = queue.length > 1 ? queue[queue.length - 1] : null;
      if (last && last.type === 'put' && op.type === 'put' && last.table === op.table && last.id === op.id) queue[queue.length - 1] = op;
      else queue.push(op);
      save();
      status();
      flush();
    }
  }

  // The same exercise was added on another device under a different id. Use that one everywhere here.
  async function mergeExercise(op) {
    const { data: rows } = await client.from('exercises').select('id').eq('user_id', userId).eq('name', op.row.name);
    const id = rows?.[0]?.id;
    if (!id || id === op.id) return false;
    queue.shift();
    const swap = (v) => JSON.parse(JSON.stringify(v).replaceAll(op.id, id));
    data.exercises = data.exercises.filter((e) => e.id !== op.id || !data.exercises.some((x) => x.id === id));
    data = swap(data);
    queue = swap(queue);
    if (journal) journal = swap(journal);
    save();
    return true;
  }

  function flush() {
    if (!client || flushing) return flushing || Promise.resolve();
    flushing = (async () => {
      failed = null;
      while (queue.length) {
        const op = queue[0];
        let error;
        try {
          const q = client.from(op.table);
          ({ error } = op.type === 'put' ? await q.upsert({ ...op.row, user_id: userId }) : await q.delete().eq('id', op.id));
        } catch (e) { error = e; }
        if (error?.code === '23505' && op.table === 'exercises' && await mergeExercise(op)) continue;
        if (error) { failed = navigator.onLine ? (error.message || 'Could not reach the server') : 'Offline'; break; }
        queue.shift();
        save();
        status();
      }
    })().finally(() => { flushing = null; status(); });
    return flushing;
  }

  async function pull() {
    if (!client) return;
    await flush();
    const fresh = empty();
    journal = [...queue];
    try { await fetchAll(fresh); for (const op of journal) applyLocal(fresh, op); } finally { journal = null; }
    data = fresh;
    save();
  }

  async function fetchAll(fresh) {
    for (const t of TABLES) {
      for (let from = 0; ; from += PAGE) {
        const { data: rows, error } = await client.from(t).select('*').eq('user_id', userId).order('id').range(from, from + PAGE - 1);
        if (error) throw error;
        fresh[t].push(...rows.map(({ user_id, ...r }) => (t === 'routines' ? cleanRoutine(r) : r)));
        if (rows.length < PAGE) break;
      }
    }
  }

  function seed() {
    const ids = {};
    for (const [name, muscle, equipment, increment, bar_weight, cue] of EXERCISES) {
      ids[name] = uid();
      put('exercises', { id: ids[name], name, muscle, equipment, increment, bar_weight, cue, archived: false });
    }
    ROUTINES.forEach(([name, color, items], position) => put('routines', {
      id: uid(), name, color, position,
      items: items.map(([ex, reps, rest]) => ({ exercise_id: ids[ex], reps, rest })),
    }));
  }

  const put = (table, row) => { enqueue({ type: 'put', table, id: row.id, row: structuredClone(row) }); return row; };
  const del = (table, id) => enqueue({ type: 'del', table, id });
  const clearLocal = () => { localStorage.removeItem(`${key}:data`); localStorage.removeItem(`${key}:queue`); };

  if (persist) window.addEventListener('online', () => flush());

  return { get data() { return data; }, get pending() { return queue.length; }, put, del, pull, flush, seed, clearLocal, status };
}
