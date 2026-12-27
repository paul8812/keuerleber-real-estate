// Text → Kontaktdaten: Signatur, WhatsApp-Kontakt, vCard oder Notiz in Name, Nummern, E-Mails und Adresse zerlegen.
// Reine Textlogik ohne Oberfläche; wird von Schnellanlage und Import benutzt.
import * as db from '../db.js';
import { telKern, mailKern } from '../abgleich.js';

const FIRMA = /\b(GmbH|mbH|AG|KG|OHG|UG|GbR|e\.\s?K\.|e\.\s?V\.|Ltd|Inc|SE|Sparkasse|Volksbank|Raiffeisenbank|Notariat|Kanzlei|Steuerberatung|Hausverwaltung|Immobilien|Bautr[äa]ger|Versicherung|Architekturb[üu]ro)\b/i;
const KEIN_NAME = /gr[üu](ß|ss)e|\bgru(ß|ss)\b|gesch[äa]fts|\btel(efon)?\b|\bmobil|\bhandy|fax\b|mail\b|\bweb|www|stra(ß|ss)e|\badresse|\bkontakt|assisten[tz]|berater|leiter(in)?\b|leitung\b|makler|inhaber|von meinem|gesendet|iphone|datenschutz|\bsitz\b|register|\bust\b|steuer|\bhallo\b|\bguten\b|\bdanke|\bliebe[rn]?\b|sehr geehrte|\bdem\b|\bund\b|\bist\b|\bich\b/i;
const VORSATZ = /^(von|van|de|der|den|zu|zur|zum|vom|di|da|del|la|le|el|al|ter|ten)$/i;
export const istMobil = s => /^1[5-7]/.test(telKern(s));
export const istFirma = s => FIRMA.test(s || '');

/** „Frau Dr. Anna von Berg“ / „Berg, Anna“ / „Muster GmbH“ → { anrede, vorname, nachname, firma } */
export function nameTeile(s) {
  let t = String(s || '').replace(/\s+/g, ' ').trim(), anrede = '';
  if (!t) return { anrede, vorname: '', nachname: '', firma: '' };
  if (istFirma(t)) return { anrede: '', vorname: '', nachname: '', firma: t };
  const a = /^(Frau|Herrn?)\b\.?\s*/i.exec(t); if (a) { anrede = /^f/i.test(a[1]) ? 'Frau' : 'Herr'; t = t.slice(a[0].length).trim(); }
  const k = t.split(/\s*,\s*/); if (k.length === 2 && k[0] && k[1]) return { anrede, vorname: k[1], nachname: k[0], firma: '' };
  const w = t.split(' ').filter(Boolean); if (w.length < 2) return { anrede, vorname: '', nachname: w[0] || '', firma: '' };
  let i = w.length - 1; while (i > 1 && VORSATZ.test(w[i - 1])) i--;
  if (i === 1 && VORSATZ.test(w[0])) i = 0;
  return { anrede, vorname: w.slice(0, i).join(' '), nachname: w.slice(i).join(' '), firma: '' };
}

const entf = s => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
/** eine oder mehrere vCards (.vcf, aus iPhone/WhatsApp geteilt) */
export function vcards(text) {
  const t = String(text || '').replace(/\r\n?/g, '\n').replace(/=\n/g, '').replace(/\n[ \t]/g, '');
  return (t.match(/BEGIN:VCARD[\s\S]*?END:VCARD/gi) || []).map(b => {
    const r = leer(); let fn = '';
    for (const z of b.split('\n')) {
      const m = /^(?:item\d+\.)?([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(z); if (!m) continue;
      const k = m[1].toUpperCase(), par = m[2].toUpperCase(), v = m[3];
      const w = /QUOTED-PRINTABLE/.test(par) ? (() => { try { return decodeURIComponent(v.replace(/%/g, '%25').replace(/=([0-9A-F]{2})/gi, '%$1')); } catch { return v; } })() : v;
      const T = w.split(/(?<!\\);/).map(entf);
      if (k === 'N') { r.nachname = T[0] || ''; r.vorname = [T[3], T[1], T[2]].filter(Boolean).join(' '); }
      else if (k === 'FN') fn = entf(w); else if (k === 'ORG') r.firma = T.filter(Boolean).join(', ');
      else if (k === 'TEL' && !/FAX/.test(par)) nummer(r, entf(w)); else if (k === 'EMAIL') mail(r, entf(w));
      else if (k === 'ADR' && !r.ort) { r.strasse = T[2] || ''; r.ort = T[3] || ''; r.plz = T[5] || ''; }
      else if (k === 'BDAY') { const d = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(w); if (d) r.geburtstag = `${d[1]}-${d[2]}-${d[3]}`; }
      else if (k === 'NOTE') r.notiz = entf(w);
    }
    if (!r.vorname && !r.nachname && fn && fn !== r.firma) Object.assign(r, { ...nameTeile(fn), firma: r.firma || nameTeile(fn).firma });
    return r;
  });
}
const leer = () => ({ anrede: '', vorname: '', nachname: '', firma: '', tel: '', mobil: '', email: '', telefone: [], emails: [], strasse: '', plz: '', ort: '', notiz: '', quelle: '', kategorie: '', geburtstag: '' });
function nummer(r, n) {
  const k = telKern(n); if (!k || [r.tel, r.mobil, ...r.telefone].some(x => telKern(x) === k)) return;
  const f = istMobil(n) ? 'mobil' : 'tel'; if (!r[f]) r[f] = n.trim(); else r.telefone.push(n.trim());
}
function mail(r, m) { const k = mailKern(m); if (!k || [r.email, ...r.emails].includes(k)) return; if (!r.email) r.email = k; else r.emails.push(k); }

/** beliebiger Text → Kontaktfelder (leere Felder = nicht erkannt) */
export function zerlege(text) {
  if (/BEGIN:VCARD/i.test(text)) return vcards(text)[0] || leer();
  const t = String(text || '').replace(/\r\n?/g, '\n').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\u00a0/g, ' '), r = leer(), S = db.settings();
  const eigen = new Set([mailKern(S.email)].filter(Boolean)), eigenTel = telKern(S.tel);
  for (const m of t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []) if (!eigen.has(mailKern(m)) && !/keuerleber|no-?reply/i.test(m)) mail(r, m);
  const zeilen = t.split('\n').map(z => z.trim()).filter(Boolean), rest = [];
  const TEL = /(?:\+|00)?\d[\d \t/().\u2013-]{5,}\d/g;
  for (const z of zeilen) {
    if (/^\s*(tele)?fax\b/i.test(z)) continue;
    for (const n of z.replace(/\b(tele)?fax\b.*$/i, '').match(TEL) || []) { const d = n.replace(/\D/g, ''); if (/^(\+|00|0|\(0)/.test(n.trim()) && d.length >= 7 && d.length <= 16 && !/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(n) && telKern(n) !== eigenTel) nummer(r, n); }
  }
  // Adresse: „Bahnhofstr. 4, 95028 Hof“ in einer oder zwei Zeilen
  for (let i = 0; i < zeilen.length && !r.plz; i++) {
    const m = /(?:^|[\s,|·-])(?:D-)?(\d{5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß./() -]*[a-zäöüß)])/.exec(zeilen[i]); if (!m || /\d{5}[\d /-]{3,}/.test(zeilen[i].slice(m.index))) continue;
    r.plz = m[1]; r.ort = m[2].split(/\s+(?:Tel|Mobil|Telefon|Deutschland)\b/)[0].trim();
    const davor = zeilen[i].slice(0, m.index).replace(/^(adresse|anschrift)\s*:\s*/i, '').split(/[|·]/).pop().replace(/[,\s]+$/, '').trim(), kand = davor || zeilen[i - 1] || '';
    if (/[A-Za-zäöüß.]\s*\d+\s*[a-z]?(\s*[-/]\s*\d+)?$/i.test(kand) && !/@|\+|tel|mobil/i.test(kand)) r.strasse = kand.replace(/^(adresse|anschrift|stra(ß|ss)e)\s*:\s*/i, '').split(/,\s*/).pop();
  }
  const feld = re => (re.exec(t) || [])[1]?.trim() || '';
  let vor = feld(/(?:^|\n)\s*vorname\s*[:=]\s*([^\n,;]+)/i), nach = feld(/(?:^|\n)\s*(?:nachname|familienname)\s*[:=]\s*([^\n,;]+)/i), name = feld(/(?:^|\n)\s*(?:name|ansprechpartner(?:in)?|kontakt(?:name)?|von)\s*[:=]\s*([^\n<;]+)/i);
  const sauber = z => z.replace(/[~*_"]+/g, ' ').replace(/^\s*i\.\s?[AV]\.\s*/, '').trim().replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '').replace(TEL, '').replace(/[<>|·:]+/g, ' ').replace(/\b(tel(efon)?|mobil|handy|m|t|e-?mail)\b\.?\s*$/i, '').replace(/[\s,;–-]+$/, '').trim();
  const istName = z => { const w = z.replace(/^(frau|herrn?)\s+/i, '').split(/\s+/); return z.length < 48 && w.length <= 5 && w.length >= (/^(frau|herrn?)\s/i.test(z) ? 1 : 2) && !/\d|@|www\./i.test(z) && !KEIN_NAME.test(z) && w.every(x => /^[A-ZÄÖÜÀ-ÝŠŽ][\wäöüßà-ÿšž.'’-]*,?$/.test(x) || VORSATZ.test(x)); };
  if (!vor && !nach && !name) {
    const g = zeilen.findIndex(z => /gr[üu](ß|ss)/i.test(z) && z.length < 60), folge = g >= 0 ? zeilen.slice(g + 1, g + 4) : [];
    name = [...folge, ...zeilen].map(sauber).find(z => istName(z) && !istFirma(z)) || '';
    if (!name) name = (/\b((?:Frau|Herrn?)\s+(?:Dr\.\s*)?[A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/.exec(t) || [])[1] || '';
    if (/keuerleber/i.test(name)) name = '';
    if (!name && zeilen.length === 1) { const z = sauber(zeilen[0]).replace(/\d{5}\s+\S+.*$/, '').trim(); if (z && z.split(' ').length <= 4 && !KEIN_NAME.test(z)) name = z; }   // „Max Muster 0151 234567“
    if (!name && r.email) { const w = r.email.split('@')[0].split(/[._-]/).filter(x => /^[a-zäöü]{2,}$/i.test(x)); if (w.length === 2 && !/info|kontakt|office|mail/i.test(w[0])) name = w.map(x => x[0].toUpperCase() + x.slice(1)).join(' '); }
  }
  if (vor || nach) Object.assign(r, { vorname: vor, nachname: nach }); else Object.assign(r, nameTeile(name));
  if (!r.firma) r.firma = feld(/(?:^|\n)\s*firma\s*[:=]\s*([^\n]+)/i) || (zeilen.map(sauber).find(z => istFirma(z) && z.length < 70 && !/[.!?]\s/.test(z) && !/^(sitz|gesch)/i.test(z)) || '');
  if (!r.anrede) { const x = r.nachname && new RegExp(`\\b(Frau|Herrn?)\\s+(?:\\S+\\s+){0,2}${r.nachname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').exec(t); r.anrede = x ? (/^f/i.test(x[1]) ? 'Frau' : 'Herr') : ''; }
  r.quelle = /immobilienscout|immoscout|is24/i.test(t) ? 'ImmoScout24' : /immowelt/i.test(t) ? 'Immowelt' : /kleinanzeigen/i.test(t) ? 'Kleinanzeigen' : /ohne-?makler/i.test(t) ? 'ohne-makler' : /tiktok/i.test(t) ? 'TikTok' : /instagram/i.test(t) && !/instagram\.com/i.test(t) ? 'Instagram' : '';
  r.kategorie = /\b(zur miete|mietwohnung|wohnung mieten|kaltmiete|besichtigung der mietw)/i.test(t) ? 'Interessent (Miete)' : /kapitalanlage|anleger|eigenkapital/i.test(t) ? 'Interessent (Kauf)' : '';
  // echte Sätze bleiben als Notiz erhalten – Signaturzeilen nicht
  for (const z of zeilen) if (z.length > 45 && /\s\S+\s\S+\s\S+\s/.test(z) && !/@.*@/.test(z) && !istFirma(z) && !(r.plz && z.includes(r.plz))) rest.push(z);
  r.notiz = rest.map(z => z.replace(/^(nachricht|text)\s*:\s*/i, '')).join('\n').slice(0, 1500);
  return r;
}
/** lohnt sich das Zerlegen? (mehrzeilig oder enthält Mail/Nummer neben Text) */
export const istBlock = s => /BEGIN:VCARD/i.test(s) || (/\n/.test(s.trim()) && s.trim().length > 12) || (/\S+@\S+\.\S+|(\+|0)[\d\s/()-]{7,}/.test(s) && /[A-Za-zÄÖÜäöü]{2,}\s/.test(s.trim()));
