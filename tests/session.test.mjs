import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../session.js';

const ex = [['bench', 'Chest'], ['fly', 'Chest'], ['raise', 'Shoulders'], ['push', 'Triceps'], ['over', 'Triceps']].map(([id, muscle]) => ({ id, muscle }));
const items = [['bench', 3], ['fly', 2], ['raise', 3], ['push', 3], ['over', 2]].map(([exercise_id, n]) => ({ exercise_id, reps: Array(n).fill(10), rest: 90 }));
const routine = { id: 'r', name: 'Chest', items };
const set = (w, e, i = 0, weight = 50, reps = 10) => ({ id: `${w}${e}${i}`, workout_id: w, exercise_id: e, position: i, weight, reps, kind: 'work', done_at: '2026-12-28T10:30:00Z' });
const W = (o = {}) => ({ id: 'w', routine_id: 'r', started_at: '2026-12-28T10:00:00Z', finished_at: '2026-12-28T11:00:00Z', items, ...o });
const names = (x) => x.map((i) => i.exercise_id);

test('short session keeps every muscle', () => {
  for (const m of [20, 30, 45]) { const { items: got } = S.shorten(items, ex, m, 4); assert.deepEqual([...new Set(names(got).map((id) => ex.find((e) => e.id === id).muscle))], ['Chest', 'Shoulders', 'Triceps'], m); assert.ok(got.reduce((t, i) => t + i.reps.length, 0) <= Math.max(3, Math.floor(m / 4))); }
});
test('short session reports what was cut', () => assert.deepEqual(S.shorten(items, ex, 20, 4).cut, ['fly', 'over']));
test('missed exercises follow the first lift', () => {
  const p = S.planFor(routine, [W()], [set('w', 'bench'), set('w', 'fly')]);
  assert.deepEqual(names(p.items), ['bench', 'raise', 'push', 'over', 'fly']); assert.deepEqual([...p.missed], ['raise', 'push', 'over']);
});
test('carry over can be declined, and cut exercises count as missed', () => {
  assert.equal(S.planFor(routine, [W({ skipped: [] })], [set('w', 'bench')]).missed.size, 0);
  assert.deepEqual(S.missedIn({ id: 'w', items: items.slice(0, 1), skipped: ['push'] }, [set('w', 'bench')]), ['push']);
});
test('neglected muscles name their session', () => assert.deepEqual(S.neglected([routine], ex, [W(), W(), W(), W()], new Map([['Chest', 5]])), [{ muscle: 'Shoulders', session: 'Chest' }, { muscle: 'Triceps', session: 'Chest' }]));

const bb = { equipment: 'barbell', increment: 2.5, bar_weight: 20 };
const ses = (...ws) => ({ sets: ws.map((weight, i) => set('p', 'bench', i, weight)) });
const odd = (weight, position, sessions, o = {}) => S.oddSet({ weight, bar: 20, reps: 10, position, target: 10, ...o }, bb, sessions);
test('real progress is not questioned', () => { assert.equal(odd(45, 0, [ses(40, 50, 60)]), null); assert.equal(odd(65, 2, [ses(40, 50, 60)]), null); assert.equal(odd(70, 0, []), null); });
test('slips are questioned', () => { assert.match(odd(66, 0, [ses(40, 50, 60)]).text, /split evenly/); assert.match(odd(65, 0, [ses(40, 50, 60)]).text, /25 kg more/); assert.match(odd(22.5, 2, [ses(40, 50, 60)]).text, /less/); assert.equal(odd(40, 0, [ses(40)], { reps: 100 }).what, 'reps'); });
test('a lone spike is not built on, a confirmed or sustained one is', () => {
  const t = S.trusted([ses(40, 50, 60), ses(66, 50, 60)], bb); assert.equal(t.sessions[1].sets[0].weight, 40); assert.equal(t.odd.set.weight, 66);
  assert.equal(S.trusted([ses(40, 50, 60), ses(60, 65, 70)], bb).odd, null);
  const c = ses(66, 50, 60); c.sets[0].checked = true; assert.equal(S.trusted([ses(40, 50, 60), c], bb).odd, null);
});
const cable = { equipment: 'cable', increment: 2.5, bar_weight: 0 };
test('machine weights', () => {
  assert.deepEqual(S.parseStack('5-20 by 5, 22.5'), [5, 10, 15, 20, 22.5]); assert.deepEqual(S.parseStack('11.3, 13.6'), [11.3, 13.6]); assert.deepEqual(S.parseStack('abc'), []);
  assert.equal(S.weightUp({ ...cable, stack: [11.3, 13.6, 15.9] }, 11.3), 13.6); assert.equal(S.weightUp(cable, 39, [39, 45]), 45); assert.equal(S.weightUp(cable, 15, [15, 20]), 17.5);
  assert.equal(S.weightUp({ equipment: 'dumbbell', increment: 1 }, 12.5), 15);
  const full = S.fitToMachine({ ...cable, stack: [40, 50] }, { move: 'up', weights: [52.5] }, [ses(50)]); assert.equal(full.move, 'hold'); assert.deepEqual(full.weights, [50]);
  assert.deepEqual(S.fitToMachine({ equipment: 'assisted', increment: 5, bar_weight: 0, stack: [20, 27, 34] }, { move: 'up', weights: [29] }, [ses(34)]).weights, [27]);
});
test('missed work never jumps ahead of the barbell lifts', () => {
  const r = { id: 'r', items: ['bench', 'incline', 'fly', 'push'].map((exercise_id) => ({ exercise_id, reps: [10], rest: 90 })) };
  const p = S.planFor(r, [W({ items: r.items })], [set('w', 'bench'), set('w', 'incline'), set('w', 'fly')], [{ id: 'bench', equipment: 'barbell' }, { id: 'incline', equipment: 'barbell' }]);
  assert.deepEqual(names(p.items), ['bench', 'incline', 'push', 'fly']);
  assert.deepEqual(names(S.planFor({ id: 'r', items: [] }, [], []).items), []);
});
