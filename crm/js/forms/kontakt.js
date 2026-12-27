import * as db from '../db.js';
import { html, raw, inp, area, sel, chk, modal, toast, today, uid, fullName } from '../util.js';
import { KONTAKT_ARTEN, QUELLEN, OBJEKT_ARTEN, OBJEKT_STATUS, ENERGIE_KLASSEN, HEIZUNG, PIPELINES, DEFAULT_PROB, TERMIN_ARTEN, PRIOS, WIEDERHOLUNG, AKTIVITAET_ARTEN, sl } from '../consts.js';
import { contactOpts, propOpts } from '../ui.js';
import { kontaktFeld, objektFeld } from '../auswahl.js';

const STAT = ['Aktiv', 'Ruhend', 'Archiv'];

export function contactForm(c = {}, done) {
  const isNew = !c.id;
  modal(isNew ? 'Neuer Kontakt' : 'Kontakt bearbeiten', html`
    ${sel('kategorie', 'Art', KONTAKT_ARTEN, c.kategorie || 'Interessent (Kauf)')}
    ${sel('anrede', 'Anrede', ['Frau', 'Herr', 'Divers', 'Firma'], c.anrede || 'Frau')}
    ${inp('vorname', 'Vorname', c.vorname)}${inp('nachname', 'Nachname', c.nachname)}
    ${inp('firma', 'Firma', c.firma)}${inp('email', 'E-Mail', c.email, { type: 'email' })}
    ${inp('tel', 'Telefon', c.tel, { type: 'tel' })}${inp('mobil', 'Mobil', c.mobil, { type: 'tel' })}
    ${inp('strasse', 'Straße', c.strasse)}${inp('plz', 'PLZ', c.plz)}${inp('ort', 'Ort', c.ort)}
    ${sel('quelle', 'Quelle', QUELLEN, c.quelle, { blank: 1 })}${inp('tags', 'Tags (Komma)', c.tags)}
    ${sel('status', 'Status', STAT, c.status || 'Aktiv')}${inp('geburtstag', 'Geburtstag', c.geburtstag, { type: 'date' })}
    ${inp('followup', 'Wiedervorlage', c.followup, { type: 'date' })}${chk('dsgvo', 'Einwilligung zur Datenverarbeitung (DSGVO) liegt vor', c.dsgvo)}
    <h4 class="full">Suchprofil (für automatisches Objekt-Matching)</h4>
    ${chk('sp_aktiv', 'Suchprofil aktiv', c.sp_aktiv, { cls: 'full' })}
    ${sel('sp_vermarktung', 'Kauf / Miete', ['Kauf', 'Miete'], c.sp_vermarktung, { blank: 1 })}${sel('sp_art', 'Objektart', OBJEKT_ARTEN, c.sp_art, { blank: 1 })}
    ${inp('sp_budgetMax', 'Budget max. (€)', c.sp_budgetMax, { type: 'number' })}${inp('sp_flaecheMin', 'Wohnfläche min. (m²)', c.sp_flaecheMin, { type: 'number' })}
    ${inp('sp_zimmerMin', 'Zimmer min.', c.sp_zimmerMin, { type: 'number', step: '0.5' })}${inp('sp_orte', 'Orte / PLZ (Komma)', c.sp_orte)}
    ${area('notiz', 'Notizen', c.notiz)}`,
    {
      wide: true,
      onSave: async v => {
        if (!v.vorname && !v.nachname && !v.firma) { toast('Bitte Namen oder Firma angeben', 'err'); return false; }
        const rec = await db.save('contacts', { ...c, ...v });
        if (isNew) await db.log('system', 'Kontakt angelegt', { contactId: rec.id });
        toast('Kontakt gespeichert'); done && done(rec);
      },
      danger: isNew ? null : { label: 'Löschen', confirm: 'Kontakt wirklich löschen? Verknüpfte Aufgaben/Einträge bleiben ohne Zuordnung bestehen.', fn: async () => { await db.del('contacts', c.id); location.hash = '#/kontakte'; } },
    });
}

