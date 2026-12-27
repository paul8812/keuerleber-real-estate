// Schnellerfassung: kopierten Text einfügen (WhatsApp, Insta-DM, Portal-Mail, Telefonnotiz) → Kontakt + Karte + Eintrag unter „Anfragen“.
// Alles Erkannte steht zum Prüfen darunter; ob die Person schon im CRM ist, wird beim Tippen abgeglichen.
import * as db from './db.js';
import { html, inp, sel, toast, modal, fullName, uid, idFor } from './util.js';
import { QUELLEN, PIPELINES, sl } from './consts.js';
import { liste as boardListe } from './boards.js';
import { objektFeld, setzen as feldSetzen } from './auswahl.js';
import { finde, sicher, telKern } from './abgleich.js';
import { zeilen, anlageDaten } from './anfragen/formular.js';
import { einordnen, ergaenzen, schritt, telFelder, abweichungText, INV } from './anfragen/person.js';
import { nachOben } from './anfragen/leads.js';
import * as portal from './portal.js';

const EIGENE = /keuerleber|immobilienscout|immowelt|kleinanzeigen|noreply|no-reply|mailer-daemon|example\./i;
const EIGENE_TEL = '15167692176';

const betrag = s => { const n = Number((String(s).replace(/\.(?=\d{3})/g, '').match(/\d+(?:,\d+)?/) || ['0'])[0].replace(',', '.')) * (/k|tsd|tausend/i.test(s) ? 1000 : 1); return n ? n.toLocaleString('de-DE') + ' €' : ''; };

export function parseAnfrage(text) {
  const t = String(text || ''), r = {};
  r.email = (t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []).find(e => !EIGENE.test(e)) || '';
  const tels = (t.match(/(?:\+|00)?\d[\d \t/().-]{6,}\d/g) || []).map(x => x.trim()).filter(x => { const d = x.replace(/\D/g, ''); return d.length >= 8 && d.length <= 15 && !d.endsWith(EIGENE_TEL) && !/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(x) && !/^(19|20)\d{2}\b/.test(x) && /^(\+|00|0)/.test(x); });
  r.tel = tels[0] || '';
  // WhatsApp-Verlauf: „[27.12.26, 10:12:01] Max Muster: Hallo …“ bzw. „27.12.26, 10:12 - Max Muster: …“ → Absender (Nummer, wenn nicht gespeichert)
  const waAbs = [...t.matchAll(/(?:^|\n)\u200e?\[?\d{1,2}\.\d{1,2}\.\d{2,4},? \d{1,2}:\d{2}(?::\d{2})?\]?(?: -)? ([^:\n]{2,40}):/g)].map(m => m[1].replace(/^~\s*/, '').trim()).find(n => !/keuerleber/i.test(n)) || '';
  if (/^\+?[\d\s()/-]{8,}$/.test(waAbs)) r.tel = waAbs;
  const grab = re => (t.match(re) || [])[1]?.trim() || '';
  let vor = grab(/vorname\s*[:=]\s*([^\n,;]+)/i), nach = grab(/nachname\s*[:=]\s*([^\n,;]+)/i);
  let anrede = grab(/anrede\s*[:=]\s*(Frau|Herr)/i);
  if (!vor && !nach) {
    let name = grab(/(?:^|\n)\s*(?:name|kontakt(?:name)?|absender|von)\s*[:=]\s*(?:(?:Frau|Herr)\s+)?([^\n<,;]+)/i);
    if (!name && waAbs && !/\d{4}/.test(waAbs)) name = waAbs;
    if (!name) name = grab(/(?:[Mm]ein Name ist|[Ii]ch hei(?:ß|ss)e|[Hh]ier (?:ist|schreibt))\s+([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+){0,2})/) || grab(/[Ii]ch bin(?: der| die)?\s+([A-ZÄÖÜ][\wäöüß-]+\s+[A-ZÄÖÜ][\wäöüß-]+)/);
    if (!name) name = grab(/(?:freundlichen|besten|lieben|herzlichen|schönen|viele|beste|liebe|schöne|herzliche)\s+gr(?:ü|ue)(?:ß|ss)e?n?,?\s*\n+\s*([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+){0,2})\s*(?:\n|$)/i);
    const m = [...t.matchAll(/\b(Frau|Herr)\s+((?:Dr\.\s*)?[A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/g)].find(x => !/keuerleber/i.test(x[2]));
    if (!name && m) { name = m[2]; anrede ||= m[1]; }
    else if (m && name.includes(m[2].split(/\s+/).pop())) anrede ||= m[1];
    if (!name && r.email) { const lp = r.email.split('@')[0].split(/[._-]/).filter(x => /^[a-zäöü]{2,}$/i.test(x)); if (lp.length >= 2) name = lp.slice(0, 2).map(x => x[0].toUpperCase() + x.slice(1)).join(' '); }
    const parts = name.replace(/^Dr\.\s*/, '').split(/\s+/).filter(Boolean);
    if (parts.length > 1) { nach = parts.pop(); vor = parts.join(' '); } else nach = parts[0] || '';
  }
  if (!anrede) { const m = [...t.matchAll(/\b(Frau|Herr)\b(?!\s+(?:Dr\.\s*)?Keuerleber)/g)][0]; anrede = m && !/sehr geehrte[rs]?\s*$/i.test(t.slice(0, m.index)) ? m[1] : ''; }
  Object.assign(r, { vorname: vor, nachname: nach, anrede: anrede || '' });
  r.quelle = /immobilienscout|immoscout|is24/i.test(t) ? 'ImmoScout24' : /immowelt/i.test(t) ? 'Immowelt' : /kleinanzeigen/i.test(t) ? 'Kleinanzeigen' : /keuerleber-immobilien\.de|website|homepage|kontaktformular/i.test(t) ? 'Website' : /tiktok/i.test(t) ? 'TikTok' : /instagram|insta\b/i.test(t) ? 'Instagram' : /facebook/i.test(t) ? 'Facebook' : /ohne-makler/i.test(t) ? 'ohne-makler' : '';
  r.inv = anlageDaten(zeilen(t));
  // Zahlen im Fließtext: „25.000 € Eigenkapital“, „EK ca. 30k“, „verdiene 4.200 brutto“
  const zahl = '(\\d[\\d.,]*\\s*(?:k\\b|tsd\\.?|tausend|€|euro)*)';
  for (const [k, w] of [['ek', '(?:eigenkapital|EK\\b)'], ['brutto', 'brutto'], ['netto', 'netto']]) if (!r.inv[k]) { const m = t.match(new RegExp(zahl + '\\s*(?:an |als )?' + w, 'i')) || t.match(new RegExp(w + '(?:\\s|:|=|von|ca\\.?|etwa|rund|so|ist|wäre|um|die|bei|liegt|beträgt){0,6}' + zahl, 'i')); if (m) r.inv[k] = betrag(m[1]); if (!r.inv[k]) delete r.inv[k]; }
  r.kategorie = /\bmiet(e|en|wohnung|interess)|kaltmiete\b/i.test(t) && !/\bkauf/i.test(t) ? 'Interessent (Miete)' : 'Interessent (Kauf)';
  r.propertyId = findeObjekt(t)?.id || '';
  return r;
}

/** Passendes Objekt zum Text – mit { eindeutig } nur, wenn kein zweites genauso gut passt */
export function findeObjekt(text, { eindeutig = false } = {}) {
  const t = String(text || '').toLowerCase(); let best = null, bs = 0, gleich = false;
  for (const p of db.all('properties')) {
    if (['Archiv'].includes(p.status)) continue;
    let s = 0;
    if (p.nr && t.includes(p.nr.toLowerCase())) s += 10;
    if (p.extId && t.includes(String(p.extId).toLowerCase())) s += 10;
    const str = (p.strasse || '').toLowerCase().replace(/\s*\d+\w?$/, '').replace(/straße$/, 'str');
    if (str.length > 3 && t.includes(str)) s += 6;
    const words = (p.titel || '').toLowerCase().split(/[^a-zäöüß0-9-]+/).filter(w => w.length > 4);
    if (words.length) s += 5 * words.filter(w => t.includes(w)).length / words.length;
    if (p.ort && t.includes(p.ort.toLowerCase())) s += 1;
    if (p.zimmer && new RegExp(`\\b${String(p.zimmer).replace('.', '[.,]')}[ -]?zimmer`).test(t)) s += 2;
    if (s > bs) { bs = s; best = p; gleich = false; } else if (s && s === bs) gleich = true;
  }
  return bs >= 4 && !(eindeutig && gleich) ? best : null;
}

const ARTEN = ['Interessent (Kauf)', 'Interessent (Miete)', 'Investor', 'Bauträger / Verkäufer', 'Eigentümer', 'Partner / Dienstleister', 'Sonstige'];
const stufen = b => (PIPELINES[b]?.stages || []).map(s => [s, sl(s, b)]);

export function schnellerfassung(vorgabe = '') {
  const boards = boardListe().filter(b => !PIPELINES[b].alt);
  modal('📋 Anfrage einfügen', html`
    <div class="full sf-ein"><label class="f full"><span>Text der Anfrage</span><textarea name="text" rows="4" placeholder="WhatsApp, Insta-Nachricht, Mail oder Notiz hier einfügen …">${vorgabe}</textarea></label>
      ${navigator.clipboard?.readText ? html`<button type="button" class="btn sf-zw" data-zw>📋 Aus Zwischenablage</button>` : ''}</div>
    <div class="full sf-abgleich" id="sf-abgleich" aria-live="polite"></div><div class="full sf-inv" id="sf-inv"></div>
    ${inp('name', 'Name', '', { ph: 'Vor- und Nachname' })}${sel('quelle', 'Kam über', QUELLEN, '', { blank: 1 })}
    ${inp('tel', 'Telefon', '', { type: 'tel' })}${inp('email', 'E-Mail', '', { type: 'email' })}
    ${sel('board', 'Tabelle', [...boards.map(b => [b, PIPELINES[b].name]), ['', '– keine Karte –']], 'vertrieb')}${sel('stage', 'Stufe', stufen('vertrieb'), 'Anfrage')}
    <details class="full sf-mehr"><summary>Weitere Angaben (Objekt, Art, Einkommen)</summary><div class="grid">
      ${objektFeld('propertyId', 'Objekt', '', { cls: 'full' })}${sel('kategorie', 'Art des Kontakts', ARTEN, 'Interessent (Kauf)')}${sel('anrede', 'Anrede', ['Frau', 'Herr', 'Divers', 'Firma'], '', { blank: 1 })}
      ${INV.map(([k, l]) => inp('inv_' + k, l))}</div></details>`, {
    wide: true, saveLabel: 'Anlegen',
    onMount: el => {
      const f = el.querySelector('form'), ta = f.elements.text, selbst = new Set(), box = el.querySelector('#sf-abgleich'), knopf = f.querySelector('footer .primary'); let ziel = '', gefragt = '';
      const setz = (k, v) => { const x = f.elements[k]; if (!x || selbst.has(k)) return; if (k === 'propertyId') { if (x.value !== v) feldSetzen(x.closest('.aw'), v, { still: true }); } else x.value = v; };
      const board = b => { setz('board', b); const s = f.elements.stage, war = s.value; s.innerHTML = String(html`${stufen(f.elements.board.value).map(([v, l]) => html`<option value="${v}">${l}</option>`)}`); if (selbst.has('stage') && [...s.options].some(o => o.value === war)) s.value = war; s.closest('.f').hidden = !f.elements.board.value; };
      const abgleich = () => {
        const v = q(), T = finde(v), s = T.find(t => t.sicher), n = !s && T[0]; f.dataset.kontakt = '';
        if (s) box.innerHTML = String(html`<div class="sf-hin ok"><b>✓ ${fullName(s.c)}</b> ist schon im CRM (${s.grund === 'Telefon' ? 'gleiche Nummer' : 'gleiche E-Mail'}). Die Anfrage kommt zu diesem Kontakt, leere Felder werden ergänzt.</div>`);
        else if (n) {
          if (gefragt !== n.c.id) { gefragt = n.c.id; ziel = ''; } f.dataset.kontakt = ziel;
          box.innerHTML = String(html`<div class="sf-hin"><span><b>Gleiche Person?</b> ${fullName(n.c)} · ${n.c.mobil || n.c.tel || n.c.email || n.c.kategorie || ''}</span><span class="sf-wahl"><button type="button" class="chip ${ziel ? 'on' : ''}" data-ziel="${n.c.id}">Ja, zuordnen</button><button type="button" class="chip ${ziel ? '' : 'on'}" data-ziel="">Nein, neu anlegen</button></span></div>`);
        } else box.innerHTML = v.name || v.tel || v.email ? '<div class="sf-hin neu">＋ Neuer Kontakt</div>' : '';
        knopf.textContent = s || ziel ? 'Zuordnen' : 'Anlegen';
      };
      const q = () => ({ name: f.elements.name.value, tel: f.elements.tel.value, email: f.elements.email.value });
      const inv = () => { el.querySelector('#sf-inv').innerHTML = String(html`${INV.map(([k, l]) => f.elements['inv_' + k].value ? html`<span class="an-chip"><small>${l}</small>${f.elements['inv_' + k].value}</span>` : '')}`); };
      const lies = () => {
        const p = parseAnfrage(ta.value);
        setz('name', [p.vorname, p.nachname].filter(Boolean).join(' ')); for (const k of ['tel', 'email', 'quelle', 'kategorie', 'anrede', 'propertyId']) setz(k, p[k] || '');
        for (const [k] of INV) setz('inv_' + k, p.inv[k] || '');
        const obj = f.elements.propertyId.value && db.get('properties', f.elements.propertyId.value);
        board(/Miete/.test(f.elements.kategorie.value) || obj?.vermarktung === 'Miete' ? 'miete' : 'vertrieb'); inv(); abgleich();
      };
      f.addEventListener('input', e => { const k = e.target.name; if (!k || e.target === ta) return; selbst.add(k); if (k === 'board') board(e.target.value); if (/^inv_/.test(k)) inv(); if (['name', 'tel', 'email'].includes(k)) abgleich(); });
      f.addEventListener('change', e => { if (e.target.name === 'propertyId') selbst.add('propertyId'); if (e.target.name === 'kategorie' && !selbst.has('board')) board(/Miete/.test(e.target.value) ? 'miete' : /Interessent|Investor/.test(e.target.value) ? 'vertrieb' : ''); });
      ta.addEventListener('input', lies);
      box.addEventListener('click', e => { const b = e.target.closest('[data-ziel]'); if (b) { ziel = b.dataset.ziel; abgleich(); } });
      el.querySelector('[data-zw]')?.addEventListener('click', async () => { try { ta.value = await navigator.clipboard.readText(); lies(); ta.blur(); } catch { toast('Zwischenablage gesperrt. Bitte ins Feld tippen und einfügen.', 'err'); } });
      lies();
    },
    onSave: async (v, close, form) => {
      const p = v.name.split(/\s+/).filter(Boolean), kat = v.board === 'miete' && v.kategorie === 'Interessent (Kauf)' ? 'Interessent (Miete)' : v.kategorie;
      if (!v.name && !v.email && !telKern(v.tel)) { toast('Bitte mindestens Name, Telefon oder E-Mail angeben', 'err'); return false; }
      await speichern({ ...v, vorname: p.slice(0, -1).join(' '), nachname: p[p.length - 1] || '', kategorie: kat, vorgang: !!v.board, contactId: form.dataset.kontakt || '', inv: Object.fromEntries(INV.map(([k]) => [k, v['inv_' + k]]).filter(x => x[1])) });
    },
  });
}

/** vorhandener Kontakt mit gleicher E-Mail oder Nummer (Schreibweise egal) */
export const dublette = (email, tel) => sicher({ email, tel });

/** Anfrage speichern: Kontakt zuordnen oder anlegen, Karte in der gewählten Tabelle/Stufe, Eintrag unter „Anfragen“. Liefert den Kontakt. */
export async function speichern(v) {
  const s = schritt(), jetzt = new Date().toISOString(), key = uid(), p = v.propertyId ? db.get('properties', v.propertyId) : null, name = [v.vorname, v.nachname].filter(Boolean).join(' ');
  const q = { vorname: v.vorname, nachname: v.nachname, anrede: v.anrede, email: v.email, tel: v.tel, quelle: v.quelle, inv: v.inv || {} };
  const wahl = v.contactId && db.get('contacts', v.contactId);
  const e = wahl ? { ...(await ergaenzen(wahl, q, s)), neu: false, doppelt: '' }
    : await einordnen(q, () => ({ anrede: v.anrede || '', vorname: v.vorname, nachname: v.nachname || (v.vorname ? '' : v.email || v.tel), email: (v.email || '').toLowerCase(), ...telFelder(v.tel), kategorie: v.kategorie, quelle: v.quelle, notiz: '' }), s);
  const c = e.c, ref = { contactId: c.id, propertyId: p?.id || '' };
  if (e.neu) await s.save('activities', { art: 'system', text: 'Kontakt angelegt (Schnellerfassung)', datum: jetzt, contactId: c.id });
  if (v.text || e.abweichend.length) await s.save('activities', { art: /@/.test(v.text || '') || v.quelle ? 'email' : 'notiz', eingehend: true, datum: jetzt, ...ref, text: [`Anfrage${p ? ' zu „' + p.titel + '“' : ''}${v.quelle ? ' über ' + v.quelle : ''}:\n${(v.text || '').slice(0, 4000)}`, abweichungText(e.abweichend)].filter(Boolean).join('\n\n') });
  const board = v.board ?? (/Miete/.test(v.kategorie || '') || p?.vermarktung === 'Miete' ? 'miete' : 'vertrieb');
  if (v.vorgang && board && PIPELINES[board] && (v.board || !['Eigentümer', 'Bauträger / Verkäufer'].includes(v.kategorie))) {
    const P = PIPELINES[board], stage = P.stages.includes(v.stage) ? v.stage : P.stages[0], zu = [P.won, P.lost].includes(stage);
    const titel = `${board === 'miete' ? 'Mietanfrage' : 'Anfrage'} ${fullName(c)}${p ? ' – ' + (p.strasse || p.titel) : ''}`, wert = board === 'miete' ? '' : p?.preis || '';
    const offen = db.all('deals').find(d => d.contactId === c.id && d.board === board && (!p || !d.propertyId || d.propertyId === p.id) && ![P.won, P.lost].includes(d.stage));
    let d = offen ? await s.save('deals', { ...offen, ...nachOben(offen), angefragtAm: jetzt, propertyId: offen.propertyId || p?.id || '', ...(v.stage && v.stage !== P.stages[0] && v.stage !== offen.stage ? { stage, stageAt: jetzt, closedAt: zu ? jetzt.slice(0, 10) : '' } : {}) })
      : await s.save('deals', { id: board === 'miete' ? idFor('anf-deal', 'anf-hand-' + key) : uid(), created: jetzt, titel, board, stage, stageAt: jetzt, closedAt: zu ? jetzt.slice(0, 10) : '', ...ref, wert, quelle: v.quelle || '', angefragtAm: jetzt, notiz: '' });
    if (!offen) await s.save('activities', { art: 'system', text: `Vorgang „${d.titel}“ angelegt (${sl(stage, board)})`, datum: jetzt, ...ref, dealId: d.id });
    const kopf = { eingang: jetzt, importiert: jetzt, status: 'neu', name: name || fullName(c), email: v.email || c.email || '', tel: v.tel || c.mobil || c.tel || '', nachricht: v.text || '', quelle: v.quelle || 'Manuell', ...ref, dealId: d.id, doppelt: e.doppelt, abweichend: e.abweichend };
    if (board === 'miete') {
      const o = p && portal.inserate().find(i => i.propertyId === p.id);
      const a = await s.save('anfragen', { id: 'anf-hand-' + key, ...kopf, inseratNr: '', inseratTitel: p?.titel || 'Ohne Inserat', ...(o ? { ordner: o.k } : {}) });
      if (!d.anfrageId) d = await s.save('deals', { ...d, anfrageId: a.id });
      await portal.ausVorgang(d);
    } else await s.save('anfragen', { id: 'lead-hand-' + key, typ: 'lead', ...kopf, formular: 'Von Hand', kanal: v.quelle || '', inv: v.inv || {}, extra: {}, bekannt: !e.neu });
  }
  toast(e.neu ? `✓ ${fullName(c)} angelegt` : `✓ Anfrage bei ${fullName(c)} gespeichert`, '', { label: 'Öffnen', fn: () => { location.hash = '#/kontakte/' + c.id; } });
  import('./automation.js').then(m => m.run());
  return c;
}
