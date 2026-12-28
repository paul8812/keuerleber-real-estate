// Entwürfe für Nachrichten zu einem Schritt. Es wird nichts verschickt: Paul prüft den Text und drückt selbst auf Senden.
// Preise des Verkäufers, Vergütung und persönliche Bankunterlagen kommen hier nie vor.
import * as db from '../db.js';
import { fullName, fmtDate } from '../util.js';
import { fuellen } from '../entwurf.js';
import { adresse } from '../ui.js';
import { fehlendeUnterlagen, beginn, antworten } from './logik.js';

const gruss = () => { const S = db.settings(); return `\n\nMit freundlichen Grüßen\n${[S.inhaber, S.firma, S.tel ? 'Tel. ' + S.tel : ''].filter(Boolean).join('\n')}`; };
const hallo = c => { const n = fuellen('{{anrede_name}}', c, null, ''); return n ? `Guten Tag ${n},` : 'Guten Tag,'; };
export const wohnung = p => !p ? 'die Wohnung' : p.strasse ? `die Wohnung ${p.strasse}${p.ort ? ' in ' + p.ort : ''}` : `„${p.titel}“`;
const dativ = p => wohnung(p).replace(/^die /, 'der ');
const person = id => (id && db.get('contacts', id)) || null;
const liste = L => L.map(x => '– ' + x).join('\n');

/** Entwurf zu Schritt s: { an (Kontakt oder null), rolle, feld, betreff, text, frage (= Stand erfragt) } oder null */
export function entwurf(v, s) {
  const f = v.f, p = v.p, w = wohnung(p), wd = dativ(p), ort = p ? p.strasse || p.titel : 'Wohnung', k = v.c, kn = k ? fullName(k) : 'den Käufer';
  const E = (an, rolle, feld, betreff, text, frage = true) => ({ an, rolle, feld, betreff: `${betreff}: ${ort}`, text: `${hallo(an)}\n\n${text}${gruss()}`, frage });
  const kunde = (b, t, fr) => E(k, v.art === 'miete' ? 'Bewerber' : 'Kunde', '', b, t, fr), notar = (b, t, fr) => E(person(p?.notarId), 'Notar', 'notarId', b, t, fr), verk = (b, t, fr) => E(person(p?.eigentuemerId), v.art === 'miete' || v.miete ? 'Vermieter' : 'Verkäufer', 'eigentuemerId', b, t, fr);
  const T = {
    k_nachfassen: () => kunde('Unsere Besichtigung', `vielen Dank für Ihre Zeit bei der Besichtigung. Wie hat Ihnen ${w} gefallen? Wenn noch Fragen offen sind, beantworte ich sie gern.`),
    k_entscheidung: () => kunde('Kurze Rückfrage', `haben Sie sich zu ${wd} schon Gedanken gemacht? Wenn Ihnen für die Entscheidung noch etwas fehlt, sagen Sie mir gern Bescheid.`),
    k_finanzierer: () => kunde('Kurze Rückfrage', `wissen Sie schon, mit welcher Bank Sie den Kauf besprechen möchten? Wenn Sie dafür Unterlagen zur Wohnung brauchen, sende ich sie Ihnen gern zu.`),
    k_bankpruefung: () => kunde('Kurze Rückfrage zum Stand', `ich wollte kurz nachfragen, ob sich Ihre Bank schon zu ${wd} gemeldet hat. Falls noch Unterlagen zur Wohnung fehlen, sende ich sie Ihnen gern zu.`),
    k_zusage_bank: () => kunde('Finanzierung', `liegt Ihnen die verbindliche Zusage Ihrer Bank inzwischen vor? Dann können wir den Notartermin für ${w} angehen.`),
    k_entwurf: () => notar('Kaufvertragsentwurf', `wann können Sie den Entwurf für ${w} an ${kn} senden?${f.notarAm ? ` Der Termin ist für den ${fmtDate(f.notarAm)} geplant.` : ''} Geben Sie mir bitte kurz Bescheid, sobald er raus ist.`),
    k_fragen: () => kunde('Kaufvertragsentwurf', `konnten Sie den Entwurf für ${w} schon in Ruhe lesen? Fragen zum Vertrag beantwortet Ihnen der Notar gern vorab. Geben Sie den Entwurf bitte auch Ihrer Bank.`),
    k_grundschuld: () => kunde('Notartermin', `noch ein Punkt vor dem Notartermin: Hat Ihre Bank ihre Unterlagen schon an den Notar geschickt? Dann lässt sich alles in einem Termin erledigen.`),
    k_beurkundung: () => kunde('Notartermin', `${f.notarAm ? `am ${fmtDate(f.notarAm)} ist der Notartermin für ${w}` : `bald ist der Notartermin für ${w}`}. Bitte bringen Sie einen gültigen Ausweis und Ihre Steuer-ID mit.`, false),
    k_provision_eingang: () => f.re && verk('Rechnung ' + (f.re?.nr || ''), `zu meiner Rechnung ${f.re?.nr || ''} vom ${fmtDate(f.re?.datum)} konnte ich noch keinen Eingang feststellen. Können Sie das bitte kurz prüfen?`),
    k_vorkauf: () => notar('Stand Vorkaufsrecht', `wie ist der Stand beim Vorkaufsrecht des Mieters für ${w}? Liegt schon eine Erklärung vor?`),
    k_verwalter_ok: () => E(person(p?.verwalterId), 'Hausverwaltung', 'verwalterId', 'Verwalterzustimmung', `${w} wurde${f.beurk ? ' am ' + fmtDate(f.beurk) : ''} verkauft. Liegt Ihnen die Anfrage des Notars zur Verwalterzustimmung schon vor? Fehlt Ihnen dafür noch etwas?`),
    k_grunderwerb: () => kunde('Grunderwerbsteuer', `ist der Bescheid über die Grunderwerbsteuer für ${w} schon bei Ihnen angekommen? Erst wenn sie bezahlt ist, kann das Eigentum umgeschrieben werden.`),
    k_faelligkeit: () => notar('Stand der Abwicklung', `wie ist der Stand bei ${wd} (Käufer: ${kn})? Fehlt für die Fälligkeit des Kaufpreises noch etwas, bei dem ich helfen kann?`),
    k_zahlung: () => kunde('Kaufpreiszahlung', `hat Ihre Bank den Kaufpreis für ${w} schon angewiesen? Sobald er eingegangen ist, stimmen wir die Übergabe ab.`),
    k_uebergabe: () => kunde('Übergabe', `nun steht die Übergabe für ${w} an. Wann würde es Ihnen passen?`, false),
    k_mieter_info: () => E(person(p?.mieterId), 'Mieter', 'mieterId', 'Neuer Eigentümer', `${w} wurde verkauft${f.c ? `. Käufer ist ${kn}` : ''}. Ihr Mietvertrag läuft unverändert weiter.\n\nDie neue Bankverbindung erhalten Sie schriftlich, bestätigt vom bisherigen und vom neuen Eigentümer. Bitte überweisen Sie bis dahin wie gewohnt.`, false),
    k_nachbetreuung: () => kunde('Läuft alles?', `die Übergabe ist nun ein paar Wochen her. Kommt die Miete pünktlich an und hat die Hausverwaltung alles, was sie braucht? Bei Fragen bin ich gern für Sie da.`),
    k_jahrestag: () => kunde('Ein Jahr später', `vor einem Jahr haben Sie ${w} gekauft. Sind Sie zufrieden, wie es läuft?`),
    m_nachfassen: () => kunde('Unsere Besichtigung', `vielen Dank, dass Sie sich ${w} angesehen haben. Kommt sie für Sie noch in Frage?`),
    m_selbstauskunft: () => kunde('Selbstauskunft', `für ${w} fehlt mir noch Ihre Selbstauskunft. Konnten Sie sie schon ausfüllen? Bei Fragen melden Sie sich gern.`),
    m_zusage: () => verk('Mieter für die Wohnung', `die Selbstauskunft von ${kn} für ${w} liegt vor. Möchten Sie zusagen?`),
    m_nachweise: () => kunde('Mietvertrag', `der Vermieter möchte Ihnen ${w} gern vermieten. Bitte zeigen Sie mir vor dem Vertrag noch einen aktuellen Einkommensnachweis. Angaben, die dafür nicht nötig sind, können Sie schwärzen.`),
    m_vertrag: () => kunde('Mietvertrag', `der Mietvertrag für ${w} ist so weit. Wann passt es Ihnen zum Unterschreiben? Bitte alle Erwachsenen, die einziehen, mitbringen.`, false),
    m_kaution: () => kunde('Kaution', `zum Mietbeginn${beginn(f) ? ' am ' + fmtDate(beginn(f)) : ''} ist die erste Rate der Kaution für ${w} fällig. Sie können die Kaution in drei gleichen Monatsraten zahlen.`),
    m_uebergabe: () => kunde('Übergabe', `nun steht die Übergabe für ${w} an. Wann würde es Ihnen passen?`, false),
    m_wohnungsgeber: () => { const ve = person(p?.eigentuemerId); return kunde('Wohnungsgeberbestätigung', `hier die Angaben für Ihre Anmeldung beim Einwohnermeldeamt. Bitte melden Sie sich innerhalb von zwei Wochen nach dem Einzug an.\n\nWohnungsgeberbestätigung nach § 19 BMG\nWohnung: ${p ? adresse(p) : ''}${p?.etage ? ', ' + p.etage : ''}\nEinzug am: ${fmtDate(v.E.m_uebergabe?.am || beginn(f)) || '__________'}\nEingezogen: ${kn}\nWohnungsgeber: ${ve ? [fullName(ve), adresse(ve)].filter(Boolean).join(', ') : '__________'}\n\nOrt, Datum, Unterschrift: ____________________`, false); },
    m_anmelden: () => E(person(p?.verwalterId), 'Hausverwaltung', 'verwalterId', 'Neuer Mieter', `in ${wd} ist ${kn} eingezogen${v.E.m_uebergabe?.am ? ' (Übergabe am ' + fmtDate(v.E.m_uebergabe.am) + ')' : ''}. Bitte passen Sie Klingel und Nebenkosten an.\n\nZählerstände:\n– Strom:\n– Wasser:\n– Heizung:`, false),
    n_vereinbarung: () => verk('Vertriebsvereinbarung', `damit ich mit ${w} starten kann, fehlt mir noch die unterschriebene Vereinbarung. Können Sie sie mir bitte zusenden?`),
    n_unterlagen: () => { const L = fehlendeUnterlagen(p); return verk('Unterlagen', `für ${w} fehlen mir noch folgende Unterlagen:\n\n${liste(L)}\n\nKönnen Sie mir diese bitte zusenden? Was für das ganze Haus gilt, brauche ich nur einmal.`); },
    n_energie: () => verk('Energieausweis', `für ${w} brauche ich noch den aktuellen Energieausweis. Wurde das Haus nach dem Ausstellen noch größer saniert?`),
    n_kalkulation: () => verk('Preis', `können Sie mir den Preis für ${w} bitte kurz schriftlich bestätigen? Dann stelle ich die Unterlagen für Interessenten fertig.`),
    n_expose: () => verk('Exposé', `das Exposé für ${w} ist fertig. Passen alle Angaben und geben Sie es frei? Eine kurze Antwort genügt.`),
  };
  return T[s.key]?.() || null;
}
/** Angaben für den Notar – nur was er braucht. Vergütung und interne Zahlen bleiben draußen. */
export function notarDaten(v) {
  const p = v.p, k = v.c, ve = person(p?.eigentuemerId), hv = person(p?.verwalterId), mi = person(p?.mieterId), an = person(p?.notarId), a = antworten(p), luecke = [], preis = Number(v.rec.wert) || Number(p?.preis) || 0;
  const z = (l, w, fehlt = l) => { if (!w) luecke.push(fehlt); return `${l}: ${w || '(folgt)'}`; }, wer = c => c && [[c.anrede && c.anrede !== 'Firma' ? c.anrede : '', fullName(c)].filter(Boolean).join(' '), c.firma && c.nachname ? c.firma : '', adresse(c), c.mobil || c.tel, c.email].filter(Boolean).join(', ');
  const text = [hallo(an), '', 'bitte bereiten Sie den Kaufvertrag für folgende Wohnung vor:', '', z('Wohnung', p && [adresse(p), p.einheit, p.etage].filter(Boolean).join(', ')), z('Kaufpreis', preis ? new Intl.NumberFormat('de-DE').format(preis) + ' €' : ''), '', z('Käufer', wer(k)), ...(k && !k.strasse ? (luecke.push('Anschrift des Käufers'), []) : []), z('Verkäufer', wer(ve)), z('Hausverwaltung', wer(hv)), '',
    mi ? `Vermietet an: ${fullName(mi)}${p.kalkMiete ? `, Kaltmiete ${new Intl.NumberFormat('de-DE').format(p.kalkMiete)} €` : ''}` : 'Vermietet: ', a.vorkauf ? `Nach Einzug des Mieters aufgeteilt: ${a.vorkauf}` : '', a.verwalter ? `Verwalterzustimmung laut Teilungserklärung: ${a.verwalter}` : '', a.saniert === 'nein' ? 'Die Sanierung ist noch nicht abgeschlossen.' : '', '',
    'Bitte senden Sie den Entwurf direkt an den Käufer und geben Sie mir kurz Bescheid, an welchem Tag er rausgegangen ist.'].filter((x, i, L) => x !== '' || L[i - 1] !== '').join('\n') + gruss();
  return { an, rolle: 'Notar', feld: 'notarId', betreff: 'Kaufvertrag vorbereiten: ' + (p?.strasse || p?.titel || ''), text, luecke };
}
