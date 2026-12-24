# Gym Tracker

A phone-first workout and body tracker: sets and reps, rest timer, records, next-weight tips, plate loading, a 100+ exercise library, charts and Evolt 360 scans.

- Static site, no build step. Try it with made-up data by adding `?demo` to the address.
- Data lives in Supabase. Sign-in is Discord only, and row level security limits it to approved Discord IDs.
- An approved login can be linked to another tracker as a helper: it reads everything and builds sessions, but cannot change logs. See it with `?demo=coach`.
- Changes save on the phone first and sync when there is signal.

Run locally: `python3 -m http.server`. Test: `node --test tests/*.mjs`.

Exercise drawings by Everkinetic, CC BY-SA 4.0. See `art/CREDITS.md`.
