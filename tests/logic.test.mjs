import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const bench = { id: 'b', increment: 2.5, known_best: null };
const mk = (id, date, trio, reps = [12, 10, 8]) => ({
  w: { id, routine_id: 'r', started_at: date, finished_at: date, items: [{ exercise_id: 'b', reps }] },
  s: trio.map(([weight, r], i) => ({ id: `${id}${i}`, workout_id: id, exercise_id: 'b', position: i, weight, reps: r, kind: 'work', done_at: date })),
});
const sess = (...xs) => L.exerciseSessions('b', xs.map((x) => x.w), xs.flatMap((x) => x.s));

test('all reps hit goes up', () => assert.deepEqual(L.suggest(bench, [12, 10, 8], sess(mk('a', '2026-12-01T10:00Z', [[50, 12], [52.5, 10], [55, 8]]))).weights, [52.5, 55, 57.5]));
test('one rep missed holds', () => assert.equal(L.suggest(bench, [12, 10, 8], sess(mk('a', '2026-12-01T10:00Z', [[50, 12], [52.5, 10], [55, 7]]))).move, 'hold'));
test('fewer sets than planned holds', () => assert.equal(L.suggest(bench, [12, 10, 8], sess(mk('a', '2026-12-01T10:00Z', [[50, 12]]))).move, 'hold'));
test('well short twice drops', () => { const t = [[60, 6], [60, 5], [60, 4]]; assert.equal(L.suggest(bench, [12, 10, 8], sess(mk('a', '2026-12-01T10:00Z', t), mk('c', '2026-12-04T10:00Z', t))).move, 'down'); });
test('first session is a baseline, not a record', () => { const a = mk('a', '2026-12-01T10:00Z', [[50, 12], [55, 10]]); assert.equal(L.findRecords(a.s[1], a.s, bench).length, 0); });
test('records respect a known best', () => {
  const a = mk('a', '2026-12-01T10:00Z', [[50, 12]]), b = mk('c', '2026-12-04T10:00Z', [[60, 12]]);
  assert.ok(L.findRecords(b.s[0], [...a.s, ...b.s], bench).some((r) => r.kind === 'weight'));
  assert.ok(!L.findRecords(b.s[0], [...a.s, ...b.s], { ...bench, known_best: 80 }).some((r) => r.kind === 'weight'));
});
test('rotation picks the longest ago, unlogged first', () => {
  const rs = [{ id: 'x', position: 0 }, { id: 'y', position: 1 }, { id: 'z', position: 2 }];
  const w = (id, d) => ({ routine_id: id, started_at: d, finished_at: d });
  assert.equal(L.nextRoutine(rs, []).id, 'x');
  assert.equal(L.nextRoutine(rs, [w('x', '2026-12-01'), w('y', '2026-12-02'), w('z', '2026-12-03'), w('y', '2026-12-04')]).id, 'x');
});
test('a session after midnight counts for the night before', () => assert.equal(L.gymDay(new Date(2026, 11, 24, 0, 30)), '2026-12-23'));
test('streak', () => { const w = [21, 22, 23].map((d) => { const t = new Date(2026, 11, d, 22).toISOString(); return { started_at: t, finished_at: t }; }); assert.equal(L.streak(w, new Date(2026, 11, 24, 18)), 3); });
test('plates', () => { assert.deepEqual(L.platesPerSide(82.5, 20).plates, [25, 5, 1.25]); assert.equal(L.platesPerSide(15, 20).below, true); assert.equal(L.platesPerSide(61, 20).leftover, 1); });
const pu = { id: 'b', increment: 2.5, equipment: 'bodyweight' }, as = { id: 'b', increment: 5, equipment: 'assisted' };
test('bodyweight asks for reps before weight', () => { const s = L.suggest(pu, [8, 8, 8], sess(mk('a', '2026-12-01T10:00Z', [[0, 8], [0, 8], [0, 8]], [8, 8, 8]))); assert.deepEqual(s.weights, [0, 0, 0]); assert.equal(s.move, 'up'); });
test('bodyweight rep record', () => { const a = mk('a', '2026-12-01T10:00Z', [[0, 8]]), b = mk('c', '2026-12-04T10:00Z', [[0, 9]]); assert.deepEqual(L.findRecords(b.s[0], [...a.s, ...b.s], pu).map((r) => r.label), ['Most reps']); });
test('assisted progress means less help', () => {
  assert.deepEqual(L.suggest(as, [8, 8], sess(mk('a', '2026-12-01T10:00Z', [[40, 8], [40, 8]], [8, 8]))).weights, [35, 35]);
  const a = mk('a', '2026-12-01T10:00Z', [[40, 8]]), more = mk('c', '2026-12-04T10:00Z', [[50, 8]]), less = mk('d', '2026-12-04T10:00Z', [[35, 8]]);
  assert.equal(L.findRecords(more.s[0], [...a.s, ...more.s], as).length, 0);
  assert.equal(L.findRecords(less.s[0], [...a.s, ...less.s], as)[0].label, 'Least help yet');
});
