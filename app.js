import * as L from './logic.js';
import * as S from './session.js';
import { lineChart, wireCharts, barRows, barbell } from './charts.js';
import { METRICS, MUSCLES } from './plan.js';
import { createStore, uid } from './store.js';
import { LIBRARY, libraryByName } from './library.js';
import { machineName, drawing, setupNote, artKey } from './machines.js';
import { createPhotos, shrink } from './photos.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const DEMO = new URLSearchParams(location.search).has('demo');
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), sheet = $('#sheet'), timerEl = $('#timer'), toastEl = $('#toast');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kg = (n) => (Math.round(n * 100) / 100).toLocaleString('en-AU');
const day = (t, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(t).toLocaleDateString('en-AU', o);
const parseNum = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const COLORS = ['red', 'yellow', 'blue', 'green', 'white'];
const safeColor = (c) => (COLORS.includes(c) ? c : 'white');

// Set when this login looks at someone else's tracker: { id, name, me, myName }. The database enforces the same limits.
let coach = null, me = null;
const ownerName = () => coach?.name || 'Owner';
const canEdit = (r) => !coach || r.created_by === me;
const rotates = (r) => r.in_rotation !== false;
let client = null, store = null, photos = null, sync = { pending: 0 };
const ui = { tab: 'today', workoutId: null, open: null, liftId: null, liftView: 'e1rm', progress: 'lifts', metric: 'weight', routineId: null };
let drafts = {};
try { drafts = JSON.parse(localStorage.getItem('gym:drafts')) || {}; } catch { /* storage unavailable */ }
const saveDrafts = () => { if (!DEMO) try { localStorage.setItem('gym:drafts', JSON.stringify(drafts)); } catch { /* storage unavailable */ } };

const db = () => store.data;
const byId = (table, id) => db()[table].find((r) => r.id === id);
const ex = (id) => byId('exercises', id) || { id, name: 'Deleted exercise', muscle: '', increment: 2.5, bar_weight: 0, equipment: '', cue: '' };
const setsOf = (wid) => db().workout_sets.filter((s) => s.workout_id === wid);
const routines = () => [...db().routines].sort((a, b) => a.position - b.position);
const prefs = () => ({ sound: true, vibrate: true, ...(db().settings[0]?.data || {}) });
const active = () => db().workouts.find((w) => !w.finished_at);
const colorOf = (w) => safeColor(byId('routines', w.routine_id)?.color);
const ago = (t) => {
  if (!t) return 'Not logged yet';
  const n = Math.round((new Date(L.gymDay(Date.now())) - new Date(L.gymDay(t))) / L.DAY);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : `${n} days ago`;
};

/* ---------- boot and login ---------- */

function enterCoach(c) {
  coach = c;
  if (ui.tab === 'today') ui.tab = 'plan';
  const { put, del } = store;
  store.put = (table, row) => { if ((table === 'routines' && canEdit(row)) || (table === 'exercises' && !byId('exercises', row.id))) put(table, row); return row; };
  store.del = (table, id) => { const r = table === 'routines' && byId('routines', id); if (r && canEdit(r)) del(table, id); };
}

async function boot() {
  if (DEMO) {
    store = createStore({ userId: 'demo' });
    photos = createPhotos({ userId: 'demo' });
    (await import('./demo.js')).fillDemo(store);
    if (new URLSearchParams(location.search).get('demo') === 'coach') { me = 'helper'; enterCoach({ id: 'demo', name: 'Sam', me, myName: 'Alex' }); }
    return render();
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'pkce' } });
  const params = new URLSearchParams(location.search);
  const loginError = params.get('error_description');
  const { data: { session }, error } = await client.auth.getSession();
  if (params.has('code') || params.has('error')) history.replaceState(null, '', location.pathname);

  let last = null;
  try { last = localStorage.getItem('gym:user'); } catch { /* storage unavailable */ }
  const offline = !navigator.onLine || error?.name === 'AuthRetryableFetchError';
  if (!session && !(last && offline)) return renderLogin(loginError);

  me = session?.user.id || last;
  let access = null;
  try { access = JSON.parse(localStorage.getItem('gym:access')); } catch { /* storage unavailable */ }
  if (access?.me !== me) access = null;
  if (!offline) {
    const { data, error: e } = await client.rpc('my_access');
    if (data) {
      if (!data.allowed) return denied(access);
      access = { me, coach: data.coach, id: data.owner_id || me, name: data.owner_name || '', myName: String(session?.user.user_metadata?.full_name || session?.user.user_metadata?.name || '').slice(0, 40) };
      try { localStorage.setItem('gym:access', JSON.stringify(access)); localStorage.setItem('gym:user', me); } catch { /* storage unavailable */ }
      if (access.coach && !data.owner_id) return renderLogin('There is no tracker to show yet.');
    } else if (!access) return renderLogin(`Could not check your access: ${e?.message || 'no answer'}`);
  } else if (!access) access = { me, coach: false, id: me };
  const userId = access.id;
  store = createStore({ client, userId, onStatus: (s) => { sync = s; paintSync(); } });
  if (access.coach) enterCoach(access);
  photos = createPhotos({ client, userId });
  await photos.load();
  window.addEventListener('online', () => photos.sync().catch(() => {}));
  const cached = db().exercises.length > 0;
  countBars(false);
  if (cached) render();
  if (offline) { store.status(); if (!cached) renderLogin('You are offline. Connect once to load your data.'); return; }

  try {
    await store.pull();
    lastPull = Date.now();
    countBars(true);
    if (!coach && !db().exercises.length) { store.seed(); await store.flush(); await store.pull(); }
    refresh();
    photos.sync().then((changed) => { if (changed) refresh(); }).catch(() => toast('Machine photos could not sync. Will try again next time.'));
  } catch (e) {
    if (cached) toast(`Working from this phone. Sync failed: ${e.message}`);
    else renderLogin(`Could not load your data: ${e.message}`);
  }
}

// Do not redraw under someone who is typing.
function refresh() { if (!document.activeElement?.matches('input, textarea') && !sheet.open) render(); }

// Access was taken away: remove whatever this phone had saved.
async function denied(access) {
  for (const id of new Set([me, access?.id].filter(Boolean))) { createStore({ client, userId: id }).clearLocal(); await createPhotos({ client, userId: id }).clear(); }
  try { localStorage.removeItem('gym:access'); localStorage.removeItem('gym:user'); } catch { /* storage unavailable */ }
  store = null;
  renderDenied();
}
// Pick up changes made elsewhere when the app comes back to the front.
let lastPull = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !client || !store || ui.workoutId || Date.now() - lastPull < 60e3) return;
  lastPull = Date.now();
  store.pull().then(() => { countBars(true); refresh(); }).catch(() => { lastPull = 0; });
});

function renderLogin(message) {
  app.innerHTML = `<main class="gate"><h1>Gym<br>Tracker</h1>${barbell(100, 20)}
    ${message ? `<p class="notice">${esc(message)}</p>` : ''}
    <button class="primary" data-act="login">Sign in with Discord</button>
    <p class="muted">Private. Only approved Discord accounts can get in. <a href="?demo">Look around with sample data</a></p></main>`;
}
function renderDenied() {
  app.innerHTML = `<main class="gate"><h1>Not on<br>the list</h1><p>This Discord account isn't approved for this tracker. If you have another account, switch to it in Discord first, then sign in again.</p>
    <button class="primary" data-act="signout">Sign out</button></main>`;
}

/* ---------- shell ---------- */

function render() {
  if (!store) return;
  const w = ui.workoutId && byId('workouts', ui.workoutId);
  if (ui.workoutId && !w) ui.workoutId = null;
  const views = { today: viewToday, progress: viewProgress, body: viewBody, plan: viewPlan };
  const body = w ? (coach ? readWorkout(w) : viewWorkout(w)) : views[ui.tab]();
  const nav = w ? '' : `<nav>${[['today', 'Today'], ['progress', 'Progress'], ['body', 'Body'], ['plan', 'Plan']].filter(([k]) => !(coach && k === 'today')).map(([k, t]) => `<button data-act="tab" data-tab="${k}" ${ui.tab === k ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</nav>`;
  app.innerHTML = `${DEMO ? '<p class="demo">Sample data. Nothing here is saved. <a href="./">Exit</a></p>' : ''}${coach ? `<p class="demo">Viewing ${esc(ownerName())}'s tracker. You can build sessions, but not change what's been logged.</p>` : ''}<div id="sync"></div><main class="${w ? 'in-workout' : ''}">${body}</main>${nav}`;
  paintSync();
  wireCharts(app);
}
function paintSync() {
  const el = $('#sync');
  if (!el) return;
  el.textContent = sync.pending && (sync.failed || !sync.online) ? `${sync.pending} change${sync.pending > 1 ? 's' : ''} saved on this phone, waiting to sync. ${sync.failed && sync.failed !== 'Offline' ? sync.failed : ''}` : sync.failed === 'Phone storage is full' ? sync.failed : '';
}
let toastTimer;
function toast(html, cls = '') {
  toastEl.className = `show ${cls}`;
  if (cls === 'pr') toastEl.innerHTML = html; else toastEl.textContent = html;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = ''; }, cls === 'pr' ? 4500 : 3500);
}
const hideToast = () => { toastEl.className = ''; };
function openSheet(html) { hideToast(); sheet.innerHTML = `<div class="sheet-in">${html}</div>`; if (!sheet.open) sheet.showModal(); }

/* ---------- bar weight ---------- */

// Sets store the full load. People type only what they add to the bar.
const round2 = (n) => Math.round(n * 100) / 100;
const added = (s) => Math.max(0, round2(s.weight - (s.bar || 0)));
const addedLabel = (total, bar) => (bar ? (total > bar ? `${kg(total - bar)} kg + bar` : 'Bar only') : `${kg(total)} kg`);
// Sets from before the bar was counted have no bar recorded: count it once, then mark them.
function countBars(sync) {
  for (const s of [...db().workout_sets]) {
    const e = s.bar == null && byId('exercises', s.exercise_id);
    if (!e) continue;
    const row = { ...s, weight: round2(s.weight + e.bar_weight), bar: e.bar_weight };
    if (sync && !coach) store.put('workout_sets', row); else Object.assign(s, row);
  }
}
function loadView(e, plates, bar) {
  if (!bar) return e.equipment === 'barbell' ? `<p class="load-total">No bar weight set. <button data-act="bar" data-id="${e.id}">Set bar</button></p>` : '';
  const what = e.equipment === 'barbell' ? 'bar' : 'machine';
  return `${e.equipment === 'barbell' ? barbell(plates + bar, bar) : ''}<p class="load-total"><b>${kg(plates + bar)} kg total</b> with the ${kg(bar)} kg ${what} <button data-act="bar" data-id="${e.id}">Change ${what}</button></p>`;
}
function stackSheet(id) {
  const e = ex(id);
  openSheet(`<form data-form="stack" data-id="${id}"><h2 tabindex="-1" autofocus>Machine weights</h2><p class="muted">Enter the weights printed on the ${esc(machineName(e).toLowerCase() || 'machine')}, and the app will only suggest ones that exist.</p>
    <label class="field"><span>Weights, kg</span><input name="stack" autocomplete="off" value="${esc((e.stack || []).join(', '))}" placeholder="5-100 by 5"></label>
    <p class="muted">Even steps: 5-100 by 5. Uneven steps: 11.3, 13.6, 15.9. Leave it blank to use weights you've logged.</p>
    <button class="primary wide">Save</button><button type="button" class="ghost wide" data-act="close-sheet">Cancel</button></form>`);
}
function barSheet(id) {
  const e = ex(id);
  openSheet(`<form data-form="bar" data-id="${id}"><h2 tabindex="-1" autofocus>Bar weight</h2><p class="muted">Counted on top of whatever you enter for ${esc(e.name)}. Bars often have their weight printed on the end.</p>
    <div class="chips">${[[20, 'Full bar'], [15, 'Lighter bar'], [10, 'EZ or short bar'], [0, 'None']].map(([v, t]) => `<button type="button" data-act="pick-bar" data-v="${v}">${v} kg<small> ${t}</small></button>`).join('')}</div>
    <label class="field"><span>Bar, kg</span><input name="bar" inputmode="decimal" autocomplete="off" value="${e.bar_weight}"></label>
    <button class="primary wide">Save</button><button type="button" class="ghost wide" data-act="close-sheet">Cancel</button></form>`);
}
function setBar(id, bar) {
  store.put('exercises', { ...byId('exercises', id), bar_weight: bar });
  // The plates in the open session were right, only the bar was not. Earlier sessions keep the bar they were logged with.
  if (ui.workoutId) for (const s of setsOf(ui.workoutId)) if (s.exercise_id === id) store.put('workout_sets', { ...s, weight: round2(added(s) + bar), bar });
}

/* ---------- today ---------- */

const restDays = () => new Set(prefs().rest || []);
function setRest(d, on) {
  const s = db().settings[0], days = restDays();
  if (on) days.add(d); else days.delete(d);
  store.put('settings', { id: s?.id || uid(), data: { ...prefs(), rest: [...days].sort().slice(-400) } });
}
function viewToday() {
  const live = active();
  const next = L.nextRoutine(routines().filter(rotates), db().workouts);
  const run = L.streak(db().workouts);
  const today = L.gymDay(Date.now());
  const trainedToday = db().workouts.some((w) => w.finished_at && L.gymDay(w.started_at) === today);
  const rest = restDays(), tomorrow = L.addDays(today, 1), resting = rest.has(today) && !trainedToday;
  const strip = Array.from({ length: 7 }, (_, i) => {
    const d = L.addDays(today, i - 6);
    const w = db().workouts.find((x) => x.finished_at && L.gymDay(x.started_at) === d);
    return `<li class="${w ? colorOf(w) : rest.has(d) ? 'rest' : ''}" title="${w ? esc(w.title) : rest.has(d) ? 'Rest day' : 'No session'}"><b></b><span>${day(`${d}T12:00`, { weekday: 'narrow' })}</span></li>`;
  }).join('');
  const last = L.lastTrainedByRoutine(db().workouts);

  let hero = '';
  if (live) hero = `<section class="hero ${colorOf(live)}"><p>In progress</p><h1>${esc(live.title)}</h1><button class="primary" data-act="resume" data-id="${live.id}">Carry on</button></section>`;
  else if (resting) hero = `<section class="hero rest"><p>${day(`${today}T12:00`, { weekday: 'long' })}</p><h1>Rest day</h1><p>Nothing to do today. ${next ? `${esc(next.name)} will be waiting when you're back.` : ''}</p><button class="ghost wide" data-act="rest" data-d="${today}">Train after all</button></section>`;
  else if (next) hero = `<section class="hero ${safeColor(next.color)}"><p>${trainedToday ? 'Done for today. Up next' : 'Up next'}</p><h1>${esc(next.name)}</h1>
      <ol>${planOf(next).items.map((it) => { const s = tipFor(it); const top = Math.max(...s.weights.map((x) => x || 0)); return `<li><span>${esc(ex(it.exercise_id).name)}${planOf(next).missed.has(it.exercise_id) ? '<small> missed last time</small>' : ''}</span><span class="num">${top ? `${addedLabel(top, ex(it.exercise_id).bar_weight)}${s.move === 'up' ? ' ▲' : ''}` : it.reps.join('/')}</span></li>`; }).join('')}</ol>
      ${freshWarning(next)}
      <button class="primary" data-act="start" data-id="${next.id}">Start session</button><div class="two"><button class="ghost" data-act="short" data-id="${next.id}">Short on time?</button>${trainedToday ? `<button class="ghost" data-act="rest" data-d="${tomorrow}" ${rest.has(tomorrow) ? '' : 'data-on="1"'}>${rest.has(tomorrow) ? 'Resting tomorrow. Undo' : 'Rest tomorrow'}</button>` : `<button class="ghost" data-act="rest" data-d="${today}" data-on="1">Rest day</button>`}</div></section>`;

  const quiet = S.neglected(routines().filter(rotates), db().exercises, db().workouts, L.weeklySets(db().exercises, db().workout_sets));

  return `${hero}
    ${quiet.length && !live && !resting ? `<p class="notice">Nothing logged for ${esc(listOf(quiet.map((q) => q.muscle.toLowerCase())))} in the last 7 days. ${quiet.length > 1 ? 'They are' : 'It is'} in ${esc(listOf([...new Set(quiet.map((q) => q.session))]))}.</p>` : ''}
    ${run >= 6 && !trainedToday && !resting ? `<p class="notice">You've trained ${run} days in a row. Make today a rest or easy day: a walk, light cardio or stretching.</p>` : ''}
    <section><h2>Last 7 days</h2><ul class="week">${strip}</ul>
      <p class="muted">${resting ? 'Resting today.' : run ? `${run} day${run > 1 ? 's' : ''} in a row.` : 'No current run of days.'} ${[...L.weeklySets(db().exercises, db().workout_sets).values()].reduce((a, b) => a + b, 0)} working sets this week.</p></section>
    ${live || resting ? '' : `<section><h2>Other sessions</h2><div class="list">${routines().filter((r) => r.id !== next?.id).map((r) => `<button data-act="start" data-id="${r.id}"><i class="chip ${safeColor(r.color)}"></i><span>${esc(r.name)}${r.made_by ? `<small>By ${esc(r.made_by)}</small>` : ''}</span><small>${ago(last.get(r.id))}</small></button>`).join('')}
      <button data-act="start" data-id=""><i class="chip white"></i><span>Empty session</span><small>Add as you go</small></button></div></section>`}`;
}
const listOf = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]);
function freshWarning(r) {
  const fresh = L.muscleFreshness(db().exercises, db().workouts, db().workout_sets);
  const tired = [...new Set(r.items.map((i) => ex(i.exercise_id).muscle))].filter((m) => fresh.has(m) && fresh.get(m) < 40);
  return tired.length ? `<p class="hint">${esc(tired.join(', '))} worked in the last 40 hours. Go lighter there or pick another session.</p>` : '';
}
function tipFor(item, excludeId) {
  const e = ex(item.exercise_id), { sessions, odd } = S.trusted(sessionsOf(e.id, excludeId), e);
  return { ...S.fitToMachine(e, L.suggest(e, item.reps, sessions), sessions), odd };
}
const sessionsOf = (id, excludeId) => L.exerciseSessions(id, db().workouts, db().workout_sets, excludeId);
const planOf = (r) => S.planFor(r, db().workouts, db().workout_sets, db().exercises);

function startWorkout(routineId, when, minutes) {
  const r = byId('routines', routineId);
  const started = when || new Date();
  let items = r ? structuredClone(when ? r.items : planOf(r).items) : [], cut = null;
  if (minutes) ({ items, cut } = S.shorten(items, db().exercises, minutes, S.minutesPerSet(db().workouts, db().workout_sets)));
  const w = { id: uid(), routine_id: r?.id || null, title: r?.name || 'Open session', started_at: started.toISOString(), finished_at: when ? new Date(+when + L.HOUR).toISOString() : null, notes: '', items, skipped: cut };
  store.put('workouts', w);
  const now = L.gymDay(Date.now());
  if (!when && restDays().has(now)) setRest(now, false);
  openWorkout(w.id);
}
function shortSheet(id, minutes = 30) {
  const r = byId('routines', id), pace = S.minutesPerSet(db().workouts, db().workout_sets);
  const { items, cut } = S.shorten(planOf(r).items, db().exercises, minutes, pace);
  openSheet(`<h2 tabindex="-1" autofocus>Short on time?</h2><div class="seg">${[20, 30, 45].map((m) => `<button data-act="short" data-id="${id}" data-m="${m}" aria-pressed="${m === minutes}">${m} min</button>`).join('')}</div>
    <ul class="plain">${items.map((i) => `<li><b>${esc(ex(i.exercise_id).name)}</b> ${i.reps.length} set${i.reps.length > 1 ? 's' : ''}</li>`).join('')}</ul>
    <p class="muted">Based on your usual ${pace.toFixed(1)} minutes a set.${cut.length ? ` ${cut.length} exercise${cut.length > 1 ? 's' : ''} left for next time.` : ''}</p>
    <button class="primary wide" data-act="start" data-id="${id}" data-m="${minutes}">Start ${minutes} minute session</button><button class="ghost wide" data-act="close-sheet">Cancel</button>`);
}
function openWorkout(id) { ui.workoutId = id; ui.open = null; keepAwake(); render(); scrollTo(0, 0); }

/* ---------- workout ---------- */

function rowsFor(w, idx) {
  const item = w.items[idx];
  const own = setsOf(w.id).filter((s) => s.exercise_id === item.exercise_id && s.kind === 'work');
  const tip = tipFor(item, w.id), { bar_weight } = ex(item.exercise_id);
  const n = Math.max(item.reps.length, ...own.map((s) => s.position + 1));
  let carry = null;
  const rows = Array.from({ length: n }, (_, i) => {
    const done = own.find((s) => s.position === i);
    const d = drafts[`${w.id}:${item.exercise_id}:${i}`] || {};
    const weight = d.w ?? (done ? added(done) : null) ?? (tip.weights[i] == null ? null : added({ weight: tip.weights[i], bar: bar_weight })) ?? carry ?? '';
    const reps = d.r ?? done?.reps ?? item.reps[i] ?? item.reps[item.reps.length - 1] ?? 10;
    if (done || d.w != null) carry = weight;
    return { i, done, weight, reps };
  });
  return { rows, tip, own };
}

function viewWorkout(w) {
  const past = !!w.finished_at;
  const blocks = w.items.map((_, i) => rowsFor(w, i));
  let open = ui.open;
  if (open == null) { open = blocks.findIndex((b) => b.rows.some((r) => !r.done)); if (open < 0) open = 0; }
  const doneSets = blocks.reduce((t, b) => t + b.rows.filter((r) => r.done).length, 0), all = blocks.reduce((t, b) => t + b.rows.length, 0);
  return `<header class="wo-head"><button class="ghost" data-act="leave">Back</button><div><h1>${esc(w.title)}</h1><p class="muted">${day(w.started_at)} · ${doneSets} of ${all} sets</p></div></header>
    <div class="progress ${colorOf(w)}"><b style="width:${all ? (doneSets / all) * 100 : 0}%"></b></div>
    ${w.items.map((item, i) => exerciseCard(w, item, i, blocks[i], i === open)).join('')}
    <button class="wide ghost" data-act="add-ex">Add exercise</button>
    <label class="field"><span>Notes</span><textarea data-field="notes" rows="2" placeholder="Sleep, energy, anything that hurt">${esc(w.notes)}</textarea></label>
    ${past ? '<button class="primary wide" data-act="close-past">Save changes</button><button class="danger wide" data-act="delete-workout">Delete session</button>'
      : '<button class="primary wide" data-act="finish">Finish session</button><button class="danger wide" data-act="delete-workout">Discard session</button>'}`;
}

function exerciseCard(w, item, idx, { rows, tip }, open) {
  const e = ex(item.exercise_id);
  const done = rows.filter((r) => r.done).length;
  const sessions = L.exerciseSessions(e.id, db().workouts, db().workout_sets, w.id).filter((s) => new Date(s.workout.started_at) < new Date(w.started_at));
  const last = sessions[sessions.length - 1];
  const head = `<button class="ex-head" data-act="open-ex" data-i="${idx}" aria-expanded="${open}"><span>${esc(e.name)}</span><small class="num ${done === rows.length ? 'all' : ''}">${done === rows.length ? 'Done' : `${done}/${rows.length}`}</small></button>`;
  if (!open) return `<article class="ex">${head}</article>`;
  const cur = rows.find((r) => !r.done) || rows[rows.length - 1];
  const arrow = { up: '▲', down: '▼', hold: '=', new: '+' }[tip.move];
  const warm = !['bodyweight', 'assisted'].includes(e.equipment) && (idx === 0 || e.equipment === 'barbell') && !done ? L.warmups((parseNum(rows[0]?.weight) ?? NaN) + e.bar_weight, e.bar_weight, e.increment) : [];
  return `<article class="ex open">${head}
    ${machineRow(e)}
    <label class="setup"><span>Setup</span><input data-field="setup" data-id="${e.id}" maxlength="300" autocomplete="off" placeholder="Seat height, pin, grip" value="${esc(e.setup)}"></label>
    ${e.cue ? `<p class="cue">${esc(e.cue)}</p>` : ''}
    <p class="tip-line"><b class="${tip.move}">${arrow}</b> ${esc(tip.why)}</p>
    ${tip.odd ? `<p class="notice">Last time has a set at ${kg(tip.odd.set.weight)} kg that looks like a slip, so I used ${kg(tip.odd.used)} kg instead.<br><button class="link" data-act="fix-odd" data-id="${tip.odd.set.workout_id}">Fix it</button><button class="link" data-act="odd-ok" data-id="${tip.odd.set.id}">It was right</button></p>` : ''}
    ${last ? `<p class="muted">Last (${day(last.workout.started_at, { day: 'numeric', month: 'short' })})${e.bar_weight ? ', added to bar' : ''}: ${last.sets.map((s) => `${kg(added(s))} × ${s.reps}`).join(', ')}</p>` : e.known_best ? `<p class="muted">Your best before tracking: about ${kg(e.known_best)} kg</p>` : ''}
    ${warm.length ? `<p class="muted">Warm-up: ${warm.map((s) => `${e.bar_weight && s.weight <= e.bar_weight ? 'bar only' : kg(s.weight - e.bar_weight)} × ${s.reps}`).join(', ')}</p>` : ''}
    ${!e.bar_weight && ['cable', 'machine', 'assisted'].includes(e.equipment) ? `<p class="load-total">${e.stack?.length ? `Steps: ${e.stack.length > 6 ? `${e.stack.slice(0, 3).map(Number).map(kg).join(', ')} … ${kg(Number(e.stack.at(-1)))}` : e.stack.map(Number).map(kg).join(', ')} kg` : ''} <button data-act="stack" data-id="${e.id}">${e.stack?.length ? 'Change' : 'Set machine weights'}</button></p>` : ''}
    <div class="load-slot">${loadView(e, parseNum(cur.weight) ?? 0, cur.done?.bar ?? e.bar_weight)}</div>
    <div class="sets">
      <div class="set-row labels"><span>Set</span><span>${{ assisted: 'Help, kg', bodyweight: 'Added, kg' }[e.equipment] || (e.bar_weight ? (e.equipment === 'barbell' ? 'Added to bar, kg' : 'Added, kg') : 'Weight, kg')}</span><span>Reps</span><span></span></div>
      ${rows.map((r) => `<div class="set-row ${r.done ? 'done' : ''}" data-ex="${idx}" data-set="${r.i}"><span class="num">${r.i + 1}</span>
        ${stepper('w', r.weight, 'decimal', `Set ${r.i + 1} weight`)}${stepper('r', r.reps, 'numeric', `Set ${r.i + 1} reps`)}
        <button class="tick" data-act="tick" aria-pressed="${!!r.done}" aria-label="Set ${r.i + 1} done">✓</button></div>`).join('')}
    </div>
    <div class="ex-tools"><button data-act="add-set" data-i="${idx}">Add set</button><button data-act="drop-set" data-i="${idx}">Remove set</button><button data-act="swap-ex" data-i="${idx}">Swap</button><button data-act="drop-ex" data-i="${idx}">Remove</button></div>
  </article>`;
}
function machineRow(e) {
  const photo = photos.get(e.id), art = drawing(e), name = machineName(e);
  return `<button class="machine" data-act="machine" data-id="${e.id}">${photo ? `<img class="photo" src="${photo}" alt="">` : art ? `<img class="art" src="${art}" alt="">` : ''}<span>${esc(name || 'Add machine name')}<small>${photo ? 'Your photo' : art ? 'See it bigger or add a photo' : 'Add a photo'}</small></span></button>`;
}
function saveMachineName(el) {
  const e = byId('exercises', el.dataset.id), v = el.value.trim();
  if (e && v !== machineName(e)) store.put('exercises', { ...e, machine: v });
}
const CAPTIONS = { Plank: 'Hold this position', 'Side plank': 'Hold this position', "Farmer's carry": 'Walk with a weight in each hand' };
function machineSheet(id) {
  const e = ex(id), photo = photos.get(id), art = drawing(e), note = setupNote(e);
  openSheet(`<h2>${esc(e.name)}</h2>
    ${photo ? `<img class="big photo" src="${photo}" alt="Your photo of the machine">` : ''}
    ${art ? `<figure><img class="big art" src="${art}" alt="Drawing of ${esc(e.name)}"><figcaption>${CAPTIONS[e.art || e.name] || 'The two ends of the movement'}</figcaption></figure>` : ''}
    ${note ? `<p class="muted">${note}</p>` : ''}
    <label class="field"><span>Machine name</span><input data-field="machine" data-id="${id}" maxlength="80" value="${esc(machineName(e))}" placeholder="Brand or number on the machine"></label>
    <label class="upload"><input type="file" accept="image/*" data-field="photo" data-id="${id}"><span>${photo ? 'Replace photo' : 'Take or choose a photo'}</span></label>
    ${photo ? `<button class="danger wide" data-act="drop-photo" data-id="${id}">Remove photo</button>` : ''}
    <button class="primary wide" data-act="close-sheet">Done</button>`);
}
const stepper = (f, v, mode, label) => `<span class="stepper"><button data-act="step" data-f="${f}" data-d="-1" aria-label="${label} down" tabindex="-1">−</button><input data-f="${f}" inputmode="${mode}" value="${esc(v)}" aria-label="${label}" autocomplete="off"><button data-act="step" data-f="${f}" data-d="1" aria-label="${label} up" tabindex="-1">+</button></span>`;

function rowContext(el) {
  const row = el.closest('.set-row');
  const w = byId('workouts', ui.workoutId), item = w.items[+row.dataset.ex], i = +row.dataset.set;
  return { row, w, item, i, key: `${w.id}:${item.exercise_id}:${i}`, e: ex(item.exercise_id), wEl: $('input[data-f=w]', row), rEl: $('input[data-f=r]', row), done: setsOf(w.id).find((s) => s.exercise_id === item.exercise_id && s.position === i && s.kind === 'work') };
}
function rowChanged(c) {
  drafts[c.key] = { w: c.wEl.value, r: c.rEl.value };
  saveDrafts();
  const slot = $('.load-slot', c.row.closest('.ex'));
  const bar = c.done?.bar ?? c.e.bar_weight;
  if (slot) slot.innerHTML = loadView(c.e, parseNum(c.wEl.value) ?? 0, bar);
  if (c.done) {
    const plates = parseNum(c.wEl.value), reps = Math.round(parseNum(c.rEl.value) || 0);
    if (validSet(plates, reps)) store.put('workout_sets', { ...c.done, weight: round2(plates + bar), bar, reps });
  }
}
const validSet = (weight, reps) => weight != null && weight >= 0 && weight <= 2000 && reps >= 1 && reps <= 200;

function askOdd(c, odd, total) {
  openSheet(`<h2 tabindex="-1" autofocus>Does this look right?</h2><p><b>${esc(c.e.name)}: ${kg(total)} kg${c.e.bar_weight ? ' with the bar' : ''}, ${esc(c.rEl.value)} reps</b></p><p>${esc(odd.text)}</p>
    <button class="primary wide" data-act="odd-fix" data-ex="${c.row.dataset.ex}" data-set="${c.i}" data-f="${odd.what === 'reps' ? 'r' : 'w'}">Let me fix it</button><button class="ghost wide" data-act="odd-log" data-ex="${c.row.dataset.ex}" data-set="${c.i}">It's right, log it</button>`);
}
const rowAt = (el) => $(`.set-row[data-ex="${el.dataset.ex}"][data-set="${el.dataset.set}"]`);
function tick(el, sure = false) {
  const c = rowContext(el);
  if (c.done) { store.del('workout_sets', c.done.id); return render(); }
  const plates = parseNum(c.wEl.value), reps = Math.round(parseNum(c.rEl.value) || 0), bar = c.e.bar_weight;
  if (!validSet(plates, reps)) { (plates == null ? c.wEl : c.rEl).focus(); return toast(plates == null ? `Enter the weight first. Use 0 for ${bar ? 'the bar on its own' : 'bodyweight'}.` : 'Check the weight and reps.'); }
  const past = !!c.w.finished_at, total = round2(plates + bar);
  const odd = !sure && S.oddSet({ weight: total, bar, reps, position: c.i, target: c.item.reps[c.i] ?? c.item.reps.at(-1) }, c.e, S.trusted(sessionsOf(c.e.id, c.w.id), c.e).sessions, setsOf(c.w.id).filter((s) => s.exercise_id === c.e.id).sort((a, b) => a.position - b.position));
  if (odd) return askOdd(c, odd, total);
  const set = { id: uid(), workout_id: c.w.id, exercise_id: c.item.exercise_id, position: c.i, weight: total, bar, reps, checked: sure, kind: 'work', done_at: past ? c.w.started_at : new Date().toISOString() };
  const records = past ? [] : L.findRecords(set, db().workout_sets, c.e);
  store.put('workout_sets', set);
  delete drafts[c.key];
  saveDrafts();
  ui.open = +c.row.dataset.ex;
  const { rows } = rowsFor(c.w, ui.open);
  if (rows.every((r) => r.done)) ui.open = null;
  if (!past) startTimer(c.item.rest || 90);
  if (records.length) { toast(`<b>New record</b>${records.map((r) => `<span>${esc(r.label)}: ${esc(r.value)}</span>`).join('')}`, 'pr'); if (prefs().vibrate) navigator.vibrate?.([60, 40, 60]); }
  render();
}

function recordsIn(w) {
  const all = db().workout_sets, out = [];
  for (const s of setsOf(w.id)) {
    const prior = all.filter((p) => p.exercise_id === s.exercise_id && (p.workout_id === w.id ? p.position < s.position : p.done_at < s.done_at));
    for (const r of L.findRecords(s, prior, ex(s.exercise_id))) out.push({ ...r, exercise: ex(s.exercise_id).name });
  }
  // Keep the best of each kind per exercise: later sets overwrite earlier ones.
  return [...new Map(out.map((r) => [`${r.exercise}|${r.kind}`, r])).values()];
}
function finish(w) {
  const sets = setsOf(w.id);
  if (!sets.length) return toast('Tick at least one set, or discard the session.');
  const done = { ...w, skipped: S.missedIn(w, sets).filter((id) => byId('routines', w.routine_id)?.items.some((i) => i.exercise_id === id)), finished_at: new Date().toISOString() };
  store.put('workouts', done);
  clearDrafts(w.id);
  stopTimer();
  ui.workoutId = null; ui.tab = 'today';
  render();
  const prs = recordsIn(done), mins = Math.round((new Date(done.finished_at) - new Date(done.started_at)) / 60e3);
  openSheet(`<h2>Session done</h2><div class="tiles">${tile('Time', mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60}` : mins, 'min')}${tile('Sets', L.workSets(sets).length)}${tile('Volume', kg(Math.round(lifted(sets))), 'kg')}</div>
    ${done.skipped.length ? `<p>You didn't get to ${esc(listOf(done.skipped.map((id) => ex(id).name.toLowerCase())))}. ${done.skipped.length > 1 ? 'They' : 'It'} will come up right after your heavy lifts next time.</p><button class="ghost wide" data-act="no-carry" data-id="${done.id}">Don't carry over</button>` : ''}
    ${prs.length ? `<h3>Records</h3><ul class="plain">${prs.map((r) => `<li><b>${esc(r.exercise)}</b> ${esc(r.label[0].toLowerCase() + r.label.slice(1))}: ${esc(r.value)}</li>`).join('')}</ul>` : ''}
    <button class="primary wide" data-act="close-sheet">Close</button>`);
}
const clearDrafts = (id) => { for (const k of Object.keys(drafts)) if (k.startsWith(id)) delete drafts[k]; saveDrafts(); };
// Machine help is not weight lifted.
const lifted = (sets) => L.volume(sets.filter((s) => ex(s.exercise_id).equipment !== 'assisted'));
const tile = (label, value, unit = '', sub = '') => `<div class="tile"><small>${label}</small><strong>${value}<em>${unit}</em></strong>${sub}</div>`;

/* ---------- rest timer ---------- */

let timer = null, audio = null, wake = null;
function startTimer(seconds) {
  timer = { end: Date.now() + seconds * 1000, total: seconds };
  if (prefs().sound) { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); }
  paintTimer();
}
function stopTimer() { timer = null; timerEl.hidden = true; }
function paintTimer() {
  if (!timer) return;
  const left = Math.ceil((timer.end - Date.now()) / 1000);
  if (left <= 0) {
    stopTimer();
    if (prefs().vibrate) navigator.vibrate?.([200, 100, 200]);
    if (prefs().sound) beep();
    return toast('Rest over. Next set.');
  }
  if (timerEl.hidden || !timerEl.firstChild) {
    timerEl.hidden = false;
    timerEl.innerHTML = '<b></b><button data-act="timer" data-d="-15">−15</button><strong class="num"></strong><button data-act="timer" data-d="15">+15</button><button data-act="timer" data-d="0">Skip</button>';
  }
  $('strong', timerEl).textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('b', timerEl).style.width = `${Math.min(100, (left / timer.total) * 100)}%`;
}
setInterval(paintTimer, 250);
function beep() {
  if (!audio) return;
  [0, 0.22, 0.44].forEach((t) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; o.connect(g).connect(audio.destination);
    g.gain.setValueAtTime(0.25, audio.currentTime + t);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + t + 0.18);
    o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.2);
  });
}
async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.workoutId) keepAwake(); });

/* ---------- progress ---------- */

function viewProgress() {
  const tabs = `<div class="seg">${[['lifts', 'Lifts'], ['history', 'History']].map(([k, t]) => `<button data-act="progress" data-v="${k}" aria-pressed="${ui.progress === k}">${t}</button>`).join('')}</div>`;
  return `<h1>Progress</h1>${tabs}${ui.progress === 'lifts' ? viewLifts() : viewHistory()}`;
}
function viewLifts() {
  const logged = db().exercises.filter((e) => db().workout_sets.some((s) => s.exercise_id === e.id));
  if (!logged.length) return '<p class="empty">Finish a session and your lifts show up here.</p>';
  if (!logged.some((e) => e.id === ui.liftId)) ui.liftId = logged[0].id;
  const e = ex(ui.liftId), ss = L.exerciseSessions(e.id, db().workouts, db().workout_sets);
  const normal = !['assisted', 'bodyweight'].includes(e.equipment);
  const views = e.equipment === 'assisted' ? { low: ['Least help', 'low', 'kg'], reps: ['Most reps', 'bestReps', 'reps'] }
    : e.equipment === 'bodyweight' ? { reps: ['Most reps', 'bestReps', 'reps'], top: ['Added weight', 'top', 'kg'] }
      : { e1rm: ['Estimated 1RM', 'best1rm', 'kg'], top: ['Heaviest set', 'top', 'kg'], volume: ['Volume', 'volume', 'kg'] };
  const view = views[ui.liftView] ? ui.liftView : Object.keys(views)[0];
  const [label, field, unit] = views[view];
  const mostReps = Math.max(...ss.map((s) => s.bestReps));
  const best = Math.max(...ss.map((s) => s.best1rm)), top = Math.max(...ss.map((s) => s.top));
  const week = L.weeklySets(db().exercises, db().workout_sets);
  return `<section><label class="field"><span>Exercise</span><select data-field="lift">${logged.sort((a, b) => a.name.localeCompare(b.name)).map((x) => `<option value="${x.id}" ${x.id === e.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <div class="tiles">${normal ? tile('Heaviest set', kg(top), 'kg') + tile('Est. 1RM', Math.round(best), 'kg') : (e.equipment === 'assisted' ? tile('Least help', kg(Math.min(...ss.map((s) => s.low))), 'kg') : tile('Most added', kg(top), 'kg')) + tile('Most reps', mostReps)}${tile('Sessions', ss.length)}</div>
    <div class="seg small">${Object.entries(views).map(([k, [t]]) => `<button data-act="lift-view" data-v="${k}" aria-pressed="${view === k}">${t}</button>`).join('')}</div>
    <h3>${label}, ${unit} per session</h3>${lineChart(ss.map((s) => ({ t: +new Date(s.workout.started_at), v: s[field] })), { unit, label })}
    <details><summary>Every session</summary><table><tr><th>Date</th><th>Sets</th>${normal ? '<th>1RM</th>' : ''}</tr>${[...ss].reverse().map((s) => `<tr><td>${day(s.workout.started_at, { day: 'numeric', month: 'short' })}</td><td>${s.sets.map((x) => `${kg(x.weight)}×${x.reps}`).join(', ')}</td>${normal ? `<td>${Math.round(s.best1rm)}</td>` : ''}</tr>`).join('')}</table></details>
    ${ss.some((s) => s.sets.some((x) => x.bar)) ? '<p class="muted">Weights here include the bar.</p>' : ''}${normal ? '<p class="muted">Estimated 1RM is a calculation from your sets, not a weight to go and try.</p>' : ''}</section>
    <section><h2>Working sets this week</h2>${barRows(MUSCLES.map((m) => ({ label: m, value: week.get(m) || 0 })).filter((r) => r.value), '') || ''}<p class="muted">Around 10 to 20 hard sets a week per muscle suits most people. Direct sets only; presses also work your triceps and rows your biceps.</p></section>`;
}
function viewHistory() {
  const done = db().workouts.filter((w) => w.finished_at).sort((a, b) => new Date(b.started_at) - new Date(a.started_at));
  const today = L.gymDay(Date.now());
  const start = L.addDays(today, -83);
  const map = new Map(done.map((w) => [L.gymDay(w.started_at), w]));
  const cells = Array.from({ length: 84 }, (_, i) => { const d = L.addDays(start, i), w = map.get(d); const off = !w && restDays().has(d); return `<i class="${w ? colorOf(w) : off ? 'rest' : ''}" title="${day(`${d}T12:00`)}${w ? `: ${esc(w.title)}` : off ? ': Rest day' : ''}"></i>`; }).join('');
  return `<section><h2>Last 12 weeks</h2><div class="heat">${cells}</div><p class="legend">${routines().map((r) => `<span><i class="chip ${safeColor(r.color)}"></i>${esc(r.name)}</span>`).join('')}</p></section>
    <section><div class="row"><h2>Sessions</h2>${coach ? '' : '<button class="ghost" data-act="past">Add a past one</button>'}</div>
    ${done.length ? `<div class="list">${done.slice(0, ui.more || 20).map((w) => { const s = setsOf(w.id); return `<button data-act="resume" data-id="${w.id}"><i class="chip ${colorOf(w)}"></i><span>${esc(w.title)}<small>${day(w.started_at)}</small></span><small class="num">${L.workSets(s).length} sets<br>${kg(Math.round(lifted(s)))} kg</small></button>`; }).join('')}</div>${done.length > (ui.more || 20) ? '<button class="ghost wide" data-act="more">Show more</button>' : ''}` : `<p class="empty">No sessions yet.${coach ? '' : ' You can add recent ones from memory.'}</p>`}</section>`;
}

/* ---------- body ---------- */

function viewBody() {
  const rows = [...db().body_entries].sort((a, b) => (a.measured_on < b.measured_on ? -1 : 1));
  const has = (k) => rows.filter((r) => r.metrics[k] != null);
  const tiles = METRICS.filter((m) => m.group === 'Main numbers' && has(m.key).length).map((m) => {
    const r = has(m.key), now = r[r.length - 1].metrics[m.key], before = r[r.length - 2]?.metrics[m.key];
    const d = before == null ? null : Math.round((now - before) * 10) / 10;
    const good = d && m.better ? (Math.sign(d) === m.better ? 'good' : 'bad') : '';
    return tile(m.label, now, m.unit, d == null ? '' : `<span class="delta ${good}">${d > 0 ? '+' : ''}${d} since ${day(`${r[r.length - 2].measured_on}T12:00`, { day: 'numeric', month: 'short' })}</span>`);
  }).join('');
  const avail = METRICS.filter((m) => has(m.key).length);
  const metric = avail.find((m) => m.key === ui.metric) || avail[0];
  const scans = rows.filter((r) => r.source === 'scan');
  const buttons = coach ? '' : '<div class="two"><button class="primary" data-act="body" data-source="scan">Add Evolt scan</button><button class="ghost" data-act="body" data-source="scale">Weigh-in</button></div><button class="ghost wide" data-act="body" data-source="tape">Tape measurements</button>';
  if (!rows.length) return `<h1>Body</h1><p class="empty">${coach ? 'No scans or weigh-ins yet.' : 'Add your Evolt 360 results after your first scan. Until then, a weekly weigh-in is a good start.'}</p>${buttons}`;
  return `<h1>Body</h1><div class="tiles">${tiles}</div>${buttons}
    <section><label class="field"><span>Chart</span><select data-field="metric">${avail.map((m) => `<option value="${m.key}" ${m === metric ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
      ${lineChart(has(metric.key).map((r) => ({ t: +new Date(`${r.measured_on}T12:00`), v: r.metrics[metric.key], note: r.source })), { unit: metric.unit, label: metric.label })}</section>
    ${scans.length ? scanReport(scans) : ''}
    <section><h2>Entries</h2><div class="list">${[...rows].reverse().map((r) => `<button ${coach ? '' : 'data-act="edit-body"'} data-id="${r.id}"><span>${{ scan: 'Evolt scan', scale: 'Weigh-in', tape: 'Tape' }[r.source]}<small>${day(`${r.measured_on}T12:00`, { day: 'numeric', month: 'short', year: 'numeric' })}</small></span><small class="num">${r.metrics.weight != null ? `${r.metrics.weight} kg` : `${Object.keys(r.metrics).length} values`}</small></button>`).join('')}</div></section>`;
}
function scanReport(scans) {
  const b = scans[scans.length - 1], a = scans[scans.length - 2];
  const gaps = L.imbalances(b.metrics);
  const lines = a ? L.readScanChange(a.metrics, b.metrics) : ['This is your baseline. The next scan shows the change, ideally 6 to 8 weeks later.'];
  for (const g of gaps) if (g.weaker && g.pct >= 5) lines.push(`Your ${g.weaker} ${g.part} has ${g.pct.toFixed(0)}% less lean mass. ${g.part === 'arm' ? 'Use dumbbells or single-arm cables, start with the weaker side and match its reps.' : 'Add 2 sets of a single-leg lift, starting with the weaker side.'}`);
  const shown = a ? METRICS.filter((m) => a.metrics[m.key] != null && b.metrics[m.key] != null) : [];
  return `<section><h2>What your scan says</h2><ul class="plain">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>
    ${shown.length ? `<details><summary>Compare last two scans</summary><table><tr><th></th><th>${day(`${a.measured_on}T12:00`, { day: 'numeric', month: 'short' })}</th><th>${day(`${b.measured_on}T12:00`, { day: 'numeric', month: 'short' })}</th><th>Change</th></tr>${shown.map((m) => { const d = Math.round((b.metrics[m.key] - a.metrics[m.key]) * 10) / 10; return `<tr><td>${m.label}</td><td>${a.metrics[m.key]}</td><td>${b.metrics[m.key]}</td><td>${d > 0 ? '+' : ''}${d}</td></tr>`; }).join('')}</table></details>` : ''}
    <p class="muted">Body scanners estimate, so watch the trend. Scan at the same time of day, before training, with similar food and water.</p></section>`;
}
function bodySheet(source, entry) {
  const groups = source === 'scan' ? ['Main numbers', 'More from the scan', 'Lean mass by limb', 'Fat mass by limb'] : source === 'tape' ? ['Tape measure'] : null;
  const inputs = (ms) => `<div class="grid2">${ms.map((m) => `<label class="field"><span>${m.label}${m.unit ? `, ${m.unit}` : ''}</span><input name="${m.key}" inputmode="decimal" autocomplete="off" value="${entry?.metrics[m.key] ?? ''}"></label>`).join('')}</div>`;
  openSheet(`<form data-form="body" data-source="${source}" data-id="${entry?.id || ''}"><h2>${{ scan: 'Evolt 360 scan', scale: 'Weigh-in', tape: 'Tape measurements' }[source]}</h2>
    ${source === 'scan' ? '<p class="muted">Fill in what your report shows and leave the rest blank.</p>' : ''}
    <label class="field"><span>Date</span><input type="date" name="date" required value="${entry?.measured_on || L.isoDate(new Date())}"></label>
    ${groups ? groups.map((g, i) => (i ? `<details><summary>${g}</summary>${inputs(METRICS.filter((m) => m.group === g))}</details>` : inputs(METRICS.filter((m) => m.group === g)))).join('') : inputs([METRICS[0]])}
    <label class="field"><span>Notes</span><input name="notes" value="${esc(entry?.notes)}"></label>
    <button class="primary wide">Save</button>${entry ? `<button type="button" class="danger wide" data-act="delete-body" data-id="${entry.id}">Delete</button>` : ''}<button type="button" class="ghost wide" data-act="close-sheet">Cancel</button></form>`);
}

/* ---------- plan and settings ---------- */

function routineRow(x) {
  return `<button data-act="edit-routine" data-id="${x.id}"><i class="chip ${safeColor(x.color)}"></i><span>${esc(x.name)}<small>${x.items.length} exercises, ${x.items.reduce((t, i) => t + i.reps.length, 0)} sets${x.made_by ? `. By ${esc(x.made_by)}` : ''}</small></span><small>${canEdit(x) ? 'Edit' : 'View'}</small></button>`;
}
function viewPlan() {
  const r = ui.routineId && byId('routines', ui.routineId);
  if (r) return canEdit(r) ? editRoutine(r) : readRoutine(r);
  const p = prefs(), extra = routines().filter((x) => x.in_rotation === false);
  const mine = coach ? `${esc(ownerName())}'s rotation` : 'Your rotation';
  return `<h1>Plan</h1>
    ${coach ? '<section><button class="primary wide" data-act="new-routine">Build a session</button></section>' : ''}
    <section><h2>${mine}</h2><div class="list">${routines().filter(rotates).map(routineRow).join('')}</div>${coach ? '' : '<p class="muted">Whichever one you did longest ago comes up next, with a rest day suggested after six in a row.</p>'}</section>
    <section><h2>Extra sessions</h2>${extra.length ? `<div class="list">${extra.map(routineRow).join('')}</div>` : ''}<p class="muted">${coach ? `Sessions you build show up here and on ${esc(ownerName())}'s Today screen.` : 'These wait on your Today screen without joining the rotation.'}</p>${coach ? '' : '<button class="ghost wide" data-act="new-routine">Build a session</button>'}</section>
    <section><h2>Exercise library</h2><p class="muted">${catalogue().length} exercises with their machines. Look one up or add it to a session.</p><button class="ghost wide" data-act="library">Browse exercises</button></section>
    ${coach ? '' : `<section><h2>Settings</h2><label class="switch"><input type="checkbox" data-field="sound" ${p.sound ? 'checked' : ''}><span>Beep when rest is over</span></label><label class="switch"><input type="checkbox" data-field="vibrate" ${p.vibrate ? 'checked' : ''}><span>Vibrate (Android only)</span></label></section>`}
    <section>${coach ? '' : '<h2>Your data</h2><div class="two"><button class="ghost" data-act="export-csv">Sets as CSV</button><button class="ghost" data-act="export-json">Full backup</button></div>'}${DEMO ? '' : '<button class="danger wide" data-act="signout">Sign out</button>'}<p class="muted credit">Exercise drawings by <a href="https://github.com/everkinetic/data" target="_blank" rel="noopener">Everkinetic</a>, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>, edited.</p></section>`;
}
function editRoutine(r) {
  return `<header class="wo-head"><button class="ghost" data-act="plan-back">Back</button><div><h1>${esc(r.name)}</h1></div></header>
    ${r.made_by && !coach ? `<p class="muted">Built by ${esc(r.made_by)}.</p>` : ''}
    <label class="field"><span>Name</span><input data-field="routine-name" maxlength="80" value="${esc(r.name)}"></label>
    ${coach ? '' : `<label class="switch"><input type="checkbox" data-field="in-rotation" ${rotates(r) ? 'checked' : ''}><span>Include in my rotation</span></label>`}
    ${r.items.map((it, i) => `<article class="ex plan"><div class="row"><b>${esc(ex(it.exercise_id).name)}</b><span><button class="ghost" data-act="move" data-i="${i}" data-d="-1" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button><button class="ghost" data-act="move" data-i="${i}" data-d="1" aria-label="Move down" ${i < r.items.length - 1 ? '' : 'disabled'}>↓</button></span></div>
      <div class="grid2"><label class="field"><span>Reps per set</span><input data-field="reps" data-i="${i}" value="${it.reps.join(', ')}"></label><label class="field"><span>Rest, seconds</span><input data-field="rest" data-i="${i}" inputmode="numeric" value="${it.rest}"></label></div>
      <div class="ex-tools"><button data-act="machine" data-id="${it.exercise_id}">Machine</button>${coach ? '' : `<button data-act="edit-ex" data-id="${it.exercise_id}">Edit exercise</button>`}<button data-act="plan-drop" data-i="${i}">Remove</button></div></article>`).join('') || '<p class="empty">No exercises yet.</p>'}
    <button class="${r.items.length ? 'ghost' : 'primary'} wide" data-act="plan-add">Add exercise</button>
    <button class="danger wide" data-act="delete-routine">Delete session</button>`;
}
function readRoutine(r) {
  return `<header class="wo-head"><button class="ghost" data-act="plan-back">Back</button><div><h1>${esc(r.name)}</h1><p class="muted">View only</p></div></header>
    <div class="list">${r.items.map((it) => { const s = L.exerciseSessions(it.exercise_id, db().workouts, db().workout_sets).at(-1); return exerciseLine(it.exercise_id, `${it.reps.join(', ')} reps, ${it.rest} s rest`, s ? `Last: ${s.sets.map((x) => `${kg(x.weight)} × ${x.reps}`).join(', ')}` : 'Not logged yet'); }).join('')}</div>
    <button class="ghost wide" data-act="copy-routine" data-id="${r.id}">Copy into a new session</button>`;
}
const exerciseLine = (id, a, b) => { const e = ex(id), pic = photos.get(id) || drawing(e); return `<button data-act="info" data-id="${id}">${pic ? `<img class="mini ${photos.get(id) ? 'photo' : 'art'}" src="${pic}" alt="">` : '<i class="mini"></i>'}<span>${esc(e.name)}<small>${a}</small>${b ? `<small>${b}</small>` : ''}</span></button>`; };
// What someone else sees when they open a logged session.
function readWorkout(w) {
  const sets = setsOf(w.id), ids = [...new Set([...w.items.map((i) => i.exercise_id), ...sets.map((s) => s.exercise_id)])];
  return `<header class="wo-head"><button class="ghost" data-act="leave">Back</button><div><h1>${esc(w.title)}</h1><p class="muted">${day(w.started_at)} · ${L.workSets(sets).length} sets · ${kg(Math.round(lifted(sets)))} kg${w.finished_at ? '' : ' · in progress'}</p></div></header>
    <div class="list">${ids.map((id) => exerciseLine(id, sets.filter((s) => s.exercise_id === id).sort((a, b) => a.position - b.position).map((s) => `${kg(s.weight)} × ${s.reps}`).join(', ') || 'Skipped', '')).join('')}</div>
    ${sets.some((s) => s.bar) ? '<p class="muted">Weights include the bar.</p>' : ''}
    ${w.notes ? `<h3>Notes</h3><p>${esc(w.notes)}</p>` : ''}`;
}
// Library items get the id "lib:<name>" until they are added, then become a normal exercise.
const libItem = (x) => ({ ...x, id: `lib:${x.name}`, art: x.name, machine: '' });
const lookup = (id) => (id.startsWith('lib:') ? libItem(libraryByName.get(id.slice(4))) : ex(id));
function catalogue() {
  const mine = db().exercises.filter((e) => !e.archived);
  const taken = new Set(db().exercises.flatMap((e) => [e.name.toLowerCase(), (e.art || '').toLowerCase()]));
  return [...mine, ...LIBRARY.filter((x) => !taken.has(x.name.toLowerCase())).map(libItem)];
}
function own(id) {
  if (!id.startsWith('lib:')) return id;
  const { name, muscle, equipment, increment, bar_weight, cue } = libraryByName.get(id.slice(4));
  const there = db().exercises.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (there) { if (there.archived) store.put('exercises', { ...there, archived: false }); return there.id; }
  return store.put('exercises', { id: uid(), name, muscle, equipment, increment, bar_weight, cue, archived: false, machine: '', art: name }).id;
}
const freshItem = (id) => { const e = ex(id), x = libraryByName.get(e.art || e.name); return { exercise_id: id, reps: [...(x?.reps || [12, 10, 8])], rest: x?.rest || 90 }; };

let picker = { q: '', muscle: '' };
function pickExercise(title, act, i = '', muscle = '') {
  picker = { q: '', muscle, act, i };
  const present = new Set(catalogue().map((e) => e.muscle));
  openSheet(`<h2 tabindex="-1" autofocus>${title}</h2>
    <label class="field"><span>Search</span><input type="search" data-field="pick-q" autocomplete="off" placeholder="Exercise or machine"></label>
    <div class="chips">${['', ...MUSCLES.filter((m) => present.has(m))].map((m) => `<button data-act="pick-muscle" data-v="${m}" aria-pressed="${m === muscle}">${m || 'All'}</button>`).join('')}</div>
    <div id="picks"></div>
    ${act === 'browse' ? '' : `<button class="ghost wide" data-act="new-ex" data-then="${act}" data-i="${i}">Create a new exercise</button>`}<button class="ghost wide" data-act="close-sheet">Close</button>`);
  paintPicks();
}
function paintPicks() {
  const words = picker.q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = catalogue().filter((e) => (!picker.muscle || e.muscle === picker.muscle) && words.every((w) => `${e.name} ${machineName(e)} ${e.muscle} ${e.equipment}`.toLowerCase().includes(w)));
  const groups = MUSCLES.map((m) => [m, hits.filter((e) => e.muscle === m).sort((a, b) => a.name.localeCompare(b.name))]).filter(([, es]) => es.length);
  $('#picks').innerHTML = groups.map(([m, es]) => `<h3>${m}</h3><div class="list">${es.map((e) => `<button data-act="${picker.act === 'browse' ? 'info' : 'picked'}" data-then="${picker.act}" data-i="${picker.i}" data-id="${esc(e.id)}">${photos.get(e.id) ? `<img class="mini photo" src="${photos.get(e.id)}" alt="">` : drawing(e) ? `<img class="mini art" src="${drawing(e)}" alt="" loading="lazy">` : '<i class="mini"></i>'}<span>${esc(e.name)}<small>${esc(machineName(e))}</small></span></button>`).join('')}</div>`).join('') || '<p class="empty">Nothing matches. Try fewer words.</p>';
}
function infoSheet(id) {
  const e = lookup(id), photo = photos.get(id), art = drawing(e), note = setupNote(e);
  openSheet(`<h2 tabindex="-1" autofocus>${esc(e.name)}</h2>
    ${photo ? `<img class="big photo" src="${photo}" alt="Your photo of the machine">` : art ? `<figure><img class="big art" src="${art}" alt="Drawing of ${esc(e.name)}"></figure>` : ''}
    <p><b>${esc(machineName(e))}</b></p><p class="muted">Works your ${esc(e.muscle.toLowerCase())}.</p>${e.cue ? `<p>${esc(e.cue)}</p>` : ''}${note ? `<p class="muted">${note}</p>` : ''}${e.setup ? `<p><b>Setup:</b> ${esc(e.setup)}</p>` : ''}
    ${routines().some(canEdit) ? '<h3>Add to a session</h3>' : ''}<div class="list">${routines().filter(canEdit).map((r) => { const has = r.items.some((x) => x.exercise_id === id); return `<button data-act="add-to" data-id="${esc(id)}" data-r="${r.id}" ${has ? 'disabled' : ''}><i class="chip ${safeColor(r.color)}"></i><span>${esc(r.name)}</span><small>${has ? 'Already in' : 'Add'}</small></button>`; }).join('')}</div>
    <button class="ghost wide" data-act="library">Back to library</button><button class="ghost wide" data-act="close-sheet">Close</button>`);
}
function exerciseSheet(e, then = '', i = '') {
  const kinds = ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight', 'assisted'];
  openSheet(`<form data-form="exercise" data-id="${e?.id || ''}" data-then="${then}" data-i="${i}"><h2>${e ? 'Edit exercise' : 'New exercise'}</h2>
    <label class="field"><span>Name</span><input name="name" required maxlength="80" value="${esc(e?.name)}"></label>
    <div class="grid2"><label class="field"><span>Muscle</span><select name="muscle">${MUSCLES.map((m) => `<option ${e?.muscle === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
    <label class="field"><span>Type</span><select name="equipment">${kinds.map((k) => `<option ${e?.equipment === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
    <label class="field"><span>Smallest jump, kg</span><input name="increment" inputmode="decimal" value="${e?.increment ?? 2.5}"></label>
    <label class="field"><span>Bar (added for you), kg</span><input name="bar" inputmode="decimal" value="${e?.bar_weight ?? 0}"></label></div>
    <label class="field"><span>Form reminder</span><input name="cue" value="${esc(e?.cue)}"></label>
    <button class="primary wide">Save</button><button type="button" class="ghost wide" data-act="close-sheet">Cancel</button></form>`);
}
function useExercise(then, id, i) {
  id = own(id);
  const item = freshItem(id);
  if (then === 'plan') { const r = byId('routines', ui.routineId); if (r.items.some((x) => x.exercise_id === id)) return toast('Already in this session.'); store.put('routines', { ...r, items: [...r.items, item] }); }
  else {
    const w = byId('workouts', ui.workoutId);
    if (w.items.some((x) => x.exercise_id === id)) return toast('Already in this session.');
    const items = structuredClone(w.items);
    if (then === 'swap') items[+i] = libraryByName.get(ex(id).art)?.special ? item : { ...items[+i], exercise_id: id }; else items.push(item);
    ui.open = then === 'swap' ? +i : items.length - 1;
    store.put('workouts', { ...w, items });
  }
  sheet.close();
  render();
}
function download(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- actions ---------- */

const patchWorkout = (fn) => { const w = structuredClone(byId('workouts', ui.workoutId)); fn(w); store.put('workouts', w); render(); };
const patchRoutine = (fn, redraw = true) => { const r = structuredClone(byId('routines', ui.routineId)); fn(r); store.put('routines', r); if (redraw) render(); };
const removeSets = (w, exerciseId) => setsOf(w.id).filter((s) => s.exercise_id === exerciseId).forEach((s) => store.del('workout_sets', s.id));

const actions = {
  login: async (el) => {
    el.disabled = true;
    const { error } = await client.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: location.origin + location.pathname } });
    if (error) renderLogin(error.message);
  },
  signout: async () => {
    const waiting = (store?.pending || 0) + (photos?.pending || 0);
    if (waiting && !confirm(`${waiting} changes haven't synced yet and will be lost. Sign out anyway?`)) return;
    store?.clearLocal();
    await photos?.clear();
    drafts = {}; saveDrafts();
    localStorage.removeItem('gym:user');
    localStorage.removeItem('gym:access');
    await client.auth.signOut({ scope: 'local' });
    location.replace(location.pathname);
  },
  tab: (el) => { hideToast(); ui.tab = el.dataset.tab; ui.routineId = null; render(); scrollTo(0, 0); },
  start: (el) => { if (active()) return toast('Finish the session in progress first.'); if (sheet.open) sheet.close(); startWorkout(el.dataset.id, null, +el.dataset.m || 0); },
  short: (el) => (active() ? toast('Finish the session in progress first.') : shortSheet(el.dataset.id, +el.dataset.m || 30)),
  rest: (el) => { setRest(el.dataset.d, !!el.dataset.on); render(); scrollTo(0, 0); },
  'no-carry': (el) => { store.put('workouts', { ...byId('workouts', el.dataset.id), skipped: [] }); sheet.close(); render(); },
  'odd-fix': (el) => { sheet.close(); const i = $(`input[data-f=${el.dataset.f}]`, rowAt(el)); i.focus(); i.select(); },
  'odd-log': (el) => { sheet.close(); tick($('.tick', rowAt(el)), true); },
  'odd-ok': (el) => { store.put('workout_sets', { ...byId('workout_sets', el.dataset.id), checked: true }); render(); },
  'fix-odd': (el) => { ui.returnTo = ui.workoutId; openWorkout(el.dataset.id); },
  stack: (el) => stackSheet(el.dataset.id),
  resume: (el) => (coach ? (ui.workoutId = el.dataset.id, render(), scrollTo(0, 0)) : openWorkout(el.dataset.id)),
  leave: () => { const w = byId('workouts', ui.workoutId); if (w.finished_at && !setsOf(w.id).length) store.del('workouts', w.id); const back = ui.returnTo; ui.returnTo = null; if (back && back !== ui.workoutId && byId('workouts', back)) return openWorkout(back); ui.workoutId = null; wake?.release?.(); render(); },
  'close-past': () => { clearDrafts(ui.workoutId); actions.leave(); },
  'open-ex': (el) => { ui.open = el.getAttribute('aria-expanded') === 'true' ? -1 : +el.dataset.i; render(); },
  step: (el) => {
    const c = rowContext(el), f = el.dataset.f, input = f === 'w' ? c.wEl : c.rEl;
    const now = parseNum(input.value) ?? 0;
    const v = f === 'w' && c.e.stack?.length && !c.e.bar_weight ? (el.dataset.d > 0 ? S.weightUp(c.e, now) : S.weightDown(c.e, now)) : now + el.dataset.d * (f === 'w' ? c.e.increment : 1);
    input.value = Math.max(f === 'w' ? 0 : 1, Math.round(v * 100) / 100);
    rowChanged(c);
  },
  tick: (el) => tick(el),
  'add-set': (el) => { ui.open = +el.dataset.i; patchWorkout((w) => { const it = w.items[ui.open]; it.reps.push(it.reps.at(-1) ?? 10); }); },
  'drop-set': (el) => {
    const w = byId('workouts', ui.workoutId), i = +el.dataset.i, { rows } = rowsFor(w, i), last = rows.at(-1);
    if (rows.length < 2) return toast('Use Remove to take out the whole exercise.');
    if (last.done) { if (!confirm('That set is logged. Delete it?')) return; store.del('workout_sets', last.done.id); }
    ui.open = i;
    patchWorkout((x) => { x.items[i].reps = x.items[i].reps.slice(0, rows.length - 1); });
  },
  'swap-ex': (el) => {
    const w = byId('workouts', ui.workoutId);
    if (setsOf(w.id).some((s) => s.exercise_id === w.items[+el.dataset.i].exercise_id)) return toast('Sets already logged here. Add the other exercise instead.');
    pickExercise('Swap for', 'swap', el.dataset.i, ex(w.items[+el.dataset.i].exercise_id).muscle);
  },
  'drop-ex': (el) => {
    const w = byId('workouts', ui.workoutId), i = +el.dataset.i, id = w.items[i].exercise_id;
    if (setsOf(w.id).some((s) => s.exercise_id === id)) { if (!confirm('This also deletes the sets logged for it today. Remove?')) return; removeSets(w, id); }
    ui.open = null; patchWorkout((x) => { x.items.splice(i, 1); });
  },
  'add-ex': () => pickExercise('Add exercise', 'add'),
  finish: () => finish(byId('workouts', ui.workoutId)),
  'delete-workout': () => { if (!confirm('Delete this session and every set in it? This cannot be undone.')) return; const id = ui.workoutId; clearDrafts(id); stopTimer(); ui.workoutId = null; store.del('workouts', id); render(); },
  timer: (el) => { if (!timer) return; if (el.dataset.d === '0') return stopTimer(); timer.end += el.dataset.d * 1000; timer.total = Math.max(timer.total, (timer.end - Date.now()) / 1000); paintTimer(); },
  progress: (el) => { ui.progress = el.dataset.v; render(); },
  'lift-view': (el) => { ui.liftView = el.dataset.v; render(); },
  more: () => { ui.more = (ui.more || 20) + 30; render(); },
  past: () => openSheet(`<form data-form="past"><h2>Add a past session</h2><label class="field"><span>Session</span><select name="routine">${routines().map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></label><label class="field"><span>Date</span><input type="date" name="date" required max="${L.isoDate(new Date())}" value="${L.addDays(L.gymDay(Date.now()), -1)}"></label><button class="primary wide">Fill in the sets</button><button type="button" class="ghost wide" data-act="close-sheet">Cancel</button></form>`),
  body: (el) => bodySheet(el.dataset.source),
  'edit-body': (el) => { const b = byId('body_entries', el.dataset.id); bodySheet(b.source, b); },
  'delete-body': (el) => { if (!confirm('Delete this entry? This cannot be undone.')) return; store.del('body_entries', el.dataset.id); sheet.close(); render(); },
  'close-sheet': () => { sheet.close(); render(); },
  library: () => pickExercise('Exercise library', 'browse'),
  'pick-muscle': (el) => { picker.muscle = el.dataset.v; for (const b of el.parentNode.children) b.setAttribute('aria-pressed', b === el); paintPicks(); },
  info: (el) => infoSheet(el.dataset.id),
  'add-to': (el) => {
    const r = byId('routines', el.dataset.r), id = own(el.dataset.id);
    if (!r.items.some((x) => x.exercise_id === id)) store.put('routines', { ...r, items: [...r.items, freshItem(id)] });
    infoSheet(id);
  },
  bar: (el) => barSheet(el.dataset.id),
  'pick-bar': (el) => { $('input[name=bar]', sheet).value = el.dataset.v; },
  machine: (el) => (coach ? infoSheet : machineSheet)(el.dataset.id),
  'drop-photo': (el) => { if (!confirm('Remove this photo?')) return; photos.remove(el.dataset.id); machineSheet(el.dataset.id); },
  'edit-routine': (el) => { ui.routineId = el.dataset.id; render(); scrollTo(0, 0); },
  'new-routine': () => openSheet(`<form data-form="routine"><h2>Build a session</h2><label class="field"><span>Name</span><input name="name" required maxlength="80" placeholder="Push day" autocomplete="off"></label><button class="primary wide">Choose exercises</button><button type="button" class="ghost wide" data-act="close-sheet">Cancel</button></form>`),
  'copy-routine': (el) => { const r = byId('routines', el.dataset.id); addRoutine(`${r.name} (copy)`.slice(0, 80), structuredClone(r.items)); },
  'delete-routine': () => { if (!confirm('Delete this session plan? Workouts already logged are kept.')) return; const id = ui.routineId; ui.routineId = null; store.del('routines', id); render(); scrollTo(0, 0); },
  'plan-back': () => { ui.routineId = null; render(); },
  'plan-add': () => pickExercise('Add exercise', 'plan'),
  'plan-drop': (el) => patchRoutine((r) => { r.items.splice(+el.dataset.i, 1); }),
  move: (el) => patchRoutine((r) => { const i = +el.dataset.i, [it] = r.items.splice(i, 1); r.items.splice(i + +el.dataset.d, 0, it); }),
  'edit-ex': (el) => exerciseSheet(ex(el.dataset.id)),
  'new-ex': (el) => exerciseSheet(null, el.dataset.then, el.dataset.i),
  picked: (el) => useExercise(el.dataset.then, el.dataset.id, el.dataset.i),
  'export-json': () => download(`gym-backup-${L.isoDate(new Date())}.json`, 'application/json', JSON.stringify(db(), null, 1)),
  'export-csv': () => {
    // A leading quote stops spreadsheets running a name as a formula.
    const q = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
    const rows = [...db().workout_sets].sort((a, b) => (a.done_at < b.done_at ? -1 : 1)).map((s) => [q(L.gymDay(s.done_at)), q(byId('workouts', s.workout_id)?.title), q(ex(s.exercise_id).name), s.position + 1, s.weight, s.bar || 0, s.reps].join(','));
    download(`gym-sets-${L.isoDate(new Date())}.csv`, 'text/csv', ['Date,Session,Exercise,Set,Total kg,Of which bar kg,Reps', ...rows].join('\n'));
  },
};

function addRoutine(name, items = []) {
  const used = routines(), id = uid();
  store.put('routines', { id, name, items, position: Math.max(0, ...used.map((r) => r.position)) + 1, color: ['green', 'white'].find((c) => !used.some((r) => r.color === c)) || 'green', in_rotation: false, made_by: coach ? coach.myName || 'a friend' : null, created_by: me });
  ui.routineId = id;
  render(); scrollTo(0, 0);
}

document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el && !el.disabled) actions[el.dataset.act]?.(el); });
sheet.addEventListener('cancel', () => setTimeout(render)); // closed with the back gesture or Escape
document.addEventListener('focusin', (e) => { if (e.target.matches('.set-row input')) e.target.select(); });
document.addEventListener('input', (e) => { if (e.target.dataset.field === 'pick-q') { picker.q = e.target.value; paintPicks(); } if (e.target.matches('.set-row input')) rowChanged(rowContext(e.target)); });
document.addEventListener('change', (e) => {
  const el = e.target, f = el.dataset.field;
  if (!f) return;
  if (f === 'lift') { ui.liftId = el.value; render(); }
  else if (f === 'machine') saveMachineName(el);
  else if (f === 'setup') { const e = byId('exercises', el.dataset.id); if (e) store.put('exercises', { ...e, setup: el.value.trim() }); }
  else if (f === 'photo') {
    const file = el.files[0], id = el.dataset.id;
    if (file) shrink(file).then((d) => { const name = $('[data-field=machine]', sheet); if (name) saveMachineName(name); photos.set(id, d); machineSheet(id); render(); }).catch(() => toast("That picture couldn't be opened. Try a JPG or take a new one."));
  }
  else if (f === 'metric') { ui.metric = el.value; render(); }
  else if (f === 'notes') store.put('workouts', { ...byId('workouts', ui.workoutId), notes: el.value });
  else if (f === 'sound' || f === 'vibrate') { const s = db().settings[0]; store.put('settings', { id: s?.id || uid(), data: { ...prefs(), [f]: el.checked } }); }
  else if (f === 'in-rotation') patchRoutine((r) => { r.in_rotation = el.checked; }, false);
  else if (f === 'routine-name') { const v = el.value.trim(); if (v) patchRoutine((r) => { r.name = v; }, false); }
  else if (f === 'rest') patchRoutine((r) => { r.items[+el.dataset.i].rest = Math.min(900, Math.max(10, Math.round(parseNum(el.value) || 90))); }, false);
  else if (f === 'reps') {
    const reps = el.value.split(/[^0-9]+/).map(Number).filter((n) => n >= 1 && n <= 200).slice(0, 12);
    if (!reps.length) return toast('Type reps for each set, like 12, 10, 8.');
    patchRoutine((r) => { r.items[+el.dataset.i].reps = reps; }, false);
    el.value = reps.join(', ');
  }
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target, fd = new FormData(form), kind = form.dataset.form;
  if (kind === 'stack') { const v = S.parseStack(fd.get('stack')); if (!v.length && fd.get('stack').trim()) return toast('Type the weights as numbers, like 5-100 by 5.'); store.put('exercises', { ...byId('exercises', form.dataset.id), stack: v.length ? v : null }); sheet.close(); return render(); }
  if (kind === 'bar') { const v = parseNum(fd.get('bar')); if (v == null || v < 0 || v > 200) return toast('Enter a bar weight between 0 and 200 kg.'); setBar(form.dataset.id, v); sheet.close(); return render(); }
  if (kind === 'routine') { const name = fd.get('name').trim(); if (!name) return; sheet.close(); addRoutine(name); actions['plan-add'](); }
  if (kind === 'past') { sheet.close(); startWorkout(fd.get('routine'), new Date(`${fd.get('date')}T20:00`)); }
  if (kind === 'body') {
    const metrics = {};
    for (const m of METRICS) { const v = parseNum(fd.get(m.key)); if (v != null && v >= 0) metrics[m.key] = v; }
    if (!Object.keys(metrics).length) return toast('Enter at least one number.');
    store.put('body_entries', { id: form.dataset.id || uid(), measured_on: fd.get('date'), source: form.dataset.source, metrics, notes: fd.get('notes') });
    sheet.close(); render();
  }
  if (kind === 'exercise') {
    const name = fd.get('name').trim(), old = byId('exercises', form.dataset.id);
    if (!name) return;
    if (db().exercises.some((x) => x.id !== old?.id && x.name.toLowerCase() === name.toLowerCase())) return toast('You already have an exercise with that name.');
    const row = { ...(old ? { ...old, art: artKey(old) } : { id: uid(), archived: false }), name, muscle: fd.get('muscle'), equipment: fd.get('equipment'), increment: Math.max(0.25, parseNum(fd.get('increment')) || 2.5), bar_weight: Math.max(0, parseNum(fd.get('bar')) || 0), cue: fd.get('cue') };
    store.put('exercises', row);
    if (form.dataset.then) useExercise(form.dataset.then, row.id, form.dataset.i); else { sheet.close(); render(); }
  }
});

boot().catch((e) => { app.innerHTML = `<main class="gate"><h1>Something broke</h1><p>${esc(e.message)}</p></main>`; });
