// Karten-Detail (alles zu einem Vorgang an einem Ort, jede Änderung wird sofort gespeichert) und kurze Neuanlage
import * as TB from '../termine/bestaetigung.js';
import * as db from '../db.js';
import * as boards from '../boards.js';
import { html, raw, modal, toast, inp, sel, today, fmtDate, fmtDateShort, num, eur, uid, fullName, debounce, daysBetween } from '../util.js';
import { PIPELINES, STATUS_FARBE, sl } from '../consts.js';
import { avatar, adresse, badge, timeline, dealProvision } from '../ui.js';
import { kontaktFeld, objektFeld } from '../auswahl.js';
import { contactForm } from '../forms/kontakt.js';
import { propertyForm } from '../forms/objekt.js';
import { taskForm, eventForm } from '../forms/termin.js';
import { whatsapp } from '../crmplus.js';
import { terminVorschau } from '../termine/vorschau.js';
import * as aufgaben from '../views/tasks.js';
import { frischeTag } from '../kontakt.js';
import { menue } from './menue.js';
import { felderForm } from './verwalten.js';
import * as L from './logik.js';

const nummer = c => (c?.mobil || c?.tel || '').replace(/[^\d+]/g, '');
const WEGE = [['notiz', '📝 Notiz'], ['anruf', '📞 Anruf'], ['whatsapp', '💬 WhatsApp'], ['email', '✉ E-Mail'], ['meeting', '🤝 Treffen'], ['besichtigung', '🏠 Besichtigung']];
const boardFuer = d => d.board || (/Miete|Mieter/.test(db.get('contacts', d.contactId)?.kategorie || '') ? 'miete' : 'vertrieb');
const feldEingabe = (f, v) => {
  const a = raw(`data-feld="${f.key.replace(/"/g, '')}"`);
  if (f.typ === 'janein') return html`<label class="f chk"><input type="checkbox" ${a} ${v ? raw('checked') : ''}><span>${f.name}</span></label>`;
  if (f.typ === 'auswahl') { const O = [...(f.optionen || [])]; if (v && !O.includes(v)) O.push(v); return html`<label class="f"><span>${f.name}</span><select ${a}><option value=""></option>${O.map(o => html`<option ${o === v ? raw('selected') : ''}>${o}</option>`)}</select></label>`; }
  return html`<label class="f"><span>${f.name}</span><input ${a} type="${f.typ === 'datum' ? 'date' : 'text'}" ${f.typ === 'zahl' ? raw('inputmode="decimal"') : ''} value="${f.typ === 'zahl' && v !== undefined && v !== '' ? num(v, 2) : v ?? ''}"></label>`;
};

// ---------- kurze Neuanlage ----------
export function neueKarte(d = {}, done) {
  const b0 = boardFuer(d), P0 = PIPELINES[b0], c0 = db.get('contacts', d.contactId), titel = d.titel && d.titel !== (c0 && fullName(c0)) ? d.titel : '';
  const stufen = b => PIPELINES[b].stages.map(s => [s, sl(s, b)]);
  const { el } = modal('Neue Karte', html`
    ${kontaktFeld('contactId', 'Kontakt', d.contactId, { kategorie: L.artFuer(b0) })}${objektFeld('propertyId', 'Objekt', d.propertyId)}
    ${sel('board', 'Tabelle', [...new Set([...L.tabellen(), b0])].map(k => [k, PIPELINES[k].name]), b0)}${sel('stage', 'Stufe', stufen(b0), P0.stages.includes(d.stage) ? d.stage : P0.stages[0])}
    ${inp('titel', 'Titel (leer = Kontakt und Objekt)', titel)}${inp('wert', 'Wert in €', d.wert ? num(d.wert) : '')}
    ${inp('schritt', 'Nächster Schritt', '', { ph: 'z. B. Unterlagen schicken' })}${inp('schrittAm', 'bis wann', L.inTagen(1), { type: 'date' })}`, {
    wide: true, saveLabel: 'Karte anlegen',
    onMount: m => {
      const g = n => m.querySelector(`[name=${n}]`), ph = () => { g('titel').placeholder = L.autoTitel({ contactId: g('contactId').value, propertyId: g('propertyId').value }) || 'z. B. Dach prüfen'; };
      g('wert').inputMode = 'decimal'; ph(); g('contactId').addEventListener('change', ph);
      g('propertyId').addEventListener('change', () => { ph(); const p = db.get('properties', g('propertyId').value); if (p?.preis && !g('wert').value && p.vermarktung !== 'Miete' && g('board').value !== 'miete') g('wert').value = num(p.preis); });
      g('board').onchange = () => { const b = g('board').value; g('stage').innerHTML = html`${stufen(b).map(([v, t]) => html`<option value="${v}">${t}</option>`)}`.s; m.querySelector('[data-aw=contacts]').dataset.kategorie = L.artFuer(b); };
    },
    onSave: async v => {
      const { schritt, schrittAm, ...r } = v, wert = L.zahl(v.wert);
      if (!v.titel && !v.contactId && !v.propertyId) { toast('Bitte einen Kontakt, ein Objekt oder einen Titel angeben', 'err'); return false; }
      if (wert === null) { toast('Der Wert ist keine Zahl', 'err'); return false; }
      const { id, titel: _t, ...mehr } = d, { d: neu } = await L.karteAnlegen({ ...mehr, ...r, wert });
      if (schritt) await L.aufgabeAnlegen(neu, schritt, schrittAm);
      toast(`✓ Karte in „${PIPELINES[neu.board].name}“`, '', { label: 'Öffnen', fn: () => karteOeffnen(neu) }); done && done(neu);
    },
  });
  if (!d.contactId && matchMedia('(hover:hover)').matches) el.querySelector('[data-aw=contacts] .aw-q').focus();
}

// ---------- Detail ----------
const TEIL = {
  stufe: d => {
    const P = PIPELINES[d.board], jetzt = boards.stufeVon(d), verloren = P.lost && jetzt === P.lost, G = L.gruende(d.board), seit = d.stageAt ? daysBetween(d.stageAt.slice(0, 10), today()) : null;
    return html`<div class="kd-stufen" role="radiogroup" aria-label="Stufe">${P.stages.map(s => html`<button type="button" role="radio" aria-checked="${s === jetzt}" class="${s === jetzt ? 'on' : ''} ${s === P.won ? 'won' : s === P.lost ? 'lost' : ''}" data-stufe="${s}" style="--c:${P.farben?.[s] || 'var(--gold)'}">${sl(s, d.board)}</button>`)}</div>
      ${seit > 0 ? html`<small class="muted">seit ${seit === 1 ? 'gestern' : seit + ' Tagen'} in dieser Stufe</small>` : ''}
      ${verloren ? html`<div class="kd-grund"><label class="f"><span>Warum verloren?</span><input type="text" data-d="verlustGrund" value="${d.verlustGrund || ''}" placeholder="Grund eintippen oder antippen"></label><div class="kd-chips">${G.map(g => html`<button type="button" class="kchip ${g === d.verlustGrund ? 'on' : ''}" data-grund="${g}">${g}</button>`)}</div></div>` : ''}`;
  },
  aufgaben: d => {
    const A = L.aufgabenVon(d), t0 = today();
    return html`<h4>Nächste Schritte</h4>
      ${!A.length && d.naechsterSchritt ? html`<div class="kd-alt"><span>→ ${d.naechsterSchritt}${d.faellig ? ` (${fmtDate(d.faellig)})` : ''}</span><button type="button" class="mini" data-alt="task">als Aufgabe</button><button type="button" class="mini" data-alt="weg">erledigt</button></div>` : ''}
      ${A.length ? html`<ul class="kd-liste">${A.slice(0, 12).map(t => html`<li><input type="checkbox" data-tdone="${t.id}" aria-label="Erledigt: ${t.titel}"><button type="button" class="kd-zeile" data-task="${t.id}"><span>${(t.titel || '').replace(/^⚡ /, '')}</span>${t.faellig ? html`<small class="${t.faellig < t0 ? 'late' : ''}">${t.faellig === t0 ? 'heute' : fmtDateShort(t.faellig)}</small>` : ''}</button>${!t.faellig || t.faellig <= t0 ? html`<button type="button" class="kd-x" data-spaeter="${t.id}" title="Auf morgen verschieben" aria-label="Auf morgen verschieben">⏭</button>` : ''}</li>`)}</ul>` : ''}
      <div class="kd-neu"><input type="text" data-tneu placeholder="＋ Aufgabe, dann Enter" aria-label="Neue Aufgabe" enterkeyhint="done"><input type="date" data-tam value="${L.inTagen(1)}" aria-label="Fällig am"><button type="button" class="btn" data-tok aria-label="Aufgabe anlegen">＋</button></div>
      ${!A.length && boards.istOffen(d) ? html`<div class="kd-chips"><button type="button" class="kchip" data-schnell="anruf">📞 Morgen anrufen</button><button type="button" class="kchip" data-schnell="nach">⏰ In 1 Woche nachfassen</button></div>` : ''}`;
  },
  termine: d => {
    const t0 = today(), E = db.all('events').filter(e => e.dealId === d.id || (d.contactId && e.contactId === d.contactId && !e.dealId)).sort((a, b) => (a.datum + (a.start || '')).localeCompare(b.datum + (b.start || ''))), K = E.filter(e => e.datum >= t0), V = E.filter(e => e.datum < t0).slice(-2);
    return html`<h4>Termine <button type="button" class="mini" data-termin>＋ Termin</button></h4>${E.length ? html`<ul class="kd-liste">${[...K, ...V.reverse()].map(e => html`<li class="${e.datum < t0 ? 'vorbei' : ''} ${TB.klasse(e)}"><i class="kd-ic">▦</i><button type="button" class="kd-zeile" data-event="${e.id}"><span>${TB.marke(e)}${e.titel}</span><small>${e.datum === t0 ? 'heute' : fmtDateShort(e.datum)}${e.start ? ' ' + e.start : ''}</small></button></li>`)}</ul>` : html`<p class="muted small">Kein Termin geplant.</p>`}`;
  },
  check: d => {
    const C = d.checkliste || [], n = C.filter(x => x.ok).length;
    return html`<h4>Checkliste ${C.length ? html`<small>${n} von ${C.length}</small>` : ''}</h4>${C.length ? html`<div class="kd-balken"><i style="width:${Math.round(n / C.length * 100)}%"></i></div><ul class="kd-liste">${C.map(x => html`<li class="${x.ok ? 'ok' : ''}"><input type="checkbox" data-cok="${x.id}" ${x.ok ? raw('checked') : ''} aria-label="${x.t}"><input type="text" class="kd-ctext" data-ctext="${x.id}" value="${x.t}" aria-label="Punkt bearbeiten"><button type="button" class="kd-x" data-cweg="${x.id}" aria-label="Punkt entfernen">×</button></li>`)}</ul>` : ''}
      <div class="kd-neu"><input type="text" data-cneu placeholder="＋ Punkt, dann Enter" aria-label="Neuer Punkt" enterkeyhint="done"></div>`;
  },
  verlauf: d => { const A = db.all('activities').filter(a => a.dealId === d.id || (d.contactId && a.contactId === d.contactId)).sort((a, b) => b.datum.localeCompare(a.datum)); return html`${timeline(A.slice(0, 40))}${A.length > 40 && d.contactId ? html`<a class="lnk small" href="#/kontakte/${d.contactId}">Ganzer Verlauf beim Kontakt</a>` : ''}`; },
  kontakt: (d, z) => {
    const c = d.contactId && db.get('contacts', d.contactId), n = nummer(c);
    if (!c || z.kontakt) return html`<h4>Kontakt</h4>${kontaktFeld('kd-kontakt', c ? 'Anderen Kontakt wählen' : 'Kontakt suchen oder neu anlegen', '', { kategorie: L.artFuer(d.board) })}${c ? html`<button type="button" class="mini" data-abbr="kontakt">Abbrechen</button>` : ''}`;
    return html`<h4>Kontakt <button type="button" class="mini" data-menue="kontakt" aria-label="Kontakt ändern oder entfernen">⋯</button></h4>
      <a class="kd-wer" href="#/kontakte/${c.id}">${avatar(c)}<span><b>${fullName(c)}</b><small>${[c.firma && c.nachname ? c.firma : '', c.kategorie, c.ort].filter(Boolean).join(' · ')}</small></span></a>
      <div class="kd-frisch">${frischeTag(c)}</div>
      ${c.mobil ? html`<a class="kd-daten" href="tel:${c.mobil.replace(/[^\d+]/g, '')}">${c.mobil}</a>` : ''}${c.tel ? html`<a class="kd-daten" href="tel:${c.tel.replace(/[^\d+]/g, '')}">${c.tel}</a>` : ''}${c.email ? html`<a class="kd-daten" href="mailto:${c.email}">${c.email}</a>` : ''}
      ${n || c.email ? html`<div class="kd-wege">${n ? html`<a class="btn" href="tel:${n}">📞 Anruf</a><button type="button" class="btn" data-wa>💬 WhatsApp</button>` : ''}${c.email ? html`<a class="btn" href="mailto:${c.email}">✉ Mail</a>` : ''}</div>` : html`<button type="button" class="dplan" data-kbearb>Nummer oder E-Mail fehlt – jetzt eintragen</button>`}`;
  },
  objekt: (d, z) => {
    const p = d.propertyId && db.get('properties', d.propertyId);
    if (!p || z.objekt) return html`<h4>Objekt</h4>${objektFeld('kd-objekt', p ? 'Anderes Objekt wählen' : 'Objekt suchen oder neu anlegen', '')}${p ? html`<button type="button" class="mini" data-abbr="objekt">Abbrechen</button>` : ''}`;
    return html`<h4>Objekt <button type="button" class="mini" data-menue="objekt" aria-label="Objekt ändern oder entfernen">⋯</button></h4><a class="kd-wer" href="#/objekte/${p.id}"><span class="avatar">⌂</span><span><b>${p.titel}</b><small>${adresse(p)}</small></span></a>
      <div class="kd-ofakt">${badge(p.status, STATUS_FARBE[p.status])}<span>${[p.preis && eur(p.preis), p.flaeche && num(p.flaeche, 1) + ' m²', p.zimmer && num(p.zimmer, 1) + ' Zi.'].filter(Boolean).join(' · ')}</span></div>`;
  },
  details: d => {
    const F = PIPELINES[d.board].felder || [], w = L.wahrsch({ ...d, wahrscheinlichkeit: '' });
    return html`<h4>Angaben <button type="button" class="mini" data-felder>＋ Eigene Felder</button></h4><div class="kd-felder">
      <label class="f"><span>Wert in €</span><input type="text" inputmode="decimal" data-z="wert" value="${d.wert ? num(d.wert, 2) : ''}"></label>
      <label class="f"><span>Chance in %</span><input type="text" inputmode="numeric" data-z="wahrscheinlichkeit" value="${d.wahrscheinlichkeit ?? ''}" placeholder="${w === null ? '' : 'automatisch ' + w}"></label>
      ${d.board === 'vertrieb' ? html`<label class="f breit"><span>Deine Vergütung in € netto</span><input type="text" inputmode="decimal" data-z="verguetung" value="${d.verguetung ? num(d.verguetung, 2) : ''}" placeholder="automatisch ${num(dealProvision({ ...d, verguetung: '' }))}"></label>` : ''}
      ${F.map(f => feldEingabe(f, d.felder?.[f.key]))}</div>
      <label class="f"><span>Tabelle</span><select data-tabelle>${[...new Set([...L.tabellen(), d.board])].map(k => html`<option value="${k}" ${k === d.board ? raw('selected') : ''}>${PIPELINES[k].name}</option>`)}</select></label>
      <small class="muted">Angelegt am ${fmtDate((d.created || '').slice(0, 10))}${d.quelle ? ' · ' + d.quelle : ''}${d.closedAt ? ' · Abschluss ' + fmtDate(d.closedAt) : ''}</small>`;
  },
};

export function karteOeffnen(karte, done) {
  const id = karte.id, d0 = db.get('deals', id); if (!d0) return toast('Diese Karte gibt es nicht mehr', 'err');
  if (!PIPELINES[d0.board]) return toast('Die Tabelle dieser Karte gibt es nicht mehr', 'err');
  const deal = () => db.get('deals', id), z = {}, alt = {}; const start = d0.updated; let geloescht = false;
  const teil = (k, cls = '') => html`<section class="kd-teil ${cls}" data-s="${k}"></section>`;
  const { el, close } = modal(PIPELINES[d0.board].name, html`<div class="full kdt">
      <div class="kd-kopf"><input class="kd-titel" type="text" data-d="titel" value="${d0.titel}" aria-label="Titel der Karte">${teil('stufe')}</div>
      <div class="kd-haupt">${teil('aufgaben')}${teil('termine')}
        <section class="kd-teil"><h4>Notiz</h4><textarea data-d="notiz" rows="3" placeholder="Was du dir zu dieser Karte merken willst" aria-label="Notiz">${d0.notiz || ''}</textarea></section>
        ${teil('check')}
        <section class="kd-teil"><h4>Verlauf</h4><div class="kd-neu"><select data-vart aria-label="Art">${WEGE.map(([v, t]) => html`<option value="${v}">${t}</option>`)}</select><input type="text" data-vneu placeholder="Was war los? Enter speichert" aria-label="Eintrag für den Verlauf" enterkeyhint="done"><button type="button" class="btn" data-vok aria-label="Eintrag speichern">＋</button></div><div data-s="verlauf"></div></section></div>
      <aside class="kd-seite">${teil('kontakt')}${teil('objekt')}${teil('details')}</aside></div>`, {
    wide: true,
    danger: { label: 'Löschen', confirm: 'Karte löschen? Kontakt, Objekt und Aufgaben bleiben erhalten.', fn: async () => { const r = { ...deal() }; geloescht = true; await db.del('deals', id); toast('Karte gelöscht', '', { label: 'Rückgängig', fn: () => db.save('deals', r) }); } },
  });
  const box = el.querySelector('.modal'); box.classList.add('kdmodal'); box.tabIndex = -1; box.focus({ preventScroll: true });
  el.querySelector('footer [data-close]').textContent = 'Fertig'; el.querySelector('footer [data-close]').className = 'btn primary';
  el.querySelector('footer .btn.primary').insertAdjacentHTML('beforebegin', '<small class="muted kd-auto">Wird sofort gespeichert</small>');

  // Abschnitte nur neu zeichnen, wenn sich ihr Inhalt geändert hat; wo gerade getippt wird, erst danach
  const tippt = s => { const a = document.activeElement; return s.contains(a) && a.matches('input:not([type=checkbox]),textarea,select') ; };
  function zeichne(zwang) {
    const d = deal(); if (!d) { if (!geloescht) { toast('Diese Karte wurde gelöscht', 'err'); } return close(); }
    for (const s of el.querySelectorAll('[data-s]')) { const k = s.dataset.s; if (k !== zwang && tippt(s)) continue; const h = TEIL[k](d, z).s; if (alt[k] !== h || k === zwang) { alt[k] = h; s.innerHTML = h; } }
    for (const n of ['titel', 'notiz']) { const f = el.querySelector(`[data-d=${n}]`); if (f !== document.activeElement && f.value !== (d[n] || '')) f.value = d[n] || ''; }
    el.querySelector('header h3').textContent = PIPELINES[d.board].name;
  }
  zeichne(); el.querySelector('.kd-stufen .on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const bald = debounce(() => { if (el.isConnected) zeichne(); }, 40), ab = db.onChange(bald);
  el.addEventListener('focusout', bald);
  const ende = new MutationObserver(() => { if (el.isConnected) return; ende.disconnect(); ab(); removeEventListener('keydown', taste, true); removeEventListener('hashchange', close); const d = deal(); if (done && d && d.updated !== start) done(d); }); ende.observe(document.getElementById('modal-root'), { childList: true });
  // Offene Eingaben sichern, bevor der Dialog zugeht (auch Klick daneben, Wischen, Escape). Escape schließt nur den obersten Dialog.
  const sichern = () => { if (el.contains(document.activeElement)) document.activeElement.blur(); };
  const taste = e => {
    if (e.key !== 'Escape' || !el.isConnected) return;
    const blatt = document.querySelector('.msheet-bg:not(.weg) [data-x]'), top = [...document.querySelectorAll('#modal-root .modal-bg:not(.zu)')].pop();
    if (document.activeElement?.matches('.aw-q') && !document.activeElement.closest('.aw').querySelector('.aw-liste').hidden) return;
    if (blatt) { e.stopImmediatePropagation(); return blatt.click(); }
    if (top && top !== el) { e.stopImmediatePropagation(); return top.querySelector('[data-close],[data-n]')?.click(); }
    sichern();
  };
  addEventListener('keydown', taste, true); addEventListener('hashchange', close);
  el.addEventListener('mousedown', e => { if (e.target === el) sichern(); }, true);
  el.addEventListener('click', e => { if (e.target.closest('[data-close]')) sichern(); if (e.target.closest('a[href^="#/"]')) { sichern(); setTimeout(close); } }, true);

  const setze = p => L.aendern(id, p);
  const neuTask = async (t, am) => { await L.aufgabeAnlegen(deal(), t, am); zeichne('aufgaben'); };
  const ausFeld = async sel => {   // Enter bzw. ＋ in den Schnellzeilen; Fokus bleibt für den nächsten Eintrag
    const f = el.querySelector(sel), t = f.value.trim(); if (!t) return f.focus();
    if (sel === '[data-tneu]') { const am = el.querySelector('[data-tam]').value; f.value = ''; await neuTask(t, am); }
    if (sel === '[data-cneu]') { f.value = ''; await setze({ checkliste: [...(deal().checkliste || []), { id: uid(), t, ok: false }] }); zeichne('check'); }
    if (sel === '[data-vneu]') { const d = deal(); f.value = ''; await db.log(el.querySelector('[data-vart]').value, t, { contactId: d.contactId, propertyId: d.propertyId, dealId: id }); zeichne('verlauf'); }
    el.querySelector(sel).focus();
  };
  el.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return; const t = e.target;
    for (const s of ['[data-tneu]', '[data-cneu]', '[data-vneu]']) if (t.matches(s)) { e.preventDefault(); return ausFeld(s); }
    if (t.matches('input[type=text]:not(.aw-q)')) { e.preventDefault(); t.blur(); }
  });
  const notizBald = debounce(v => { if (deal() && (deal().notiz || '') !== v) setze({ notiz: v }); }, 700);
  el.addEventListener('input', e => { if (e.target.matches('[data-d=notiz]')) notizBald(e.target.value); });
  el.addEventListener('change', async e => {
    const t = e.target, D = t.dataset, d = deal(); if (!d) return;
    if (D.d) { const v = t.value.trim(); if (D.d === 'titel' && !v) { t.value = d.titel; return toast('Der Titel darf nicht leer sein', 'err'); } if (v !== (d[D.d] || '')) await setze({ [D.d]: v }); return; }
    if (D.z) { const v = L.zahl(t.value); if (v === null) { toast('Bitte eine Zahl eingeben', 'err'); t.value = d[D.z] ? num(d[D.z], 2) : ''; return; } if (v !== (d[D.z] ?? '')) await setze({ [D.z]: D.z === 'wahrscheinlichkeit' && v !== '' ? Math.max(0, Math.min(100, v)) : v }); if (v !== '') t.value = num(deal()[D.z], 2); return; }
    if (D.feld) { const f = PIPELINES[d.board].felder.find(x => x.key === D.feld), v = t.type === 'checkbox' ? t.checked : f?.typ === 'zahl' ? L.zahl(t.value) : t.value.trim(); if (v === null) { t.value = ''; return toast('Bitte eine Zahl eingeben', 'err'); } await setze({ felder: { ...(d.felder || {}), [D.feld]: v } }); return; }
    if ('tabelle' in D) { t.blur(); await L.inTabelle(d, t.value); return zeichne('details'); }
    if (D.tdone) { t.blur(); await aufgaben.erledigen(db.get('tasks', D.tdone)); return zeichne('aufgaben'); }
    if (D.cok) { await setze({ checkliste: d.checkliste.map(x => x.id === D.cok ? { ...x, ok: t.checked } : x) }); return zeichne('check'); }
    if (D.ctext) { const v = t.value.trim(); await setze({ checkliste: v ? d.checkliste.map(x => x.id === D.ctext ? { ...x, t: v } : x) : d.checkliste.filter(x => x.id !== D.ctext) }); return; }
    if (t.name === 'kd-kontakt' && t.value) { z.kontakt = false; await L.verknuepfen(id, { contactId: t.value }); sichern(); return zeichne('kontakt'); }
    if (t.name === 'kd-objekt' && t.value) { z.objekt = false; await L.verknuepfen(id, { propertyId: t.value }); sichern(); return zeichne('objekt'); }
  });
  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const D = b.dataset, d = deal(); if (!d) return;
    const c = db.get('contacts', d.contactId), p = db.get('properties', d.propertyId);
    if (D.stufe) { await L.verschieben(d, D.stufe); return zeichne('stufe'); }
    if (D.grund) { await setze({ verlustGrund: d.verlustGrund === D.grund ? '' : D.grund }); return zeichne('stufe'); }
    if ('tok' in D) return ausFeld('[data-tneu]');
    if ('vok' in D) return ausFeld('[data-vneu]');
    if (D.schnell) return neuTask((D.schnell === 'anruf' ? 'Anrufen: ' : 'Nachfassen: ') + (c ? fullName(c) : d.titel), L.inTagen(D.schnell === 'anruf' ? 1 : 7));
    if (D.alt) { if (D.alt === 'task') await L.aufgabeAnlegen(d, d.naechsterSchritt, d.faellig || L.inTagen(1)); await setze({ naechsterSchritt: '', faellig: '' }); return zeichne('aufgaben'); }
    if (D.task) return taskForm(db.get('tasks', D.task));
    if (D.event) return terminVorschau(D.event);
    if (D.spaeter) { const t = db.get('tasks', D.spaeter); await aufgaben.verschieben([t], L.inTagen(1)); return zeichne('aufgaben'); }
    if ('termin' in D) return eventForm({ titel: c ? 'Termin ' + fullName(c) : d.titel, contactId: d.contactId, propertyId: d.propertyId, dealId: id, ...(p && adresse(p) ? { ort: adresse(p) } : {}) });
    if (D.cweg) { const vor = d.checkliste; await setze({ checkliste: vor.filter(x => x.id !== D.cweg) }); toast('Punkt entfernt', '', { label: 'Rückgängig', fn: () => setze({ checkliste: vor }) }); return zeichne('check'); }
    if ('wa' in D) return whatsapp(c, p);
    if ('kbearb' in D) return contactForm(c);
    if ('felder' in D) return felderForm(d.board);
    if (D.abbr) { z[D.abbr] = false; return zeichne(D.abbr); }
    if (D.menue) {
      const K = D.menue === 'kontakt', feld = K ? 'contactId' : 'propertyId', weg = d[feld];
      return menue(b, [[K ? '👤 Kontakt öffnen' : '⌂ Objekt öffnen', () => { sichern(); close(); location.hash = (K ? '#/kontakte/' : '#/objekte/') + weg; }], ['✎ Daten bearbeiten', () => K ? contactForm(c) : propertyForm(p)],
        [K ? '⇄ Anderen Kontakt wählen' : '⇄ Anderes Objekt wählen', () => { z[D.menue] = true; zeichne(D.menue); el.querySelector(`[data-s=${D.menue}] .aw-q`)?.focus(); }],
        ['Verknüpfung entfernen', async () => { await L.verknuepfen(id, { [feld]: '' }); toast('Verknüpfung entfernt', '', { label: 'Rückgängig', fn: () => L.verknuepfen(id, { [feld]: weg }) }); }, true]]);
    }
  });
}
