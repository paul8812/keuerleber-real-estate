// Abgleich: Gehört eine Person schon ins CRM? Eine Stelle für Website, Portale, Schnellerfassung, Formulare und Dubletten-Suche.
import * as db from './db.js';
import { fullName } from './util.js';

/** Telefonnummer vereinheitlichen: +49 151 / 0049151 / 0151 → 151… (leer, wenn zu kurz) */
export const telKern = s => { let d = String(s || '').replace(/\(0\)/g, '').replace(/[^\d+]/g, ''); d = d.replace(/^\+/, '00').replace(/\+/g, '').replace(/^0049/, '0'); if (/^49\d{9,}$/.test(d)) d = d.slice(2); d = d.replace(/^0+/, ''); return d.length >= 6 ? d : ''; };
export const mailKern = s => String(s || '').trim().toLowerCase();
export const nameKern = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(herr|frau|dr|prof)\b\.?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const mails = c => [c.email, c.email2, ...(c.emails || [])].map(mailKern).filter(Boolean);
const tels = c => [c.mobil, c.tel, ...(c.telefone || [])].map(telKern).filter(Boolean);

/** Sichere Treffer (gleiche E-Mail oder Nummer) zuerst, dann gleicher Name: [{ c, grund: 'E-Mail'|'Telefon'|'Name', sicher }] */
export function finde({ email = '', tel = '', mobil = '', name = '', vorname = '', nachname = '', ausser = '' } = {}) {
  const m = mailKern(email), T = [tel, mobil].map(telKern).filter(Boolean), n = nameKern(name || [vorname, nachname].filter(Boolean).join(' ')), out = [];
  for (const c of db.all('contacts')) {
    if (c.id === ausser) continue;
    const g = m && mails(c).includes(m) ? 'E-Mail' : T.length && tels(c).some(t => T.includes(t)) ? 'Telefon' : n && n.includes(' ') && nameKern(fullName(c)) === n ? 'Name' : '';
    if (g) out.push({ c, grund: g, sicher: g !== 'Name' });
  }
  return out.sort((a, b) => b.sicher - a.sicher || (a.grund === 'E-Mail' ? -1 : 0) - (b.grund === 'E-Mail' ? -1 : 0) || ((a.c.status === 'Archiv') - (b.c.status === 'Archiv')));
}
/** genau die Person mit gleicher E-Mail/Nummer – oder undefined. Gleicher Name allein genügt nie für eine automatische Zuordnung. */
export const sicher = q => finde(q).find(t => t.sicher)?.c;

/** Alle Sammlungen, die auf einen Kontakt zeigen – für Zusammenführen und „darf ich löschen?“ */
export const VERWEISE = [['deals', 'contactId'], ['tasks', 'contactId'], ['events', 'contactId'], ['activities', 'contactId'], ['mails', 'contactId'], ['anfragen', 'contactId'], ['leads', 'contactId'], ['wuensche', 'contactId'], ['properties', 'eigentuemerId'], ['properties', 'verwalterId'], ['properties', 'mieterId'], ['properties', 'notarId'], ['properties', 'reserviertFuer'], ['rechnungen', 'contactId'], ['rechnungen', 'kaeuferId'], ['links', 'contactId'], ['angebote', 'contactId'], ['fahrten', 'contactId'], ['exposes', 'contactId'], ['buchungen', 'contactId']];
export const verweise = id => VERWEISE.flatMap(([col, f]) => (db.all(col) || []).filter(r => r[f] === id).map(r => ({ col, feld: f, r })));
