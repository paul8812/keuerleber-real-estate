// Die drei Abläufe (Verkauf, Vermietung, neue Einheit) als Vorlagen. Pauls Anpassungen liegen in settings.ablaeufe:
// { kauf: { aendern: { schluessel: { name, tage, aus } }, eigene: [{ key, name, stufe, wer, tage }] }, miete: …, neu: … }
// Schritt: stufe = Phase, wer = am Zug, frist = { tage | monate, ab } oder null (nur Anzeige, nie eine Aufgabe),
//   frueh = schon ab dieser Phase möglich · bleibt = bleibt bis zu dieser Phase offen, auch wenn die Karte weiter ist ·
//   nach = erst dran, wenn diese Schritte erledigt sind · erst = erst so viele Tage vor der Frist zeigen · fest = Frist nicht änderbar
import * as db from '../db.js';
import { uid } from '../util.js';

const G = 'https://www.gesetze-im-internet.de/';
const R = {
  entwurf: ['Bei Käufen durch Verbraucher soll der Text im Regelfall zwei Wochen vorher vom Notar kommen. Ob ein früherer Termin geht, entscheidet der Notar.', G + 'beurkg/__17.html', '§ 17 BeurkG'],
  gwg: ['Als Makler prüfst du Käufer und Verkäufer am Original, spätestens etwa bei der Reservierung. Die Nachweise bewahrst du getrennt auf, in der Regel fünf Jahre ab Ende des Jahres.', 'https://www.stmi.bayern.de/media/a-z/geldwaesche/Basismerkblatt-gwg.pdf', 'Merkblatt Bayern'],
  vorkauf: ['Kann greifen, wenn erst nach dem Einzug des Mieters aufgeteilt wurde. Die Frist beträgt zwei Monate ab der Mitteilung. Ob es hier gilt, klärt der Notar.', G + 'bgb/__577.html', '§ 577 BGB'],
  finanz: ['Für die Vermittlung von Darlehen braucht man eine Erlaubnis. Gib nur Unterlagen zur Wohnung heraus und frage den Stand ab.', G + 'gewo/__34i.html', '§ 34i GewO'],
  reserv: ['Halte die Reservierung kostenlos, befristet und unverbindlich. Gebühren ohne Rückzahlung hat der BGH bei Maklern für unwirksam erklärt.', 'https://www.beck-aktuell.de/daily/meldung/detail/bgh-pflicht-zur-zahlung-der-makler-reservierungsgebuehr-ist-unwirksam', 'BGH I ZR 113/22'],
  energie: ['Der Ausweis muss spätestens bei der Besichtigung vorliegen. Ab 2027 hängen die Angaben im Inserat vom Ausstellungsdatum ab.', 'https://www.hausundgrund.de/sites/default/files/secure_downloads/W15%20-%20GModG%20%E2%80%93%20Geb%C3%A4udemodernisierungsgesetz%20-%20Energieausweis.pdf', 'Haus & Grund'],
  steuer: ['In Bayern 3,5 %. Der Käufer bekommt den Bescheid direkt vom Finanzamt.', 'https://notare.bayern.de/media/kpij51iz/infobroschuere_4_immobilien_nov_2024.pdf', 'Notare Bayern'],
  auskunft: ['Erst fragen, wenn jemand wirklich mieten will. Belege nur vom Ausgewählten, geschwärzt.', 'https://datenschutzarchiv.org/fileadmin/Dokumente/2026/LL_DSK_20260312_Orientierungshilfe_Selbstausk%C3%BCnfte_bei_Mietinteressent_de.pdf', 'Orientierungshilfe DSK'],
  kaution: ['Höchstens drei Kaltmieten. Der Mieter darf in drei Monatsraten zahlen.', G + 'bgb/__551.html', '§ 551 BGB'],
  wohnung: ['Der Mieter meldet sich binnen zwei Wochen nach dem Einzug an. Die Bestätigung gibt der Vermieter oder jemand in seinem Auftrag.', G + 'bmg/__19.html', '§ 19 BMG'],
  provision: ['Der Maklervertrag über eine Wohnung braucht Textform, auch der mit dem Verkäufer.', G + 'bgb/__656a.html', '§ 656a BGB'],
};
const s = (key, stufe, name, wer, frist, hinweis, mehr = {}) => ({ key, stufe, name, wer, frist, hinweis, ...mehr });
const nach = (tage, ab) => ({ tage, ab });
const A = 'Anfrage', BG = 'Beratungsgespräch', B = 'Besichtigung', F = 'Finanzierung / Prüfung', RE = 'Reservierung', N = 'Notartermin', Z = 'Abgeschlossen';
const KA = 'Kontakt aufgenommen', SA = 'Selbstauskunft / Unterlagen', ZU = 'Zusage', MV = 'Mietvertrag unterschrieben';

export const VORLAGEN = {
  kauf: { name: 'Verkauf', board: 'vertrieb', fristAb: F, stufen: [A, BG, B, F, RE, N, Z], kurz: { [A]: 'Anfrage', [BG]: 'Gespräch', [B]: 'Besichtigung', [F]: 'Finanzierung', [RE]: 'Reservierung', [N]: 'Notar', [Z]: 'Abwicklung' }, schritte: [
    s('k_anfrage', A, 'Anfrage ansehen', 'ich', null, 'Quelle und Wunschobjekt festhalten. Sonst weißt du später nicht, welche Werbung wirkt.'),
    s('k_gespraech', BG, 'Erstgespräch führen', 'ich', null, 'Ziel, Budget und Zeitrahmen klären, bevor du Wohnungen zeigst.'),
    s('k_rechnung', BG, 'Berechnung zeigen', 'ich', null, 'Mit nicht umlagefähigem Hausgeld, Rücklage und Kaufnebenkosten rechnen. Beispielrechnung, keine Zusage.'),
    s('k_termin', B, 'Besichtigung vorbereiten', 'ich', null, 'Mieter rechtzeitig informieren. Energieausweis zum Termin mitnehmen.', { recht: R.energie }),
    s('k_besichtigung', B, 'Eindruck festhalten', 'ich', nach(0, 'besichtigung'), 'Bekannte Mängel und Beschlüsse offen nennen und notieren.'),
    s('k_nachfassen', B, 'Nachfragen, wie es gefallen hat', 'ich', nach(2, 'besichtigung'), 'Früh und konkret fragen. Danach höchstens ein bis zwei Mal, sonst wirkt es wie Druck.', { nach: ['k_besichtigung'] }),
    s('k_entscheidung', B, 'Kunde entscheidet sich', 'Kunde', nach(7, 'besichtigung'), 'Unterlagen vor der Entscheidung geben. Häufiger Fehler: Die Sonderumlage kommt erst beim Notar zur Sprache.', { nach: ['k_nachfassen'] }),
    s('k_objektmappe', F, 'Objektunterlagen an den Kunden geben', 'ich', nach(2, 'kaufzusage'), 'Nur Unterlagen zur Wohnung. Gehalt und Steuer klärt der Kunde direkt mit seiner Bank.', { bleibt: RE, recht: R.finanz }),
    s('k_finanzierer', F, 'Kunde wählt seine Bank', 'Kunde', nach(3, 'kaufzusage'), 'Der Kunde meldet sich selbst bei seiner Bank.', { bleibt: RE, recht: R.finanz }),
    s('k_bankpruefung', F, 'Bank prüft', 'Bank', nach(14, 'unterlagen_vollstaendig'), 'Bei Selbstständigen dauert es meist länger. Nach zwei Wochen den Kunden fragen, nicht die Bank.', { bleibt: RE, nach: ['k_objektmappe', 'k_finanzierer'], recht: R.finanz }),
    s('k_zusage_bank', F, 'Zusage der Bank', 'Kunde', null, 'Erst nach verbindlicher Zusage zum Notar. „Sieht gut aus“ reicht nicht. Ein Ja mit Datum genügt.', { bleibt: N, nach: ['k_bankpruefung'] }),
    s('k_reservierung', RE, 'Kostenlos reservieren', 'ich', nach(1, 'kaufzusage'), 'Geht schon, während die Bank prüft. Der Verkäufer muss einverstanden sein.', { frueh: F, recht: R.reserv }),
    s('k_ausweis', RE, 'Ausweise prüfen', 'ich', nach(0, 'reservierung'), 'Käufer und Verkäufer. Häufiger Fehler: erst am Notartermin daran denken.', { bleibt: Z, recht: R.gwg }),
    s('k_res_ablauf', RE, 'Reservierung läuft aus', 'ich', nach(14, 'reservierung'), 'Verlängern oder freigeben, sonst bleibt die Wohnung blockiert.', { nach: ['k_reservierung'], erst: 3 }),
    s('k_notardaten', N, 'Daten an den Notar geben', 'ich', nach(2, 'finanzierungszusage'), 'Mietverhältnis, Kaution, Einbauten und Übergabetag nennen. Der Käufer sollte von der Weitergabe wissen.', { nach: ['k_zusage_bank'] }),
    s('k_notartermin', N, 'Notartermin eintragen', 'ich', null, 'Den Termin so legen, dass der Entwurf zwei Wochen beim Käufer liegen kann.', { nach: ['k_notardaten'], recht: R.entwurf }),
    s('k_entwurf', N, 'Entwurf vom Notar an den Käufer', 'Notar', nach(-14, 'notartermin'), 'Er muss vom Notar kommen, nicht von dir. Frage den Käufer nach dem Eingangstag.', { fest: 1, recht: R.entwurf }),
    s('k_fragen', N, 'Fragen zum Entwurf klären', 'Kunde', nach(-5, 'notartermin'), 'Rechtsfragen beantwortet der Notar. Den Entwurf gibt der Kunde auch seiner Bank.', { nach: ['k_entwurf'] }),
    s('k_grundschuld', N, 'Papiere der Bank beim Notar', 'Bank', nach(-5, 'notartermin'), 'Fehlen sie, braucht der Kunde einen zweiten Termin und die Auszahlung dauert länger.', { nach: ['k_entwurf'] }),
    s('k_beurkundung', N, 'Beurkundung', 'Notar', nach(0, 'notartermin'), 'Gültigen Ausweis und Steuer-ID mitbringen lassen. Danach den Energieausweis übergeben.', { nach: ['k_notartermin'] }),
    s('k_provision', Z, 'Rechnung an den Verkäufer', 'ich', nach(1, 'beurkundung'), 'Bei Bedingungen, offener Genehmigung oder anderer Vereinbarung erst später. Nie an den Käufer.'),
    s('k_provision_eingang', Z, 'Zahlung der Rechnung', 'Verkäufer', nach(14, 'rechnung'), 'Es zählt das Zahlungsziel auf der Rechnung.', { nach: ['k_provision'], fest: 1 }),
    s('k_vorkauf', Z, 'Vorkaufsrecht des Mieters klären', 'Notar', { monate: 2, ab: 'mitteilung_an_mieter' }, 'Zwei volle Monate ab der Mitteilung an den Mieter, nicht 60 Tage.', { fest: 1, recht: R.vorkauf }),
    s('k_verwalter_ok', Z, 'Zustimmung vom Verwalter', 'Verwalter', nach(28, 'beurkundung'), 'Meist holt der Notar die Zustimmung ein. Kostet oft am meisten Zeit.'),
    s('k_grunderwerb', Z, 'Zahlung der Grunderwerbsteuer', 'Kunde', nach(42, 'beurkundung'), 'Ohne Zahlung wird das Eigentum nicht umgeschrieben.', { recht: R.steuer }),
    s('k_faelligkeit', Z, 'Mitteilung vom Notar: Kaufpreis fällig', 'Notar', nach(42, 'beurkundung'), 'Vorher soll der Käufer nicht zahlen.', { nach: ['k_vorkauf', 'k_verwalter_ok'] }),
    s('k_zahlung', Z, 'Zahlung des Kaufpreises', 'Bank', nach(14, 'faelligkeitsmitteilung'), 'Der Kunde ruft die Auszahlung selbst rechtzeitig ab. Das Zahlungsziel steht im Vertrag.', { nach: ['k_faelligkeit'] }),
    s('k_uebergabe', Z, 'Wohnung übergeben', 'ich', nach(3, 'kaufpreis_bezahlt'), 'Protokoll, Zählerstände, Schlüssel, Mietvertrag und Kaution. Ab dann gehört die Miete meist dem Käufer.', { nach: ['k_zahlung'] }),
    s('k_mieter_info', Z, 'Mieter und Hausverwaltung informieren', 'Verkäufer', nach(3, 'uebergabe'), 'Neue Kontonummer nur von Verkäufer und Käufer gemeinsam bestätigt. Sonst läuft die Miete falsch weiter.', { nach: ['k_uebergabe'] }),
    s('k_nachbetreuung', Z, 'Kurz melden: Läuft alles?', 'ich', nach(30, 'uebergabe'), 'Kommt die Miete an? Guter Moment für eine Empfehlung.', { nach: ['k_uebergabe'], erst: 5 }),
    s('k_jahrestag', Z, 'Jahrestag: Stand und nächste Wohnung', 'ich', nach(365, 'beurkundung'), 'Einsteiger kaufen oft ein zweites Mal. Werbung nur, wenn sie erlaubt ist.', { erst: 7 }),
  ] },
  miete: { name: 'Vermietung', board: 'miete', fristAb: ZU, stufen: [A, KA, B, SA, ZU, MV], kurz: { [A]: 'Anfrage', [KA]: 'Kontakt', [B]: 'Besichtigung', [SA]: 'Auskunft', [ZU]: 'Zusage', [MV]: 'Einzug' }, schritte: [
    s('m_inserat', A, 'Inserat online', 'ich', null, 'Kaltmiete, Nebenkosten, Kaution und Energieangaben nennen.', { recht: R.energie }),
    s('m_anfrage', A, 'Anfrage ansehen', 'ich', null, 'Noch keine Gehalts- oder Ausweisdaten abfragen.'),
    s('m_vorauswahl', KA, 'Vorauswahl', 'ich', null, 'Nur nach sachlichen Punkten wie Einzugstermin und Personenzahl.'),
    s('m_besichtigung', B, 'Eindruck festhalten', 'ich', nach(0, 'besichtigung'), 'Jetzt nur Name und Anschrift. Ausweis höchstens zeigen lassen, keine Kopie.', { recht: R.auskunft }),
    s('m_nachfassen', B, 'Nachfragen: Noch Interesse?', 'ich', nach(2, 'besichtigung'), 'Kurz fragen, ob die Wohnung noch in Frage kommt.', { nach: ['m_besichtigung'] }),
    s('m_selbstauskunft', SA, 'Selbstauskunft ausfüllen', 'Kunde', nach(3, 'mietinteresse_erklaert'), 'Erst wenn jemand die Wohnung wirklich mieten will.', { recht: R.auskunft }),
    s('m_zusage', ZU, 'Vermieter entscheidet', 'Verkäufer', nach(3, 'selbstauskunft_da'), 'Die Auswahl trifft der Vermieter. Absagen neutral formulieren.', { frueh: SA, nach: ['m_selbstauskunft'] }),
    s('m_nachweise', ZU, 'Einkommen belegen', 'Kunde', nach(3, 'mietzusage'), 'Nur vom Ausgewählten, geschwärzt. Ansehen genügt, keine Kopie im CRM.', { recht: R.auskunft }),
    s('m_vertrag', ZU, 'Mietvertrag unterschreiben', 'ich', nach(7, 'mietzusage'), 'Alle Erwachsenen unterschreiben. Eine Kopie vom Energieausweis gehört dazu.'),
    s('m_kaution', MV, 'Erste Rate der Kaution', 'Kunde', nach(0, 'mietbeginn'), 'Auf ein getrenntes Konto des Vermieters.', { recht: R.kaution }),
    s('m_uebergabe', MV, 'Wohnung übergeben', 'ich', nach(0, 'mietbeginn'), 'Mängel, Zählerstände und Schlüssel festhalten. Das spart Streit beim Auszug.'),
    s('m_wohnungsgeber', MV, 'Wohnungsgeberbestätigung geben', 'ich', nach(7, 'einzug'), 'Nur mit Auftrag des Vermieters.', { nach: ['m_uebergabe'], recht: R.wohnung }),
    s('m_anmelden', MV, 'Versorger und Verwalter melden', 'ich', nach(7, 'einzug'), 'Zählerstände und Namen für die Klingel mitgeben.', { nach: ['m_uebergabe'] }),
    s('m_loeschen', MV, 'Daten abgelehnter Bewerber löschen', 'ich', nach(180, 'absage'), 'Vermittelst du nur, gehören die Daten meist schon nach dem Abschluss weg. Vermietest du selbst, spätestens nach sechs Monaten.', { erst: 14, recht: R.auskunft }),
  ] },
  neu: { name: 'Neue Wohnung', board: '', stufen: ['Vereinbarung', 'Unterlagen', 'Kalkulation', 'Darstellung', 'Online'], kurz: { Kalkulation: 'Preis', Darstellung: 'Exposé' }, schritte: [
    s('n_vereinbarung', 'Vereinbarung', 'Vereinbarung mit dem Verkäufer', 'Verkäufer', nach(0, 'start'), 'Vergütung, Fälligkeit und Laufzeit schriftlich, E-Mail genügt meist. Mündlich reicht nicht.', { recht: R.provision }),
    s('n_verkaeufer_id', 'Vereinbarung', 'Verkäufer prüfen', 'ich', nach(7, 'start'), 'Einmal sauber prüfen, dann gilt es für alle seine Wohnungen.', { recht: R.gwg }),
    s('n_objektdaten', 'Unterlagen', 'Objektdaten erfassen', 'ich', nach(3, 'start'), 'Aus der Einheitenliste des Verkäufers. Gleiches im Haus wird übernommen.'),
    s('n_unterlagen', 'Unterlagen', 'Unterlagen vom Verkäufer holen', 'Verkäufer', nach(7, 'start'), 'Einmal je Haus genügt. Fehlende Protokolle bremsen später die Bank.'),
    s('n_energie', 'Unterlagen', 'Energieausweis eintragen', 'Verkäufer', nach(7, 'start'), 'Nach einer größeren Sanierung fragen, ob er noch passt.', { recht: R.energie }),
    s('n_rechtscheck', 'Unterlagen', 'Drei Fragen beantworten', 'ich', nach(7, 'start'), 'Davon hängt ab, welche Schritte nach dem Notar nötig sind.', { recht: R.vorkauf }),
    s('n_kalkulation', 'Kalkulation', 'Preis und Rechnung prüfen', 'ich', nach(10, 'start'), 'Mit der echten Miete rechnen, nicht mit der Wunschmiete.', { nach: ['n_objektdaten'] }),
    s('n_fotos', 'Darstellung', 'Fotos und Grundriss', 'ich', nach(10, 'start'), 'Bei vermieteter Wohnung nur mit Zustimmung des Mieters, nichts Persönliches zeigen.'),
    s('n_expose', 'Darstellung', 'Exposé vom Verkäufer freigeben lassen', 'Verkäufer', nach(12, 'start'), 'Die Angaben müssen zu den Unterlagen passen.', { nach: ['n_objektdaten', 'n_fotos'] }),
    s('n_online', 'Online', 'Online stellen', 'ich', nach(14, 'start'), 'Preis und Energieangaben müssen überall gleich sein.', { nach: ['n_expose'] }),
    s('n_pflege', 'Online', 'Angaben noch aktuell?', 'ich', nach(30, 'online'), 'Preis, Miete und Status kurz ansehen. Verkauftes sofort herausnehmen.', { nach: ['n_online'], erst: 0 }),
  ] },
};
export const ARTEN = Object.keys(VORLAGEN);
export const artVon = board => ARTEN.find(a => VORLAGEN[a].board && VORLAGEN[a].board === board) || '';
export const WER = ['ich', 'Kunde', 'Bank', 'Notar', 'Verkäufer', 'Verwalter', 'Mieter'];
/** Anzeige, wer am Zug ist (bei der Vermietung heißt es Vermieter und Bewerber) */
export const werName = (wer, art, vermietet) => wer === 'ich' ? 'Du' : wer === 'Verkäufer' && (art === 'miete' || vermietet) ? 'Vermieter' : wer === 'Kunde' && art === 'miete' ? 'Bewerber' : wer;
export const EREIGNIS = { besichtigung: 'nach der Besichtigung', kaufzusage: 'nach der Kaufzusage', unterlagen_vollstaendig: 'nach Übergabe der Unterlagen', reservierung: 'nach der Reservierung', finanzierungszusage: 'nach der Finanzierungszusage', notartermin: 'vor dem Notartermin', beurkundung: 'nach der Beurkundung', rechnung: 'nach der Rechnung', mitteilung_an_mieter: 'nach der Mitteilung an den Mieter', faelligkeitsmitteilung: 'nach der Mitteilung des Notars', kaufpreis_bezahlt: 'nach der Zahlung', uebergabe: 'nach der Übergabe', mietinteresse_erklaert: 'nach dem Versand', selbstauskunft_da: 'nach der Selbstauskunft', mietzusage: 'nach der Zusage', mietbeginn: 'nach Mietbeginn', einzug: 'nach dem Einzug', absage: 'nach dem Abschluss', start: 'nach dem Anlegen', online: 'nach dem Onlinestellen', phase: 'nach Beginn der Phase' };
export function fristText(f) {
  if (!f) return 'ohne Frist'; if (f.monate) return `${f.monate} Monate ${EREIGNIS[f.ab]}`;
  const n = Math.abs(f.tage), e = EREIGNIS[f.ab] || '';
  return n ? `${n} ${n === 1 ? 'Tag' : 'Tage'} ${e}` : { besichtigung: 'am Tag der Besichtigung', reservierung: 'am Tag der Reservierung', notartermin: 'am Tag des Notartermins', mietbeginn: 'zum Mietbeginn', start: 'gleich zu Beginn' }[f.ab] || 'sofort ' + e;
}

const cfg = () => db.settings().ablaeufe || {};
/** Vorlage mit Pauls Anpassungen; mit alles = true auch die ausgeblendeten Schritte */
export function schritte(art, alles = false) {
  const V = VORLAGEN[art], c = cfg()[art] || {}, L = V.schritte.map(x => { const a = (c.aendern || {})[x.key]; return a ? { ...x, ...(a.name ? { name: a.name } : {}), ...(x.frist && !x.fest && Number.isFinite(a.tage) ? { frist: { ...x.frist, tage: a.tage } } : {}), aus: !!a.aus, geaendert: true } : x; });
  for (const e of c.eigene || []) {   // eigener Schritt: ans Ende seiner Phase
    const x = { key: e.key, stufe: V.stufen.includes(e.stufe) ? e.stufe : V.stufen[0], name: e.name, wer: WER.includes(e.wer) ? e.wer : 'ich', frist: Number.isFinite(e.tage) ? { tage: e.tage, ab: 'phase' } : null, hinweis: '', eigen: true, aus: !!e.aus };
    const r = V.stufen.indexOf(x.stufe); let i = L.length; while (i > 0 && V.stufen.indexOf(L[i - 1].stufe) > r) i--; L.splice(i, 0, x);
  }
  return alles ? L : L.filter(x => !x.aus);
}
const speichere = async (art, f) => { const c = JSON.parse(JSON.stringify(cfg())), v = c[art] ||= {}; v.aendern ||= {}; v.eigene ||= []; f(v); await db.saveSettings({ ...db.settings(), ablaeufe: c }); };
/** patch: { name, tage, aus }; leere Werte setzen auf den Standard zurück */
export const aendern = (art, key, patch) => speichere(art, v => {
  const e = v.eigene.find(x => x.key === key); if (e) return void Object.assign(e, patch);
  const std = VORLAGEN[art].schritte.find(x => x.key === key), a = { ...(v.aendern[key] || {}), ...patch };
  if (!a.name || a.name === std.name) delete a.name; if (!Number.isFinite(a.tage) || a.tage === std.frist?.tage) delete a.tage; if (!a.aus) delete a.aus;
  if (Object.keys(a).length) v.aendern[key] = a; else delete v.aendern[key];
});
export const dazu = (art, e) => speichere(art, v => v.eigene.push({ key: 'e_' + uid().slice(0, 8), ...e }));
export const weg = (art, key) => speichere(art, v => { v.eigene = v.eigene.filter(x => x.key !== key); delete v.aendern[key]; });
export const zuruecksetzen = art => speichere(art, v => { v.aendern = {}; v.eigene = []; });
export const stand = () => JSON.parse(JSON.stringify(cfg()));
export const herstellen = c => db.saveSettings({ ...db.settings(), ablaeufe: c });
export const angepasst = art => { const c = cfg()[art]; return !!c && (!!Object.keys(c.aendern || {}).length || !!(c.eigene || []).length); };
