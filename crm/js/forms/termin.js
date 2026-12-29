// Termin- und Aufgaben-Dialog: oben ein Satz in normaler Sprache, darunter alles zum Antippen.
import * as TB from '../termine/bestaetigung.js';
import { objekteVon, auswahlFuer, hinterlegen } from '../kontakte/objekte.js';
import { istOffen } from '../boards.js';
import * as db from '../db.js';
import { html, raw, inp, area, sel, chk, modal, toast, today, addDays, fmtDate, fullName } from '../util.js';
import { PRIOS, WIEDERHOLUNG } from '../consts.js';
import { kontaktFeld, objektFeld, setzen } from '../auswahl.js';
import { parseTermin, parseAufgabe } from '../termine/sprache.js';
import { aktive, ARTEN, DAUERN, dauerFuer, dauerText, minuten, hhmm, uhr, WT, wtag, tagKurz, kollisionen, naechsteFreie, erinnerungen, erinnerungFelder, ERINNERUNG_WAHL, minText, autoTitel, vorOrt, FERN, telVon, telLink, ueberNacht } from '../termine/zeit.js';

const chip = (attr, val, label, an, cls = '') => html`<button type="button" class="tf-chip ${cls} ${an ? 'on' : ''}" data-${raw(attr)}="${val}" aria-pressed="${an ? 'true' : 'false'}">${label}</button>`;
const markiere = (el, attr, an) => el.querySelectorAll(`[data-${attr}]`).forEach(b => { const x = an(b.getAttribute('data-' + attr)); b.classList.toggle('on', x); b.setAttribute('aria-pressed', x ? 'true' : 'false'); });
const offeneDeals = cid => db.all('deals').filter(d => d.contactId === cid && !/^(Abgeschlossen|Absage|Mietvertrag unterschrieben|Verloren|Auftrag erhalten)$/.test(d.stage || ''));

// ================================================================ Aufgabe
export function taskForm(t = {}, done) {
  const isNew = !t.id, montag = addDays(today(), (8 - wtag(today())) % 7 || 7);
  const TAGE = [[today(), 'Heute'], [addDays(today(), 1), 'Morgen'], [montag, montag === addDays(today(), 1) ? '' : 'Montag'], [addDays(today(), 7), '1 Woche'], ['', 'Ohne Datum']].filter((x, i, L) => x[1] && L.findIndex(y => y[0] === x[0]) === i);
  const st = { prio: t.prio || 'normal' }; let gelesen = null;
  const { el } = modal(isNew ? 'Neue Aufgabe' : 'Aufgabe bearbeiten', html`
    <div class="full tf-block">${inp('titel', 'Was ist zu tun?', t.titel, { req: 1, cls: 'full', ph: isNew ? 'z. B. „morgen 9 Uhr Neumann anrufen“' : '' })}<p class="tf-hin" data-hin hidden></p></div>
    <div class="full tf-block"><span class="tf-l">Wann?</span><div class="tf-reihe">${TAGE.map(([d, l]) => chip('tag', d, l, d === (t.faellig ?? today())))}</div>
      <div class="tf-zwei">${inp('faellig', 'Datum', t.faellig ?? today(), { type: 'date' })}${inp('zeit', 'Uhrzeit (erinnert dich)', t.zeit || '', { type: 'time' })}</div></div>
    ${kontaktFeld('contactId', 'Kontakt', t.contactId)}${objektFeld('propertyId', 'Objekt', t.propertyId)}
    <div class="full tf-block"><span class="tf-l">Priorität</span><div class="tf-reihe">${PRIOS.map(([v, l]) => chip('prio', v, l, v === st.prio, 'p-' + v))}</div></div>
    <details class="full tf-mehr" ${t.notiz || t.wiederholung || !isNew ? raw('open') : ''}><summary>Notiz und Wiederholung</summary><div class="grid">${area('notiz', 'Notiz', t.notiz, { rows: 2 })}${sel('wiederholung', 'Wiederholung', WIEDERHOLUNG, t.wiederholung || '')}${isNew ? '' : chk('done', 'Erledigt', t.done)}</div></details>`,
    {
      onSave: async v => {
        const basis = (t.id && db.get('tasks', t.id)) || t, titel = isNew && gelesen?.titel ? gelesen.titel : v.titel;
        if (!v.faellig) v.zeit = '';
        const fertig = !isNew && v.done && !basis.done; if (fertig) delete v.done;
        const rec = await db.save('tasks', { done: false, ...basis, ...v, titel, prio: st.prio });
        if (fertig) { const { completeTask } = await import('../views/tasks.js'); await completeTask(rec, true, true); }
        toast(fertig ? '✓ Erledigt' : `Aufgabe gespeichert${rec.faellig ? ` – ${tagKurz(rec.faellig)}${rec.zeit ? ', ' + rec.zeit : ''}` : ''}`, '', isNew ? { label: 'Rückgängig', fn: () => db.del('tasks', rec.id) } : null); done && done(rec);
      },
      danger: isNew ? null : { label: 'Löschen', confirm: 'Aufgabe löschen?', fn: async () => { const alt = { ...db.get('tasks', t.id) }; await db.del('tasks', t.id); toast('Aufgabe gelöscht', '', { label: 'Rückgängig', fn: () => db.save('tasks', alt) }); done && done(); } },
    });
  el.querySelector('.modal').classList.add('tf-modal');
  const f = el.querySelector('form'), q = n => f.elements[n], aw = c => el.querySelector(`.aw[data-aw=${c}]`);
  const tage = () => markiere(el, 'tag', d => d === q('faellig').value);
  el.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { q('faellig').value = b.dataset.tag; tage(); });
  q('faellig').addEventListener('change', tage);
  el.querySelectorAll('[data-prio]').forEach(b => b.onclick = () => { st.prio = b.dataset.prio; markiere(el, 'prio', p => p === st.prio); });
  if (isNew) {
    let alt = {};
    q('titel').addEventListener('input', () => {
      const r = parseAufgabe(q('titel').value), hin = el.querySelector('[data-hin]'); gelesen = q('titel').value.trim() ? r : null;
      if ((r.mehr.datum || r.zeit) && r.faellig !== alt.faellig) { q('faellig').value = r.faellig; tage(); }
      if (r.zeit && r.zeit !== alt.zeit) q('zeit').value = r.zeit;
      if (r.contactId && r.contactId !== alt.contactId) setzen(aw('contacts'), r.contactId, { still: true });
      if (r.propertyId && r.propertyId !== alt.propertyId) setzen(aw('properties'), r.propertyId, { still: true });
      if (r.prio !== 'normal' && r.prio !== alt.prio) { st.prio = r.prio; markiere(el, 'prio', p => p === st.prio); }
      if (r.wiederholung && r.wiederholung !== alt.wiederholung) q('wiederholung').value = r.wiederholung;
      alt = r;
      const teile = [r.mehr.datum || r.zeit ? `${tagKurz(r.faellig)}${r.zeit ? ', ' + r.zeit : ''}` : '', r.contactId ? fullName(db.get('contacts', r.contactId)) : '', r.prio === 'hoch' ? 'wichtig' : ''].filter(Boolean);
      hin.hidden = !teile.length && !r.mehr.kontakte.length;
      hin.innerHTML = html`${teile.length ? html`✓ Erkannt: <b>${r.titel}</b> · ${teile.join(' · ')}` : ''}${!q('contactId').value && r.mehr.kontakte.length ? html`<span class="tf-wer">Wer? ${r.mehr.kontakte.map(c => html`<button type="button" class="tf-chip" data-kid="${c.id}">${fullName(c)}</button>`)}</span>` : ''}`.s;
      hin.querySelectorAll('[data-kid]').forEach(b => b.onclick = () => { setzen(aw('contacts'), b.dataset.kid); b.closest('.tf-wer').remove(); });
    });
  }
}

// ================================================================ Termin
/** Vorbelegte Titel aus Menüs („Termin Max Muster“, „Rückruf …“) zählen als automatisch */
function titelIstAuto(e) {
  if (!e.titel) return true; const c = e.contactId && db.get('contacts', e.contactId), n = c ? fullName(c) : '';
  return e.titel === autoTitel(e) || (!e.id && !!n && new RegExp('^(Termin|Beratungsgespräch|Besichtigung|Rückruf)\\s').test(e.titel) && e.titel.endsWith(n));
}
function artRaten(e) {
  if (/^Rückruf|^Telefon/.test(e.titel || '')) return 'Telefonat';
  const d = e.contactId ? offeneDeals(e.contactId)[0] : null, c = e.contactId && db.get('contacts', e.contactId);
  if (d) return d.board === 'vertrieb' && /^(Anfrage|Beratungsgespräch)$/.test(d.stage) ? 'Beratungsgespräch' : d.stage === 'Notartermin' ? 'Notartermin' : 'Besichtigung';
  return e.propertyId || !c || /Miet/.test(c.kategorie || '') ? 'Besichtigung' : 'Beratungsgespräch';
}
/** eventForm({ contactId, propertyId, datum, start, art, … }, gespeichert => …) – vorgabe._zeile füllt die oberste Zeile */
export function eventForm(vorgabe = {}, done) {
  const { _zeile = '', ...e } = vorgabe, isNew = !e.id;
  if (isNew && e.contactId && !e.propertyId) { const ps = [...new Set(offeneDeals(e.contactId).map(d => d.propertyId).filter(id => id && db.get('properties', id)))]; if (ps.length === 1) e.propertyId = ps[0]; else if (!ps.length) { const o = objekteVon(db.get('contacts', e.contactId)); if (o.length === 1) e.propertyId = o[0]; } }
  const st = { mit: [...(e.mitObjekte || [])], bestaetigen: false, art: e.art ? (e.art === 'Sonstiges' && (e.ort === 'Telefon' || /^Rückruf/.test(e.titel || '')) ? 'Telefonat' : e.art) : isNew ? artRaten(e) : 'Sonstiges', wo: FERN.includes(e.ort) ? e.ort : 'vor', kern: '', erin: erinnerungen(e) };
  if (st.art === 'Telefonat') st.wo = 'Telefon';
  // Was du selbst geändert hast, fasst die Automatik nicht mehr an
  const hand = { art: !!e.art, titel: !titelIstAuto(e), ort: !!e.ort && !FERN.includes(e.ort) && e.ort !== vorOrt(e), zeit: !!e.start, dauer: !!(e.start && e.ende), erin: false, datum: !!e.datum };
  const ganz = !isNew && !e.start; let dauer = e.start && e.ende ? (ueberNacht(e) ? 1440 - minuten(e.start) + minuten(e.ende) : Math.max(5, minuten(e.ende) - minuten(e.start))) : dauerFuer(st.art);
  let datum = e.datum || today(), start = e.start || (ganz ? '' : naechsteFreie(datum, dauer, 600) || naechsteFreie(datum, dauer));
  if (!start && !ganz) { if (!hand.datum) { datum = addDays(datum, 1); start = naechsteFreie(datum, dauer, 600) || '10:00'; } else start = '10:00'; }
  const ende0 = start ? (e.start && e.ende ? e.ende : hhmm(Math.min(1439, minuten(start) + dauer))) : '';

  const { el } = modal(isNew ? 'Neuer Termin' : 'Termin bearbeiten', html`
    ${isNew ? html`<div class="full tf-zeile"><input type="text" data-zeile autocomplete="off" enterkeyhint="done" aria-label="Termin in einem Satz" placeholder="Einfach schreiben: „Mo 14 Uhr Besichtigung mit Neumann“" value="${_zeile}"></div>` : ''}
    <div class="full tf-kurz" data-kurz aria-live="polite"></div>
    <div class="full tf-block"><div class="tf-reihe tf-arten" role="group" aria-label="Art">${ARTEN.map(([k, l, ic]) => chip('art', k, html`<i aria-hidden="true">${ic}</i>${l}`, k === st.art))}</div></div>
    <div class="full tf-block"><span class="tf-l">Tag <input type="date" name="datum" value="${datum}" required aria-label="Anderes Datum"></span><div class="tf-tage" data-tage role="group" aria-label="Tag"></div></div>
    <div class="full tf-block"><span class="tf-l">Uhrzeit <span class="tf-vb"><input type="time" name="start" value="${start}" aria-label="Beginn"><i>–</i><input type="time" name="ende" value="${ende0}" aria-label="Ende"></span></span>
      <div data-mituhr><div class="tf-zeiten" data-zeiten role="group" aria-label="Beginn"></div></div><p class="tf-warn" data-warn hidden></p>
      <div class="tf-reihe tf-dauer" role="group" aria-label="Dauer">${DAUERN.map(d => chip('dauer', d, dauerText(d), d === dauer))}${chip('ganz', '1', 'Ganztägig', !start)}</div></div>
    ${kontaktFeld('contactId', 'Mit wem?', e.contactId)}${objektFeld('propertyId', 'Objekt', e.propertyId)}
    <div class="full tf-block" data-objbox hidden></div>
    <div class="full tf-block"><span class="tf-l">Wo?</span><div class="tf-reihe">${[['vor', '📍 Vor Ort'], ['Telefon', '📞 Telefon'], ['Video', '🎥 Video']].map(([k, l]) => chip('wo', k, l, k === st.wo))}</div>
      <input type="text" name="ort" value="${e.ort || ''}" autocomplete="off" aria-label="Ort" placeholder="Adresse oder Treffpunkt"></div>
    <div class="full tf-block"><span class="tf-l">Erinnerung</span><div class="tf-reihe" data-erinbox role="group" aria-label="Erinnerung vor dem Termin">${chip('erin', '0', 'Keine', !st.erin.length)}${[...new Set([...ERINNERUNG_WAHL.map(x => x[0]), ...st.erin])].sort((a, b) => a - b).map(m => chip('erin', m, minText(m), st.erin.includes(m)))}</div><p class="tf-hin" data-erinhin hidden>Ganztägige Termine haben keine Uhrzeit, an die erinnert werden kann.</p></div>
    ${inp('titel', 'Titel (macht das CRM)', e.titel, { req: 1, cls: 'full' })}
    ${area('notiz', 'Notiz', e.notiz, { rows: 2 })}`,
    {
      onSave: async v => {
        const alt = e.id ? db.get('events', e.id) || e : e;   // frisch lesen: der Google-Abgleich kann inzwischen eine Google-ID vergeben haben
        const rec0 = { ...alt, titel: v.titel, art: st.art === 'Telefonat' ? 'Sonstiges' : st.art, datum: v.datum, start: v.start, ende: v.start ? v.ende || v.start : '', ort: v.ort, contactId: v.contactId, propertyId: v.propertyId, notiz: v.notiz, ...(st.mit.length || alt.mitObjekte ? { mitObjekte: v.propertyId ? st.mit.filter(x => x !== v.propertyId) : [] } : {}), ...(hand.erin ? erinnerungFelder(st.erin) : {}) };
        if (alt.danach && !isNew && v.datum >= today() && v.datum !== alt.datum) { rec0.danach = ''; rec0.ergebnis = ''; }
        const vorher = isNew ? null : { ...alt }, rec = await db.save('events', rec0); let akt = null;
        if (isNew && v.contactId) akt = await db.log(rec.art === 'Besichtigung' ? 'besichtigung' : 'meeting', `${st.art} geplant am ${fmtDate(v.datum)}${v.start ? ' ' + v.start : ''}`, { contactId: v.contactId, propertyId: v.propertyId });
        const V = isNew && v.contactId && v.propertyId && rec.art === 'Besichtigung' ? db.all('deals').filter(d => d.contactId === v.contactId && ['vertrieb', 'miete'].includes(d.board) && !d.propertyId && istOffen(d)) : [], leer = V.length === 1 && !db.all('deals').some(d => d.contactId === v.contactId && d.propertyId === v.propertyId) ? V[0] : null;
        if (leer) await db.save('deals', { ...leer, propertyId: v.propertyId });   // Wohnung am Vorgang ergänzen
        const weg = isNew && rec.art === 'Besichtigung' && v.contactId ? await hinterlegen(v.contactId, [v.propertyId, ...(rec.mitObjekte || [])]) : null;   // Objekte beim Kontakt merken
        if (st.bestaetigen) setTimeout(() => TB.senden(rec.id), 0);
        else toast(`${isNew ? 'Termin eingetragen' : 'Termin gespeichert'}: ${tagKurz(rec.datum)}${rec.start ? ', ' + rec.start : ''}`, '', { label: 'Rückgängig', fn: async () => {
          if (isNew) { if (weg) await weg(); if (leer) await db.save('deals', { ...db.get('deals', leer.id), propertyId: '' }); await db.del('events', rec.id); if (akt) await db.del('activities', akt.id); } else { const j = db.get('events', rec.id) || rec; await db.save('events', { ...j, ...vorher, googleId: j.googleId, googleSynced: j.googleSynced }); }
        } });
        done && done(rec);
      },
      onMount: m => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn tf-tb'; b.dataset.tfTb = ''; b.hidden = true; const F = m.querySelector('form'); m.querySelector('footer').append(b); b.onclick = () => { st.bestaetigen = true; F.requestSubmit(); setTimeout(() => { st.bestaetigen = false; }, 0); }; },
      danger: isNew ? null : { label: 'Löschen', confirm: 'Termin löschen?', fn: async () => { const { entfernen } = await import('../termine/vorschau.js'); await entfernen(e.id, 'Termin gelöscht'); done && done(); } },
    });
  el.querySelector('.modal').classList.add('tf-modal');
  const f = el.querySelector('form'), q = n => f.elements[n], aw = c => el.querySelector(`.aw[data-aw=${c}]`), kurz = el.querySelector('[data-kurz]'), warn = el.querySelector('[data-warn]');
  let gelesen = null, spaet = false;
  const stand = () => ({ art: st.art, ort: q('ort').value, contactId: q('contactId').value, propertyId: q('propertyId').value });

  // Objekte zum Antippen: was beim Kontakt hinterlegt ist, freie Mietwohnungen bei Mietinteressenten, Wohnungen im selben Haus
  const objekteZeichnen = () => {
    const box = el.querySelector('[data-objbox]'), s = stand(), an = [s.propertyId, ...st.mit].filter(Boolean), L = st.art === 'Besichtigung' || st.mit.length ? auswahlFuer(s.contactId, an) : [], key = L.map(p => p.id).join() + '/' + an.join();
    if (box.dataset.key === key) return; box.dataset.key = key; box.hidden = !L.length || (L.length === 1 && an.length === 1);
    box.innerHTML = box.hidden ? '' : html`<span class="tf-l">Was wird besichtigt? <small class="muted">Mehrere möglich</small></span><div class="tf-reihe tf-wrap">${L.map(p => chip('obj', p.id, TB.kurzName(p), an.includes(p.id)))}</div>`.s;
    box.querySelectorAll('[data-obj]').forEach(b => b.onclick = () => {
      const id = b.dataset.obj, h = q('propertyId').value;
      if (id === h) { const n = st.mit.shift() || ''; setzen(aw('properties'), n); } else if (st.mit.includes(id)) st.mit = st.mit.filter(x => x !== id); else if (!h) setzen(aw('properties'), id); else st.mit.push(id);
      zeigen();
    });
  };
  const tbKnopf = () => {
    const b = el.querySelector('[data-tf-tb]'); if (!b) return; const s = stand(), E = TB.empfaenger({ ...e, contactId: s.contactId }), vorbei = q('datum').value < today();
    b.hidden = !q('start').value || vorbei || !(E.email || E.tel); b.textContent = E.email ? '✉ Speichern + Bestätigung senden' : '💬 Speichern + Bestätigung senden'; b.title = `an ${E.email || E.tel}`;
  };
  const tageZeichnen = () => {
    const box = el.querySelector('[data-tage]'), t0 = today(), d0 = q('datum').value, ab = d0 && (d0 < t0 || d0 > addDays(t0, 13)) ? addDays(d0, -((wtag(d0) + 6) % 7)) : t0, zahl = {};
    aktive().forEach(x => { if (x.id !== e.id) zahl[x.datum] = (zahl[x.datum] || 0) + 1; });
    box.innerHTML = Array.from({ length: 14 }, (_, i) => { const d = addDays(ab, i), w = wtag(d), n = zahl[d] || 0;
      return html`<button type="button" data-tag="${d}" class="${d === d0 ? 'on' : ''} ${w === 0 || w === 6 ? 'we' : ''}" aria-pressed="${d === d0 ? 'true' : 'false'}" aria-label="${WT[w]} ${fmtDate(d)}${n ? `, ${n} Termin${n > 1 ? 'e' : ''}` : ''}"><small>${d === t0 ? 'Heute' : d === addDays(t0, 1) ? 'Morgen' : WT[w]}</small><b>${+d.slice(8)}.</b><i>${'•'.repeat(Math.min(3, n))}</i></button>`.s; }).join('');
    box.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { q('datum').value = b.dataset.tag; hand.datum = true; tagNeu(); });
  };
  const zeitenZeichnen = () => {
    const box = el.querySelector('[data-zeiten]'), d = q('datum').value, s = q('start').value, jetzt = d === today() ? minuten(uhr()) : d < today() ? 1440 : 0;
    box.innerHTML = Array.from({ length: 24 }, (_, i) => { const m = 480 + i * 30, z = hhmm(m), k = kollisionen({ datum: d, start: z, dauer: 30, id: e.id })[0], eng = !k && kollisionen({ datum: d, start: z, dauer, id: e.id })[0];
      return html`<button type="button" data-zeit="${z}" class="${z === s ? 'on' : ''} ${k ? 'belegt' : eng ? 'eng' : ''} ${m < jetzt ? 'vorbei' : ''}" aria-pressed="${z === s ? 'true' : 'false'}" title="${k ? `Belegt: ${k.titel} (${k.start}–${k.ende || k.start})` : eng ? `Danach: ${eng.titel} um ${eng.start}` : ''}" aria-label="${z}${k ? ', belegt: ' + k.titel : ''}">${z}</button>`.s; }).join('');
    box.querySelectorAll('[data-zeit]').forEach(b => b.onclick = () => { hand.zeit = true; setzeStart(b.dataset.zeit); });
  };
  const zeigen = () => {
    const s = stand(), an = q('start').value, d = q('datum').value, c = s.contactId && db.get('contacts', s.contactId), tel = telVon(c), w = gelesen?.mehr, k = an ? kollisionen({ datum: d, start: an, dauer, id: e.id }) : [];
    if (!hand.titel) q('titel').value = st.kern || autoTitel(s);
    markiere(el, 'dauer', x => !!an && +x === dauer); markiere(el, 'ganz', () => !an); markiere(el, 'art', x => x === st.art); markiere(el, 'wo', x => x === st.wo); markiere(el, 'erin', x => +x ? st.erin.includes(+x) : !st.erin.length);
    el.querySelector('[data-mituhr]').hidden = !an; el.querySelector('[data-erinbox]').hidden = !an; el.querySelector('[data-erinhin]').hidden = !!an; q('ende').disabled = !an;
    objekteZeichnen(); tbKnopf();
    kurz.innerHTML = html`<b>${q('titel').value}</b><span>${d ? tagKurz(d) : ''}${an ? html` · ${an}–${q('ende').value} · ${dauerText(dauer)}` : ' · ganztägig'}${tel ? html` · <a href="${telLink(tel)}">📞 ${tel}</a>` : c ? ' · keine Nummer hinterlegt' : ''}</span>${k.length ? html`<span class="tf-belegt">⚠ belegt: ${k[0].titel}</span>` : ''}
      ${w && !s.contactId && w.kontakte.length ? html`<span class="tf-wer">Wer genau? ${w.kontakte.map(x => html`<button type="button" class="tf-chip" data-kid="${x.id}">${fullName(x)}</button>`)}</span>` : ''}${w && !s.propertyId && w.objekte.length ? html`<span class="tf-wer">Welches Objekt? ${w.objekte.slice(0, 4).map(x => html`<button type="button" class="tf-chip" data-oid="${x.id}">${x.titel}</button>`)}</span>` : ''}`.s;
    kurz.querySelectorAll('[data-kid]').forEach(b => b.onclick = () => setzen(aw('contacts'), b.dataset.kid)); kurz.querySelectorAll('[data-oid]').forEach(b => b.onclick = () => setzen(aw('properties'), b.dataset.oid));
    const frei = k.length ? naechsteFreie(d, dauer, minuten(an), e.id) : '';
    warn.hidden = !k.length && !spaet;
    warn.innerHTML = html`${spaet ? 'Termine gehen bis 24 Uhr – für den nächsten Tag bitte einen zweiten Termin anlegen. ' : ''}${k.length ? html`⚠ Überschneidet sich mit ${k.map((x, i) => html`${i ? ' und ' : ''}<b>${x.titel}</b> (${x.start}${x.ende && x.ende !== x.start ? '–' + x.ende : ''})`)}${frei ? html` <button type="button" class="tf-chip" data-frei>Frei ab ${frei}</button>` : ''}` : ''}`.s;
    warn.querySelector('[data-frei]')?.addEventListener('click', () => { hand.zeit = true; setzeStart(frei); });
  };
  const setzeStart = z => { q('start').value = z; spaet = !!z && minuten(z) + dauer > 1440; q('ende').value = z ? hhmm(Math.min(1439, minuten(z) + dauer)) : ''; zeitenZeichnen(); zeigen(); };
  const setzeDauer = d => { dauer = d; setzeStart(q('start').value || naechsteFreie(q('datum').value, d, 600, e.id) || '10:00'); };
  const tagNeu = () => { if (!q('datum').value) return; if (!hand.zeit && q('start').value) q('start').value = naechsteFreie(q('datum').value, dauer, 600, e.id) || naechsteFreie(q('datum').value, dauer, 480, e.id) || '10:00'; tageZeichnen(); setzeStart(q('start').value); };
  const ortNeu = () => { if (st.wo !== 'vor') q('ort').value = st.wo; else if (!hand.ort) q('ort').value = vorOrt(stand()); };
  const setzeArt = a => { st.art = a; if (a === 'Telefonat') st.wo = 'Telefon'; else if (st.wo === 'Telefon' && !hand.wo) st.wo = 'vor'; ortNeu(); if (!hand.dauer && q('start').value) setzeDauer(dauerFuer(a)); else { zeitenZeichnen(); zeigen(); } };

  el.querySelectorAll('[data-art]').forEach(b => b.onclick = () => { hand.art = true; setzeArt(b.dataset.art); });
  el.querySelectorAll('[data-dauer]').forEach(b => b.onclick = () => { hand.dauer = true; setzeDauer(+b.dataset.dauer); });
  el.querySelector('[data-ganz]').onclick = () => { hand.zeit = true; setzeStart(q('start').value ? '' : naechsteFreie(q('datum').value, dauer, 600, e.id) || '10:00'); };
  el.querySelectorAll('[data-wo]').forEach(b => b.onclick = () => { st.wo = b.dataset.wo; hand.wo = true; if (st.wo === 'vor' && FERN.includes(q('ort').value)) q('ort').value = ''; if (st.wo !== 'Telefon' && st.art === 'Telefonat') st.art = 'Sonstiges'; ortNeu(); zeigen(); if (st.wo === 'vor' && !q('ort').value) q('ort').focus(); });
  el.querySelectorAll('[data-erin]').forEach(b => b.onclick = () => { const m = +b.dataset.erin; hand.erin = true; st.erin = !m ? [] : st.erin.includes(m) ? st.erin.filter(x => x !== m) : [...st.erin, m]; zeigen(); });
  q('datum').addEventListener('change', () => { hand.datum = true; tagNeu(); });
  q('start').addEventListener('change', () => { hand.zeit = true; setzeStart(q('start').value); });
  q('ende').addEventListener('change', () => { const s = q('start').value, n = q('ende').value; if (!s || !n) return; hand.dauer = true; spaet = n < s; if (spaet) q('ende').value = '23:59'; dauer = Math.max(5, minuten(q('ende').value) - minuten(s)); zeitenZeichnen(); zeigen(); });
  q('ort').addEventListener('input', () => { hand.ort = !!q('ort').value.trim(); st.wo = FERN.includes(q('ort').value.trim()) ? q('ort').value.trim() : 'vor'; zeigen(); });
  q('titel').addEventListener('input', () => { hand.titel = !!q('titel').value.trim(); zeigen(); });
  q('titel').addEventListener('blur', () => { if (!q('titel').value.trim()) { hand.titel = false; st.kern = ''; zeigen(); } });
  el.addEventListener('change', ev => {
    if (ev.target === q('contactId')) { const id = ev.target.value; if (id && !q('propertyId').value && isNew) { const ps = [...new Set(offeneDeals(id).map(d => d.propertyId).filter(x => x && db.get('properties', x)))]; if (ps.length === 1) setzen(aw('properties'), ps[0], { still: true }); } }
    if (ev.target === q('contactId') || ev.target === q('propertyId')) { ortNeu(); if (isNew && !hand.art && ev.target.value) setzeArt(artRaten(stand())); else zeigen(); }
  });

  // Oberste Zeile: nur übernehmen, was sich im Text geändert hat – von Hand Angetipptes bleibt sonst stehen
  const zeile = el.querySelector('[data-zeile]');
  const lesen = () => {
    const r = zeile.value.trim() ? parseTermin(zeile.value) : null, a = gelesen; gelesen = r;
    if (!r) { st.kern = ''; zeigen(); return; }
    const neu = (x, y) => x && x !== y;
    if (neu(r.contactId, a?.contactId)) setzen(aw('contacts'), r.contactId);
    if (neu(r.propertyId, a?.propertyId)) setzen(aw('properties'), r.propertyId);
    const art = r.art !== 'Sonstiges' ? r.art : r.mehr.fern === 'Telefon' ? 'Telefonat' : r.mehr.kern.length > 2 ? 'Sonstiges' : '', artA = a && (a.art !== 'Sonstiges' ? a.art : a.mehr.fern === 'Telefon' ? 'Telefonat' : a.mehr.kern.length > 2 ? 'Sonstiges' : '');
    if (neu(art, artA)) { hand.art = art !== 'Sonstiges'; setzeArt(art); }
    if (neu(r.mehr.fern, a?.mehr.fern)) { st.wo = r.mehr.fern; hand.wo = true; }
    if (neu(r.mehr.datum, a?.mehr.datum)) { q('datum').value = r.datum; hand.datum = true; tagNeu(); }
    if (neu(r.mehr.dauer, a?.mehr.dauer)) { hand.dauer = true; dauer = r.mehr.dauer; }
    if (neu(r.start, a?.start)) { hand.zeit = true; q('start').value = r.start; }
    st.kern = r.mehr.kern.length > 2 ? r.titel : ''; ortNeu(); setzeStart(q('start').value);
  };
  zeile?.addEventListener('input', lesen);
  ortNeu(); if (!isNew && e.ort) q('ort').value = e.ort;
  tageZeichnen(); zeitenZeichnen(); if (_zeile) lesen(); else zeigen();
  el.querySelector('.tf-arten .on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); el.querySelector('.mbody').scrollTop = 0;
  return el;
}
