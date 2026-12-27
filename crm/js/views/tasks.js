import * as db from '../db.js';
import { assistent as ueberfaelligAssistent } from '../ueberfaellig.js';
import { html, raw, today, addDays, fmtDate, toast, modal, confirmDlg, fullName, iso } from '../util.js';
import { taskForm } from '../forms.js';
import { cLink, pLink, empty, badge } from '../ui.js';
import { PRIOS } from '../consts.js';
import { entwurfDialog } from '../entwurf.js';
import { parseAufgabe } from '../termine/sprache.js';
import { tagKurz } from '../termine/zeit.js';

/** Aufgabe erledigen/wieder öffnen. Liefert, was nebenbei entstanden ist (für „Rückgängig“). still: keine Meldung zur Wiederholung */
export async function completeTask(t, done = true, frage = false, still = false) {
  await db.save('tasks', { ...t, done, doneAt: done ? new Date().toISOString() : '' });
  if (done && frage) window.dispatchEvent(new CustomEvent('crm:erledigt', { detail: t }));  // → „Nächster Schritt?“ (nur bei Erledigen von Hand)
  let folge = null, verlauf = null;
  if (done && t.wiederholung) {
    const ab = t.faellig || today(); let next;
    if (t.wiederholung === 'monthly' || t.wiederholung === 'yearly') { const [y, m, d] = ab.split('-').map(Number), zm = t.wiederholung === 'monthly' ? m : m - 1, zy = t.wiederholung === 'monthly' ? y : y + 1; next = iso(new Date(zy, zm, Math.min(d, new Date(zy, zm + 1, 0).getDate()), 12)); }   // 31.1. → 28.2. statt 3.3.
    else next = addDays(ab, { daily: 1, weekly: 7 }[t.wiederholung] || 7);
    folge = await db.save('tasks', { titel: t.titel, faellig: next, ...(t.zeit ? { zeit: t.zeit } : {}), prio: t.prio, wiederholung: t.wiederholung, contactId: t.contactId, propertyId: t.propertyId, ...(t.dealId ? { dealId: t.dealId } : {}), notiz: t.notiz, done: false });
    if (!still) toast('Erledigt – nächste Wiederholung am ' + fmtDate(next));
  }
  if (done && t.contactId) verlauf = await db.log('system', `Aufgabe erledigt: ${t.titel}`, { contactId: t.contactId, propertyId: t.propertyId });
  return { folge, verlauf };
}
const sauber = t => (t.titel || '').replace(/^⚡ /, '');
/** Abhaken mit „Rückgängig“ – nimmt auch die angelegte Wiederholung und den Verlaufseintrag zurück */
export async function erledigen(t) {
  const { folge, verlauf } = await completeTask(t, true, true, true);
  toast(`✓ Erledigt${folge ? ` – nächstes Mal ${fmtDate(folge.faellig)}` : ''}`, '', { label: 'Rückgängig', fn: async () => {
    if (folge) await db.del('tasks', folge.id); if (verlauf) await db.del('activities', verlauf.id);
    await db.save('tasks', { ...(db.get('tasks', t.id) || t), done: false, doneAt: '' });
  } });
}
/** Aufgaben verschieben (eine oder viele) mit „Rückgängig“ */
export async function verschieben(ts, faellig) {
  const vorher = ts.map(t => [t.id, t.faellig || '', t.urspruenglich || '']);
  for (const t of ts) await db.save('tasks', { ...t, faellig, ...(t.faellig && t.faellig < today() ? { urspruenglich: t.urspruenglich || t.faellig } : {}) });
  toast(`${ts.length > 1 ? ts.length + ' Aufgaben' : 'Verschoben'} auf ${tagKurz(faellig)}${ts.length > 1 ? ' verschoben' : ''}`, '', { label: 'Rückgängig', fn: async () => { for (const [id, f, u] of vorher) { const j = db.get('tasks', id); if (j) await db.save('tasks', { ...j, faellig: f, urspruenglich: u }); } } });
}

let filter = 'offen', prio = '', offenG = {}, mehrG = {};
const SEITE = 60;   // so viele Aufgaben je Gruppe auf einmal zeichnen – große Listen bleiben am Handy flüssig

// Schnellaktionen direkt in der Aufgabe: anrufen, mailen, mit einem Klick verschieben
function quick(t) {
  const c = t.contactId ? db.get('contacts', t.contactId) : null, tel = c && (c.mobil || c.tel), t0 = today();
  return html`<span class="tquick">${tel ? html`<a href="tel:${tel.replace(/[^0-9+]/g, '')}" title="${fullName(c)} anrufen: ${tel}" aria-label="${fullName(c)} anrufen" data-call="${t.id}">📞</a>` : ''}${c && c.email || /:Reservierung$/.test(t.auto || '') ? html`<button type="button" title="E-Mail-Entwurf prüfen & senden" aria-label="E-Mail-Entwurf" data-entwurf="${t.id}">✉</button>` : ''}${t.faellig === addDays(t0, 1) ? '' : html`<button type="button" class="tq-t" title="Auf morgen verschieben" data-snooze="${t.id}">Morgen</button>`}<button type="button" class="tq-t" title="Auf heute in einer Woche verschieben" data-snooze="${t.id}" data-tage="7">1 Wo.</button><button type="button" title="Weitere Aktionen" aria-label="Weitere Aktionen" data-akt="task:${t.id}">⋯</button></span>`;
}
export function taskRow(t) {
  const late = !t.done && t.faellig && t.faellig < today();
  const auto = /^⚡ /.test(t.titel || '');
  return html`<li class="task ${t.done ? 'done' : ''} ${late ? 'late' : ''} ${auto ? 'auto' : ''}"><input type="checkbox" data-done="${t.id}" ${t.done ? html`checked` : ''} aria-label="${t.done ? 'Wieder öffnen' : 'Erledigt'}: ${sauber(t)}">
    <div class="grow" data-edit="${t.id}"><div class="ttl">${sauber(t)}</div><div class="sub">${t.faellig ? (late ? 'überfällig seit ' + fmtDate(t.faellig) : tagKurz(t.faellig)) : 'ohne Datum'}${t.zeit ? html` · <b class="tzeit">⏰ ${t.zeit}</b>` : ''}${t.contactId ? html` · ${cLink(t.contactId)}` : ''}${t.propertyId && db.get('properties', t.propertyId) ? html` · ${pLink(t.propertyId)}` : ''}${auto ? html` · <span class="autotag" title="Vom CRM automatisch angelegt">automatisch</span>` : ''}${t.wiederholung ? ' · ↻' : ''}</div></div>
    ${t.prio === 'hoch' ? badge('hoch', '#e06a5a') : t.prio === 'niedrig' ? badge('niedrig', '#777') : ''}${t.done ? '' : quick(t)}</li>`;
}
export function bindTasks(el) {
  if (el._tasksBound) return; el._tasksBound = true;  // Delegation nur einmal anhängen (main bleibt bestehen)
  el.addEventListener('change', e => { const id = e.target.dataset?.done; if (!id) return; const t = db.get('tasks', id); if (t) e.target.checked ? erledigen(t) : completeTask(t, false); });
  el.addEventListener('click', async e => {
    const sn = e.target.closest('[data-snooze]');
    if (sn) { const t = db.get('tasks', sn.dataset.snooze); if (t) await verschieben([t], addDays(today(), +sn.dataset.tage || 1)); return; }
    const ent = e.target.closest('[data-entwurf]')?.dataset.entwurf;
    if (ent) { entwurfDialog(db.get('tasks', ent)); return; }
    const call = e.target.closest('[data-call]');
    if (call) { const t = db.get('tasks', call.dataset.call); if (t?.contactId) db.log('anruf', `Anruf zu: ${sauber(t)}`, { contactId: t.contactId, propertyId: t.propertyId }); return; }
    const id = e.target.closest('[data-edit]')?.dataset.edit; if (id && !e.target.closest('a')) taskForm(db.get('tasks', id));
  });
}

// Aufräumen: automatisch angelegte Aufgaben (z. B. „Erstkontakt“ nach einem Kontakt-Import) gesammelt löschen
const grundName = t => (t.titel || '').replace(/^⚡ /, '').split(':')[0].replace(/\s*\(.*$/, '').trim() || 'Sonstige';
export function aufraeumen() {
  const autos = db.all('tasks').filter(t => /^⚡ /.test(t.titel || '') || t.auto);
  if (!db.all('tasks').length) { toast('Es gibt keine Aufgaben'); return; }
  const gr = {}; autos.forEach(t => { const g = grundName(t); (gr[g] ||= []).push(t); });
  const namen = Object.keys(gr).sort((a, b) => gr[b].length - gr[a].length);
  const RULEMAP = { 'Vorgang nachfassen': ['dealStillstand'], 'Feedback einholen': ['besichtigungFeedback'], 'Interessent informieren': ['matches'], 'Doppelten Kontakt prüfen': ['dubletten'] };
  const { el } = modal('Automatische Aufgaben löschen', html`
    <p class="full muted">Wähle, welche vom CRM automatisch angelegten Aufgaben gelöscht werden sollen (z. B. die „Erstkontakt“-Aufgaben nach dem Kontakt-Import). Selbst angelegte Aufgaben bleiben unberührt. Die Kontakte selbst werden nicht angetastet.</p>
    ${namen.map((n, i) => html`<label class="f chk full"><input type="checkbox" data-g="${i}" ${gr[n].some(t => !t.done) ? html`checked` : ''}><span>${n} <span class="muted">(${gr[n].length}, davon ${gr[n].filter(t => !t.done).length} offen)</span></span></label>`)}
    <label class="f chk full"><input type="checkbox" data-erl><span>Auch bereits erledigte dieser Art löschen</span></label>
    <label class="f chk full" style="margin-top:6px"><input type="checkbox" data-alle><span><b>Wirklich ALLE ${db.all('tasks').length} Aufgaben löschen</b> (auch selbst angelegte; überschreibt die Auswahl oben)</span></label>
    <label class="f chk full"><input type="checkbox" data-regeln checked><span>Passende Automatik-Regeln danach ausschalten, damit sie nicht neu entstehen (Automationen → Regeln)</span></label>`,
    { saveLabel: 'Löschen', onSave: async (v, close) => {
      const erl = el.querySelector('[data-erl]').checked, sel = namen.filter((n, i) => el.querySelector(`[data-g="${i}"]`).checked);
      const alle = el.querySelector('[data-alle]').checked;
      const del = alle ? db.all('tasks').slice() : sel.flatMap(n => gr[n]).filter(t => erl || !t.done);
      if (!del.length) { toast('Nichts ausgewählt'); return false; }
      if (!await confirmDlg(`${del.length} Aufgabe${del.length > 1 ? 'n' : ''} endgültig löschen?`)) return false;
      toast(`Lösche ${del.length} Aufgaben …`);
      try { await db.delMany('tasks', del.map(t => t.id), (n, m) => { if (m > 100) toast(`${n} von ${m} gelöscht …`); }); }
      catch (e) { toast('Löschen abgebrochen: ' + (e.message || e), 'err'); return false; }
      if (el.querySelector('[data-regeln]').checked) {
        const ids = alle ? ['dealStillstand', 'phasenSchritte', 'matches', 'dubletten'] : sel.flatMap(n => RULEMAP[n] || []);
        if (ids.length) { const auto = { ...(db.settings().auto || {}) }; ids.forEach(id => { auto[id] = { ...(auto[id] || {}), on: false }; }); await db.saveSettings({ ...db.settings(), auto }); }
      }
      toast(`${del.length} Aufgabe${del.length > 1 ? 'n' : ''} gelöscht`);
    } });
}

const nachDatum = (a, b) => (a.faellig || '9999').localeCompare(b.faellig || '9999') || (b.prio === 'hoch') - (a.prio === 'hoch') || (a.zeit || '99').localeCompare(b.zeit || '99');
function gruppen(L) {
  const t0 = today(), w = addDays(t0, 7), g = f => L.filter(f).sort(nachDatum);
  return [['ueber', 'Überfällig', g(t => t.faellig && t.faellig < t0)], ['heute', 'Heute', g(t => t.faellig === t0)], ['woche', 'Nächste 7 Tage', g(t => t.faellig > t0 && t.faellig <= w)], ['spaeter', 'Später', g(t => t.faellig > w)], ['ohne', 'Ohne Datum', g(t => !t.faellig)]];
}
const liste = (k, ts) => { const n = SEITE + (mehrG[k] || 0); return html`<ul class="tasks">${ts.slice(0, n).map(taskRow)}</ul>${ts.length > n ? html`<button type="button" class="btn ghost mehrlist" data-mehr="${k}">Weitere ${Math.min(SEITE, ts.length - n)} von ${ts.length - n} anzeigen</button>` : ''}`; };

export function render(el) {
  const t0 = today(), alle = db.all('tasks').filter(t => !prio || t.prio === prio), offen = alle.filter(t => !t.done), getippt = el.querySelector('[data-aschnell]')?.q.value || '';
  const G = gruppen(offen).filter(([k, , ts]) => ts.length && (filter !== 'heute' || k === 'ueber' || k === 'heute')), faellig = offen.filter(t => t.faellig && t.faellig <= t0).length;
  const fertig = filter === 'erledigt' ? alle.filter(t => t.done).sort((a, b) => (b.doneAt || b.updated || '').localeCompare(a.doneAt || a.updated || '')) : [];
  const F = [['offen', 'Alle offenen', offen.length], ['heute', 'Nur Fälliges', faellig], ['erledigt', 'Erledigt', 0]];
  el.innerHTML = html`<div class="head"><h1>Aufgaben</h1><div class="actions"><button class="btn ghost" data-aufr title="Automatisch angelegte Aufgaben gesammelt löschen">🧹 Aufräumen</button><button class="btn primary" data-new>+ Aufgabe</button></div></div>
    <form class="schnell kal-schnell" data-aschnell><input name="q" autocomplete="off" enterkeyhint="done" aria-label="Aufgabe schnell eintragen" placeholder="Schnell eintragen: „morgen 9 Uhr Neumann anrufen“" value="${getippt}"><button class="btn" aria-label="Eintragen"><span>Eintragen</span></button><div class="schnellvor muted small" data-vor aria-live="polite"></div></form>
    <div class="chips">${F.map(([k, l, n]) => html`<button class="chip ${k === filter ? 'on' : ''}" data-f="${k}" aria-pressed="${k === filter ? 'true' : 'false'}">${l}${n ? html` <i>${n}</i>` : ''}</button>`)}
      <select data-prio class="chipsel" aria-label="Priorität"><option value="">Alle Prioritäten</option>${PRIOS.map(([v, l]) => html`<option value="${v}" ${v === prio ? html`selected` : ''}>${l}</option>`)}</select></div>
    ${filter === 'erledigt' ? html`<div class="card">${fertig.length ? liste('erledigt', fertig) : empty('Noch nichts erledigt')}</div>`
      : G.length ? G.map(([k, l, ts]) => { const auf = offenG[k] ?? (k === 'spaeter' || k === 'ohne' ? ts.length <= 8 : true);
        return html`<details class="card tg tg-${k}" data-g="${k}" ${auf ? raw('open') : ''}><summary><h2>${l} <span>${ts.length}</span></h2></summary>
          ${k === 'ueber' ? html`<div class="tg-akt"><span>${ts.length > 1 ? 'Alle verschieben:' : 'Verschieben:'}</span><button type="button" class="btn" data-alle="0">Auf heute</button><button type="button" class="btn" data-alle="1">Auf morgen</button>${ts.length >= 5 ? html`<button type="button" class="btn" data-uf>Verteilen …</button>` : ''}</div>` : ''}${liste(k, ts)}</details>`; })
      : html`<div class="card">${empty(filter === 'heute' ? 'Nichts fällig 🎉' : 'Keine offenen Aufgaben 🎉', 'Oben einfach eintippen, z. B. „Fr Unterlagen an Bank schicken“')}</div>`}`.s;
  el.querySelector('[data-new]').onclick = () => taskForm();
  el.querySelector('[data-aufr]').onclick = aufraeumen;
  el.querySelector('[data-uf]')?.addEventListener('click', ueberfaelligAssistent);
  el.querySelectorAll('[data-alle]').forEach(b => b.onclick = () => verschieben(gruppen(db.all('tasks').filter(t => !t.done && (!prio || t.prio === prio)))[0][2], addDays(today(), +b.dataset.alle)));
  el.querySelectorAll('[data-g]').forEach(d => d.addEventListener('toggle', () => { offenG[d.dataset.g] = d.open; }));
  el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; mehrG = {}; render(el); });
  el.querySelector('[data-prio]').onchange = e => { prio = e.target.value; mehrG = {}; render(el); };
  el.querySelectorAll('[data-mehr]').forEach(b => b.onclick = () => { mehrG[b.dataset.mehr] = (mehrG[b.dataset.mehr] || 0) + SEITE; render(el); });
  // Schnellzeile: versteht Datum, Uhrzeit, Kontakt und „dringend“
  const f = el.querySelector('[data-aschnell]'), vor = el.querySelector('[data-vor]'); let wer = '';
  const zeig = () => {
    const v = f.q.value.trim(); if (!v) { vor.textContent = ''; wer = ''; return; }
    const r = parseAufgabe(v), cid = r.contactId || wer;
    vor.innerHTML = html`→ <b>${r.titel || '…'}</b> · ${r.faellig ? tagKurz(r.faellig) : 'ohne Datum'}${r.zeit ? ', ' + r.zeit : ''}${cid ? ' · ' + fullName(db.get('contacts', cid)) : ''}${r.prio === 'hoch' ? ' · wichtig' : ''}${r.wiederholung ? ' · ↻' : ''}${!cid && r.mehr.kontakte.length ? html` <span class="tf-wer">Wer? ${r.mehr.kontakte.map(c => html`<button type="button" class="tf-chip" data-kid="${c.id}">${fullName(c)}</button>`)}</span>` : ''}`.s;
    vor.querySelectorAll('[data-kid]').forEach(b => b.onclick = () => { wer = b.dataset.kid; zeig(); f.q.focus(); });
  };
  f.q.oninput = () => { wer = ''; zeig(); }; if (getippt) zeig();
  f.onsubmit = async e => {
    e.preventDefault(); const r = parseAufgabe(f.q.value); if (!r.titel) return;
    f.q.value = ''; const { mehr, ...rec } = r; if (!rec.contactId) rec.contactId = wer;
    const neu = await db.save('tasks', { ...rec, done: false });
    toast(`Aufgabe eingetragen: ${rec.faellig ? tagKurz(rec.faellig) : 'ohne Datum'}${rec.zeit ? ', ' + rec.zeit : ''}`, '', { label: 'Rückgängig', fn: () => db.del('tasks', neu.id) });
    render(el); if (matchMedia('(hover:hover)').matches) el.querySelector('[data-aschnell]').q.focus();
  };
  bindTasks(el);
}
