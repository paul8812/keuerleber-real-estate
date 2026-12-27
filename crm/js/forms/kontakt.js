import * as db from '../db.js';
import { html, inp, area, sel, chk, modal, toast, fullName } from '../util.js';
import { KONTAKT_ARTEN, QUELLEN, OBJEKT_ARTEN } from '../consts.js';
import { kontaktSchnell } from '../kontakte/schnell.js';
import { aendern } from '../kontakte/daten.js';
import { loeschenDialog } from '../kontakte/dialoge.js';
export { kontaktSchnell };

const STAT = ['Aktiv', 'Ruhend', 'Archiv'];
/** Alle Felder für Schnellanlage/Profil an einer Stelle (Auswahlwerte) */
export function contactForm(c = {}, done) {
  if (!c.id) return kontaktSchnell(c, done);
  const { el, close } = modal('Kontakt bearbeiten', html`
    ${sel('kategorie', 'Art', KONTAKT_ARTEN, c.kategorie || 'Interessent (Kauf)')}
    ${sel('anrede', 'Anrede', ['Frau', 'Herr', 'Divers', 'Firma'], c.anrede, { blank: 1 })}
    ${inp('vorname', 'Vorname', c.vorname)}${inp('nachname', 'Nachname', c.nachname)}
    ${inp('firma', 'Firma', c.firma)}${inp('email', 'E-Mail', c.email, { type: 'email' })}
    ${inp('mobil', 'Mobil', c.mobil, { type: 'tel' })}${inp('tel', 'Telefon', c.tel, { type: 'tel' })}
    ${area('_tel', 'Weitere Nummern (eine pro Zeile)', (c.telefone || []).join('\n'), { rows: 2, cls: 'kx-n' })}${area('_mail', 'Weitere E-Mails (eine pro Zeile)', (c.emails || []).join('\n'), { rows: 2, cls: 'kx-n' })}
    ${inp('strasse', 'Straße / Nr.', c.strasse)}${inp('plz', 'PLZ', c.plz)}${inp('ort', 'Ort', c.ort)}
    ${sel('quelle', 'Quelle', QUELLEN.includes(c.quelle) || !c.quelle ? QUELLEN : [c.quelle, ...QUELLEN], c.quelle, { blank: 1 })}${inp('tags', 'Tags (Komma)', c.tags)}
    ${sel('status', 'Status', STAT, c.status || 'Aktiv')}${inp('geburtstag', 'Geburtstag', c.geburtstag, { type: 'date' })}
    ${inp('followup', 'Wiedervorlage', c.followup, { type: 'date' })}${chk('dsgvo', 'Einwilligung zur Datenverarbeitung (DSGVO) liegt vor', c.dsgvo)}
    <h4 class="full">Suchprofil (für automatisches Objekt-Matching)</h4>
    ${chk('sp_aktiv', 'Suchprofil aktiv', c.sp_aktiv, { cls: 'full' })}
    ${sel('sp_vermarktung', 'Kauf / Miete', ['Kauf', 'Miete'], c.sp_vermarktung, { blank: 1 })}${sel('sp_art', 'Objektart', OBJEKT_ARTEN, c.sp_art, { blank: 1 })}
    ${inp('sp_budgetMax', 'Budget max. (€)', c.sp_budgetMax, { type: 'number' })}${inp('sp_flaecheMin', 'Wohnfläche min. (m²)', c.sp_flaecheMin, { type: 'number' })}
    ${inp('sp_zimmerMin', 'Zimmer min.', c.sp_zimmerMin, { type: 'number', step: '0.5' })}${inp('sp_orte', 'Orte / PLZ (Komma)', c.sp_orte)}
    ${area('notiz', 'Notizen', c.notiz)}
    <button type="button" class="btn ghost full kx-weg" data-kx-loesch>Archivieren oder löschen …</button>`,
    {
      wide: true,
      onSave: async v => {
        if (!v.vorname && !v.nachname && !v.firma) { toast('Bitte Namen oder Firma angeben', 'err'); return false; }
        const L = s => s.split(/[\n;,]+/).map(x => x.trim()).filter(Boolean), { _tel, _mail, ...rest } = v;
        if (_tel || c.telefone?.length) rest.telefone = L(_tel); if (_mail || c.emails?.length) rest.emails = L(_mail);
        // nur echte Änderungen schreiben – was der Mail-Abgleich inzwischen ergänzt hat, bleibt stehen
        const patch = Object.fromEntries(Object.entries(rest).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(c[k] ?? (typeof x === 'boolean' ? false : ''))));
        const r = await aendern(c.id, patch); toast('Kontakt gespeichert', '', r ? { label: 'Rückgängig', fn: r.zurueck } : null); done && done(db.get('contacts', c.id));
      },
    });
  el.querySelector('[data-kx-loesch]').onclick = () => { close(); loeschenDialog([c.id]); };
}
