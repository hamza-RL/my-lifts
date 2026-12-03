import * as S from './store.js';
import { esc, exName, loadCustom } from './views.js';
import { dayKey } from './textutil.js';

// Personal records: for every exercise, the heaviest weight you ever lifted, the reps, and the date.
export async function recordsView(v) {
  await loadCustom();
  const cfg = await S.getSettings(), ws = await S.list('workouts'), u = cfg.weightUnit, best = {};
  ws.forEach(w => w.exercises.forEach(x => x.sets.forEach(s => {
    if (!s.weight || !s.reps || (s.type === 'warmup' && !cfg.warmupInStats)) return;
    const b = best[x.exerciseId];
    if (!b || s.weight > b.w || (s.weight === b.w && (s.reps > b.r || (s.reps === b.r && w.startTs < b.t)))) best[x.exerciseId] = { w: s.weight, r: s.reps, t: w.startTs };
  })));
  const all = Object.entries(best).map(([id, b]) => ({ id, name: exName(id), ...b }));
  let q = '', sort = 'az';
  const fd = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Casablanca' });
  const draw = () => {
    const l = all.filter(x => x.name.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => sort === 'az' ? a.name.localeCompare(b.name) : sort === 'new' ? b.t - a.t : b.w - a.w);
    document.querySelector('#prl').innerHTML = l.map(x => `<div class="prrow"><span><b>${esc(x.name)}</b><small>${fd(x.t)}</small></span><span class="pw">${x.w} ${u}<small>× ${x.r} reps</small></span></div>`).join('')
      || '<p class="muted">No records yet. Finish a workout with weight and reps and it shows up here.</p>';
  };
  v.innerHTML = `<header class="top"><h1>Personal records</h1></header>
    <input id="prq" type="search" placeholder="Search ${all.length} exercises" aria-label="Search records">
    <div class="seg s3">${[['az', 'A–Z'], ['new', 'Newest'], ['hv', 'Heaviest']].map(([k, l]) => `<button data-s="${k}" class="${k === sort ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="card" id="prl"></div><p class="muted"><small>Heaviest weight with reps on the set. Warm-ups are ${cfg.warmupInStats ? 'included' : 'not counted'}.</small></p>`;
  draw();
  v.querySelector('#prq').oninput = e => { q = e.target.value; draw(); };
  v.onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; sort = b.dataset.s; v.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b)); draw(); };
}
