// Planning a session and sanity-checking what goes into it. No DOM, no network.

const r2 = (n) => Math.round(n * 100) / 100;

/* ---------- missed exercises ---------- */

// Planned exercises with nothing logged, plus any that were cut to save time.
export function missedIn(workout, sets) {
  const done = new Set(sets.filter((s) => s.workout_id === workout.id).map((s) => s.exercise_id));
  const planned = workout.finished_at && Array.isArray(workout.skipped) ? workout.skipped : [...(workout.skipped || []), ...(workout.items || []).map((i) => i.exercise_id)];
  return [...new Set(planned)].filter((id) => !done.has(id));
}

// What to do this time. The first lift and any barbell lifts right behind it stay first, because they
// need fresh muscles, above all without a spotter. Whatever was missed last time comes straight after.
export function planFor(routine, workouts, sets, exercises = []) {
  const last = workouts.filter((w) => w.finished_at && w.routine_id === routine.id).sort((a, b) => new Date(b.started_at) - new Date(a.started_at))[0];
  const ids = new Set(last ? missedIn(last, sets) : []);
  const barbell = new Set(exercises.filter((e) => e.equipment === 'barbell').map((e) => e.id));
  let n = 1;
  while (n < routine.items.length && barbell.has(routine.items[n].exercise_id)) n++;
  const lead = routine.items.slice(0, n), rest = routine.items.slice(n);
  const items = [...lead, ...rest.filter((i) => ids.has(i.exercise_id)), ...rest.filter((i) => !ids.has(i.exercise_id))];
  return { items, missed: new Set(items.map((i) => i.exercise_id).filter((id) => ids.has(id))) };
}

// Muscles in the rotation with no sets of their own in the last week. Quiet until there is enough history.
export function neglected(routines, exercises, workouts, weekly) {
  if (workouts.filter((w) => w.finished_at).length < 4) return [];
  const muscle = new Map(exercises.map((e) => [e.id, e.muscle])), out = new Map();
  for (const r of routines) for (const i of r.items) { const m = muscle.get(i.exercise_id); if (m && !weekly.get(m) && !out.has(m)) out.set(m, r.name); }
  return [...out].map(([m, session]) => ({ muscle: m, session }));
}

/* ---------- short sessions ---------- */

// Minutes per set at this person's own pace: the middle value of recent sessions, kept within reason.
export function minutesPerSet(workouts, sets) {
  const paces = workouts.filter((w) => w.finished_at).sort((a, b) => new Date(b.started_at) - new Date(a.started_at)).slice(0, 10).map((w) => {
    const own = sets.filter((s) => s.workout_id === w.id), end = Math.max(...own.map((s) => +new Date(s.done_at)));
    return own.length >= 4 ? (end - new Date(w.started_at)) / 60e3 / own.length : 0;
  }).filter((p) => p > 0.5).sort((a, b) => a - b);
  return paces.length ? Math.min(4.5, Math.max(2.5, paces[Math.floor(paces.length / 2)])) : 3.5;
}

// Every muscle gets a set before any gets a second, and extra exercises only join if there is time left.
export function shorten(items, exercises, minutes, pace) {
  const muscle = new Map(exercises.map((e) => [e.id, e.muscle]));
  let left = Math.max(3, Math.floor(minutes / pace));
  const seen = new Set(), lead = [], extra = [];
  for (const i of items) { const m = muscle.get(i.exercise_id); (seen.has(m) ? extra : lead).push(i); seen.add(m); }
  const take = new Map();
  for (let round = 0; round < 3; round++) for (const i of lead) if (left > 0 && (take.get(i) || 0) < i.reps.length) { take.set(i, (take.get(i) || 0) + 1); left--; }
  for (const i of extra) { const n = Math.min(left, i.reps.length, 3); if (n >= 2) { take.set(i, n); left -= n; } }
  return { items: items.filter((i) => take.has(i)).map((i) => ({ ...i, reps: i.reps.slice(0, take.get(i)) })), cut: items.filter((i) => !take.has(i)).map((i) => i.exercise_id) };
}

/* ---------- does this look right? ---------- */

const bigJump = (weight, ref, step) => ref > 0 && weight > ref * 1.3 && weight - ref >= Math.max(7.5, step * 3);
const bigDrop = (weight, ref) => ref > 0 && weight < ref * 0.5 && ref - weight >= 7.5;

// Returns a plain reason to double-check, or null. `weight` is the full load.
export function oddSet({ weight, bar = 0, reps, position, target }, exercise, sessions, today = []) {
  const step = exercise.increment || 2.5, last = sessions[sessions.length - 1];
  const before = sessions.flatMap((s) => s.sets);
  if (reps > 30 && !(target > 20)) return { what: 'reps', text: `${reps} reps is a lot more than the ${target || 'usual'} planned.` };
  if (exercise.equipment === 'barbell' && !before.some((s) => s.weight === weight) && Math.abs((weight - bar) / 2.5 - Math.round((weight - bar) / 2.5)) > 0.01) {
    return { what: 'weight', text: `${r2(weight - bar)} kg doesn't split evenly across both sides with normal plates.` };
  }
  const was = last?.sets[position] || last?.sets[last.sets.length - 1];
  if (was) {
    if (bigJump(weight, was.weight, step)) return { what: 'weight', text: `That's ${r2(weight - was.weight)} kg more than this set last time.` };
    if (exercise.equipment !== 'assisted' && bigDrop(weight, was.weight)) return { what: 'weight', text: `That's ${r2(was.weight - weight)} kg less than this set last time.` };
  } else if (today.length) {
    const prev = today[today.length - 1].weight;
    if (weight > prev * 1.8 && weight - prev >= 20) return { what: 'weight', text: `That's ${r2(weight - prev)} kg more than your last set.` };
  }
  return null;
}

// Do not build the next session on a weight that looks like a slip.
export function trusted(sessions, exercise) {
  const last = sessions[sessions.length - 1], prev = sessions[sessions.length - 2];
  if (!last || !prev) return { sessions, odd: null };
  let odd = null;
  const sets = last.sets.map((s, i) => {
    const was = prev.sets[i];
    if (s.checked || !was || !bigJump(s.weight, was.weight, exercise.increment || 2.5)) return s;
    // A real jump holds up in the next set. A slip stands alone.
    const next = last.sets[i + 1];
    if (!next || next.weight >= s.weight) return s;
    odd ||= { set: s, used: was.weight };
    return { ...s, weight: was.weight };
  });
  return odd ? { sessions: [...sessions.slice(0, -1), { ...last, sets }], odd } : { sessions, odd };
}

/* ---------- real machine weights ---------- */

// "5-100 by 5", "11.3, 13.6, 15.9" or a mix of both.
export function parseStack(text) {
  const out = new Set(), t = String(text || '').toLowerCase();
  const rest = t.replace(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*(?:by|every|x|\/)\s*(\d+(?:\.\d+)?)/g, (_, a, b, s) => {
    if (+s > 0) for (let v = +a, n = 0; v <= +b + 1e-9 && n < 80; v += +s, n++) out.add(r2(v));
    return ' ';
  });
  for (const n of rest.match(/\d+(?:\.\d+)?/g) || []) out.add(r2(+n));
  return [...out].filter((n) => n >= 0 && n <= 1000).sort((a, b) => a - b).slice(0, 80);
}

const stepOf = (e, w) => (e.equipment === 'dumbbell' && e.increment < 2.5 && w % 1 === 0.5 ? 2.5 : e.increment);
const stack = (e) => (e.stack?.length ? e.stack.map(Number) : null);

// The next weight that exists. With no list, a weight used before counts if it is a sensible jump away.
export function weightUp(e, w, used = []) {
  const s = stack(e);
  if (s) return s.find((x) => x > w + 0.01) ?? w;
  const near = [...new Set(used)].sort((a, b) => a - b).find((x) => x > w + 0.01);
  return near && near - w <= Math.max(stepOf(e, w), w * 0.16) ? near : r2(w + stepOf(e, w));
}
export function weightDown(e, w) {
  const s = stack(e);
  return s ? s.filter((x) => x < w - 0.01).pop() ?? s[0] : Math.max(0, r2(w - stepOf(e, w)));
}

export function fitToMachine(e, tip, sessions) {
  const last = sessions[sessions.length - 1];
  if (!last || e.bar_weight || !['cable', 'machine', 'dumbbell', 'assisted'].includes(e.equipment) || !tip.weights.some((w) => w)) return tip;
  const used = sessions.flatMap((s) => s.sets.map((x) => x.weight));
  const was = (i) => (last.sets[i] || last.sets[last.sets.length - 1]).weight;
  const assisted = e.equipment === 'assisted', s = stack(e);
  if (tip.move === 'up') {
    const weights = tip.weights.map((_, i) => (assisted ? weightDown(e, was(i)) : weightUp(e, was(i), used)));
    if (weights.every((w, i) => w === was(i))) return { ...tip, move: 'hold', weights, why: assisted ? 'Every rep hit on the least help this machine gives. Add a rep or two.' : 'Every rep hit on the heaviest weight this machine has. Add a rep or two.' };
    return { ...tip, weights, why: assisted ? 'Every rep hit last time. Use the next step down in help.' : `Every rep hit last time. Go to the next weight up${s ? '' : e.equipment === 'dumbbell' ? '' : ', or the closest your machine has'}.` };
  }
  if (tip.move === 'down' && s) return { ...tip, weights: tip.weights.map((w) => (assisted ? s.find((x) => x >= w) ?? s[s.length - 1] : s.filter((x) => x <= w).pop() ?? s[0])) };
  return tip;
}
