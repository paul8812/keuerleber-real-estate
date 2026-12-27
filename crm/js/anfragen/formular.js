// Website-Formulare lesen: aus einer Zeile der Tabelle website_anfragen (oder eingefügtem Text) werden feste Felder.
// Reine Textarbeit ohne Datenbank – alle Formulararten der Website (Einsteiger-Check, Kapitalanlage-Check, Eignungs-Check,
// Rückruf, Erstgespräch, Objektanfrage, Exklusive Angebote, Projektseite, Leitfaden …) laufen hier durch.

const LEER = /^(|[—–-]+|keine angabe|weiß ich (noch )?nicht( genau)?|möchte ich nicht sagen|undefined|null)$/i;
export const wert = v => { const s = String(v ?? '').trim(); return LEER.test(s) ? '' : s; };

/** Woher kam der Besucher? (Bio-Link ?utm_source=tiktok, Verweis von instagram.com …) → Quelle im CRM */
export function kanalAus(h) {
  const x = String(h || '').toLowerCase();
  return /tiktok/.test(x) ? 'TikTok' : /instagram|^ig$|\big\b/.test(x) ? 'Instagram' : /facebook|^fb$|fb\.|\bfb\b/.test(x) ? 'Facebook' : /linkedin|lnkd/.test(x) ? 'LinkedIn' : '';
}

/** „Bezeichnung: Wert“-Zeilen eines Textes (Schlüssel klein geschrieben, erste Angabe gewinnt) */
export function zeilen(text) {
  const o = {};
  for (const z of String(text || '').split('\n')) { const m = z.match(/^\s*([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß0-9 .\-/]{1,34}?)\s*:\s*(\S.*)$/); if (m && wert(m[2])) o[m[1].toLowerCase()] ??= wert(m[2]); }
  return o;
}
/** Angaben zur Kapitalanlage. d = Felder mit klein geschriebenen Schlüsseln */
export function anlageDaten(d) {
  const p = (...ks) => { for (const k of ks) if (wert(d[k])) return wert(d[k]); return ''; };
  const jahr = v => v && (/jahr/i.test(v) ? v : v + ' im Jahr'), monat = v => v && (/monat/i.test(v) ? v : v + ' im Monat');
  const haushalt = !!d.projekt, zvE = !haushalt && p('einkommen');   // Kapitalanlage-Check: zu versteuerndes Jahreseinkommen · Projektseite: Haushaltsnetto im Monat
  const o = {
    brutto: monat(p('brutto pro monat', 'brutto im monat', 'bruttoeinkommen pro monat')) || p('brutto') || jahr(p('bruttoeinkommen', 'bruttoeinkommen im jahr', 'bruttojahreseinkommen')) || (zvE && jahr(zvE) + ' (zu versteuern)'),
    netto: p('netto pro monat', 'netto im monat', 'nettoeinkommen', 'haushaltsnettoeinkommen', 'netto') || (haushalt ? p('einkommen') : ''),
    ek: p('eigenkapital'), ziel: p('ziel', 'vorhaben'), horizont: p('zeithorizont', 'kaufzeitpunkt', 'horizont'),
  };
  return Object.fromEntries(Object.entries(o).filter(x => x[1]));
}

// [Erkennung im Betreff (oder Text), Kurzname, Art, dringend = heute zurückrufen]
const FORMULARE = [
  [/^Neuer Lead \(|EINSTEIGER-CHECK/i, 'Einsteiger-Check', 'check', true],
  [/Kapitalanlage-Check/i, 'Kapitalanlage-Check', 'check', true],
  [/Eignungs-Check/i, 'Eignungs-Check', 'check', true],
  [/Erstgespräch gebucht/i, 'Erstgespräch', 'termin', true],
  [/Vorab-Liste|Leitfaden/i, 'Leitfaden', 'vorab', false],
  [/Beratungsgespr|Rückruf/i, 'Rückruf', 'rueckruf', true],
  [/Terminanfrage|Besichtigungstermin/i, 'Terminanfrage', 'termin', true],
  [/Mietanfrage/i, 'Mietanfrage', 'objekt', false],
  [/Ratgeber freigeschaltet/i, 'Ratgeber', 'kontakt', false],
  [/Renditerechner/i, 'Renditerechner', 'kontakt', false],
  [/Beispielrechnung/i, 'Beispielrechnung', 'kontakt', false],
  [/Off-Market/i, 'Off-Market-Zugang', 'kontakt', false],
  [/Objektanfrage|Kaufanfrage|Exklusive|Exposé|Unterlagen angefordert/i, 'Objektanfrage', 'objekt', false],
];
/** Was der Mensch selbst geschrieben hat – ohne die Formular-Kopfzeilen */
function freitext(t) {
  t = String(t || '').replace(/\r/g, '');
  const ab = t.match(/[─-]{3,}\s*(?:Nachricht|Anmerkungen)\s*[─-]{3,}\s*\n([\s\S]*?)(?:\n\s*═{3,}|$)/i);
  if (ab) return wert(ab[1]);
  return wert(t.split('\n').filter(z => !/^\s*[═─]{3,}/.test(z) && !/^\s*[A-ZÄÖÜa-zäöüß][\wÄÖÜäöüß .\-/]{1,34}:\s*/.test(z) && !/^\s*[A-ZÄÖÜ][A-ZÄÖÜ\-— „“]{9,}/.test(z)
    && !/^\s*(Einwilligung zu|Bitte (zeitnah|den Termin)|eine Rückmeldung|Keuerleber Immobilien|Der Interessent sieht|Eignungs-Check über|Ratgeber freigeschaltet|Beispielrechnung per)/i.test(z)).join('\n').replace(/\n{3,}/g, '\n\n').trim());
}
const EXTRA = [['Budget', 'budget'], ['Finanzierung', 'finanzierung'], ['Betreuung', 'betreuung'], ['Einzug', 'einzug'], ['Personen', 'personen'], ['Gespräch per', 'gespräch per'], ['Beratung', 'art der beratung'], ['Artikel', 'artikel'], ['Kaufpreis', 'kaufpreis'], ['Rechner', 'rechner']];

/** Zeile aus website_anfragen → feste Felder */
export function lesen(row) {
  const d = {}; for (const [k, v] of Object.entries(row.daten || {})) if (typeof v !== 'object') d[k.toLowerCase()] = v;
  const betreff = String(row.betreff || d.subject || ''), roh = String(d.message || d.nachricht || '').trim();
  const text = roh.replace(/[═─]{3,}/g, '').replace(/\n{3,}/g, '\n\n').trim(), alles = { ...zeilen(roh) };
  for (const [k, v] of Object.entries(d)) if (wert(v)) alles[k] = wert(v);   // eigene Felder gehen vor Textzeilen
  const p = (...ks) => { for (const k of ks) if (alles[k]) return alles[k]; return ''; };
  const F = FORMULARE.find(f => f[0].test(betreff)) || FORMULARE.find(f => ['check', 'rueckruf'].includes(f[2]) && f[0].test(text)) || [null, 'Kontaktformular', 'kontakt', false];
  const miete = /Mietanfrage/i.test(betreff) || /^miete$/i.test(p('interesse'));
  const inv = anlageDaten(alles); if (miete) { if (inv.brutto && !inv.netto) inv.netto = p('einkommen'); delete inv.brutto; }
  const erg = p('ergebnis', 'lead-score'), name = p('name', 'anfrage von');
  return {
    name: /@/.test(name) ? '' : name, email: p('email', 'e-mail').toLowerCase(), tel: p('telefon', 'phone', 'tel', 'mobil'),
    betreff, text, nachricht: freitext(roh) || p('anliegen') || '', art: F[2], formular: miete && F[1] === 'Kontaktformular' ? 'Mietanfrage' : F[1], dringend: F[3] && !miete, miete, inv,
    ergebnis: erg, stufe: !erg ? '' : /attraktiv|passt gut|heiß/i.test(erg) ? 'gut' : /bedingung|warm/i.test(erg) ? 'mittel' : 'offen',
    wunsch: p('wunschzeit', 'terminwunsch', 'wann passt es'), objekt: p('objekt', 'wohnung', 'wohnungen', 'projekt') || (betreff.match(/(?:Miet|Kauf)anfrage:\s*(.+)$/i) || [])[1] || '',
    extra: Object.fromEntries(EXTRA.map(([l, k]) => [l, p(k)]).filter(x => x[1])),
    seite: p('seite') || row.quelle || '', kanal: kanalAus(d.herkunft) || kanalAus(d.quelle),
  };
}
const MON = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
/** Wunschtermin aus „Montag, 04.01.2027 um 10:00 Uhr“ oder „Montag, 04. Januar 2027 …“ → { datum, start } (leer, wenn kein Datum) */
export function wunschtermin(s) {
  const t = String(s || ''), m = t.match(/(\d{1,2})\.\s*(?:(\d{1,2})\.|([A-Za-zä]{3})[a-zä]*\.?)\s*(\d{4})/), u = t.match(/(\d{1,2})[:.](\d{2})\s*Uhr/);
  const mo = m && (m[2] ? Number(m[2]) : MON.indexOf(m[3].toLowerCase()) + 1); if (!mo || mo > 12) return {};
  return { datum: `${m[4]}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}`, ...(u ? { start: u[1].padStart(2, '0') + ':' + u[2] } : {}) };
}
