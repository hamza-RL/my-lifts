import * as S from './store.js';
import { esc, exName, loadCustom } from './views.js';
import { dayKey } from './textutil.js';

const r1 = n => Math.round(n * 10) / 10, DAYS = 14;
const shift = (k, n) => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const sumI = items => items.reduce((a, i) => ({ k: a.k + i.k, p: a.p + i.p }), { k: 0, p: 0 });

// Compares the last 14 days with the 14 days before, for strength, body weight and food, and says if intake looks right for a recomposition.
export async function intakeView(v) {
  await loadCustom();
  const cfg = await S.getSettings(), u = cfg.weightUnit, today = dayKey(Date.now());
  const A = { from: shift(today, -(DAYS - 1)), to: today }, B = { from: shift(today, -(2 * DAYS - 1)), to: shift(today, -DAYS) };
  const inP = (k, p) => k >= p.from && k <= p.to;
  const [ws, ms, logs] = await Promise.all([S.list('workouts'), S.list('measurements'), S.listRange('foodLogs', B.from, A.to)]);

  // strength: best estimated 1RM per exercise in each window (sets of 1-12 reps, warm-ups excluded)
  const e1 = { A: {}, B: {} }, tdays = new Set();
  ws.forEach(w => { const k = dayKey(w.startTs), p = inP(k, A) ? 'A' : inP(k, B) ? 'B' : null; tdays.add(k); if (!p) return;
    w.exercises.forEach(x => x.sets.forEach(s => { if (!s.weight || !s.reps || s.reps > 12 || (s.type === 'warmup' && !cfg.warmupInStats)) return;
      e1[p][x.exerciseId] = Math.max(e1[p][x.exerciseId] || 0, s.weight * (1 + s.reps / 30)); })); });
  const both = Object.keys(e1.A).filter(id => e1.B[id]).map(id => ({ id, a: e1.A[id], b: e1.B[id], pct: (e1.A[id] / e1.B[id] - 1) * 100 }));
  const sPct = both.length ? avg(both.map(x => x.pct)) : null;
  const up = both.filter(x => x.pct > 1).length, dn = both.filter(x => x.pct < -1.5).length;
  const strength = sPct == null || both.length < 2 ? 'unknown' : sPct > 1 ? 'up' : sPct < -1.5 ? 'down' : 'flat';

  // body weight: average of each window
  const wt = p => ms.filter(m => inP(m.id, p) && m.fields?.weight).map(m => m.fields.weight);
  const wa = wt(A), wb = wt(B), wA = avg(wa), wB = avg(wb);
  const wkRate = wA != null && wB != null && wa.length >= 2 && wb.length >= 2 ? (wA - wB) / 2 / wB * 100 : null; // % of body weight per week
  const body = wkRate == null ? 'unknown' : wkRate > 0.4 ? 'gain' : wkRate < -0.3 ? 'loss' : 'stable';

  // food: only days you actually logged, compared with your target for that day type
  const day = {}; logs.forEach(l => { const t = sumI(l.slots.flatMap(s => s.items)); if (t.k > 0) day[l.id] = t; });
  const fa = Object.entries(day).filter(([k]) => inP(k, A)), n = fa.length;
  const kcal = n ? avg(fa.map(([, t]) => t.k)) : null, prot = n ? avg(fa.map(([, t]) => t.p)) : null;
  const tg = fa.map(([k]) => tdays.has(k) ? cfg.kcalTrain : cfg.kcalRest).filter(Boolean), tgK = tg.length ? avg(tg) : null;
  const perKg = prot != null && wA ? prot / wA : null;
  const ratio = kcal != null && tgK ? kcal / tgK : null;
  const trusted = n >= 7;

  // verdict
  let tone = 'warn2', title = 'Not enough data yet', why = [], tips = [];
  const need = [];
  if (strength === 'unknown') need.push('log the same lifts in both of the last two 2-week blocks (at least 2 exercises)');
  if (body === 'unknown') need.push('weigh in at least twice in each 2-week block');
  if (!trusted) need.push(`log food on at least 7 of the last 14 days (you logged ${n})`);
  if (!need.length) {
    if (strength === 'up' && (body === 'stable' || body === 'loss')) { tone = 'good'; title = 'Your intake looks good'; why.push('Strength is going up while your weight holds. That is what a recomposition looks like.'); }
    else if (strength === 'up' && body === 'gain') { tone = 'warn2'; title = 'Intake is a bit high'; why.push('Strength is up, but your weight is climbing fast. Some of that is probably fat.'); tips.push('Trim about 100–150 kcal a day (mostly rest days) and watch the next 2 weeks.'); }
    else if (strength === 'flat' && body === 'stable') { tone = 'warn2'; title = 'Holding steady, not growing'; why.push('Strength and weight are both flat. Intake is about maintenance.'); tips.push('Push progressive overload first. If it still stalls, add about 100 kcal on training days.'); }
    else if ((strength === 'flat' || strength === 'down') && body === 'loss') { tone = 'bad'; title = 'Intake looks too low'; why.push('Your weight is dropping and strength is not rising. You are likely under-eating for recovery.'); tips.push('Add about 150–250 kcal a day, mainly around training.'); }
    else if (strength === 'down') { tone = 'bad'; title = 'Strength is dropping'; why.push(body === 'gain' ? 'Weight is up but strength is down, so extra food is not the fix.' : 'Weight is stable but strength is falling.'); tips.push('Check sleep, stress, missed sessions and whether you are too close to failure on every set before changing food.'); }
    else if (strength === 'flat' && body === 'gain') { tone = 'warn2'; title = 'Gaining weight without strength'; why.push('Your weight is rising but strength is flat.'); tips.push('Trim about 150 kcal a day and focus on adding weight or reps to your main lifts.'); }
    else { tone = 'good'; title = 'Looks fine'; why.push('Nothing in the last 2 weeks suggests a problem with your intake.'); }
    if (ratio != null && ratio < .9) why.push(`You are eating about ${Math.round(ratio * 100)}% of your calorie target, so the target itself may not be what you are following.`);
    if (ratio != null && ratio > 1.1) why.push(`You are eating about ${Math.round(ratio * 100)}% of your calorie target.`);
  } else why.push('To get a verdict: ' + need.join('; ') + '.');
  if (perKg != null && perKg < 1.6) tips.push(`Protein is ${r1(perKg)} g per ${u} of body weight. For recomposition aim for 1.6–2.2.`);

  const sgn = x => (x > 0 ? '+' : '') + r1(x);
  v.innerHTML = `<header class="top"><h1>Intake check</h1></header>
    <div class="card verdict ${tone}"><h2>${esc(title)}</h2><p>${why.map(esc).join('<br>')}</p>${tips.length ? `<p><b>Suggestion:</b><br>${tips.map(esc).join('<br>')}</p>` : ''}
      <small class="muted">Last 14 days (${A.from} to ${A.to}) vs the 14 days before. This is a guide, not a diagnosis.</small></div>
    <h2>Summary</h2><div class="card"><table class="rt2 cmpt">
      <tr><td>Strength (avg est. 1RM)</td><td class="${strength === 'up' ? 'up' : strength === 'down' ? 'dn' : ''}">${sPct == null ? '–' : sgn(sPct) + '%'}</td></tr>
      <tr><td>Lifts up / down</td><td>${both.length ? `${up} / ${dn} of ${both.length}` : '–'}</td></tr>
      <tr><td>Body weight now</td><td>${wA != null ? r1(wA) + ' ' + u : '–'}</td></tr>
      <tr><td>Weight change per week</td><td>${wkRate == null ? '–' : sgn(wkRate) + '%'}</td></tr>
      <tr><td>Avg calories (${n} days logged)</td><td>${kcal != null ? Math.round(kcal) : '–'}${tgK ? ' / ' + Math.round(tgK) : ''}</td></tr>
      <tr><td>Avg protein</td><td>${prot != null ? Math.round(prot) + ' g' : '–'}${perKg != null ? ` (${r1(perKg)} g/${u})` : ''}</td></tr></table></div>
    <h2>By exercise</h2><div class="card">${both.sort((x, y) => y.pct - x.pct).map(x => `<div class="prrow"><span><b>${esc(exName(x.id))}</b><small>${r1(x.b)} → ${r1(x.a)} ${u} est. 1RM</small></span><span class="pw ${x.pct > 1 ? 'up' : x.pct < -1.5 ? 'dn' : ''}">${sgn(x.pct)}%</span></div>`).join('') || '<p class="muted">No lift appears in both periods yet.</p>'}</div>`;
}
