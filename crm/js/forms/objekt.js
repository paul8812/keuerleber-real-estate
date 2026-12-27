import * as db from '../db.js';
import { html, raw, inp, area, sel, chk, modal, toast, today, uid, fullName } from '../util.js';
import { KONTAKT_ARTEN, QUELLEN, OBJEKT_ARTEN, OBJEKT_STATUS, ENERGIE_KLASSEN, HEIZUNG, PIPELINES, DEFAULT_PROB, TERMIN_ARTEN, PRIOS, WIEDERHOLUNG, AKTIVITAET_ARTEN, sl } from '../consts.js';
import { contactOpts, propOpts } from '../ui.js';
import { kontaktFeld, objektFeld } from '../auswahl.js';

export function propertyForm(p = {}, done) {
  const isNew = !p.id;
  modal(isNew ? 'Neues Objekt' : 'Objekt bearbeiten', html`
    ${inp('titel', 'Titel / Bezeichnung', p.titel, { req: 1, cls: 'full' })}
    ${sel('vermarktung', 'Vermarktung', ['Kauf', 'Miete'], p.vermarktung || 'Kauf')}${sel('art', 'Objektart', OBJEKT_ARTEN, p.art || 'Eigentumswohnung')}
    ${sel('status', 'Status', OBJEKT_STATUS, p.status || 'Akquise')}${kontaktFeld('eigentuemerId', 'Verkäufer / Bauträger', p.eigentuemerId, { kategorie: 'Bauträger / Verkäufer' })}
    ${inp('strasse', 'Straße / Nr.', p.strasse)}${inp('plz', 'PLZ', p.plz)}${inp('ort', 'Ort', p.ort)}
    ${inp('preis', 'Preis / Kaltmiete (€)', p.preis, { type: 'number' })}${inp('flaeche', 'Wohnfläche (m²)', p.flaeche, { type: 'number', step: '0.1' })}
    ${inp('grundstueck', 'Grundstück (m²)', p.grundstueck, { type: 'number' })}${inp('zimmer', 'Zimmer', p.zimmer, { type: 'number', step: '0.5' })}
    ${inp('baujahr', 'Baujahr', p.baujahr, { type: 'number' })}${inp('etage', 'Etage', p.etage)}
    ${inp('bad', 'Bäder', p.bad, { type: 'number' })}${inp('stellplaetze', 'Stellplätze', p.stellplaetze, { type: 'number' })}
    ${sel('heizung', 'Heizung', HEIZUNG, p.heizung, { blank: 1 })}${inp('hausgeld', 'Hausgeld mtl. (€)', p.hausgeld, { type: 'number' })}
    <h4 class="full">Energieausweis</h4>
    ${sel('eKlasse', 'Energieklasse', ENERGIE_KLASSEN, p.eKlasse, { blank: 1 })}${inp('eWert', 'Verbrauch (kWh/m²a)', p.eWert, { type: 'number' })}
    ${inp('eGueltig', 'Gültig bis', p.eGueltig, { type: 'date' })}${sel('eArt', 'Art des Ausweises', ['Energiebedarfsausweis', 'Energieverbrauchsausweis'], p.eArt, { blank: 1 })}
    ${inp('eTraeger', 'Wesentlicher Energieträger', p.eTraeger, { ph: 'z. B. Heizöl EL, Erdgas' })}${inp('eBaujahr', 'Baujahr laut Ausweis', p.eBaujahr)}
    <h4 class="full">Vertrieb & Vergütung</h4>
    ${inp('verguetung', 'Deine Vergütung je Einheit (€ netto, vom Verkäufer) – leer = Standard', p.verguetung, { type: 'number', step: '100', ph: String(db.settings().verguetung || 8000) })}${chk('alleinauftrag', 'Exklusiver Vertrieb', p.alleinauftrag)}
    ${inp('auftragVon', 'Vertriebsvereinbarung ab', p.auftragVon, { type: 'date' })}${inp('auftragBis', 'Vertriebsvereinbarung bis', p.auftragBis, { type: 'date' })}
    ${inp('mieteJahr', 'Ist-Jahresmiete (€, für Rendite)', p.mieteJahr, { type: 'number' })}${inp('eingestelltAm', 'Online seit', p.eingestelltAm, { type: 'date' })}
    ${area('beschreibung', 'Objektbeschreibung (Exposé & Website)', p.beschreibung, { rows: 4 })}
    ${area('lage', 'Lage', p.lage, { rows: 2 })}
    ${area('ausstattung', 'Ausstattung (ein Punkt pro Zeile oder mit ; getrennt)', p.ausstattung)}
    ${area('bilder', 'Fotos (eine Adresse pro Zeile, erstes = Titelbild) – neue Fotos lädst du in der Objektansicht hoch', p.bilder, { rows: 3 })}
    <h4 class="full">Website</h4>
    ${chk('webOnline', 'Auf der Website zeigen', p.webOnline)}${chk('webTeaser', 'Teaser: Preis, Adresse & Zahlen nur auf Anfrage', p.webTeaser ?? true)}
    ${sel('webBadge', 'Hinweis auf der Karte', [['', 'automatisch (Neu / Reserviert)'], ['badge_neu', 'Neu'], ['badge_exklusiv', 'Exklusiv'], ['badge_reduziert', 'Reserviert']], p.webBadge)}${inp('webTeaserBilder', 'Öffentliche Fotos im Teaser', p.webTeaserBilder ?? 4, { type: 'number' })}${inp('webFotosMehr', 'Weitere Fotos auf Anfrage (Anzahl, nicht hochgeladen)', p.webFotosMehr, { type: 'number' })}
    ${inp('webPos', 'Reihenfolge auf der Website', p.webPos, { type: 'number' })}${inp('mailId', 'Kennung für Info-Mail (optional)', p.mailId)}
    ${area('webBeschreibungTeaser', 'Teaser-Beschreibung (ohne Preis/Adresse) – leer = Objektbeschreibung', p.webBeschreibungTeaser, { rows: 3 })}
    ${area('webLageTeaser', 'Teaser-Lage (ohne genaue Adresse)', p.webLageTeaser, { rows: 2 })}
    <h4 class="full">Kurzkalkulation für die Website (20 % EK, 3,6 % Zins, 2 % Tilgung, 42 % Steuersatz)</h4>
    ${inp('kalkMiete', 'Kaltmiete mtl. (€)', p.kalkMiete, { type: 'number', step: '0.01' })}${inp('kalkHg', 'Hausgeld nicht umlagefähig mtl. (€)', p.kalkHg, { type: 'number', step: '0.01' })}
    ${inp('kalkAfa', 'AfA-Satz (%)', p.kalkAfa, { type: 'number', step: '0.01' })}${inp('kalkGeb', 'Gebäudeanteil (%)', p.kalkGeb, { type: 'number', step: '0.1' })}
    ${chk('kalkGutachten', 'Restnutzungsdauer-Gutachten liegt vor', p.kalkGutachten, { cls: 'full' })}
    ${area('notiz', 'Interne Notizen', p.notiz)}`,
    {
      wide: true,
      onSave: async v => {
        const rec = await db.save('properties', { ...p, ...v, nr: p.nr || db.nextNr('OBJ-', 'properties') });
        if (isNew) await db.log('system', 'Objekt angelegt', { propertyId: rec.id });
        else if (p.status !== v.status) await db.log('system', `Status: ${p.status} → ${v.status}`, { propertyId: rec.id });
        toast('Objekt gespeichert'); done && done(rec);
      },
      danger: isNew ? null : { label: 'Löschen', confirm: 'Objekt wirklich löschen?', fn: async () => { await db.del('properties', p.id); location.hash = '#/objekte'; } },
    });
}

