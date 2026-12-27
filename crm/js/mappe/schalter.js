// Schalter für die Finanzierungsmappe des Kunden (Gehalt, Steuer, Upload). Standard: AUS.
// Hintergrund: Schon das Mitteilen der von der Bank benötigten Unterlagen oder Hilfe beim Zusammenstellen kann als
// Darlehensvermittlung nach § 34i GewO gelten. Die Objektmappe (Verkaufsunterlagen) ist davon nicht betroffen.
import * as db from '../db.js';
import { html, modal, toast, today, fmtDate, confirmDlg } from '../util.js';

export const an = () => db.settings().mappe34i === true;
export const alleMappen = () => (db.all('links') || []).filter(l => l.typ === 'finanzierung');
const SATZ = 'Nur einschalten, wenn du eine Erlaubnis nach § 34i GewO hast oder die IHK dir schriftlich bestätigt hat, dass es ohne geht.';

export function schalterHtml() {
  const S = db.settings(), n = alleMappen().length;
  return html`<section class="mp-34" id="mp-34"><div><h2>Unterlagen vom Käufer einsammeln</h2>
    ${an() ? html`<p>Eingeschaltet${S.mappe34iAm ? ' seit ' + fmtDate(S.mappe34iAm) : ''}. ${S.mappe34iGrund || ''}</p>` : html`<p>Ausgeschaltet. ${SATZ}</p>`}
    ${!an() && n ? html`<p>${n === 1 ? 'Es ist noch eine alte Mappe' : `Es sind noch ${n} alte Mappen`} mit Kundendaten gespeichert.</p>` : ''}</div>
    <div class="mp-kn">${!an() && n ? html`<button type="button" class="btn" data-mp-altweg>Kundendaten löschen</button>` : ''}<button type="button" class="btn" data-mp-schalter>${an() ? 'Ausschalten' : 'Einschalten …'}</button></div></section>`;
}
export function schalterBinden(el, loeschen) {
  el.querySelector('[data-mp-altweg]')?.addEventListener('click', async () => { if (!await confirmDlg('Alle eingesammelten Kundenangaben samt Dateien endgültig löschen?')) return; try { for (const l of [...alleMappen()]) await loeschen(l); toast('Kundendaten gelöscht'); } catch (e) { toast(e.message, 'err'); } });
  el.querySelector('[data-mp-schalter]')?.addEventListener('click', () => an() ? aus() : ein());
}
async function aus() {
  if (!await confirmDlg('Einsammeln ausschalten? Verschickte Links dafür funktionieren dann nicht mehr. Gespeicherte Angaben kannst du danach löschen.')) return;
  for (const l of alleMappen()) if (l.aktiv !== false) await db.save('links', { ...l, aktiv: false });
  await db.saveSettings({ ...db.settings(), mappe34i: false, mappe34iAus: today() }); toast('Ausgeschaltet');
}
function ein() {
  modal('Unterlagen vom Käufer einsammeln', html`<p class="full">${SATZ}</p>
    <label class="f full"><span>Worauf stützt du dich?</span><select name="grund"><option value="">Bitte wählen</option><option>Erlaubnis nach § 34i GewO liegt vor</option><option>Schriftliche Bestätigung der IHK liegt vor</option></select></label>
    <label class="f full"><span>Datum der Erlaubnis oder Bestätigung</span><input type="date" name="am" max="${today()}"></label>
    <label class="f full chk"><input type="checkbox" name="ja"><span>Das trifft zu, das Schriftstück liegt mir vor.</span></label>`, {
    saveLabel: 'Einschalten',
    onSave: async v => {
      if (!v.grund || !v.am || v.am > today() || !v.ja) { toast('Bitte Grund, Datum und Haken setzen', 'err'); return false; }
      await db.saveSettings({ ...db.settings(), mappe34i: true, mappe34iAm: today(), mappe34iGrund: `${v.grund} (${fmtDate(v.am)}).`, mappe34iNachweisVom: v.am }); toast('Eingeschaltet');
    },
  });
}
