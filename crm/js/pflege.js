// „Kunden durchgehen“: alle, bei denen etwas ansteht, nacheinander – eine Karte, große Knöpfe, weiter.
import * as db from './db.js';
import { html, raw, modal, toast, today, addDays, fmtDate, fullName } from './util.js';
import { nachfassenListe, vorWann, letzterKontakt, wegIcon } from './kontakt.js';
import { ohneErgebnis, wieWars } from './termine/vorschau.js';
import { tagKurz, telVon, telLink } from './termine/zeit.js';
import { whatsapp } from './crmplus.js';
import { completeTask } from './views/tasks.js';
import { feld, binden } from './satz.js';

/** Wer ist dran und warum? Pro Person ein Eintrag. */
export function schlange() {
  const t0 = today(), M = new Map(), auf = (id, w, grund, mehr = {}) => { const c = id && db.get('contacts', id); if (!c || c.status === 'Archiv') return; const x = M.get(id); if (x) { if (!x.gruende.includes(grund)) x.gruende.push(grund); x.tasks.push(...(mehr.tasks || [])); x.e ||= mehr.e; x.w = Math.min(x.w, w); } else M.set(id, { id, w, gruende: [grund], tasks: mehr.tasks || [], e: mehr.e }); };
  for (const e of ohneErgebnis()) auf(e.contactId, 0, `${e.art || 'Termin'} ${tagKurz(e.datum)}: Wie war's?`, { e: e.id });
  for (const t of db.all('tasks')) if (!t.done && t.contactId && t.faellig && t.faellig <= t0) auf(t.contactId, 1, String(t.titel || '').replace(/^⚡ /, ''), { tasks: [t.id] });
  for (const x of nachfassenListe()) auf(x.c.id, 2 + x.w, x.sub);
  return [...M.values()].sort((a, b) => a.w - b.w);
}
export function durchgehen() {
  const L = schlange(); if (!L.length) return toast('✨ Alle Kunden sind versorgt');
  let i = 0;
  const { el, close } = modal('Kunden durchgehen', html`<div class="full pf" data-pf></div>`, { onSave: () => false });
  el.querySelector('.modal').classList.add('pf-modal'); el.querySelector('footer').hidden = true; const box = el.querySelector('[data-pf]');
  const weiter = () => { i++; zeig(); };
  const spaeter = async tage => {
    const x = L[i], d = addDays(today(), tage), c = { ...db.get('contacts', x.id) }, T = x.tasks.map(id => ({ ...db.get('tasks', id) })).filter(t => t.id);
    for (const t of T) await db.save('tasks', { ...t, faellig: d }); if (!T.length || (c.followup && c.followup <= today())) await db.save('contacts', { ...c, followup: d });
    toast(`${fullName(c)}: ${fmtDate(d)}`, '', { label: 'Rückgängig', fn: async () => { for (const t of T) await db.save('tasks', t); await db.save('contacts', { ...db.get('contacts', c.id), followup: c.followup || '' }); } }); weiter();
  };
  const erledigt = async () => {
    const x = L[i], c = { ...db.get('contacts', x.id) }, T = x.tasks.map(id => ({ ...db.get('tasks', id) })).filter(t => t.id && !t.done);
    for (const t of T) await completeTask(db.get('tasks', t.id), true, false, true); if (c.followup && c.followup <= today()) await db.save('contacts', { ...db.get('contacts', c.id), followup: '' });
    toast(`✓ ${fullName(c)} erledigt`, '', { label: 'Rückgängig', fn: async () => { for (const t of T) await db.save('tasks', t); if (c.followup) await db.save('contacts', { ...db.get('contacts', c.id), followup: c.followup }); } }); weiter();
  };
  function zeig() {
    while (i < L.length && !db.get('contacts', L[i].id)) i++;
    if (i >= L.length) { box.innerHTML = html`<div class="pf-fertig"><b>Alle durch</b><p class="muted">${L.length} ${L.length === 1 ? 'Kunde' : 'Kunden'} durchgegangen.</p><button type="button" class="btn primary big" data-pf-zu>Fertig</button></div>`.s; box.querySelector('[data-pf-zu]').onclick = close; return; }
    const x = L[i], c = db.get('contacts', x.id), tel = telVon(c), A = db.all('activities').filter(a => a.contactId === c.id && a.art !== 'system' && a.text).sort((a, b) => (b.datum || '').localeCompare(a.datum || '')).slice(0, 2);
    box.innerHTML = html`<div class="pf-bar"><i style="width:${Math.round(i / L.length * 100)}%"></i></div><p class="pf-n">${i + 1} von ${L.length}</p>
      <h2 class="pf-name"><a href="#/kontakte/${c.id}">${fullName(c)}</a></h2><p class="muted">${c.kategorie} · zuletzt ${vorWann(letzterKontakt(c.id))}</p>
      <ul class="pf-g">${x.gruende.slice(0, 3).map(g => html`<li>${g}</li>`)}</ul>
      ${A.length ? html`<div class="pf-v">${A.map(a => html`<p>${wegIcon(a.art)} ${String(a.text).slice(0, 140)} <small>${vorWann(a.datum)}</small></p>`)}</div>` : ''}
      <div class="pf-a">${tel ? html`<a class="btn big" href="${telLink(tel)}">📞 Anrufen</a><button type="button" class="btn big" data-pf-wa>💬 WhatsApp</button>` : c.email ? html`<a class="btn big" href="mailto:${encodeURIComponent(c.email).replace('%40', '@')}" data-contact="${c.id}">✉️ E-Mail</a>` : ''}${x.e ? html`<button type="button" class="btn big primary" data-pf-war>Wie war's?</button>` : ''}</div>
      ${feld({ kurz: true, platz: 'Was ist rausgekommen?' })}
      <div class="pf-s"><span>Später:</span><button type="button" data-pf-t="1">Morgen</button><button type="button" data-pf-t="7">1 Woche</button><button type="button" data-pf-t="30">1 Monat</button></div>
      <div class="pf-u"><button type="button" class="btn" data-pf-weiter>Überspringen</button><button type="button" class="btn primary" data-pf-ok>✓ Erledigt, weiter</button></div>`.s;
    // Festhalten erledigt, was heute bei dieser Person anstand, und geht zur nächsten
    binden(box, { contactId: c.id, vorher: async () => { for (const id of x.tasks) { const t = db.get('tasks', id); if (t && !t.done) await completeTask(t, true, false, true); } }, fertig: weiter });
    box.querySelector('[data-pf-wa]')?.addEventListener('click', () => whatsapp(c)); box.querySelector('[data-pf-war]')?.addEventListener('click', () => wieWars(x.e, weiter));
    box.querySelectorAll('[data-pf-t]').forEach(b => b.onclick = () => spaeter(+b.dataset.pfT)); box.querySelector('[data-pf-weiter]').onclick = weiter; box.querySelector('[data-pf-ok]').onclick = erledigt; box.querySelector('.pf-name a').onclick = close;
    el.querySelector('.mbody')?.scrollTo(0, 0);
  }
  zeig();
}
