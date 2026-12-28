// Abläufe ohne Oberfläche: Welcher Schritt ist dran, wer ist am Zug, bis wann? Fast alles liest das CRM aus vorhandenen Daten.
// Nur was es nicht wissen kann, steht am Vorgang bzw. Objekt in „ablauf“: { schluessel: { am, p?, … } }, dazu ende = nicht mehr verfolgen.
// Fristen sind reine Anzeige. Hier entsteht nie eine Aufgabe.
import * as db from '../db.js';
import { today, addDays, daysBetween, iso, fullName, idFor } from '../util.js';
import { PIPELINES, sl } from '../consts.js';
import { stufeVon, istOffen } from '../boards.js';
import { istKauf, fehlt, bildVon, einheiten, hausKey } from '../objekte/felder.js';
import { VORLAGEN, artVon, schritte as vorlage } from './vorlagen.js';

/** Zeitstempel oder Datum → Kalendertag vor Ort */
export const tag = t => { if (!t) return ''; const s = String(t); if (/^\d{4}-\d\d-\d\d$/.test(s)) return s; const d = new Date(s); return isNaN(d) ? '' : iso(d); };
/** Kalendermonate: gleicher Tag, sonst Monatsletzter (31.12. + 2 = 28./29.2.) */
export function monate(tagS, n) {
  const [y, m, d] = tagS.split('-').map(Number), z = m - 1 + n, zy = y + Math.floor(z / 12), zm = ((z % 12) + 12) % 12, letzter = new Date(Date.UTC(zy, zm + 1, 0)).getUTCDate();
  return `${zy}-${String(zm + 1).padStart(2, '0')}-${String(Math.min(d, letzter)).padStart(2, '0')}`;
}
export const fruehesterTermin = entwurfAm => entwurfAm ? addDays(entwurfAm, 14) : '';

// ---------- Nachschlagen: einmal je Datenstand ----------
let idx = null, merk = null; db.onChange(() => { idx = null; merk = null; });
function I() {
  if (idx) return idx; const m = () => new Map(), dazu = (M, k, v) => { if (!k) return; const L = M.get(k); if (L) L.push(v); else M.set(k, [v]); }, alle = c => db.all(c) || [];
  const x = { akt: m(), sys: m(), objSys: m(), ev: m(), evObj: m(), links: m(), ang: m(), angObj: m(), re: m(), reObj: m(), ex: m(), exObj: m(), unt: m(), verk: m(), deals: m(), erinnern: m() };
  for (const a of alle('activities')) if (a.art !== 'system') dazu(x.akt, a.contactId, a); else { dazu(x.sys, a.dealId, a); if (/^Status: /.test(a.text || '')) dazu(x.objSys, a.propertyId, a); }
  for (const e of alle('events')) { dazu(x.ev, e.contactId, e); dazu(x.evObj, e.propertyId, e); }
  for (const l of alle('links')) { dazu(x.links, l.contactId, l); for (const g of Object.values(l.gaeste || {})) if (g.contactId !== l.contactId) dazu(x.links, g.contactId, l); }
  for (const a of alle('angebote')) { dazu(x.ang, a.contactId, a); for (const o of a.objs || []) dazu(x.angObj, o.id, a); }
  for (const r of alle('rechnungen')) if (r.status !== 'storniert') { dazu(x.re, r.dealId, r); dazu(x.reObj, r.propertyId, r); }
  for (const e of alle('exposes')) { dazu(x.ex, e.contactId, e); dazu(x.exObj, e.propertyId, e); }
  for (const u of alle('unterlagen')) dazu(x.unt, u.propertyId, u);
  for (const d of alle('deals')) dazu(x.deals, d.propertyId, d);
  // Prüfung des Verkäufers gilt für alle seine Wohnungen
  const pruef = (id, g) => { if (id && g?.ok && !(x.verk.get(id)?.am >= g.am)) x.verk.set(id, g); };
  for (const p of alle('properties')) pruef(p.eigentuemerId, p.ablauf?.n_verkaeufer_id);
  for (const d of alle('deals')) if (d.ablauf?.k_ausweis?.verkaeufer) pruef(d.ablauf.k_ausweis.vId || db.get('properties', d.propertyId)?.eigentuemerId, d.ablauf.k_ausweis.verkaeufer);
  for (const t of alle('tasks')) if (t.ablauf && !t.done) x.erinnern.set(t.ablauf, t);
  return idx = x;
}
const hol = (M, k) => (k && M.get(k)) || [];
const letzte = L => L.filter(Boolean).sort().pop() || '';
const KONTAKT = ['anruf', 'email', 'meeting', 'whatsapp'];

/** Unterlagen zur Wohnung; was fürs ganze Haus gilt, zählt auch, wenn es bei einer anderen Wohnung im Haus liegt */
const NUR_EINHEIT = ['Grundrisse und Wohnfläche', 'Mietverträge', 'Exposé', 'Fotos'];
function kategorien(p) {
  const S = new Set(hol(I().unt, p.id).map(u => u.kategorie));
  if (p.haus) for (const x of einheiten(hausKey(p.haus))) if (x.id !== p.id) for (const u of hol(I().unt, x.id)) if (!NUR_EINHEIT.includes(u.kategorie)) S.add(u.kategorie);
  return S;
}
const PFLICHT_KUNDE = [['Exposé', 'Exposé'], ['Grundbuch', 'Grundbuchauszug'], ['Teilungserklärung', 'Teilungserklärung'], ['Grundrisse und Wohnfläche', 'Grundriss'], ['Energieausweis', 'Energieausweis']];
const PFLICHT_HAUS = [['Grundbuch', 'Grundbuchauszug'], ['Teilungserklärung', 'Teilungserklärung'], ['Lageplan und Flurkarte', 'Flurkarte'], ['Grundrisse und Wohnfläche', 'Grundriss'], ['WEG- und SEV-Verträge', 'Protokolle der letzten 3 Jahre'], ['Wirtschaftspläne', 'Wirtschaftsplan'], ['Betriebskosten', 'Abrechnungen']];
export const vermietet = p => !!p && (!!p.mieterId || hol(I().unt, p.id).some(u => u.kategorie === 'Mietverträge') || p.ablauf?.n_rechtscheck?.vorkauf === 'ja');
export function fehlendeUnterlagen(p, fuerKunden = false) {
  const S = kategorien(p), L = fuerKunden ? PFLICHT_KUNDE : istKauf(p) ? PFLICHT_HAUS : [['Grundrisse und Wohnfläche', 'Grundriss']];
  return [...L, ...(istKauf(p) && vermietet(p) ? [['Mietverträge', 'Mietvertrag']] : [])].filter(([k]) => !S.has(k)).map(x => x[1]);
}
export const FRAGEN = [['vorkauf', 'Ist sie vermietet und wurde erst nach dem Einzug des Mieters in Eigentum aufgeteilt?'], ['verwalter', 'Muss der Verwalter dem Verkauf zustimmen?'], ['saniert', 'Ist die Sanierung fertig?']];
export const antworten = p => p?.ablauf?.n_rechtscheck || {};
export const fragenOffen = p => !!p && istKauf(p) && FRAGEN.some(([k]) => !['ja', 'nein'].includes(antworten(p)[k]));

// ---------- Fakten zu einem Vorgang ----------
const rangVon = (art, d) => {   // eigene Stufen zählen wie die Standardstufe davor
  const T = VORLAGEN[art].stufen, S = PIPELINES[d.board].stages; for (let i = S.indexOf(stufeVon(d)); i >= 0; i--) { const r = T.indexOf(S[i]); if (r >= 0) return r; } return 0;
};
function fakten(d, art) {
  const x = I(), t0 = today(), uhr = new Date().toTimeString().slice(0, 5), p = d.propertyId ? db.get('properties', d.propertyId) : null, c = d.contactId ? db.get('contacts', d.contactId) : null, P = PIPELINES[d.board];
  const passt = r => !r.propertyId || (d.propertyId ? r.propertyId === d.propertyId : !hol(x.deals, r.propertyId).some(y => y.contactId === d.contactId)), akt = hol(x.akt, d.contactId), ev = hol(x.ev, d.contactId).filter(passt), won = stufeVon(d) === P.won;
  const meins = !!p && !!d.contactId && p.reserviertFuer === d.contactId, vergebenAn = p && !won && p.reserviertFuer && !meins && ['Reserviert', 'Notartermin', 'Verkauft / Vermietet'].includes(p.status) ? p.reserviertFuer : '';
  const bes = ev.filter(e => e.art === 'Besichtigung' && e.ergebnis !== 'fehlt'), vorbei = bes.filter(e => e.datum < t0 || (e.datum === t0 && (e.ende || e.start || '99') <= uhr)).sort((a, b) => a.datum.localeCompare(b.datum));
  const besEintrag = letzte(akt.filter(a => a.art === 'besichtigung' && !/ geplant am /.test(a.text || '') && passt(a) && tag(a.datum) <= t0).map(a => tag(a.datum))), besAm = letzte([vorbei.at(-1)?.datum, besEintrag]);
  const stufeAm = s => stufeVon(d) === s ? tag(d.stageAt) : letzte(hol(x.sys, d.id).filter(a => (a.text || '').includes(`→ ${sl(s, d.board)}`)).map(a => tag(a.datum)));
  const M = k => { const e = d.ablauf?.[k]; return e && typeof e === 'object' && (k === 'k_ausweis' || !e.p || !d.propertyId || e.p === d.propertyId) ? e : null; };
  const resAm = meins && p.reserviertAm || stufeAm(art === 'miete' ? 'Zusage' : 'Reservierung'), notarEv = [...ev, ...(meins ? hol(x.evObj, p.id) : [])].filter(e => e.art === 'Notartermin').sort((a, b) => b.datum.localeCompare(a.datum))[0];
  const links = hol(x.links, d.contactId).filter(passt), re = hol(x.re, d.id)[0] || (won && p ? hol(x.reObj, p.id).find(r => !r.dealId && r.typ === 'vertrieb') : null);
  return { art, d, p, c, rang: Math.max(rangVon(art, d), besAm && !won ? VORLAGEN[art].stufen.indexOf('Besichtigung') : 0), won, meins, vergebenAn, ev, akt, M, besAm, besEintrag, besVorbei: vorbei.at(-1), besGeplant: bes.find(e => !vorbei.includes(e)), stufeAm, resAm, notarEv, notarAm: (meins && p.notarAm) || notarEv?.datum || '', links, re, ang: hol(x.ang, d.contactId), ex: hol(x.ex, d.contactId),
    zusage: M('k_entscheidung')?.am || stufeAm('Finanzierung / Prüfung') || resAm, finAm: (meins && p.finanzierungAm) || M('k_zusage_bank')?.am || (c?.inv_finanzierung === 'Zusage liegt vor' && c.inv_zusageAm) || '', finSagt: c?.inv_finanzierung || '', beurk: won ? tag(meins && p.verkauftAm || d.closedAt || d.stageAt) : '' };
}
const linkSt = l => db.get('linkstatus', l.id + ':s') || {};
export const linkText = l => { const n = linkSt(l).aufrufe; return n ? `Link ${n}× geöffnet` : 'Link verschickt, noch nicht geöffnet'; };
const objLink = f => f.links.filter(l => l.typ === 'objekt').sort((a, b) => (b.gesendet || '').localeCompare(a.gesendet || ''))[0];
const auskunft = f => f.links.filter(l => l.typ === 'auskunft').sort((a, b) => (b.gesendet || '').localeCompare(a.gesendet || ''))[0];
export const beginn = f => f.M('m_vertrag')?.beginn || f.M('m_uebergabe')?.beginn || '';
export const verkaeuferGeprueft = id => (id && I().verk.get(id)) || null;

// ---------- Automatisch erkannt: { am, wie } oder null ----------
const ja = (am, wie) => ({ am: am || '', wie });
const kontaktNach = (f, ab, tage = 0) => ab && letzte(f.akt.filter(a => KONTAKT.includes(a.art) && !a.eingehend && (tag(a.datum) > addDays(ab, tage) || (!tage && tag(a.datum) === ab && a.created && tag(a.created) >= ab && f.besVorbei?.ende && new Date(a.datum).toTimeString().slice(0, 5) > f.besVorbei.ende))).map(a => tag(a.datum)));
const AUTO = {
  k_anfrage: f => f.c && ja(tag(f.d.created), ''),
  k_gespraech: f => { const am = f.akt.filter(a => ['anruf', 'meeting'].includes(a.art)).map(a => tag(a.datum)).sort()[0]; return am && ja(am, 'steht im Verlauf'); },
  k_rechnung: f => { const a = f.ang[0], l = f.links.find(x => x.typ === 'vergleich'), e = f.ex[0]; return a ? ja(tag(a.created), 'Angebot erstellt') : l ? ja(tag(l.gesendet), 'Vergleich verschickt') : e ? ja(tag(e.created), 'Exposé mit Berechnung') : null; },
  k_termin: f => (f.besAm || f.besGeplant) && ja(f.besGeplant?.datum || f.besAm, 'Termin steht im Kalender'),
  k_besichtigung: f => (f.besEintrag || f.besVorbei?.danach) && ja(f.besEintrag || f.besVorbei.datum, 'eingetragen'),
  k_nachfassen: f => { const am = kontaktNach(f, f.besAm); return am && ja(am, 'Kontakt im Verlauf'); },
  k_entscheidung: f => f.meins && ja(f.resAm, 'ist reserviert'),
  k_objektmappe: f => { if (f.finAm) return ja('', 'Finanzierung steht'); const l = objLink(f); if (l) return ja(tag(l.gesendet || l.created), linkText(l)); const a = f.akt.find(x => /^Unterlagen verschickt/.test(x.text || '') && (!x.propertyId || x.propertyId === f.d.propertyId)); return a && ja(tag(a.datum), 'verschickt'); },
  k_finanzierer: f => f.c?.inv_finanzierer ? ja('', f.c.inv_finanzierer) : (f.finAm || f.M('k_bankpruefung')?.am || ['in Prüfung', 'Zusage liegt vor'].includes(f.finSagt)) && ja('', 'Bank prüft schon'),
  k_bankpruefung: f => f.finAm ? ja(f.finAm, 'Zusage liegt vor') : f.finSagt === 'Zusage liegt vor' ? ja('', 'steht beim Kontakt') : null,
  k_zusage_bank: f => f.finAm ? ja(f.finAm, 'Finanzierung bestätigt') : f.finSagt === 'Zusage liegt vor' ? ja('', 'steht beim Kontakt') : null,
  k_reservierung: f => f.meins && ['Reserviert', 'Notartermin', 'Verkauft / Vermietet'].includes(f.p.status) && ja(f.resAm, f.p.status === 'Reserviert' && f.p.reserviertBis ? `bis ${f.p.reserviertBis.split('-').reverse().join('.')}` : ''),
  k_ausweis: f => { const e = f.d.ablauf?.k_ausweis, v = e?.verkaeufer?.ok && (!e.vId || e.vId === f.p?.eigentuemerId) ? e.verkaeufer : verkaeuferGeprueft(f.p?.eigentuemerId); return e?.kaeufer?.ok && v ? ja(letzte([e.kaeufer.am, e.verkaeufer?.am]), 'Käufer und Verkäufer') : null; },
  k_res_ablauf: f => (f.p?.status === 'Notartermin' || f.won || f.notarAm) && ja('', 'Notartermin steht'),
  k_notardaten: f => f.M('k_entwurf')?.am ? ja('', 'Entwurf ist da') : f.notarAm ? ja('', 'Termin steht') : null,
  k_notartermin: f => f.notarAm && ja(f.notarAm, ''),
  k_beurkundung: f => f.won && ja(f.beurk, 'unterschrieben'),
  k_provision: f => f.re && ja(f.re.datum, f.re.nr || ''),
  k_provision_eingang: f => f.re?.status === 'bezahlt' && ja(f.re.bezahltAm, 'eingegangen'),
  k_uebergabe: f => { const e = ueber(f); return e?.danach && e.ergebnis !== 'fehlt' && e.ergebnis !== 'offen' ? ja(e.datum, 'Termin war') : null; },
  k_nachbetreuung: (f, E) => { const am = kontaktNach(f, E.k_uebergabe?.am, 10); return am && ja(am, 'Kontakt im Verlauf'); },
  m_inserat: () => ja('', ''), m_anfrage: f => ja(tag(f.d.created), ''),
  m_vorauswahl: f => (f.besAm || f.besGeplant) && ja('', 'eingeladen'),
  m_besichtigung: f => AUTO.k_besichtigung(f), m_nachfassen: f => AUTO.k_nachfassen(f) || (auskunft(f) && ja(tag(auskunft(f).gesendet), 'Selbstauskunft verschickt')),
  m_selbstauskunft: f => { const l = auskunft(f), S = l && linkSt(l); return S?.eingereicht ? ja(tag(S.eingereicht), 'online ausgefüllt') : null; },
  m_zusage: f => f.meins && ja(f.resAm, 'zugesagt'), m_vertrag: f => f.won && ja(f.beurk, 'unterschrieben'),
  m_uebergabe: f => AUTO.k_uebergabe(f),
  n_vereinbarung: f => (f.p.auftragVon || f.p.alleinauftrag) && ja(f.p.auftragVon, 'beim Objekt hinterlegt'),
  n_verkaeufer_id: f => { const v = verkaeuferGeprueft(f.p.eigentuemerId); return v && ja(v.am, 'gilt für alle seine Wohnungen'); },
  n_objektdaten: f => !datenLuecken(f.p).length && ja('', 'vollständig'),
  n_unterlagen: f => !fehlendeUnterlagen(f.p).length && ja('', 'vollständig'),
  n_energie: f => !energieLuecken(f.p).length && ja('', 'eingetragen'),
  n_kalkulation: f => hol(I().angObj, f.p.id).length ? ja(tag(hol(I().angObj, f.p.id)[0].created), 'Berechnung vorhanden') : null,
  n_fotos: f => { const S = new Set(hol(I().unt, f.p.id).map(u => u.kategorie)); return (bildVon(f.p) || S.has('Fotos')) && S.has('Grundrisse und Wohnfläche') ? ja('', 'vorhanden') : null; },
  n_online: f => ['Aktiv', 'Reserviert', 'Notartermin', 'Verkauft / Vermietet'].includes(f.p.status) && ja(f.p.eingestelltAm || letzte(hol(I().objSys, f.p.id).filter(a => /→ Aktiv$/.test(a.text)).map(a => tag(a.datum))), 'Status Aktiv'),
};
export const ueber = f => [...f.ev, ...(f.meins ? hol(I().evObj, f.p.id) : [])].filter(e => e.art === 'Übergabe' && (!f.beurk || e.datum >= f.beurk)).sort((a, b) => b.datum.localeCompare(a.datum))[0];
export const datenLuecken = p => fehlt({ ...p, status: 'Vorbereitung' }).filter(([k]) => !['bild', 'eWert', 'eGueltig', 'eigentuemerId'].includes(k)).map(x => x[1]);
export const energieLuecken = p => [[p.eArt, 'Art'], [p.eWert, 'Kennwert'], [p.eKlasse, 'Klasse'], [p.eTraeger, 'Energieträger'], [p.eGueltig, 'gültig bis']].filter(x => !x[0]).map(x => x[1]).concat(p.eGueltig && p.eGueltig < today() ? ['abgelaufen'] : []);

// Nur zeigen, wenn es zutrifft
const WENN = {
  k_vorkauf: f => antworten(f.p).vorkauf === 'ja', k_verwalter_ok: f => antworten(f.p).verwalter === 'ja',
  m_loeschen: f => abgelehnte(f).length > 0 || !!f.M('m_loeschen'), n_kalkulation: f => istKauf(f.p), n_rechtscheck: f => istKauf(f.p) && f.p.art === 'Eigentumswohnung', n_verkaeufer_id: f => istKauf(f.p),
};
/** abgelehnte Bewerber derselben Wohnung, für die sonst nichts mehr läuft */
export function abgelehnte(f) {
  if (!f.p || !f.won) return []; const L = PIPELINES.miete.lost;
  return [...new Set(hol(I().deals, f.p.id).filter(d => d.board === 'miete' && d.stage === L && d.contactId && d.contactId !== f.d.contactId).map(d => d.contactId))].filter(id => { const c = db.get('contacts', id); return c && /Interessent \(Miete\)/.test(c.kategorie || '') && !db.all('deals').some(d => d.contactId === id && d.stage !== PIPELINES[d.board]?.lost); });
}
const AB = {
  besichtigung: f => f.besAm, kaufzusage: f => f.zusage, unterlagen_vollstaendig: (f, E) => E.k_objektmappe?.am, reservierung: f => f.resAm, finanzierungszusage: f => f.finAm, notartermin: f => f.notarAm, beurkundung: f => f.beurk, rechnung: f => f.re?.datum,
  mitteilung_an_mieter: f => f.M('k_vorkauf')?.mitteilung, faelligkeitsmitteilung: (f, E) => E.k_faelligkeit?.am, kaufpreis_bezahlt: (f, E) => E.k_zahlung?.am, uebergabe: (f, E) => E.k_uebergabe?.am,
  mietinteresse_erklaert: f => tag(auskunft(f)?.gesendet), selbstauskunft_da: (f, E) => E.m_selbstauskunft?.am, mietzusage: f => f.resAm, mietbeginn: f => beginn(f), einzug: (f, E) => E.m_uebergabe?.am || beginn(f), absage: f => f.beurk,
  start: f => tag(f.p.created), online: (f, E) => E.n_online?.am, phase: (f, E, s) => f.stufeAm ? f.stufeAm(s.stufe) : tag(f.p.created),
};
// Wer ist wirklich am Zug? (hängt manchmal vom Stand ab)
const ZUG = {
  m_selbstauskunft: f => auskunft(f) ? 'Kunde' : 'ich', k_beurkundung: f => f.notarAm && f.notarAm <= today() ? 'ich' : 'Notar', k_vorkauf: f => f.M('k_vorkauf')?.mitteilung ? (E => E < today() ? 'ich' : 'Mieter')(monate(f.M('k_vorkauf').mitteilung, 2)) : 'Notar',
  m_kaution: f => beginn(f) ? 'Kunde' : 'ich',
};
const NIE = '9999';
/** Kern: alle Schritte bewerten */
// Nach zwei Wochen Verzug wird es still. Nur was Paul selbst angefangen hat zu verfolgen, meldet sich länger.
const VON = { unterlagen_vollstaendig: 'k_objektmappe', mitteilung_an_mieter: 'k_vorkauf', faelligkeitsmitteilung: 'k_faelligkeit', kaufpreis_bezahlt: 'k_zahlung', uebergabe: 'k_uebergabe', einzug: 'm_uebergabe', online: 'n_online' };
function bewerte(f, liste, V, frei) {
  const E = {}, t0 = today(), L = [], aktuell = f.rang;
  for (const s of liste) {
    if (WENN[s.key] && !WENN[s.key](f)) continue;
    const m = f.M(s.key), r = V.stufen.indexOf(s.stufe), a = m?.aus ? null : AUTO[s.key]?.(f, E) || null, o = { ...s, rang: r, m, st: '', am: '', wie: '', zug: ZUG[s.key]?.(f) || s.wer };
    const haelt = s.bleibt ? V.stufen.indexOf(s.bleibt) : r;
    if (m?.aus) Object.assign(o, { st: 'aus', am: '', wie: 'entfällt' });
    else if (s.key === 'n_pflege' && m?.am) Object.assign(o, addDays(m.am, s.frist.tage) > t0 ? { st: 'da', am: m.am, hand: true } : { st: 'offen' });
    else if (m?.am) Object.assign(o, { st: 'da', am: m.am, hand: true, wie: m.text || '' });
    else if (a) Object.assign(o, { st: 'da', am: a.am, wie: a.wie, auto: true });
    else if (f.stufeAm && haelt < aktuell) Object.assign(o, { st: 'da', stumm: true, auto: true });
    else {
      o.st = 'offen'; const ab = s.key === 'n_pflege' && m?.am ? m.am : s.frist && frei ? AB[s.frist.ab]?.(f, E, s) || '' : ''; o.seit = ab && ab <= t0 && !(s.frist.tage < 0) ? ab : '';
      let bis = !ab ? '' : s.frist.monate ? monate(ab, s.frist.monate) : addDays(ab, s.frist.tage);
      if (s.key === 'k_res_ablauf') bis = f.p?.status === 'Reserviert' ? f.p.reserviertBis || '' : ''; if (s.key === 'k_provision_eingang' && f.re?.faellig) bis = f.re.faellig;
      o.ueberUrspr = bis && bis < t0; if (m?.gefragt) { o.gefragt = m.gefragt; if (bis && addDays(m.gefragt, 5) > bis) bis = addDays(m.gefragt, 5); }
      if (m?.spaeter > bis) bis = m.spaeter;
      o.bis = bis; o.tage = bis ? daysBetween(t0, bis) : null; o.ueber = bis && bis < t0 ? -o.tage : 0; o.ruhig = o.ueber > (m || E[VON[s.frist?.ab]]?.hand ? 45 : 14);
      const voraus = (s.nach || []).every(k => !E[k] || E[k].st !== 'offen'), wach = s.erst === undefined || (!!bis && o.tage <= s.erst);
      o.aktiv = voraus && wach && (!f.stufeAm || V.stufen.indexOf(s.frueh || s.stufe) <= aktuell); o.schlaeft = s.erst !== undefined && !wach;
    }
    E[s.key] = o; L.push(o);
  }
  // In dieser Phase ist alles erledigt → der nächste Schritt danach ist dran
  const offen = L.filter(x => x.st === 'offen' && !x.schlaeft);
  if (!offen.some(x => x.aktiv)) { const n = offen.find(x => (x.nach || []).every(k => !E[k] || E[k].st !== 'offen')); if (n) n.aktiv = true; }
  return { L, E };
}
function fertigstellen(v, L, V) {
  v.schritte = L; const ord = (a, b) => a.ruhig - b.ruhig || (a.bis || NIE).localeCompare(b.bis || NIE) || L.indexOf(a) - L.indexOf(b);
  const A = L.filter(x => x.aktiv), ich = A.filter(x => x.zug === 'ich').sort(ord), andere = A.filter(x => x.zug !== 'ich').sort(ord), haengt = andere.find(x => x.ueber && !x.ruhig);
  v.main = ich.find(x => !x.ruhig) || haengt || andere.find(x => !x.ruhig) || ich[0] || andere[0] || null; v.auch = [...ich, ...andere].filter(x => x !== v.main);
  v.haengt = haengt || null; v.fertig = !v.main;
  v.seite = v.vergebenAn || (v.main && v.main.ruhig) ? 'ruht' : !v.main ? 'fertig' : v.main.zug === 'ich' || haengt ? 'ich' : 'andere';
  const zaehlt = L.filter(x => !x.schlaeft); v.n = zaehlt.length; v.da = zaehlt.filter(x => x.st !== 'offen').length;
  const ab = v.col === 'deals' ? v.f.rang : 0, jetzt = v.main ? Math.min(...A.map(x => x.rang).filter(r => r >= ab), 99) : 99, dran = jetzt === 99 && v.main ? ab : jetzt;
  v.phasen = V.stufen.map((s, i) => { const T = L.filter(x => x.rang === i), offen = T.filter(x => x.st === 'offen' && !x.schlaeft); return { s, i, l: V.kurz[s] || s, n: T.length, da: !!T.length && !offen.length, dran: i === dran, teil: T.length ? T.filter(x => x.st !== 'offen').length / T.length : 0, am: phaseAm(v, s, T, offen) }; }).filter(x => x.n);
  return v;
}
// Datum unter der Station: wann erledigt, bei Notar und Besichtigung der Termin
const PHASE_KEY = { Besichtigung: ['k_besichtigung', 'm_besichtigung'], 'Finanzierung / Prüfung': ['k_zusage_bank'], Reservierung: ['k_reservierung'], Notartermin: ['k_notartermin'], Zusage: ['m_zusage'], Abgeschlossen: ['k_uebergabe'], 'Mietvertrag unterschrieben': ['m_uebergabe'] };
const phaseAm = (v, s, T, offen) => { const k = PHASE_KEY[s], x = k && T.find(y => k.includes(y.key)); if (x?.am) return x.am; return offen.length || k ? '' : letzte(T.map(y => y.am)); };

const GEMERKT = () => { const t = today() + new Date().toTimeString().slice(0, 4); if (!merk || merk.t !== t) merk = { t, m: new Map() }; return merk.m; };
/** Ablauf eines Vorgangs (Karte im Board Kapitalanleger oder Mietinteressenten); sonst null */
export function vorgang(d) {
  const art = d && artVon(d.board); if (!art || !PIPELINES[d.board] || stufeVon(d) === PIPELINES[d.board].lost) return null;
  const G = GEMERKT(); if (G.has(d.id)) return G.get(d.id);
  const V = VORLAGEN[art], f = fakten(d, art), frei = !!f.besAm || f.rang >= V.stufen.indexOf(V.fristAb), hatAblauf = Object.keys(d.ablauf || {}).some(k => k !== 'ende');
  const { L, E } = bewerte(f, vorlage(art), V, frei);
  const v = fertigstellen({ id: d.id, art, col: 'deals', rec: d, f, E, c: f.c, p: f.p, name: f.c ? fullName(f.c) : d.titel || 'Ohne Namen', ort: f.p ? f.p.strasse || f.p.titel : f.c ? d.titel : '', frei, vergebenAn: f.vergebenAn, link: f.c ? '#/kontakte/' + f.c.id : '' }, L, V);
  const alt = f.won && !hatAblauf && (!f.beurk || daysBetween(f.beurk, today()) > 60);   // Abschlüsse von früher: nicht nachträglich aufrollen
  v.ende = !!d.ablauf?.ende; v.alt = alt && !d.ablauf?.an; v.laeuft = frei && !v.ende && !v.alt && !v.fertig && (istOffen(d) || f.won);
  if (['Reservierung', 'Notartermin', 'Abgeschlossen'].includes(V.stufen[f.rang]) && art === 'kauf' && f.p?.art === 'Eigentumswohnung' && fragenOffen(f.p)) v.fragen = true;
  G.set(d.id, v); return v;
}
/** Ablauf einer Wohnung, die gerade in den Vertrieb kommt (oder deren Angaben wieder zu prüfen sind) */
export function aufbau(p) {
  if (!p || ['Archiv', 'Verkauft / Vermietet', 'Reserviert', 'Notartermin'].includes(p.status)) return null; const key = 'p:' + p.id, G = GEMERKT(); if (G.has(key)) return G.get(key);
  const V = VORLAGEN.neu, hat = Object.keys(p.ablauf || {}).some(k => k !== 'ende'), imAufbau = ['Akquise', 'Vorbereitung'].includes(p.status) || !p.status, f = { art: 'neu', p, d: null, rang: 99, M: k => p.ablauf?.[k] || null };
  let { L, E } = bewerte(f, vorlage('neu'), V, true);
  if (!imAufbau) L = L.filter(x => x.key === 'n_pflege' || x.st !== 'offen');   // schon online: nur noch „Angaben aktuell?“
  const c = p.eigentuemerId ? db.get('contacts', p.eigentuemerId) : null, v = fertigstellen({ id: p.id, art: 'neu', col: 'properties', rec: p, f, E, c, p, name: p.titel || 'Neue Wohnung', ort: [p.strasse, p.ort].filter(Boolean).join(', '), frei: true, link: '#/objekte/' + p.id, miete: !istKauf(p) }, L, V);
  v.ende = !!p.ablauf?.ende; v.imAufbau = imAufbau; v.laeuft = !v.ende && !v.fertig && (imAufbau || hat); G.set(key, v); return v;
}
export const vonId = id => { const d = db.get('deals', id); return d ? vorgang(d) : aufbau(db.get('properties', id)); };
const reihe = { ich: 0, andere: 1, ruht: 2, fertig: 3 };
export const sortiert = L => L.sort((a, b) => reihe[a.seite] - reihe[b.seite] || (a.main?.bis || NIE).localeCompare(b.main?.bis || NIE) || a.name.localeCompare(b.name, 'de'));
/** alles, was gerade läuft */
export const alle = () => [...db.all('deals').map(vorgang), ...db.all('properties').map(aufbau)].filter(Boolean);
export const laufende = () => sortiert(alle().filter(v => v.laeuft));
export const erinnerung = (id, key) => I().erinnern.get(id + ':' + key) || null;
export const erinnerungId = (id, key) => idFor('abl', id + ':' + key);

// ---------- Was hängt wirklich? (Übersicht) ----------
// Nicht dabei: Nachfassen, Rechnung, Ende der Reservierung, Selbstauskunft – dafür gibt es schon Karten und Erinnerungen.
const UEBERSICHT = ['k_bankpruefung', 'k_verwalter_ok', 'k_vorkauf', 'k_faelligkeit', 'k_zahlung', 'k_grundschuld', 'm_zusage', 'n_unterlagen'];
export function haengt() {
  const out = [], t0 = today();
  for (const v of laufende()) {
    if (v.seite === 'ruht') continue; const e = v.E.k_entwurf, nt = v.f.notarAm, x = v.auch.concat(v.main).filter(s => s.ueber && !s.ruhig && UEBERSICHT.includes(s.key)).sort((a, b) => b.ueber - a.ueber)[0];
    const tage = nt ? daysBetween(t0, nt) : null, W = ['k_ausweis', 'k_zusage_bank'].map(k => v.E[k]).find(s => s?.st === 'offen');
    if (nt && nt >= t0 && tage <= 14 && e?.st === 'offen' && !erinnerung(v.id, 'k_entwurf') && !(e.gefragt && addDays(e.gefragt, 5) > t0)) out.push({ v, s: e, w: 0, art: 'entwurf', tage });
    else if (nt && nt >= t0 && tage <= 7 && W && !erinnerung(v.id, W.key)) out.push({ v, s: W, w: 0, art: 'vorNotar', tage });
    else if (x && !erinnerung(v.id, x.key)) out.push({ v, s: x, w: 1, art: 'wartet' });
  }
  return out.sort((a, b) => a.w - b.w || (a.tage ?? 0) - (b.tage ?? 0) || b.s.ueber - a.s.ueber);
}
