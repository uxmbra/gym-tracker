// Made-up data for ?demo. Never saved or sent anywhere.
import { DAY, HOUR } from './logic.js';
import { uid } from './store.js';

const START = { 'Barbell bench press': 50, 'Incline dumbbell press': 16, 'Cable fly': 15, 'Dumbbell lateral raise': 7, 'Triceps rope pushdown': 20, 'Overhead triceps extension': 15, 'Barbell back squat': 60, 'Romanian deadlift': 50, 'Leg press': 160, 'Leg curl': 40, 'Leg extension': 45, 'Calf raise': 60, 'Lat pulldown': 50, 'Seated row': 45, 'Reverse pec dec': 25, 'EZ bar curl': 25, 'Hammer curl': 12 };

export function fillDemo(store) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  store.seed();
  const { exercises, routines } = store.data;
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const level = {};
  const total = 48;
  let n = 0;
  for (let ago = total; ago >= 1; ago--) {
    if (ago % 7 === 3) continue;
    const r = routines[n++ % 3];
    const start = new Date(Date.now() - ago * DAY);
    start.setHours(21, 40, 0, 0);
    const w = { id: uid(), routine_id: r.id, title: r.name, started_at: start.toISOString(), finished_at: new Date(+start + 1.1 * HOUR).toISOString(), notes: '', items: r.items };
    store.put('workouts', w);
    r.items.forEach((item, k) => {
      const ex = byId.get(item.exercise_id);
      level[ex.id] ??= START[ex.name] ?? 20;
      const hit = rnd() > 0.45;
      item.reps.forEach((reps, i) => store.put('workout_sets', {
        id: uid(), workout_id: w.id, exercise_id: ex.id, position: i, kind: 'work', bar: ex.bar_weight,
        weight: level[ex.id] + i * ex.increment, reps: hit ? reps : Math.max(1, reps - (i === item.reps.length - 1 ? 2 : i ? 1 : 0)),
        done_at: new Date(+start + (k * 10 + i * 3) * 60e3).toISOString(),
      }));
      if (hit) level[ex.id] += ex.increment;
    });
  }
  const scan = (ago, m, source = 'scan') => store.put('body_entries', { id: uid(), measured_on: new Date(Date.now() - ago * DAY).toISOString().slice(0, 10), source, metrics: m, notes: '' });
  scan(46, { weight: 101.2, body_fat: 27.4, skeletal_muscle: 41.6, lean_mass: 73.5, fat_mass: 27.7, visceral_level: 11, bmr: 1958, bio_age: 33, bwi: 6.2, lean_arm_l: 4.0, lean_arm_r: 4.3, lean_leg_l: 11.4, lean_leg_r: 11.5, lean_trunk: 32.1 });
  [38, 31, 24, 17, 10].forEach((d, i) => scan(d, { weight: +(100.9 - i * 0.35 + rnd() * 0.5).toFixed(1) }, 'scale'));
  scan(4, { weight: 99.1, body_fat: 25.3, skeletal_muscle: 42.3, lean_mass: 74.0, fat_mass: 25.1, visceral_level: 10, bmr: 1969, bio_age: 31, bwi: 6.7, lean_arm_l: 4.1, lean_arm_r: 4.4, lean_leg_l: 11.6, lean_leg_r: 11.6, lean_trunk: 32.3 });
}
