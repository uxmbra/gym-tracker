import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { LIBRARY } from '../library.js';
import { MACHINES } from '../machines.js';
import { EXERCISES, MUSCLES } from '../plan.js';

test('library entries are complete and unique', () => {
  const names = [...EXERCISES.map((e) => e[0]), ...LIBRARY.map((x) => x.name)].map((n) => n.toLowerCase());
  assert.equal(new Set(names).size, names.length);
  for (const x of LIBRARY) { assert.ok(MUSCLES.includes(x.muscle), x.name); assert.ok(x.machine && x.art && x.cue && x.increment > 0 && x.reps.length, x.name); }
});
test('every drawing exists and none are left over', () => {
  const used = new Set(Object.values(MACHINES).map((m) => m[1]).filter(Boolean));
  for (const a of used) assert.ok(existsSync(`art/${a}.webp`), a);
  assert.deepEqual(readdirSync('art').filter((f) => f.endsWith('.webp') && !used.has(f.slice(0, -5))), []);
});
