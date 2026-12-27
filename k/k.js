// Kundenseite von Keuerleber Immobilien: Unterlagen zu einem Objekt, Besichtigungstermin buchen, Selbstauskunft ausfüllen.
// Der Teil hinter dem # ist der persönliche Link (wird nicht an den Webserver übertragen).
import { ABSCHNITTE, ERKLAERUNG, DATENSCHUTZ, sichtbar, fehlend, pdf, pdfName } from '/crm/js/selbstauskunft.js';

import { h, api, token, gast, setze, meldung, tagText, fussZeile, kopf, kontaktKarte } from './basis.js';
import { objekt } from './objekt.js';
import { vergleich } from './vergleich.js';
import { mappe } from './mappe.js';

// ---------------------------------------------------------------- Besichtigungstermin
function ics(D, t) {
  const z = s => s.replace(/[-:]/g, ''), ende = t.ende || `${String((Number(t.start.slice(0, 2)) + (Number(t.start.slice(3)) >= 30 ? 1 : 0)) % 24).padStart(2, '0')}:${Number(t.start.slice(3)) >= 30 ? String(Number(t.start.slice(3)) - 30).padStart(2, '0') : String(Number(t.start.slice(3)) + 30).padStart(2, '0')}`;
  const esc = s => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const txt = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Keuerleber Immobilien//Termin//DE', 'BEGIN:VEVENT', `UID:${token.slice(0, 12)}-${z(t.datum)}${z(t.start)}@keuerleber-immobilien.de`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART;TZID=Europe/Berlin:${z(t.datum)}T${z(t.start)}00`, `DTEND;TZID=Europe/Berlin:${z(t.datum)}T${z(ende)}00`, `SUMMARY:${esc('Besichtigung: ' + (D.titel || 'Wohnung'))}`, `LOCATION:${esc(D.ort || D.adresse)}`,
    `DESCRIPTION:${esc([D.absender?.firma, D.absender?.name, D.absender?.tel].filter(Boolean).join(' · '))}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([txt], { type: 'text/calendar' })), download: 'Besichtigung.ics' }); document.body.append(a); a.click(); a.remove();
}
function gebucht(D, t, neu) {
  setze(h('p.ueber', {}, 'Besichtigung'), h('h1', {}, D.titel || 'Besichtigungstermin'),
    h('div.karte', {},
      h('div.ok-kopf', {}, h('span.haken', { 'aria-hidden': 'true' }, '✓'), h('div', {}, h('h2', {}, neu ? 'Ihr Termin ist gebucht' : 'Ihr Termin'), h('p', {}, `${tagText(t.datum)}, ${t.start} Uhr`))),
      (D.ort || D.adresse) ? h('p.muted', { style: null }, 'Treffpunkt: ' + (D.ort || D.adresse)) : null,
      D.hinweis ? h('p.text.muted', {}, D.hinweis) : null,
      h('div.reihe', {},
        h('button.btn.haupt', { type: 'button', onclick: () => ics(D, t) }, 'In meinen Kalender'),
        gast ? h('button.btn', { type: 'button', onclick: () => termin({ ...D, mein: null, aendern: true }) }, 'Anderen Termin wählen') : null,
        gast ? h('button.btn', { type: 'button', onclick: async e => { if (!confirm('Termin wirklich absagen?')) return; e.target.disabled = true; try { await api('storno'); setze(h('p.ueber', {}, 'Besichtigung'), h('h1', {}, 'Termin abgesagt'), h('div.karte', {}, h('p', {}, 'Danke für die Rückmeldung. Wenn Sie doch einen Termin möchten, öffnen Sie diesen Link einfach noch einmal.')), kontaktKarte(D)); } catch (x) { e.target.disabled = false; e.target.after(meldung(x.message)); } } }, 'Termin absagen') : null)),
    kontaktKarte(D));
}
function termin(D) {
  if (D.mein && !D.aendern) return gebucht(D, D.mein, false);
  let wahl = null;
  const tage = new Map(); for (const s of D.slots || []) { if (!tage.has(s.datum)) tage.set(s.datum, []); tage.get(s.datum).push(s); }
  const g = D.gast || {}, form = h('form', { hidden: true, novalidate: true });
  const anzeige = h('p.gewaehlt', { hidden: true });
  const knoepfe = [];
  const waehle = (s, b) => { wahl = s; knoepfe.forEach(x => x.setAttribute('aria-pressed', x === b)); anzeige.hidden = false; anzeige.textContent = `Gewählt: ${tagText(s.datum)}, ${s.start} Uhr`; form.hidden = false; form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
  const feld = (name, label, typ, wert, mehr = {}) => h('label.f' + (mehr.breit ? '.breit' : ''), {}, h('span', {}, label), typ === 'lang' ? h('textarea', { name, rows: 3 }) : h('input', { name, type: typ, value: wert || '', ...mehr.attr }));
  const absenden = h('button.btn.haupt.breit', { type: 'submit' }, 'Termin verbindlich buchen');
  form.append(h('div.raster', {},
    feld('name', 'Ihr Name', 'text', g.name, { breit: true, attr: { autocomplete: 'name', required: true } }),
    feld('tel', 'Telefon', 'tel', g.tel, { attr: { autocomplete: 'tel', inputMode: 'tel' } }),
    feld('email', 'E-Mail', 'email', g.email, { attr: { autocomplete: 'email' } }),
    feld('nachricht', 'Nachricht (optional)', 'lang', '', { breit: true })),
    h('p.muted.klein', { style: null }, 'Ihre Angaben verwenden wir nur für diesen Termin.'), h('div.reihe', {}, absenden));
  form.onsubmit = async e => {
    e.preventDefault(); form.querySelectorAll('.meldung').forEach(x => x.remove());
    const v = Object.fromEntries(new FormData(form));
    if (!wahl) return;
    if (String(v.name).trim().length < 2) { form.append(meldung('Bitte Ihren Namen angeben.')); return; }
    if (!String(v.tel).trim() && !String(v.email).trim()) { form.append(meldung('Bitte Telefon oder E-Mail angeben, damit wir Sie erreichen.')); return; }
    absenden.disabled = true; absenden.textContent = 'Wird gebucht …';
    try { const r = await api('buche', { slot: wahl.id, ...v }); gebucht({ ...D, ort: r.ort || D.ort }, r.termin, true); }
    catch (x) { if (x.daten?.slots) { termin({ ...D, slots: x.daten.slots, mein: null, fehler: x.message }); return; } absenden.disabled = false; absenden.textContent = 'Termin verbindlich buchen'; form.append(meldung(x.message)); }
  };
  setze(kopf(D, 'Besichtigung'),
    h('div.karte', {},
      h('h2', {}, D.aendern ? 'Neuen Termin wählen' : 'Wählen Sie Ihren Termin'),
      (D.ort || D.adresse) ? h('p.muted', {}, 'Treffpunkt: ' + (D.ort || D.adresse)) : null,
      D.hinweis ? h('p.text.muted', {}, D.hinweis) : null,
      D.fehler ? meldung(D.fehler + ' Bitte wählen Sie einen anderen.') : null,
      tage.size ? [...tage].map(([d, L]) => h('div.tag', {}, h('h3', {}, tagText(d)), h('div.slots', {}, L.map(s => { const b = h('button.slot', { type: 'button', 'aria-pressed': 'false' }, s.start + ' Uhr'); b.onclick = () => waehle(s, b); knoepfe.push(b); return b; }))))
        : h('p', { style: null }, 'Im Moment sind alle Termine vergeben. Melden Sie sich gerne direkt – wir finden einen Termin.'),
      anzeige, form),
    kontaktKarte(D));
}

// ---------------------------------------------------------------- Selbstauskunft
const ENTWURF = 'kre-auskunft-' + token.slice(0, 16);
async function alsPdf(D, d, zeit, knopf) {
  const alt = knopf.textContent; knopf.disabled = true; knopf.textContent = 'PDF wird erstellt …';
  try {
    if (!window.jspdf) await new Promise((ok, nein) => { const s = document.createElement('script'); s.src = '/crm/vendor/jspdf.umd.min.js'; s.onload = ok; s.onerror = () => nein(new Error('PDF konnte nicht erstellt werden.')); document.head.append(s); });
    pdf(window.jspdf.jsPDF, d, { titel: D.titel, adresse: D.adresse, absender: D.absender, eingereicht: zeit }).save(pdfName(d));
  } catch (e) { knopf.after(meldung(e.message)); }
  knopf.disabled = false; knopf.textContent = alt;
}
function auskunftFertig(D, d, zeit, neu) {
  setze(h('p.ueber', {}, 'Selbstauskunft'), h('h1', {}, D.titel || 'Selbstauskunft'),
    h('div.karte', {},
      h('div.ok-kopf', {}, h('span.haken', { 'aria-hidden': 'true' }, '✓'), h('div', {}, h('h2', {}, neu ? 'Vielen Dank!' : 'Bereits übermittelt'), h('p', {}, `Ihre Selbstauskunft ist am ${new Date(zeit).toLocaleDateString('de-DE')} bei uns eingegangen.`))),
      h('p.muted', { style: null }, 'Wir melden uns bei Ihnen. Für Ihre Unterlagen können Sie die ausgefüllte Auskunft als PDF speichern.'),
      h('div.reihe', {},
        (() => { const b = h('button.btn.haupt', { type: 'button' }, 'Als PDF herunterladen'); b.onclick = () => alsPdf(D, d, zeit, b); return b; })(),
        h('button.btn', { type: 'button', onclick: () => auskunft({ ...D, eingereicht: '', antwort: d, korrektur: true }) }, 'Angaben korrigieren'))),
    kontaktKarte(D));
}
function auskunft(D) {
  if (D.eingereicht && D.antwort) return auskunftFertig(D, D.antwort, D.eingereicht, false);
  let d = {};
  try { d = JSON.parse(localStorage.getItem(ENTWURF) || '{}') || {}; } catch { /* kein Entwurf */ }
  if (D.antwort) d = { ...D.antwort, ...d };
  const v = D.vorgabe || {}, teile = String(v.name || '').trim().split(/\s+/);
  d = { vorname: teile.length > 1 ? teile.slice(0, -1).join(' ') : '', nachname: teile.length ? teile[teile.length - 1] : '', email: v.email || '', tel: v.tel || '', ...Object.fromEntries(Object.entries(d).filter(([, x]) => x !== '')) };
  const form = h('form', { novalidate: true }), pflicht = ABSCHNITTE.flatMap(a => a.felder.filter(f => f.pflicht)).length + 1;
  const balken = h('i'), stand = h('span', {});
  const merken = () => { try { localStorage.setItem(ENTWURF, JSON.stringify(d)); } catch { /* privater Modus */ } const offen = fehlend(d).length; balken.style.width = Math.round((1 - Math.min(offen, pflicht) / pflicht) * 100) + '%'; stand.textContent = offen ? `Noch ${offen} Pflichtangabe${offen === 1 ? '' : 'n'}` : 'Alles ausgefüllt – bereit zum Absenden'; };
  const bedingt = [];
  const eingabe = f => {
    const id = 'f-' + f.k, set = w => { d[f.k] = w; merken(); bedingt.forEach(x => x()); };
    if (f.typ === 'jn') {
      return h('fieldset.f' + (f.breit ? '.breit' : ''), { 'data-k': f.k }, h('legend', {}, f.l, f.pflicht ? h('em', {}, ' *') : null),
        h('div.jn', {}, ['ja', 'nein'].map(o => h('label', {}, h('input', { type: 'radio', name: f.k, value: o, checked: d[f.k] === o, onchange: () => set(o) }), o === 'ja' ? 'Ja' : 'Nein'))));
    }
    let e;
    if (f.typ === 'wahl') e = h('select', { id, name: f.k, onchange: x => set(x.target.value) }, h('option', { value: '' }, 'Bitte wählen'), f.opt.map(o => h('option', { value: o, selected: d[f.k] === o }, o)));
    else if (f.typ === 'lang') e = h('textarea', { id, name: f.k, rows: 4, oninput: x => set(x.target.value) }, d[f.k] || '');
    else e = h('input', { id, name: f.k, type: f.typ === 'datum' ? 'date' : f.typ === 'tel' ? 'tel' : f.typ === 'email' ? 'email' : 'text', inputMode: f.typ === 'zahl' ? 'numeric' : f.typ === 'euro' ? 'decimal' : null, value: d[f.k] || '', placeholder: f.ph || '', autocomplete: f.ac || 'off', oninput: x => set(x.target.value) });
    return h('label.f' + (f.breit || f.typ === 'lang' ? '.breit' : ''), { 'data-k': f.k, for: id }, h('span', {}, f.l, f.pflicht ? h('em', {}, ' *') : null), e);
  };
  for (const a of ABSCHNITTE) {
    const raster = h('div.raster', {});
    for (const f of a.felder) { const el = eingabe(f); raster.append(el); if (f.wenn) bedingt.push(() => { el.hidden = !sichtbar(f, d); }); }
    form.append(h('fieldset', {}, h('legend', {}, a.titel), a.hinweis ? h('p.muted.klein', {}, a.hinweis) : null, raster));
  }
  bedingt.forEach(x => x());
  const richtig = h('input', { type: 'checkbox', checked: !!d.richtig, onchange: e => { d.richtig = e.target.checked; merken(); } });
  const zeileR = h('label.haken-zeile', { 'data-k': 'richtig' }, richtig, h('span', {}, ERKLAERUNG));
  const absenden = h('button.btn.haupt.breit', { type: 'submit' }, 'Selbstauskunft absenden');
  form.append(zeileR, h('p.muted.klein', { style: null }, DATENSCHUTZ), h('div.reihe', {}, absenden));
  form.onsubmit = async e => {
    e.preventDefault(); form.querySelectorAll('.meldung').forEach(x => x.remove()); form.querySelectorAll('.fehler').forEach(x => x.classList.remove('fehler'));
    const offen = fehlend(d);
    if (d.email && !/^\S+@\S+\.\S+$/.test(d.email)) offen.push('email');
    if (offen.length) { offen.forEach(k => form.querySelector(`[data-k="${k}"]`)?.classList.add('fehler')); const erst = form.querySelector('.fehler'); absenden.parentNode.after(meldung(`Bitte noch ${offen.length} Angabe${offen.length === 1 ? '' : 'n'} ergänzen (rot markiert).`)); erst?.scrollIntoView({ behavior: 'smooth', block: 'center' }); erst?.querySelector('input,select,textarea')?.focus({ preventScroll: true }); return; }
    absenden.disabled = true; absenden.textContent = 'Wird übermittelt …';
    const sauber = Object.fromEntries(Object.entries(d).filter(([k, x]) => x !== '' && x != null && (k === 'richtig' || ABSCHNITTE.some(a => a.felder.some(f => f.k === k && sichtbar(f, d))))));
    try { const r = await api('auskunft', { daten: sauber }); try { localStorage.removeItem(ENTWURF); } catch { /* egal */ } auskunftFertig(D, sauber, r.eingereicht, true); }
    catch (x) { absenden.disabled = false; absenden.textContent = 'Selbstauskunft absenden'; absenden.parentNode.after(meldung(x.message)); }
  };
  setze(kopf(D, 'Selbstauskunft'),
    h('p', {}, D.text || 'für die Wohnung benötigen wir eine kurze Selbstauskunft. Das dauert etwa 5 Minuten – Ihre Eingaben bleiben auf diesem Gerät gespeichert, bis Sie absenden.'),
    h('div.fort', {}, h('div', {}, balken), stand),
    form);
  merken();
}

// ---------------------------------------------------------------- Start
(async () => {
  if (!/^[a-z0-9]{20,48}$/.test(token)) { setze(h('h1', {}, 'Link unvollständig'), h('div.karte', {}, h('p', {}, 'Bitte öffnen Sie den Link noch einmal direkt aus unserer Nachricht.'))); fussZeile(); return; }
  try {
    const D = await api('hole'); fussZeile(D.absender);
    document.title = `${D.typ === 'termin' ? 'Besichtigung' : D.typ === 'auskunft' ? 'Selbstauskunft' : D.typ === 'vergleich' ? 'Ihr Vergleich' : D.typ === 'finanzierung' ? 'Finanzierungsmappe' : 'Unterlagen'} – ${D.absender?.firma || 'Keuerleber Immobilien'}`;
    (({ termin, auskunft, vergleich, finanzierung: mappe })[D.typ] || objekt)(D);
  } catch (e) {
    fussZeile(e.daten?.absender || {});
    const abg = e.status === 410;
    setze(h('h1', {}, abg ? 'Dieser Link ist abgelaufen' : e.netz ? 'Keine Verbindung' : 'Link nicht gefunden'),
      h('div.karte', {}, h('p', {}, abg ? 'Melden Sie sich gerne bei uns – wir schicken Ihnen einen neuen Link.' : e.netz ? e.message : 'Bitte öffnen Sie den Link noch einmal direkt aus unserer Nachricht oder melden Sie sich bei uns.'),
        e.netz ? h('div.reihe', {}, h('button.btn.haupt', { type: 'button', onclick: () => location.reload() }, 'Noch einmal versuchen')) : null));
  }
})();
window.addEventListener('hashchange', () => location.reload());
