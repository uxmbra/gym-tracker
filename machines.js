// Machine name, drawing and set-up note for the built-in exercises.
// Drawings: Everkinetic (github.com/everkinetic/data), CC BY-SA 4.0. See art/CREDITS.md.
import { LIBRARY } from './library.js';

export const MACHINES = {
  'Barbell bench press': ['Flat bench press rack', 'bench-press'],
  'Incline dumbbell press': ['Adjustable incline bench', 'incline-dumbbell-press'],
  'Cable fly': ['Cable crossover machine', 'cable-fly'],
  'Dumbbell lateral raise': ['Dumbbells', 'lateral-raise'],
  'Triceps rope pushdown': ['Cable machine, rope on the high pulley', 'rope-pushdown'],
  'Overhead triceps extension': ['Cable machine, rope on the low pulley', 'overhead-extension'],
  'Barbell back squat': ['Squat rack', 'squat'],
  'Romanian deadlift': ['Barbell', 'romanian-deadlift'],
  'Leg press': ['45° leg press', 'leg-press'],
  'Leg curl': ['Seated leg curl machine', 'leg-curl', 'Some gyms have the lying version instead. Either works.'],
  'Leg extension': ['Leg extension machine', 'leg-extension'],
  'Calf raise': ['Standing calf raise machine', 'calf-raise'],
  'Lat pulldown': ['Lat pulldown machine', 'lat-pulldown'],
  'Seated row': ['Seated cable row', 'seated-row'],
  'Reverse pec dec': ['Pec deck / rear delt machine', 'pec-deck', 'The drawing shows the normal chest fly on this machine. For the reverse, sit facing the pad and open your arms backwards.'],
  'EZ bar curl': ['EZ curl bar', 'ez-curl'],
  'Hammer curl': ['Dumbbells', 'hammer-curl'],
  'Preacher curl': ['Preacher curl machine', 'preacher-curl'],
  'Dumbbell bench press': ['Flat bench and dumbbells', 'dumbbell-bench'],
  'Machine chest press': ['Chest press machine', 'chest-press'],
  ...Object.fromEntries(LIBRARY.map((x) => [x.name, [x.machine, x.art]])),
};
// `art` keeps the link to the drawing after an exercise is renamed.
const entry = (e) => MACHINES[Object.hasOwn(MACHINES, e.art || '') ? e.art : Object.hasOwn(MACHINES, e.name) ? e.name : ''];
export const artKey = (e) => (e.art || (Object.hasOwn(MACHINES, e.name) ? e.name : null));
export const machineName = (e) => e.machine || entry(e)?.[0] || '';
export const drawing = (e) => (entry(e)?.[1] ? `art/${entry(e)[1]}.webp` : null);
export const setupNote = (e) => entry(e)?.[2] || '';
