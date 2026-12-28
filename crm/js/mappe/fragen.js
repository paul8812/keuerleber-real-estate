// Finanzierungsmappe des Kunden: Fragen, Dokumentliste, Erklärungen und PDF. Eine Quelle für die Kundenseite (/k/) und das CRM,
// deshalb ohne Datenbank und ohne weitere Abhängigkeiten. Nur in Benutzung, wenn der Schalter „§ 34i“ an ist (schalter.js).
// Gefragt wird nur, was für eine Finanzierungsanfrage üblich ist. Keine Bewertung, keine Beratung.

export const SITUATIONEN = [['angestellt', 'Angestellt oder verbeamtet'], ['selbst', 'Selbstständig'], ['rente', 'In Rente oder Pension']];
export const situName = s => SITUATIONEN.find(x => x[0] === s)?.[1] || '';
const ZWEI = { k: 'zweite', v: 'ja' };

/** Fragen zum Einkommen einer Person; z = '' (Hauptperson) oder '2' (zweite Person) */
const einkommen = (z, wenn) => {
  const f = (k, l, typ, mehr = {}) => ({ k: k + z, l, typ, ...mehr, wenn: [...(wenn ? [wenn] : []), ...(mehr.wenn || [])] }), nur = (...s) => [{ k: 'situ' + z, v: s }];
  return [
    f('situ', 'Berufliche Situation', 'karten', { opt: SITUATIONEN, pflicht: true, breit: true }),
    f('beruf', 'Beruf', 'text', { wenn: nur('angestellt') }),
    f('arbeitgeber', 'Arbeitgeber', 'text', { wenn: nur('angestellt') }),
    f('seit', 'Dort beschäftigt seit', 'text', { ph: 'z. B. 03/2021', wenn: nur('angestellt') }),
    f('vertrag', 'Arbeitsverhältnis', 'wahl', { opt: ['unbefristet', 'befristet', 'in der Probezeit', 'verbeamtet'], wenn: nur('angestellt') }),
    f('taetigkeit', 'Tätigkeit oder Firma', 'text', { wenn: nur('selbst') }),
    f('selbstSeit', 'Selbstständig seit', 'text', { ph: 'z. B. 2018', wenn: nur('selbst') }),
    f('gewinn', 'Gewinn vor Steuern im letzten Jahr', 'euro', { wenn: nur('selbst') }),
    f('netto', 'Nettoeinkommen im Monat', 'euro', { pflicht: true, wenn: nur('angestellt', 'rente') }),
    f('nettoSelbst', 'Davon bleibt im Monat nach Steuern etwa', 'euro', { pflicht: true, wenn: nur('selbst') }),
    f('brutto', 'Bruttoeinkommen im Monat', 'euro', { wenn: nur('angestellt') }),
  ];
};
/** typ: text | datum | tel | email | zahl | euro | wahl (opt) | karten (opt [[wert, text]]) | jn · wenn: [{k, v}] alle müssen passen */
export const SCHRITTE = [
  { id: 'person', titel: 'Zu Ihrer Person', gruppen: [
    { felder: [
      { k: 'vorname', l: 'Vorname', typ: 'text', pflicht: true, ac: 'given-name' },
      { k: 'nachname', l: 'Nachname', typ: 'text', pflicht: true, ac: 'family-name' },
      { k: 'geburt', l: 'Geburtsdatum', typ: 'datum', pflicht: true, ac: 'bday' },
      { k: 'familienstand', l: 'Familienstand', typ: 'wahl', opt: ['ledig', 'verheiratet oder verpartnert', 'geschieden', 'verwitwet'] },
      { k: 'strasse', l: 'Straße und Hausnummer', typ: 'text', pflicht: true, breit: true, ac: 'street-address' },
      { k: 'plz', l: 'PLZ', typ: 'text', pflicht: true, ac: 'postal-code', im: 'numeric' },
      { k: 'ort', l: 'Ort', typ: 'text', pflicht: true, ac: 'address-level2' },
      { k: 'tel', l: 'Telefon', typ: 'tel', pflicht: true, ac: 'tel' },
      { k: 'email', l: 'E-Mail', typ: 'email', pflicht: true, ac: 'email' },
      { k: 'kinder', l: 'Anzahl unterhaltsberechtigter Kinder', typ: 'zahl', ph: '0' },
    ] },
    { titel: 'Zweite Person', felder: [
      { k: 'zweite', l: 'Kauft eine zweite Person mit?', typ: 'jn', pflicht: true, breit: true },
      { k: 'vorname2', l: 'Vorname', typ: 'text', pflicht: true, wenn: [ZWEI] },
      { k: 'nachname2', l: 'Nachname', typ: 'text', pflicht: true, wenn: [ZWEI] },
      { k: 'geburt2', l: 'Geburtsdatum', typ: 'datum', pflicht: true, wenn: [ZWEI] },
      { k: 'anschrift2', l: 'Anschrift, falls abweichend', typ: 'text', wenn: [ZWEI] },
    ] },
  ] },
  { id: 'einkommen', titel: 'Beruf und Einkommen', hinweis: 'Ungefähre Beträge reichen.', gruppen: [
    { felder: einkommen('') },
    { titel: 'Zweite Person', wenn: [ZWEI], felder: einkommen('2', ZWEI) },
    { titel: 'Weitere Einnahmen im Monat', hinweis: 'Nur ausfüllen, was zutrifft.', felder: [
      { k: 'kindergeld', l: 'Kindergeld', typ: 'euro' },
      { k: 'mieten', l: 'Mieteinnahmen ohne Nebenkosten', typ: 'euro' },
      { k: 'weitere', l: 'Andere regelmäßige Einnahmen', typ: 'euro' },
    ] },
  ] },
  { id: 'vermoegen', titel: 'Vermögen und Ausgaben', hinweis: 'Bitte die Beträge für alle Käufer zusammen angeben.', gruppen: [
    { titel: 'Vermögen', felder: [
      { k: 'ek', l: 'Eigenkapital, das Sie einsetzen möchten', typ: 'euro', pflicht: true, breit: true },
      { k: 'guthaben', l: 'Bankguthaben insgesamt', typ: 'euro' },
      { k: 'depot', l: 'Wertpapiere und Bausparen', typ: 'euro' },
      { k: 'immo', l: 'Besitzen Sie bereits Immobilien?', typ: 'jn', breit: true },
      { k: 'immoWert', l: 'Geschätzter Wert', typ: 'euro', wenn: [{ k: 'immo', v: 'ja' }] },
      { k: 'immoRest', l: 'Offene Darlehen darauf', typ: 'euro', wenn: [{ k: 'immo', v: 'ja' }] },
      { k: 'immoRate', l: 'Monatsrate dafür', typ: 'euro', wenn: [{ k: 'immo', v: 'ja' }] },
    ] },
    { titel: 'Ausgaben im Monat', felder: [
      { k: 'wohnen', l: 'Wohnkosten (Warmmiete oder Hausgeld)', typ: 'euro', pflicht: true, breit: true },
      { k: 'unterhalt', l: 'Unterhaltszahlungen', typ: 'euro' },
      { k: 'pkv', l: 'Private Krankenversicherung, falls nicht schon abgezogen', typ: 'euro' },
      { k: 'sparen', l: 'Sparraten und Versicherungen', typ: 'euro' },
    ] },
    { titel: 'Laufende Kredite und Leasing', felder: [
      { k: 'kredite', l: 'Zahlen Sie Raten für Kredite oder Leasing?', typ: 'jn', pflicht: true, breit: true },
      { k: 'kreditRate', l: 'Raten im Monat zusammen', typ: 'euro', pflicht: true, wenn: [{ k: 'kredite', v: 'ja' }] },
      { k: 'kreditRest', l: 'Restschuld zusammen', typ: 'euro', wenn: [{ k: 'kredite', v: 'ja' }] },
    ] },
  ] },
];
export const FELDER = SCHRITTE.flatMap(s => s.gruppen.flatMap(g => g.felder));
/** Beschriftung ohne Gruppenüberschrift, z. B. in der Zusammenfassung */
export const label = f => f.l + (/2$/.test(f.k) ? ' (zweite Person)' : '');
export const sichtbar = (x, d) => (x.wenn || []).every(w => [].concat(w.v).includes(String(d?.[w.k] ?? '')));

// ---------------------------------------------------------------- Zahlen und Prüfung
/** „3.200,50“, „3200.50“, „3 200 €“ → Zahl; sonst null */
export function betrag(v) {
  const s = String(v ?? '').replace(/[\s€]/g, '').replace(/,-+$/, ''); if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  return /^\d+\.\d{1,2}$/.test(s) ? Number(s) : null;
}
export const euro = n => Number(n).toLocaleString('de-DE', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }) + ' €';
export const datumDE = v => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${m[3]}.${m[2]}.${m[1]}` : String(v || ''); };
/** Fehlertext zu einem Feld oder '' */
export function pruefe(f, d) {
  const v = String(d?.[f.k] ?? '').trim();
  if (!v) return f.pflicht ? (f.typ === 'jn' || f.typ === 'karten' ? 'Bitte auswählen.' : f.typ === 'euro' ? 'Bitte einen Betrag angeben, notfalls 0.' : 'Bitte ausfüllen.') : '';
  if (f.typ === 'euro' && betrag(v) === null) return 'Bitte nur einen Betrag, zum Beispiel 2.500.';
  if (f.typ === 'zahl' && !/^\d{1,2}$/.test(v)) return 'Bitte nur eine Zahl.';
  if (f.typ === 'email' && !/^\S+@\S+\.\S+$/.test(v)) return 'Bitte die E-Mail-Adresse prüfen.';
  if (f.typ === 'tel' && v.replace(/\D/g, '').length < 6) return 'Bitte die Telefonnummer prüfen.';
  if (f.typ === 'datum') { const j = new Date().getFullYear() - Number(v.slice(0, 4)); if (!/^\d{4}-\d\d-\d\d$/.test(v) || j < 17 || j > 110) return 'Bitte das Datum prüfen.'; }
  return '';
}
/** offene oder falsche Angaben eines Schritts: [[Feld, Fehlertext]] */
export const offen = (s, d) => s.gruppen.filter(g => sichtbar(g, d)).flatMap(g => g.felder.filter(f => sichtbar(f, d)).map(f => [f, pruefe(f, d)]).filter(x => x[1]));
export function wert(f, d) {
  const v = String(d?.[f.k] ?? '').trim(); if (!v) return '';
  if (f.typ === 'datum') return datumDE(v);
  if (f.typ === 'euro') { const n = betrag(v); return n === null ? v : euro(n); }
  return f.typ === 'karten' ? situName(v) : v;
}
/** nur sichtbare, ausgefüllte Felder (das wird übertragen) */
export const sauber = d => Object.fromEntries(FELDER.filter(f => sichtbar(f, d) && String(d[f.k] ?? '').trim()).map(f => [f.k, String(d[f.k]).trim()]));

/** Zusammenstellung Einnahmen und Ausgaben im Monat; keine Bewertung */
export function haushalt(d) {
  const n = k => { const f = FELDER.find(x => x.k === k); return f && sichtbar(f, d) ? betrag(d?.[k]) || 0 : 0; }, zwei = d?.zweite === 'ja', s = L => L.reduce((a, x) => a + x[1], 0);
  const ein = [[zwei ? 'Einkommen ' + (d.vorname || 'Person 1') : 'Einkommen', n('netto') + n('nettoSelbst')], ['Einkommen ' + (d?.vorname2 || 'Person 2'), n('netto2') + n('nettoSelbst2')], ['Kindergeld', n('kindergeld')], ['Mieteinnahmen', n('mieten')], ['Andere Einnahmen', n('weitere')]].filter(x => x[1]);
  const aus = [['Wohnen', n('wohnen')], ['Kredite und Leasing', n('kreditRate')], ['Raten eigene Immobilien', n('immoRate')], ['Unterhalt', n('unterhalt')], ['Private Krankenversicherung', n('pkv')], ['Sparraten und Versicherungen', n('sparen')]].filter(x => x[1]);
  return { ein, aus, einSumme: s(ein), ausSumme: s(aus), frei: s(ein) - s(aus), ek: n('ek'), vermoegen: n('guthaben') + n('depot'), immo: n('immoWert'), schulden: n('kreditRest') + n('immoRest') };
}
export const HAUSHALT_HINWEIS = 'Zusammenstellung der Angaben des Kunden. Keine Bonitätsprüfung und keine Beratung. Kosten für die Lebenshaltung sind nicht enthalten.';

// ---------------------------------------------------------------- Dokumentliste
const SCHWARZ = 'Was für die Finanzierung keine Rolle spielt, dürfen Sie schwärzen.';
/** an: vorausgewählt · pflicht: zählt für „vollständig“ · fuer: Berufssituation (sonst gemeinsam) · person: je Person */
export const DOKUMENTE = [
  { k: 'lohn', name: 'Gehaltsnachweise der letzten 3 Monate', hinweis: 'Alle Seiten. ' + SCHWARZ, fuer: ['angestellt'], an: 1, pflicht: 1 },
  { k: 'lohn-dez', name: 'Gehaltsabrechnung Dezember des Vorjahres', hinweis: 'Darauf stehen die Jahreswerte.', fuer: ['angestellt'], an: 1, pflicht: 1 },
  { k: 'steuer', name: 'Letzter Einkommensteuerbescheid', hinweis: 'Alle Seiten.', fuer: ['angestellt', 'rente'], an: 1, pflicht: 1 },
  { k: 'arbeitsvertrag', name: 'Arbeitsvertrag', hinweis: 'Hilft bei neuer Stelle, Probezeit oder Befristung.', fuer: ['angestellt'] },
  { k: 'steuer3', name: 'Einkommensteuerbescheide der letzten 3 Jahre', hinweis: 'Alle Seiten.', fuer: ['selbst'], an: 1, pflicht: 1 },
  { k: 'abschluss', name: 'Jahresabschlüsse oder EÜR der letzten 3 Jahre', hinweis: 'Bekommen Sie von Ihrem Steuerbüro.', fuer: ['selbst'], an: 1, pflicht: 1 },
  { k: 'bwa', name: 'Aktuelle BWA mit Summen- und Saldenliste', hinweis: 'Möglichst nicht älter als 3 Monate.', fuer: ['selbst'], an: 1, pflicht: 1 },
  { k: 'pkv', name: 'Beitragsnachweis Krankenversicherung', hinweis: 'Nur der Beitrag zählt. Angaben zu Tarif und Gesundheit bitte schwärzen.', fuer: ['selbst'] },
  { k: 'rente', name: 'Aktueller Renten- oder Pensionsbescheid', hinweis: 'Oder die letzte Mitteilung zur Anpassung.', fuer: ['rente'], an: 1, pflicht: 1 },
  { k: 'zusatzrente', name: 'Nachweis über Zusatzrenten', hinweis: 'Zum Beispiel Betriebsrente, falls vorhanden.', fuer: ['rente'] },
  { k: 'ek', name: 'Nachweis über Ihr Eigenkapital', hinweis: 'Zum Beispiel Konto- oder Depotauszug. Einzelne Buchungen dürfen Sie schwärzen.', an: 1, pflicht: 1 },
  { k: 'kredite', name: 'Verträge zu laufenden Krediten oder Leasing', hinweis: 'Nur falls vorhanden.', an: 1 },
  { k: 'immobilien', name: 'Unterlagen zu eigenen Immobilien', hinweis: 'Zum Beispiel Mietvertrag und Darlehensstand, falls vorhanden.' },
  { k: 'konto', name: 'Kontoauszüge der letzten 3 Monate', hinweis: 'Nur wenn die Bank sie verlangt. ' + SCHWARZ },
  { k: 'ausweis', name: 'Kopie Personalausweis oder Reisepass', hinweis: 'Erst nötig, wenn eine Bank wirklich angefragt wird. Bitte als Kopie kennzeichnen und Zugangsnummer und Seriennummer schwärzen.', person: 1, an: 1 },
];
/** Vorschlag für die Dokumentliste: [{ key, name, hinweis, pflicht, an, person, situ? }] */
export function vorschlag(situ, situ2 = '') {
  const out = [], zu = (x, p) => out.push({ key: x.k + (p === 2 ? '-2' : ''), name: x.name + (p === 2 ? ' (zweite Person)' : ''), hinweis: x.hinweis, pflicht: !!x.pflicht, an: !!x.an, person: p, ...(x.fuer ? { situ: p === 2 ? situ2 : situ } : {}) });
  for (const x of DOKUMENTE) if (x.fuer?.includes(situ)) zu(x, 1);
  if (situ2) for (const x of DOKUMENTE) if (x.fuer?.includes(situ2)) zu(x, 2);
  for (const x of DOKUMENTE) if (!x.fuer) { zu(x, 1); if (x.person && situ2) zu(x, 2); }
  return out;
}
export const WEITERES = { key: 'weiteres', name: 'Weitere Unterlagen', hinweis: 'Falls Sie uns noch etwas geben möchten.', pflicht: false };

/** Stand je Unterlage: 'fehlt' | 'da' | 'liegt' (von Hand bestätigt) | 'nochmal' (neu angefordert, seitdem nichts gekommen) */
export function docStand(x, dateien) {
  const F = (dateien || []).filter(f => f.key === x.key && f.da !== false);
  if (x.stand === 'nochmal') return F.some(f => String(f.zeit) > String(x.standAm || '')) ? 'da' : 'nochmal';
  return x.stand === 'liegt' ? 'liegt' : F.length ? 'da' : 'fehlt';
}
/** gezählt werden nur die nötigen Unterlagen */
export function zaehle(liste, dateien) {
  const st = x => docStand(x, dateien), P = (liste || []).filter(x => x.pflicht), fehlend = [...P.filter(x => ['fehlt', 'nochmal'].includes(st(x))), ...(liste || []).filter(x => !x.pflicht && st(x) === 'nochmal')];
  return { von: P.length, da: P.filter(x => ['da', 'liegt'].includes(st(x))).length, fehlend };
}

// ---------------------------------------------------------------- Erklärungen und Datenschutz
export const RICHTIG = zwei => 'Meine Angaben sind vollständig und richtig.' + (zwei ? ' Die zweite Person kennt sie und ist damit einverstanden, dass ich sie hier eintrage.' : '');
export const EINWILLIGUNG = (firma, zwei) => `Ich willige ein, dass ${firma} meine Angaben und Unterlagen für die Finanzierungsanfrage an die Bank oder den Finanzierer weitergibt, die oder den ich dafür nenne.${zwei ? ' Die zweite Person hat dem ebenfalls zugestimmt.' : ''} Das ist freiwillig. Ich kann es jederzeit für die Zukunft widerrufen, eine kurze Nachricht genügt.`;
export const DATENSCHUTZ = firma => [
  `Verantwortlich ist ${firma}. Wir nutzen Ihre Angaben und Unterlagen nur, um Ihre Finanzierungsmappe zusammenzustellen (Art. 6 Abs. 1 lit. b DSGVO). Weitergegeben werden sie nur mit Ihrer Einwilligung (Art. 6 Abs. 1 lit. a DSGVO).`,
  'Die Dateien werden verschlüsselt übertragen und sind nicht öffentlich abrufbar. Wir löschen alles, sobald es für die Finanzierung nicht mehr gebraucht wird, auf Ihren Wunsch auch sofort. Sie haben das Recht auf Auskunft, Berichtigung, Löschung und Beschwerde bei einer Aufsichtsbehörde.',
];
export const KEINE_BERATUNG = 'Über eine Finanzierung entscheidet allein die Bank.';

// ---------------------------------------------------------------- PDF
// Die eingebaute PDF-Schrift kennt nur westeuropäische Zeichen: „Yıldız“ → „Yildiz“ statt Zeichensalat
const ERSATZ = { ı: 'i', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', '„': '"', '“': '"', '”': '"', '’': "'", '‘': "'", '\u202f': ' ', '\u00a0': ' ' };
export const pdfText = s => [...String(s ?? '').normalize('NFC')].map(c => ERSATZ[c] ?? (c.charCodeAt(0) < 256 || '€–…•'.includes(c) ? c : c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\u0000-\u00ff]/g, '?'))).join('');
export const pdfName = d => `Finanzierungsmappe ${[d?.vorname, d?.nachname].filter(Boolean).join(' ')}`.replace(/[\\/:*?"<>|]/g, ' ').trim() + '.pdf';
/** gemeinsamer Aufbau: dunkler Kopf, Abschnitte, Zeilen, Fuß mit Seitenzahl (auch für das Deckblatt der Objektmappe) */
export function blatt(jsPDF, titel, unter, rechts, absender = {}) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }), H = 297, L = 18, R = 192, B = R - L, gold = [146, 114, 52], grau = [105, 105, 105], schwarz = [22, 22, 22]; let y = 42;
  const T = (t, x, yy, o) => doc.text(pdfText(t), x, yy, o), schrift = (stil, gr, farbe) => { doc.setFont('helvetica', stil); doc.setFontSize(gr); doc.setTextColor(...farbe); };
  const teile = (t, b) => doc.splitTextToSize(pdfText(t), b), platz = h => { if (y + h > H - 22) { doc.addPage(); y = 22; } };
  doc.setFillColor(20, 20, 20); doc.rect(0, 0, 210, 32, 'F'); schrift('bold', 19, [226, 200, 143]); T(titel, L, 15); schrift('normal', 9.5, [215, 210, 200]); T(unter, L, 22.5); if (rechts) T(rechts, R, 22.5, { align: 'right' });
  return {
    doc,
    kopf(t, mind = 22) { platz(mind); y += 3; schrift('bold', 11, gold); T(t, L, y); doc.setDrawColor(...gold); doc.setLineWidth(0.3); doc.line(L, y + 2, R, y + 2); y += 8; },
    zeile(l, v, fett = false) {
      doc.setFont('helvetica', fett ? 'bold' : 'normal'); doc.setFontSize(9.5); const lz = teile(l, 82), vz = teile(v || '–', B - 88), h = Math.max(lz.length, vz.length) * 4.5 + 2.6; platz(h);
      schrift(fett ? 'bold' : 'normal', 9.5, fett ? schwarz : grau); doc.text(lz, L, y); schrift(fett ? 'bold' : 'normal', 9.5, schwarz); doc.text(vz, L + 88, y); doc.setDrawColor(228, 228, 228); doc.setLineWidth(0.15); doc.line(L, y + h - 4.3, R, y + h - 4.3); y += h;
    },
    absatz(t, gr = 9, leise = false) { schrift('normal', gr, leise ? grau : schwarz); for (const z of teile(t, B)) { platz(5); schrift('normal', gr, leise ? grau : schwarz); doc.text(z, L, y); y += gr * 0.47; } y += 2; },
    fertig() { const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); schrift('normal', 8, grau); T([absender.firma || 'Keuerleber Immobilien', absender.name, absender.tel ? 'Tel. ' + absender.tel : '', absender.email].filter(Boolean).join('  ·  '), L, H - 10); T(`Seite ${i} von ${n}`, R, H - 10, { align: 'right' }); } return doc; },
  };
}
export function objektZeilen(b, o) {
  if (o.titel) b.zeile('Bezeichnung', o.titel); if (o.adresse) b.zeile('Adresse', o.adresse); if (o.kaufpreis) b.zeile('Kaufpreis', euro(Number(o.kaufpreis)), true);
  if (o.wohnflaeche) b.zeile('Wohnfläche', Number(o.wohnflaeche).toLocaleString('de-DE') + ' m²'); if (o.zimmer) b.zeile('Zimmer', Number(o.zimmer).toLocaleString('de-DE')); if (o.baujahr) b.zeile('Baujahr', String(o.baujahr)); if (o.energie) b.zeile('Energieklasse', o.energie);
}
/** Zusammenfassung als jsPDF-Dokument. meta: { objekt, absender, eingereicht, unterlagen: [{ name, status }] } */
export function pdf(jsPDF, d, meta = {}) {
  const zwei = d.zweite === 'ja', a = meta.absender || {}, o = meta.objekt;
  const b = blatt(jsPDF, 'Finanzierungsmappe', [d.vorname, d.nachname].filter(Boolean).join(' ') + (zwei ? ' und ' + [d.vorname2, d.nachname2].filter(Boolean).join(' ') : ''), meta.eingereicht ? 'Angaben vom ' + new Date(meta.eingereicht).toLocaleDateString('de-DE') : '', a);
  if (o && (o.titel || o.adresse)) { b.kopf('Objekt'); objektZeilen(b, o); }
  for (const s of SCHRITTE) for (const g of s.gruppen) {
    if (!sichtbar(g, d)) continue; const F = g.felder.filter(f => f.k !== 'zweite' && sichtbar(f, d) && wert(f, d)); if (!F.length) continue;
    b.kopf(g.titel ? (g.titel === 'Zweite Person' && s.id === 'einkommen' ? 'Beruf und Einkommen, zweite Person' : g.titel) : s.id === 'person' ? 'Käufer' : s.titel); for (const f of F) b.zeile(f.l, wert(f, d));
  }
  const h = haushalt(d);
  b.kopf('Einnahmen und Ausgaben im Monat', 60); for (const [l, n] of h.ein) b.zeile(l, euro(n)); b.zeile('Einnahmen', euro(h.einSumme), true); for (const [l, n] of h.aus) b.zeile(l, euro(n)); b.zeile('Ausgaben', euro(h.ausSumme), true); b.zeile('Einnahmen minus Ausgaben', euro(h.frei), true); b.absatz(HAUSHALT_HINWEIS, 8, true);
  if (meta.unterlagen?.length) { b.kopf('Unterlagen'); for (const u of meta.unterlagen) b.zeile(u.name, u.status); }
  if (d.richtig && d.einwilligung) { b.kopf('Erklärungen des Kunden', 40); b.absatz(RICHTIG(zwei)); b.absatz(d.einwilligungText || EINWILLIGUNG(a.firma || 'Keuerleber Immobilien', zwei)); if (meta.eingereicht) b.absatz('Online bestätigt am ' + new Date(meta.eingereicht).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) + ' Uhr', 8, true); }
  return b.fertig();
}
