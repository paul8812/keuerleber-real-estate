// Vorgang = Karte am Board. Mit id öffnet sich das Karten-Detail, ohne id die kurze Neuanlage (siehe board/karte.js).
import { karteOeffnen, neueKarte } from '../board/karte.js';

export function dealForm(d = {}, done) { return d.id ? karteOeffnen(d, done) : neueKarte(d, done); }
