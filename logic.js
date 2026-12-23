// Pure training logic. No DOM, no network, so it can be tested with node.

export const HOUR = 3600e3;
export const DAY = 24 * HOUR;

// A session that starts after midnight still belongs to the evening before.
const DAY_ROLLOVER = 4 * HOUR;

export function gymDay(ts) {
  const d = new Date(new Date(ts).getTime() - DAY_ROLLOVER);
  return isoDate(d);
}
export function isoDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + n, 12));
}

// Epley estimate. Unreliable at high reps, so reps are capped at 15.
export function e1rm(weight, reps) {
  if (!weight || !reps) return 0;
  return reps === 1 ? weight : weight * (1 + Math.min(reps, 15) / 30);
}

export function roundTo(value, step) {
  return Math.round((Math.round(value / step) * step) * 100) / 100;
}

export const workSets = (sets) => sets.filter((s) => s.kind === 'work');
export const volume = (sets) => workSets(sets).reduce((t, s) => t + s.weight * s.reps, 0);

// Past sessions of one exercise, oldest first.
export function exerciseSessions(exerciseId, workouts, sets, excludeWorkoutId) {
  const byWorkout = new Map();
  for (const s of sets) {
    if (s.exercise_id !== exerciseId || s.kind !== 'work' || s.workout_id === excludeWorkoutId) continue;
    if (!byWorkout.has(s.workout_id)) byWorkout.set(s.workout_id, []);
    byWorkout.get(s.workout_id).push(s);
  }
  const out = [];
  for (const w of workouts) {
    const own = byWorkout.get(w.id);
    if (!own) continue;
    own.sort((a, b) => a.position - b.position);
    const item = (w.items || []).find((i) => i.exercise_id === exerciseId);
    out.push({
      workout: w,
      sets: own,
      target: item ? item.reps : null,
      top: Math.max(...own.map((s) => s.weight)),
      best1rm: Math.max(...own.map((s) => e1rm(s.weight, s.reps))),
      low: Math.min(...own.map((s) => s.weight)),
      bestReps: Math.max(...own.map((s) => s.reps)),
      volume: volume(own),
    });
  }
  return out.sort((a, b) => new Date(a.workout.started_at) - new Date(b.workout.started_at));
}

// Next-weight tip. Double progression:
//  every target rep hit -> go up one step; well short twice in a row -> drop 10%; otherwise hold.
export function suggest(exercise, reps, sessions) {
  const step = exercise.increment;
  const assisted = exercise.equipment === 'assisted'; // the number is help, so less is harder
  const last = sessions[sessions.length - 1];
  if (!last) {
    if (exercise.equipment === 'bodyweight') return { move: 'new', weights: reps.map(() => 0), why: 'First time logged. Leave it at 0 unless you add weight.' };
    if (assisted) return { move: 'new', weights: reps.map(() => null), why: 'First time logged. Pick enough help to leave 1-3 good reps in the tank.' };
    return { move: 'new', weights: reps.map(() => null), why: 'First time logged. Pick a weight that leaves 1-3 good reps in the tank.' };
  }
  const lastWeight = (i) => (last.sets[i] || last.sets[last.sets.length - 1]).weight;
  const hitAll = (s, target) => s.sets.length >= target.length && target.every((r, i) => s.sets[i].reps >= r);
  const wellShort = (s, target) => {
    const n = Math.min(s.sets.length, target.length);
    let got = 0, want = 0;
    for (let i = 0; i < n; i++) { got += Math.min(s.sets[i].reps, target[i]); want += target[i]; }
    return want > 0 && got / want < 0.75;
  };
  const target = last.target || reps;
  const prev = sessions[sessions.length - 2];

  const unloaded = last.sets.every((s) => s.weight === 0);

  if (unloaded) {
    const weights = reps.map(() => 0);
    if (!hitAll(last, target)) return { move: 'hold', weights, why: 'Hit every target rep to move up.' };
    return { move: 'up', weights, why: exercise.equipment === 'bodyweight' ? 'Every rep hit last time. Go for 1-2 more per set, or add a little weight.' : assisted ? 'Every rep hit with no help. Time for the unassisted version.' : `Every rep hit last time. Add ${step} kg.` };
  }
  if (assisted) {
    if (hitAll(last, target)) return { move: 'up', weights: reps.map((_, i) => Math.max(0, roundTo(lastWeight(i) - step, 0.25))), why: `Every rep hit last time. Use ${step} kg less help.` };
    if (wellShort(last, target) && prev && wellShort(prev, prev.target || reps)) return { move: 'down', weights: reps.map((_, i) => roundTo(lastWeight(i) + step, 0.25)), why: `Well short two sessions running. Use ${step} kg more help.` };
    return { move: 'hold', weights: reps.map((_, i) => lastWeight(i)), why: 'Same help. Hit every target rep to use less.' };
  }
  if (hitAll(last, target)) {
    return { move: 'up', weights: reps.map((_, i) => roundTo(lastWeight(i) + step, 0.25)), why: `Every rep hit last time. Add ${step} kg.` };
  }
  if (wellShort(last, target) && prev && wellShort(prev, prev.target || reps)) {
    return { move: 'down', weights: reps.map((_, i) => Math.max(0, roundTo(lastWeight(i) * 0.9, step))), why: 'Well short two sessions running. Drop about 10% and build back up.' };
  }
  return { move: 'hold', weights: reps.map((_, i) => lastWeight(i)), why: 'Same weight. Hit every target rep to move up.' };
}

// What records does this set break, compared with everything logged before it?
export function findRecords(set, priorSets, exercise) {
  if (set.kind !== 'work') return [];
  const prior = priorSets.filter((s) => s.id !== set.id && s.exercise_id === set.exercise_id && s.kind === 'work');
  // The first session just sets a baseline.
  if (!prior.some((s) => s.workout_id !== set.workout_id)) return [];
  const records = [];
  const assisted = exercise?.equipment === 'assisted';
  if (assisted) {
    if (set.weight < Math.min(...prior.map((s) => s.weight))) records.push({ kind: 'weight', label: 'Least help yet', value: `${set.weight} kg` });
    const asHard = prior.filter((s) => s.weight <= set.weight);
    if (asHard.length && set.reps > Math.max(...asHard.map((s) => s.reps))) records.push({ kind: 'reps', label: `Most reps with ${set.weight} kg help`, value: `${set.reps} reps` });
    return records;
  }
  const heaviest = Math.max(exercise?.known_best || 0, ...prior.map((s) => s.weight));
  if (set.weight > heaviest) records.push({ kind: 'weight', label: 'Heaviest set', value: `${set.weight} kg` });
  const strongest = Math.max(...prior.map((s) => e1rm(s.weight, s.reps)));
  if (exercise?.equipment !== 'bodyweight' && e1rm(set.weight, set.reps) > strongest + 0.01) records.push({ kind: 'e1rm', label: 'Best estimated 1RM', value: `${Math.round(e1rm(set.weight, set.reps))} kg` });
  const atWeight = prior.filter((s) => s.weight >= set.weight);
  if (atWeight.length && set.reps > Math.max(...atWeight.map((s) => s.reps))) records.push({ kind: 'reps', label: set.weight ? `Most reps at ${set.weight} kg` : 'Most reps', value: `${set.reps} reps` });
  return records;
}

// The routine trained longest ago goes next. In a plain rotation this is simply
// "next in order", and it sorts itself out after a session done with someone else.
export function nextRoutine(routines, workouts) {
  const last = lastTrainedByRoutine(workouts);
  return [...routines].sort((a, b) => (last.get(a.id) || 0) - (last.get(b.id) || 0) || a.position - b.position)[0] || null;
}
export function lastTrainedByRoutine(workouts) {
  const last = new Map();
  for (const w of workouts) {
    if (!w.finished_at || !w.routine_id) continue;
    const t = new Date(w.started_at).getTime();
    if (t > (last.get(w.routine_id) || 0)) last.set(w.routine_id, t);
  }
  return last;
}

// Consecutive gym days ending today or yesterday.
export function streak(workouts, now = Date.now()) {
  const days = new Set(workouts.filter((w) => w.finished_at).map((w) => gymDay(w.started_at)));
  let d = gymDay(now);
  if (!days.has(d)) d = addDays(d, -1);
  let n = 0;
  while (days.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

// Hours since each muscle group was last worked.
export function muscleFreshness(exercises, workouts, sets, now = Date.now()) {
  const muscle = new Map(exercises.map((e) => [e.id, e.muscle]));
  const out = new Map();
  for (const s of workSets(sets)) {
    const m = muscle.get(s.exercise_id);
    const t = new Date(s.done_at).getTime();
    if (m && t > (out.get(m) || 0)) out.set(m, t);
  }
  return new Map([...out].map(([m, t]) => [m, (now - t) / HOUR]));
}

export function weeklySets(exercises, sets, now = Date.now(), days = 7) {
  const muscle = new Map(exercises.map((e) => [e.id, e.muscle]));
  const out = new Map();
  for (const s of workSets(sets)) {
    if (now - new Date(s.done_at).getTime() > days * DAY) continue;
    const m = muscle.get(s.exercise_id);
    if (m) out.set(m, (out.get(m) || 0) + 1);
  }
  return out;
}

export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
export function platesPerSide(total, bar) {
  let left = (total - bar) / 2;
  if (left < 0) return { plates: [], leftover: 0, below: true };
  const plates = [];
  for (const p of PLATES) while (left >= p - 1e-9) { plates.push(p); left -= p; }
  return { plates, leftover: Math.round(left * 2 * 100) / 100, below: false };
}

export function warmups(weight, bar, step) {
  if (!weight || weight < 30) return [];
  return [[0.4, 10], [0.6, 6], [0.8, 3]]
    .map(([f, reps]) => ({ weight: Math.max(bar, roundTo(weight * f, step)), reps }))
    .filter((s, i, a) => s.weight < weight && (i === 0 || s.weight > a[i - 1].weight));
}

// Left/right lean mass gaps from a segmental scan.
export function imbalances(metrics) {
  const out = [];
  for (const [part, l, r] of [['arm', 'lean_arm_l', 'lean_arm_r'], ['leg', 'lean_leg_l', 'lean_leg_r']]) {
    const a = metrics[l], b = metrics[r];
    if (!a || !b) continue;
    out.push({ part, weaker: a === b ? null : a < b ? 'left' : 'right', pct: Math.abs(a - b) / Math.max(a, b) * 100 });
  }
  return out;
}

// Weight on its own is noisy, so compare what the change is made of.
export function readScanChange(a, b) {
  const lines = [];
  const fat = diff(a.fat_mass, b.fat_mass), muscle = diff(a.skeletal_muscle, b.skeletal_muscle);
  if (fat != null && muscle != null) {
    if (fat < -0.5 && muscle > -0.3) lines.push('Fat is down and muscle is holding or growing. Keep doing what you are doing.');
    else if (fat < -0.5) lines.push('Fat is down, but so is muscle. Check protein, sleep and whether you are losing weight too fast.');
    else if (fat > 0.5 && muscle > 0.3) lines.push('Muscle and fat are both up. Normal while gaining; trim food slightly if fat is climbing faster.');
    else if (fat > 0.5) lines.push('Fat is up without much muscle. Food is the first thing to look at, not more sets.');
    else if (muscle > 0.3) lines.push('Muscle is up with fat steady. Good progress.');
    else lines.push('Little real change. Differences this small can be water, food or time of day.');
  }
  return lines;
}
const diff = (a, b) => (a == null || b == null ? null : b - a);
