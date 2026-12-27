// Titelbild am Objekt: Foto wählen, verkleinern, direkt am Datensatz speichern (p.bildIntern).
import * as db from '../db.js';
import { toast } from '../util.js';

export async function klein(file, max = 1100) {
  const url = URL.createObjectURL(file);
  try {
    const i = await new Promise((ok, nein) => { const x = new Image(); x.onload = () => ok(x); x.onerror = () => nein(new Error('Dieses Bild lässt sich nicht lesen')); x.src = url; });
    const s = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * s); c.height = Math.round(i.naturalHeight * s);
    c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
    const d = c.toDataURL('image/jpeg', 0.74); return d.length < 260000 ? d : c.toDataURL('image/jpeg', 0.55);
  } finally { URL.revokeObjectURL(url); }
}
/** Dateiauswahl öffnen und verkleinertes Bild liefern (muss direkt im Klick aufgerufen werden) */
export function waehle(fn) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*';
  i.onchange = async () => { if (!i.files[0]) return; try { await fn(await klein(i.files[0])); } catch (e) { toast(e.message, 'err'); } }; i.click();
}
export const titelbild = id => waehle(async d => { const alt = db.get('properties', id)?.bildIntern || ''; await db.save('properties', { ...db.get('properties', id), bildIntern: d }); toast('Titelbild gespeichert', '', { label: 'Rückgängig', fn: () => db.save('properties', { ...db.get('properties', id), bildIntern: alt }) }); });
