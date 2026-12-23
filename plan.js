// Starting plan, copied into the database on first login. Everything is editable in the app.

// name, muscle, equipment, weight step, bar weight, cue
export const EXERCISES = [
  ['Barbell bench press', 'Chest', 'barbell', 2.5, 20, 'Shoulder blades back and down. Set the safeties.'],
  ['Incline dumbbell press', 'Chest', 'dumbbell', 2, 0, 'Bench at about 30 degrees. Weight is per dumbbell.'],
  ['Cable fly', 'Chest', 'cable', 2.5, 0, 'Slow stretch, slight bend in the elbows.'],
  ['Dumbbell lateral raise', 'Shoulders', 'dumbbell', 1, 0, 'Light and strict. No swinging.'],
  ['Triceps rope pushdown', 'Triceps', 'cable', 2.5, 0, 'Elbows pinned to your sides.'],
  ['Overhead triceps extension', 'Triceps', 'cable', 2.5, 0, 'Full stretch at the bottom.'],
  ['Barbell back squat', 'Quads', 'barbell', 2.5, 20, 'First, while you are fresh. Set the safeties.'],
  ['Romanian deadlift', 'Hamstrings', 'barbell', 2.5, 20, 'Start light. Hips back, flat back, bar close.'],
  ['Leg press', 'Quads', 'machine', 5, 0, 'Depth and control before weight. Log plates only, not the sled.'],
  ['Leg curl', 'Hamstrings', 'machine', 5, 0, 'Pause at the squeeze, slow on the way back.'],
  ['Leg extension', 'Quads', 'machine', 5, 0, 'Pause at the top.'],
  ['Calf raise', 'Calves', 'machine', 5, 0, 'Full stretch, then pause at the top.'],
  ['Lat pulldown', 'Back', 'cable', 2.5, 0, 'Drive the elbows down, chest up.'],
  ['Seated row', 'Back', 'cable', 2.5, 0, 'Squeeze the shoulder blades. No rocking.'],
  ['Reverse pec dec', 'Rear delts', 'machine', 2.5, 0, 'Lead with the elbows, stay light.'],
  ['EZ bar curl', 'Biceps', 'barbell', 2.5, 10, 'Elbows still. Swap with preacher curls each week.'],
  ['Hammer curl', 'Biceps', 'dumbbell', 1, 0, 'Weight is per dumbbell.'],
  ['Preacher curl', 'Biceps', 'machine', 2.5, 0, 'Do not bounce out of the bottom.'],
  ['Dumbbell bench press', 'Chest', 'dumbbell', 2, 0, 'Good swap for barbell when there is no spotter.'],
  ['Machine chest press', 'Chest', 'machine', 2.5, 0, 'Safe to push hard on your own.'],
];

export const ROUTINES = [
  ['Chest and triceps', 'red', [
    ['Barbell bench press', [12, 10, 8], 150],
    ['Incline dumbbell press', [12, 10, 8], 120],
    ['Cable fly', [15, 15], 75],
    ['Dumbbell lateral raise', [15, 15, 15], 60],
    ['Triceps rope pushdown', [12, 10, 8], 75],
    ['Overhead triceps extension', [12, 12], 75],
  ]],
  ['Legs', 'yellow', [
    ['Barbell back squat', [12, 10, 8], 180],
    ['Romanian deadlift', [10, 10, 10], 150],
    ['Leg press', [12, 10], 150],
    ['Leg curl', [12, 12, 12], 90],
    ['Leg extension', [15, 15], 75],
    ['Calf raise', [15, 15, 15], 60],
  ]],
  ['Back and biceps', 'blue', [
    ['Lat pulldown', [12, 10, 8], 120],
    ['Seated row', [12, 10, 8], 120],
    ['Reverse pec dec', [15, 15, 15], 60],
    ['EZ bar curl', [12, 10, 8], 90],
    ['Hammer curl', [12, 12], 75],
  ]],
];

export const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Rear delts', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Adductors', 'Calves', 'Core', 'Traps', 'Forearms'];

// key, label, unit, group, better direction (1 up, -1 down, 0 neutral)
export const METRICS = [
  ['weight', 'Body weight', 'kg', 'Main numbers', 0],
  ['body_fat', 'Body fat', '%', 'Main numbers', -1],
  ['skeletal_muscle', 'Skeletal muscle mass', 'kg', 'Main numbers', 1],
  ['lean_mass', 'Lean body mass', 'kg', 'Main numbers', 1],
  ['fat_mass', 'Body fat mass', 'kg', 'Main numbers', -1],
  ['visceral_level', 'Visceral fat level', '', 'Main numbers', -1],
  ['visceral_area', 'Visceral fat area', 'cm²', 'More from the scan', -1],
  ['visceral_mass', 'Visceral fat mass', 'kg', 'More from the scan', -1],
  ['subcutaneous_mass', 'Subcutaneous fat mass', 'kg', 'More from the scan', -1],
  ['protein', 'Protein', 'kg', 'More from the scan', 0],
  ['mineral', 'Mineral', 'kg', 'More from the scan', 0],
  ['body_water', 'Total body water', 'kg', 'More from the scan', 0],
  ['icf', 'Intracellular fluid', 'kg', 'More from the scan', 0],
  ['ecf', 'Extracellular fluid', 'kg', 'More from the scan', 0],
  ['bmr', 'BMR', 'kcal', 'More from the scan', 0],
  ['tee', 'TEE', 'kcal', 'More from the scan', 0],
  ['bio_age', 'Bio age', 'yrs', 'More from the scan', -1],
  ['bwi', 'BWI score', '', 'More from the scan', 1],
  ['lean_arm_l', 'Left arm lean', 'kg', 'Lean mass by limb', 1],
  ['lean_arm_r', 'Right arm lean', 'kg', 'Lean mass by limb', 1],
  ['lean_leg_l', 'Left leg lean', 'kg', 'Lean mass by limb', 1],
  ['lean_leg_r', 'Right leg lean', 'kg', 'Lean mass by limb', 1],
  ['lean_trunk', 'Trunk lean', 'kg', 'Lean mass by limb', 1],
  ['fat_arm_l', 'Left arm fat', 'kg', 'Fat mass by limb', -1],
  ['fat_arm_r', 'Right arm fat', 'kg', 'Fat mass by limb', -1],
  ['fat_leg_l', 'Left leg fat', 'kg', 'Fat mass by limb', -1],
  ['fat_leg_r', 'Right leg fat', 'kg', 'Fat mass by limb', -1],
  ['fat_trunk', 'Trunk fat', 'kg', 'Fat mass by limb', -1],
  ['tape_waist', 'Waist', 'cm', 'Tape measure', 0],
  ['tape_chest', 'Chest', 'cm', 'Tape measure', 0],
  ['tape_arm', 'Upper arm', 'cm', 'Tape measure', 0],
  ['tape_thigh', 'Thigh', 'cm', 'Tape measure', 0],
].map(([key, label, unit, group, better]) => ({ key, label, unit, group, better }));
