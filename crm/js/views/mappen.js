// #/mappen · #/mappen/<Objekt> (Objektmappe) · #/mappen/<linkId> (Kundenmappe, nur mit Schalter)
import * as db from '../db.js';
import { html } from '../util.js';
import { empty } from '../ui.js';
import * as O from '../mappe/objekt.js';
import * as K from '../mappe/kunde.js';
import { an, schalterHtml, schalterBinden } from '../mappe/schalter.js';

export function render(el, id) {
  if (id) {
    const p = db.get('properties', id); if (p) return O.seite(el, p);
    const l = an() && db.get('links', id); if (l?.typ === 'finanzierung') return K.seite(el, l);
    el.innerHTML = html`<a href="#/mappen" class="back">← Mappen</a>${empty('Diese Mappe gibt es nicht mehr')}`.s; return;
  }
  el.innerHTML = html`<div class="mp"><header class="mp-kopf"><div><h1>Objektmappen</h1><p class="muted">Alle Verkaufsunterlagen je Wohnung. Was fehlt, siehst du sofort.</p></div></header>${O.listeHtml()}${K.listeHtml()}${schalterHtml()}</div>`.s;
  K.binden(el); schalterBinden(el, K.loeschen);
}
