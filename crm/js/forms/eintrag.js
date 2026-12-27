import * as db from '../db.js';
import { html, raw, inp, area, sel, chk, modal, toast, today, uid, fullName } from '../util.js';
import { KONTAKT_ARTEN, QUELLEN, OBJEKT_ARTEN, OBJEKT_STATUS, ENERGIE_KLASSEN, HEIZUNG, PIPELINES, DEFAULT_PROB, TERMIN_ARTEN, PRIOS, WIEDERHOLUNG, AKTIVITAET_ARTEN, sl } from '../consts.js';
import { contactOpts, propOpts } from '../ui.js';
import { kontaktFeld, objektFeld } from '../auswahl.js';

export function activityForm(refs = {}, done) {
  modal('Eintrag hinzufügen', html`
    ${sel('art', 'Art', AKTIVITAET_ARTEN.filter(a => a[0] !== 'system').map(a => [a[0], a[2] + ' ' + a[1]]), refs.art || 'notiz')}
    ${kontaktFeld('contactId', 'Kontakt', refs.contactId)}${objektFeld('propertyId', 'Objekt', refs.propertyId)}
    ${area('text', 'Inhalt', '', { rows: 4, cls: 'full' })}
    ${inp('followup', 'Wiedervorlage setzen (optional)', '', { type: 'date' })}`,
    {
      onSave: async v => {
        if (!v.text) { toast('Bitte Text eingeben', 'err'); return false; }
        await db.log(v.art, v.text, { contactId: v.contactId, propertyId: v.propertyId });
        if (v.followup && v.contactId) { const c = db.get('contacts', v.contactId); if (c) await db.save('contacts', { ...c, followup: v.followup }); await db.save('tasks', { titel: 'Nachfassen: ' + fullName(c), faellig: v.followup, prio: 'normal', contactId: v.contactId, propertyId: v.propertyId, done: false }); }
        toast('Eintrag gespeichert'); done && done();
      },
    });
}
