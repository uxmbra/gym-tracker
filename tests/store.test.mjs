import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
globalThis.window = { addEventListener() {} };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const { createStore, cleanRoutine, TABLES } = await import('../store.js');

function server() {
  const t = Object.fromEntries(TABLES.map((n) => [n, new Map()]));
  const s = { t, down: false, onRead: null };
  s.client = { from: (n) => ({
    upsert: async (r) => { await 0; if (s.down) return { error: { message: 'down' } }; t[n].set(r.id, r); return {}; },
    delete: () => ({ eq: async (_, id) => { if (s.down) return { error: { message: 'down' } }; t[n].delete(id); return {}; } }),
    select: () => ({ eq: (_, uid) => ({ order: () => ({ range: async (a, b) => { const data = [...t[n].values()].filter((r) => r.user_id === uid).sort((x, y) => (x.id < y.id ? -1 : 1)).slice(a, b + 1); await s.onRead?.(n); return { data }; } }) }) }),
  }) };
  return s;
}
const set = (id) => ({ id, workout_id: 'w', reps: 1 });

test('sets logged offline survive a restart and then sync', async () => {
  mem.clear();
  const s = server(); s.down = true;
  const a = createStore({ client: s.client, userId: 'u' });
  a.put('workouts', { id: 'w' }); a.put('workout_sets', set('1')); await a.flush();
  assert.equal(s.t.workout_sets.size, 0);
  const b = createStore({ client: s.client, userId: 'u' });
  assert.equal(b.data.workout_sets.length, 1);
  s.down = false; await b.pull();
  assert.equal(s.t.workout_sets.size, 1); assert.equal(b.pending, 0); assert.equal(b.data.workout_sets.length, 1);
});
test('a set ticked while loading is not lost', async () => {
  mem.clear();
  const s = server(), a = createStore({ client: s.client, userId: 'u' });
  s.onRead = async (n) => { if (n === 'workout_sets') { s.onRead = null; a.put('workout_sets', set('9')); await a.flush(); } };
  await a.pull();
  assert.deepEqual(a.data.workout_sets.map((x) => x.id), ['9']);
});
test('more than 1000 sets load', async () => {
  mem.clear();
  const s = server(); for (let i = 0; i < 2300; i++) s.t.workout_sets.set(`k${i}`, { ...set(`k${i}`), user_id: 'u' });
  const a = createStore({ client: s.client, userId: 'u' }); await a.pull();
  assert.equal(a.data.workout_sets.length, 2300);
});
test("another person's rows never mix in", async () => {
  mem.clear();
  const s = server(); s.t.workout_sets.set('a', { ...set('a'), user_id: 'u' }); s.t.workout_sets.set('b', { ...set('b'), user_id: 'v' });
  const a = createStore({ client: s.client, userId: 'u' }); await a.pull();
  assert.deepEqual(a.data.workout_sets.map((x) => x.id), ['a']);
});
test('a malformed session cannot break the app', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(cleanRoutine({ items: [null, { exercise_id: '"><b>' , reps: [1] }, { exercise_id: id, reps: ['<i>', 8], rest: '"><img>' }] }).items, [{ exercise_id: id, reps: [10, 8], rest: 90 }]);
  assert.deepEqual(cleanRoutine({ items: 'x' }).items, []);
});
test('an exercise added on two devices merges instead of blocking sync', async () => {
  mem.clear();
  const s = server(), base = s.client.from;
  s.t.exercises.set('there', { id: 'there', user_id: 'u', name: 'Machine row' });
  s.client.from = (n) => {
    const q = base(n);
    if (n !== 'exercises') return q;
    return { ...q,
      upsert: async (r) => ([...s.t.exercises.values()].some((x) => x.name === r.name && x.id !== r.id) ? { error: { code: '23505', message: 'duplicate' } } : q.upsert(r)),
      select: (c) => (c === 'id' ? { eq: () => ({ eq: async (_, name) => ({ data: [...s.t.exercises.values()].filter((x) => x.name === name) }) }) } : q.select()) };
  };
  const a = createStore({ client: s.client, userId: 'u' });
  a.put('exercises', { id: 'here-id', name: 'Machine row' }); a.put('workout_sets', { id: '1', workout_id: 'w', exercise_id: 'here-id', reps: 1 });
  await a.pull();
  assert.equal(a.pending, 0); assert.equal(s.t.workout_sets.get('1').exercise_id, 'there'); assert.deepEqual(a.data.exercises.map((e) => e.id), ['there']);
});
