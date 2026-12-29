// Keuerleber CRM – Kundenseite (Supabase Edge Function „kunde“).
//
// Öffentliche Gegenstelle für Links, die aus dem CRM verschickt werden (keuerleber-immobilien.de/k/#<Link>).
// Der Link selbst ist der Schlüssel: ein langer Zufallswert, der im CRM als Datensatz der Sammlung „links“ liegt.
//   POST { t, a: "hole", g?, v? }                        → Inhalt der Seite (Objekt + Unterlagen | freie Termine | Selbstauskunft)
//   POST { t, a: "datei", id }                           → { ok, url }   kurzlebige Download-Adresse einer freigegebenen Unterlage
//   POST { t, a: "buche", g?, slot, name, tel, email, nachricht } → { ok, termin }   Besichtigungstermin buchen (legt den Termin im Kalender an)
//   POST { t, a: "storno", g }                           → { ok }        eigenen Termin absagen
//   POST { t, a: "auskunft", daten }                     → { ok }        ausgefüllte Selbstauskunft speichern
//   POST { t, a: "wunsch", art, p?, text?, tel?, email?, weg? } → { ok }  Reservierungsanfrage, Merken oder Frage (unverbindlich; landet in „wuensche“)
//   POST { t, a: "hochladen", key, name, typ, groesse }  → { ok, id, url } Finanzierungsmappe: einmalige Adresse zum Hochladen (PUT)
//   POST { t, a: "hochgeladen", id } · { a: "dateiweg", id } → { ok, dateien }  Datei bestätigen / wieder entfernen
//   POST { t, a: "mappe", daten, fertig? }               → { ok }        Angaben der Finanzierungsmappe speichern
//   POST { t, a: "terminantwort", ja, text?, gilt }      → { ok, antwort } Termin bestätigen oder absagen (gilt = Stand, den der Kunde gesehen hat)
// Geschrieben wird nur in „linkstatus“ (Aufrufe, Antworten), „wuensche“ (Anfragen des Kunden) und „events“ (gebuchte Termine) – nie in den Link selbst.
// Keine Inhalte in Logs.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (() => {
  try { return Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>)[0] ?? ""; } catch { return ""; }
})();
const BUCKET = "unterlagen";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization, apikey, x-client-info", "access-control-allow-methods": "POST, OPTIONS" };
const H = { apikey: SB_KEY, authorization: `Bearer ${SB_KEY}`, "content-type": "application/json" };
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

const antwort = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
async function rest(method: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
  const r = await fetch(SB_URL + pfad, { method, headers: { ...H, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) { let m = t; try { const j = JSON.parse(t); m = j.message || j.error || t; } catch { /* Text */ } const e = new Error(m) as Error & { status?: number }; e.status = r.status; throw e; }
  return t ? JSON.parse(t) : null;
}
const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const heute = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
const jetztUhr = () => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

async function status(token: string, uid: string): Promise<J> {
  const r = await rest("GET", `/rest/v1/records?select=data&id=eq.${token}:s&collection=eq.linkstatus&user_id=eq.${uid}&limit=1`) ?? [];
  return r[0]?.data ?? { id: `${token}:s`, linkId: token };
}
/** Status ändern, ohne gleichzeitige Änderungen zu überschreiben: nur speichern, wenn sich seit dem Lesen nichts getan hat, sonst neu lesen */
async function statusAendern(token: string, uid: string, fn: (s: J) => void): Promise<J> {
  const id = `${token}:s`, q = `/rest/v1/records?id=eq.${id}&collection=eq.linkstatus&user_id=eq.${uid}`;
  for (let i = 0; i < 12; i++) {
    const alt = (await rest("GET", `${q}&select=data,updated_at&limit=1`) ?? [])[0], s: J = alt?.data ?? {}, jetzt = new Date().toISOString();
    fn(s); s.id = id; s.linkId = token; s.updated = jetzt;
    if (alt) {
      const r = await rest("PATCH", `${q}&updated_at=eq.${encodeURIComponent(alt.updated_at)}`, { data: s, updated_at: jetzt }, { Prefer: "return=representation" });
      if (r?.length) return s;
    } else {
      try { await rest("POST", "/rest/v1/records", [{ id, collection: "linkstatus", data: s, user_id: uid, updated_at: jetzt }], { Prefer: "return=minimal" }); return s; }
      catch (e) { if ((e as { status?: number }).status !== 409) throw e; }
    }
    await new Promise((ok) => setTimeout(ok, 15 + Math.random() * 60 * (i + 1)));
  }
  throw new Error("Konflikt");
}
/** gebuchte Termine dieses Links */
async function termine(token: string, uid: string): Promise<J[]> {
  const r = await rest("GET", `/rest/v1/records?select=id,data&collection=eq.events&user_id=eq.${uid}&data->>linkId=eq.${token}&limit=500`) ?? [];
  // deno-lint-ignore no-explicit-any
  return r.map((x: any) => x.data);
}
const frei = (L: J, gebucht: J[]) => {
  const t = heute(), u = jetztUhr(), belegt = new Set(gebucht.map(e => e.slot));
  return (Array.isArray(L.slots) ? L.slots : []).filter((s: J) => s && s.id && s.datum && s.start && !belegt.has(s.id) && (s.datum > t || (s.datum === t && s.start > u)))
    .sort((a: J, b: J) => (a.datum + a.start).localeCompare(b.datum + b.start)).map((s: J) => ({ id: s.id, datum: s.datum, start: s.start, ende: s.ende || "" }));
};

// ---------- Wünsche des Kunden (Reservierung anfragen, merken, Frage) ----------
/** Objekte, zu denen dieser Link gehört */
const objekteVon = (L: J): string[] => [...new Set([L.propertyId, ...(Array.isArray(L.objekte) ? L.objekte.map((o: J) => o?.propertyId) : [])].filter((x) => typeof x === "string" && /^[\w.:-]{1,80}$/.test(x)))] as string[];
/** Verfügbarkeit heute: frei | reserviert | vergeben, für den Käufer selbst mein | gekauft (mehr erfährt der Kunde nicht) */
async function verfuegbar(ids: string[], uid: string, wer: string[] = []): Promise<J> {
  if (!ids.length) return {};
  const r = await rest("GET", `/rest/v1/records?select=id,status:data->>status,fuer:data->>reserviertFuer&user_id=eq.${uid}&collection=eq.properties&id=in.(${ids.map((x) => `"${x}"`).join(",")})`) ?? [];
  const o: J = {}; for (const id of ids) { const x = r.find((y: J) => y.id === id); const ich = !!x?.fuer && wer.includes(x.fuer); o[id] = ich && x.status === "Verkauft / Vermietet" ? "gekauft" : ich && ["Reserviert", "Notartermin"].includes(x.status) ? "mein" : !x || ["Verkauft / Vermietet", "Archiv"].includes(x.status) ? "vergeben" : ["Reserviert", "Notartermin"].includes(x.status) ? "reserviert" : "frei"; }
  return o;
}
async function wuensche(token: string, uid: string): Promise<J[]> {
  const r = await rest("GET", `/rest/v1/records?select=data&user_id=eq.${uid}&collection=eq.wuensche&data->>linkId=eq.${token}&limit=200`) ?? [];
  return r.map((x: J) => x.data);
}
const werAlles = (L: J, W: J[]) => [L.contactId, ...W.map((w) => w.contactId)].filter(Boolean) as string[];
/** Bekannte Kontaktdaten nur angedeutet: Der Link kann weitergeleitet werden */
const bekannt = (L: J) => ({ tel: L.tel ? "•••• " + String(L.tel).replace(/\D/g, "").slice(-3) : "", email: /@/.test(L.email ?? "") ? String(L.email).slice(0, 1) + "•••@" + String(L.email).split("@")[1] : "" });
const meine = (W: J[]) => W.filter((w) => w.status !== "zurueck").map((w) => ({ art: w.art, p: w.propertyId, zeit: w.created, status: w.art === "reservierung" ? (w.status === "bestaetigt" || w.status === "abgelehnt" ? w.status : "neu") : undefined, warteliste: w.art === "reservierung" ? !!w.warteliste : undefined }));
async function wunschAnlegen(L: J, token: string, uid: string, w: J) {
  const jetzt = new Date().toISOString(), id = `w-${token.slice(0, 14)}-${w.art}-${w.art === "frage" ? jetzt.replace(/\D/g, "").slice(0, 14) + "-" + crypto.randomUUID().slice(0, 6) : String(w.propertyId || "").replace(/[^\w]/g, "").slice(0, 24)}`;
  const data = { id, linkId: token, contactId: L.contactId ?? "", name: L.name ?? "", tel: L.tel ?? "", email: L.email ?? "", titel: L.titel ?? "", status: "neu", ...w, created: jetzt, updated: jetzt };
  await rest("POST", "/rest/v1/records?on_conflict=id", [{ id, collection: "wuensche", data, user_id: uid, updated_at: jetzt }], { Prefer: "resolution=merge-duplicates,return=minimal" });
}
// ---------- Finanzierungsmappe: Dateien ----------
const TYPEN: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heic", "image/webp": "webp" };
const MAX_DATEI = 20 * 1024 * 1024, MAX_ANZAHL = 40;
const dateiListe = (S: J) => (Array.isArray(S.dateien) ? S.dateien : []).filter((d: J) => d.da).map((d: J) => ({ id: d.id, key: d.key, name: d.name, groesse: d.groesse, zeit: d.zeit }));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return antwort({ ok: false, fehler: "nur POST" }, 405);
  let b: J;
  try { const roh = await req.text(); if (roh.length > 60000) return antwort({ ok: false, fehler: "zu groß" }, 413); b = JSON.parse(roh); } catch { return antwort({ ok: false, fehler: "kein JSON" }, 400); }
  try {
    const token = String(b.t ?? "");
    if (!/^[a-z0-9]{20,48}$/.test(token)) return antwort({ ok: false, fehler: "unbekannt" }, 404);
    const rows = await rest("GET", `/rest/v1/records?select=data,user_id&id=eq.${token}&collection=eq.links&limit=1`) ?? [];
    if (!rows.length) return antwort({ ok: false, fehler: "unbekannt" }, 404);
    const L: J = rows[0].data ?? {}, uid: string = rows[0].user_id;
    if (L.aktiv === false || (L.gueltigBis && String(L.gueltigBis) < heute())) return antwort({ ok: false, fehler: "abgelaufen", absender: L.absender ?? null }, 410);
    if (L.typ === "finanzierung") {   // nur mit Freigabe im CRM (§ 34i GewO)
      const s = await rest("GET", `/rest/v1/records?select=an:data->>mappe34i&id=eq.main&collection=eq.settings&user_id=eq.${uid}&limit=1`) ?? [];
      if (s[0]?.an !== "true") return antwort({ ok: false, fehler: "abgelaufen", absender: L.absender ?? null }, 410);
    }
    const a = String(b.a ?? "hole"), g = /^[a-z0-9]{4,16}$/.test(String(b.g ?? "")) ? String(b.g) : "";
    const gast: J | null = g && L.gaeste && typeof L.gaeste === "object" ? L.gaeste[g] ?? null : null;
    // Terminbestätigung: es gilt immer der heutige Stand des Termins im Kalender
    let T: J | null = null, gilt = "";
    if (L.typ === "bestaetigung") {
      T = (await rest("GET", `/rest/v1/records?select=data&id=eq.${encodeURIComponent(String(L.eventId ?? ""))}&collection=eq.events&user_id=eq.${uid}&limit=1`) ?? [])[0]?.data ?? null;
      if (T && String(T.datum ?? "") < heute()) return antwort({ ok: false, fehler: "abgelaufen", absender: L.absender ?? null }, 410);
      gilt = T ? [T.datum ?? "", T.start ?? "", T.ort ?? ""].join("|") : "";
    }
    const kopf = { typ: L.typ, titel: L.titel ?? "", adresse: L.adresse ?? "", bild: L.bild ?? "", absender: L.absender ?? {}, name: gast?.name ?? L.name ?? "", text: L.text ?? "" };

    if (a === "hole") {
      let S = await status(token, uid);
      if (!b.v) {   // Aufruf zählen (nicht bei der Vorschau aus dem CRM)
        const jetzt = new Date().toISOString();
        S = await statusAendern(token, uid, (s) => {
          s.aufrufe = (Number(s.aufrufe) || 0) + 1; s.erster ||= jetzt; s.letzter = jetzt;
          if (g && (gast || Object.keys(s.gaeste ?? {}).length < 100)) { s.gaeste ||= {}; const x = s.gaeste[g] ?? {}; s.gaeste[g] = { ...x, n: (Number(x.n) || 0) + 1, erster: x.erster || jetzt, letzter: jetzt }; }
        }).catch(() => S);
      }
      const W = L.typ === "objekt" || L.typ === "vergleich" ? await wuensche(token, uid) : [];
      if (L.typ === "objekt") {
        // deno-lint-ignore no-explicit-any
        return antwort({ ok: true, ...kopf, unterlagen: (Array.isArray(L.unterlagen) ? L.unterlagen : []).map((u: any) => ({ id: u.id, name: u.name, kategorie: u.kategorie ?? "", groesse: u.groesse ?? 0 })),
          p: L.propertyId ?? "", rechnung: L.rechnung ?? null, anfragbar: L.anfragbar === true, bekannt: bekannt(L), stand: (await verfuegbar(objekteVon(L), uid, werAlles(L, W)))[L.propertyId] ?? "", wuensche: meine(W) });
      }
      if (L.typ === "vergleich") {
        const ids = objekteVon(L);
        return antwort({ ok: true, ...kopf, objekte: Array.isArray(L.objekte) ? L.objekte : [], annahmen: L.annahmen ?? {}, anfragbar: L.anfragbar === true, bekannt: bekannt(L), stand: await verfuegbar(ids, uid, werAlles(L, W)), wuensche: meine(W) });
      }
      if (L.typ === "finanzierung") return antwort({ ok: true, ...kopf, objekt: L.objekt ?? null, vorgabe: { name: L.name ?? "", email: L.email ?? "", tel: L.tel ?? "" }, liste: Array.isArray(L.liste) ? L.liste : [], eingereicht: S.eingereicht ?? "", antwort: S.antwort ?? null, dateien: dateiListe(S) });
      if (L.typ === "termin") {
        const E = await termine(token, uid), mein = g ? E.find(e => e.gast === g) : null;
        return antwort({ ok: true, ...kopf, ort: L.ort ?? "", hinweis: L.hinweis ?? "", slots: frei(L, E), gast: gast ? { name: gast.name ?? "", email: gast.email ?? "", tel: gast.tel ?? "" } : null,
          mein: mein ? { datum: mein.datum, start: mein.start, ende: mein.ende ?? "" } : null });
      }
      if (L.typ === "bestaetigung") return antwort({ ok: true, ...kopf, weg: !T, art: T?.art ?? "", termin: T ? { datum: T.datum, start: T.start ?? "", ende: T.ende ?? "", ort: T.ort ?? "" } : null, gilt,
        antwort: T && S.termin?.fuer === gilt ? { ja: !!S.termin.ja, text: S.termin.text ?? "" } : null });
      if (L.typ === "auskunft") return antwort({ ok: true, ...kopf, vorgabe: { name: L.name ?? "", email: L.email ?? "", tel: L.tel ?? "" }, eingereicht: S.eingereicht ?? "", antwort: S.antwort ?? null });
      return antwort({ ok: false, fehler: "unbekannt" }, 404);
    }

    if (a === "datei" && L.typ === "objekt") {
      // deno-lint-ignore no-explicit-any
      const u = (Array.isArray(L.unterlagen) ? L.unterlagen : []).find((x: any) => x.id === b.id);
      if (!u || !u.pfad || !String(u.pfad).startsWith(uid + "/")) return antwort({ ok: false, fehler: "Datei nicht freigegeben" }, 404);
      const akt = (await rest("GET", `/rest/v1/records?select=data&collection=eq.unterlagen&user_id=eq.${uid}&id=eq.${encodeURIComponent(String(u.id))}&limit=1`) ?? [])[0];
      if (!akt || akt.data?.intern) return antwort({ ok: false, fehler: "Diese Datei ist nicht mehr freigegeben." }, 404);   // inzwischen gelöscht oder „nur intern“
      const j = await rest("POST", `/storage/v1/object/sign/${BUCKET}/${String(u.pfad).split("/").map(encodeURIComponent).join("/")}`, { expiresIn: 900 });
      const url = `${SB_URL}/storage/v1${j.signedURL}${b.laden ? `&download=${encodeURIComponent(u.name || "Unterlage")}` : ""}`;
      if (!b.v) {
        const jetzt = new Date().toISOString();
        await statusAendern(token, uid, (s) => { s.downloads = [...(Array.isArray(s.downloads) ? s.downloads : []), { id: u.id, name: u.name, zeit: jetzt }].slice(-200); s.letzter = jetzt; }).catch(() => {});
      }
      return antwort({ ok: true, url });
    }

    if (a === "buche" && L.typ === "termin") {
      const name = text(b.name ?? gast?.name, 120), tel = text(b.tel ?? gast?.tel, 60), email = text(b.email ?? gast?.email, 160), nachricht = text(b.nachricht, 800);
      if (name.length < 2) return antwort({ ok: false, fehler: "Bitte Ihren Namen angeben." }, 400);
      if (!tel && !email) return antwort({ ok: false, fehler: "Bitte Telefon oder E-Mail angeben." }, 400);
      const E = await termine(token, uid), slot = frei(L, E).find((s: J) => s.id === b.slot);
      const ziffern = (x: unknown) => String(x ?? "").replace(/\D/g, "").slice(-9);
      if (!gast && E.filter((e) => (email && String(e.gastEmail ?? "").toLowerCase() === email.toLowerCase()) || (tel && ziffern(e.gastTel) === ziffern(tel))).length >= 2) return antwort({ ok: false, fehler: "Sie haben schon Termine gebucht. Bitte melden Sie sich direkt bei uns." }, 429);
      if (!slot) return antwort({ ok: false, fehler: "Dieser Termin ist leider nicht mehr frei.", slots: frei(L, E) }, 409);
      const jetzt = new Date().toISOString(), id = `ev-${token.slice(0, 12)}-${String(slot.id).replace(/[^\w-]/g, "")}`;
      const ev = { id, titel: `Besichtigung: ${name}`, art: "Besichtigung", datum: slot.datum, start: slot.start, ende: slot.ende, ort: L.ort ?? L.adresse ?? "",
        contactId: gast?.contactId ?? "", propertyId: L.propertyId ?? "", anfrageId: gast?.anfrageId ?? "", notiz: [tel, email, nachricht].filter(Boolean).join(" · "),
        quelle: "online", linkId: token, slot: slot.id, gast: g, gastName: name, gastTel: tel, gastEmail: email, created: jetzt, updated: jetzt };
      try { await rest("POST", "/rest/v1/records", [{ id, collection: "events", data: ev, user_id: uid, updated_at: jetzt }], { Prefer: "return=minimal" }); }
      catch (e) { if ((e as { status?: number }).status === 409) return antwort({ ok: false, fehler: "Dieser Termin wurde gerade vergeben.", slots: frei(L, await termine(token, uid)) }, 409); throw e; }
      // Umbuchung: früheren Termin desselben Gasts freigeben
      const alt = g ? E.filter(e => e.gast === g && e.id !== id).map(e => e.id) : [];
      if (alt.length) await rest("DELETE", `/rest/v1/records?user_id=eq.${uid}&collection=eq.events&id=in.(${alt.map(x => `"${x}"`).join(",")})`, undefined, { Prefer: "return=minimal" }).catch(() => {});
      return antwort({ ok: true, termin: { datum: slot.datum, start: slot.start, ende: slot.ende }, ort: L.ort ?? "" });
    }

    if (a === "storno" && L.typ === "termin" && g) {
      const E = (await termine(token, uid)).filter(e => e.gast === g);
      if (E.length) await rest("DELETE", `/rest/v1/records?user_id=eq.${uid}&collection=eq.events&id=in.(${E.map(e => `"${e.id}"`).join(",")})`, undefined, { Prefer: "return=minimal" });
      await statusAendern(token, uid, (s) => { s.storno = [...(Array.isArray(s.storno) ? s.storno : []), { gast: g, name: gast?.name ?? "", zeit: new Date().toISOString(), termin: E[0] ? `${E[0].datum} ${E[0].start}` : "" }].slice(-50); }).catch(() => {});
      return antwort({ ok: true, n: E.length });
    }

    if (a === "terminantwort" && L.typ === "bestaetigung") {
      if (!T) return antwort({ ok: false, fehler: "Dieser Termin findet nicht mehr statt. Bitte melden Sie sich bei uns.", neu: true }, 409);
      if (String(b.gilt ?? "") !== gilt) return antwort({ ok: false, fehler: "Der Termin wurde inzwischen geändert.", neu: true }, 409);   // nie etwas bestätigen, das der Kunde so nicht gesehen hat
      if (b.v) return antwort({ ok: true, antwort: { ja: b.ja === true, text: text(b.text, 500) }, vorschau: true });
      const t: J = { ja: b.ja === true, text: b.ja === true ? "" : text(b.text, 500), zeit: new Date().toISOString(), fuer: gilt, datum: T.datum, start: T.start ?? "", eventId: L.eventId, name: text(L.name, 120) };
      let zuviel = false;
      await statusAendern(token, uid, (s) => {
        zuviel = false;
        if (s.termin?.fuer === gilt && !!s.termin.ja === t.ja && (s.termin.text ?? "") === t.text) return;   // doppelt getippt
        if ((Number(s.terminRunden) || 0) >= 12) { zuviel = true; return; }
        s.terminRunden = (Number(s.terminRunden) || 0) + 1; s.termin = t; s.letzter = t.zeit;
      });
      if (zuviel) return antwort({ ok: false, fehler: "Bitte melden Sie sich direkt bei uns." }, 429);
      return antwort({ ok: true, antwort: { ja: t.ja, text: t.text } });
    }

    if (a === "auskunft" && L.typ === "auskunft") {
      const d = b.daten;
      if (!d || typeof d !== "object" || Array.isArray(d)) return antwort({ ok: false, fehler: "keine Angaben" }, 400);
      const sauber: J = {};
      for (const [k, v] of Object.entries(d).slice(0, 120)) if (/^[\w.-]{1,40}$/.test(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) sauber[k] = typeof v === "string" ? text(v, 1500) : v;
      if (!text(sauber.nachname, 80) || !sauber.richtig) return antwort({ ok: false, fehler: "Bitte Name angeben und die Richtigkeit bestätigen." }, 400);
      const jetzt = new Date().toISOString();
      await statusAendern(token, uid, (s) => { s.antwort = sauber; s.erstEingereicht ||= jetzt; s.eingereicht = jetzt; s.letzter = jetzt; });
      return antwort({ ok: true, eingereicht: jetzt });
    }

    if (a === "wunsch" && (L.typ === "objekt" || L.typ === "vergleich")) {
      const art = String(b.art ?? ""), ids = objekteVon(L), pid = String(b.p ?? L.propertyId ?? "");
      if (!["reservierung", "merken", "frage"].includes(art)) return antwort({ ok: false, fehler: "unbekannte Aktion" }, 400);
      if (art !== "frage" && !ids.includes(pid)) return antwort({ ok: false, fehler: "Dieses Objekt gehört nicht zu Ihrem Link." }, 400);
      if (b.v) return antwort({ ok: true, wuensche: [], vorschau: true });
      const W = await wuensche(token, uid);
      if (W.length >= 40) return antwort({ ok: false, fehler: "Bitte melden Sie sich direkt bei uns." }, 429);
      if (b.weg) {   // Anfrage zurückziehen / Merker entfernen
        for (const w of W.filter((x) => x.art === art && x.propertyId === pid && !["zurueck", "abgelehnt"].includes(x.status))) await rest("POST", "/rest/v1/records?on_conflict=id", [{ id: w.id, collection: "wuensche", data: { ...w, status: "zurueck", zurueckAm: new Date().toISOString(), updated: new Date().toISOString() }, user_id: uid, updated_at: new Date().toISOString() }], { Prefer: "resolution=merge-duplicates,return=minimal" });
        return antwort({ ok: true, wuensche: meine(await wuensche(token, uid)) });
      }
      const alt = art === "frage" ? undefined : W.find((w) => w.art === art && w.propertyId === pid), wieder = alt ? { runde: (Number(alt.runde) || 1) + 1, ...(alt.contactId ? { contactId: alt.contactId } : {}), ...(alt.bestaetigtAm ? { bestaetigtAm: alt.bestaetigtAm } : {}) } : {};
      if (alt?.status === "zurueck" && art === "reservierung" && (Number(alt.runde) || 1) >= 3) return antwort({ ok: false, fehler: "Bitte melden Sie sich direkt bei uns." }, 429);
      const txt = text(b.text, 1000), tel = text(b.tel, 60) || L.tel || "", email = text(b.email, 160) || L.email || "", name = text(b.name, 120) || L.name || "";
      if (art === "frage" && txt.length < 3) return antwort({ ok: false, fehler: "Bitte schreiben Sie kurz Ihre Frage." }, 400);
      if (art === "reservierung") {
        if (L.anfragbar !== true) return antwort({ ok: false, fehler: "unbekannte Aktion" }, 400);
        if (!tel && !email) return antwort({ ok: false, fehler: "Bitte Telefon oder E-Mail angeben, damit wir Sie erreichen." }, 400);
        const st = (await verfuegbar([pid], uid, werAlles(L, W)))[pid];
        if (st === "mein" || st === "gekauft") return antwort({ ok: false, fehler: "Diese Wohnung ist schon für Sie reserviert." }, 409);
        if (st === "vergeben") return antwort({ ok: false, fehler: "Diese Wohnung ist leider nicht mehr verfügbar." }, 409);
        if (!W.some((w) => w.art === art && w.propertyId === pid && w.status !== "zurueck")) await wunschAnlegen(L, token, uid, { ...wieder, art, propertyId: pid, text: txt, tel, email, name, warteliste: st === "reserviert" });
      } else if (art === "merken") { if (!W.some((w) => w.art === art && w.propertyId === pid && w.status !== "zurueck")) await wunschAnlegen(L, token, uid, { ...wieder, art, propertyId: pid }); }
      else await wunschAnlegen(L, token, uid, { art, propertyId: ids.includes(pid) ? pid : "", text: txt, tel, email, name });
      return antwort({ ok: true, wuensche: meine(await wuensche(token, uid)) });
    }

    if (L.typ === "finanzierung" && ["hochladen", "hochgeladen", "dateiweg", "mappe"].includes(a)) {
      if (b.v) return antwort({ ok: false, fehler: "In der Vorschau wird nichts gespeichert." }, 400);
      const S = await status(token, uid), jetzt = new Date().toISOString(); S.dateien = Array.isArray(S.dateien) ? S.dateien : [];
      const mitDateien = (fn: (D: J[], s: J) => J[]) => statusAendern(token, uid, (s) => { s.dateien = fn(Array.isArray(s.dateien) ? s.dateien : [], s); });
      if (a === "hochladen") {
        const typ = String(b.typ ?? ""), end = TYPEN[typ], groesse = Number(b.groesse) || 0, key = text(b.key, 40).replace(/[^\w-]/g, "");
        if (!end) return antwort({ ok: false, fehler: "Bitte nur PDF oder Fotos hochladen." }, 400);
        if (!groesse || groesse > MAX_DATEI) return antwort({ ok: false, fehler: "Die Datei ist zu groß (höchstens 20 MB)." }, 400);
        const gilt = (d: J) => d.da || Date.now() - Date.parse(d.zeit) < 3600_000;
        if (S.dateien.filter(gilt).length >= MAX_ANZAHL) return antwort({ ok: false, fehler: "Es sind schon sehr viele Dateien. Bitte entfernen Sie eine oder melden Sie sich bei uns." }, 400);
        const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16), pfad = `${uid}/mappen/${token.slice(0, 16)}/${id}.${end}`;
        const j = await rest("POST", `/storage/v1/object/upload/sign/${BUCKET}/${pfad.split("/").map(encodeURIComponent).join("/")}`, {});
        const neu = { id, key, name: text(b.name, 160) || `Datei.${end}`, typ, groesse, pfad, zeit: jetzt, da: false };
        await mitDateien((D) => [...D.filter(gilt), neu]);
        return antwort({ ok: true, id, url: `${SB_URL}/storage/v1${j.url}` });
      }
      if (a === "hochgeladen") {
        const d = S.dateien.find((x: J) => x.id === b.id); if (!d) return antwort({ ok: false, fehler: "Datei nicht gefunden." }, 404);
        const ordner = d.pfad.slice(0, d.pfad.lastIndexOf("/")), f = (await rest("POST", `/storage/v1/object/list/${BUCKET}`, { prefix: ordner, limit: 200 }) ?? []).find((x: J) => ordner + "/" + x.name === d.pfad);
        if (!f) return antwort({ ok: false, fehler: "Das Hochladen hat nicht geklappt. Bitte noch einmal versuchen." }, 400);
        if (Number(f.metadata?.size) > MAX_DATEI) { await rest("DELETE", `/storage/v1/object/${BUCKET}`, { prefixes: [d.pfad] }).catch(() => {}); await mitDateien((D) => D.filter((x) => x.id !== d.id)); return antwort({ ok: false, fehler: "Die Datei ist zu groß (höchstens 20 MB)." }, 400); }
        const N = await mitDateien((D, s) => { s.letzter = jetzt; return D.map((x) => x.id === d.id ? { ...x, da: true, groesse: Number(f.metadata?.size) || x.groesse } : x); });
        return antwort({ ok: true, dateien: dateiListe(N) });
      }
      if (a === "dateiweg") {
        const d = S.dateien.find((x: J) => x.id === b.id);
        if (!d) return antwort({ ok: true, dateien: dateiListe(S) });
        await rest("DELETE", `/storage/v1/object/${BUCKET}`, { prefixes: [d.pfad] });
        return antwort({ ok: true, dateien: dateiListe(await mitDateien((D) => D.filter((x) => x.id !== d.id))) });
      }
      const d = b.daten; if (!d || typeof d !== "object" || Array.isArray(d)) return antwort({ ok: false, fehler: "keine Angaben" }, 400);
      const sauber: J = {}; for (const [k, v] of Object.entries(d).slice(0, 160)) if (/^[\w.-]{1,40}$/.test(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) sauber[k] = typeof v === "string" ? text(v, 1500) : v;
      if (!text(sauber.nachname, 80) || sauber.richtig !== true || sauber.einwilligung !== true) return antwort({ ok: false, fehler: "Bitte Name angeben und beide Erklärungen bestätigen." }, 400);
      let erst = false; await statusAendern(token, uid, (s) => { erst = !s.eingereicht; s.antwort = sauber; s.erstEingereicht ||= jetzt; s.eingereicht = jetzt; s.letzter = jetzt; });
      if (erst) await wunschAnlegen(L, token, uid, { art: "mappe", propertyId: L.propertyId ?? "" }).catch(() => {});
      return antwort({ ok: true, eingereicht: jetzt });
    }
    return antwort({ ok: false, fehler: "unbekannte Aktion" }, 400);
  } catch (_e) {
    return antwort({ ok: false, fehler: "Das hat gerade nicht geklappt – bitte später noch einmal versuchen." }, 500);
  }
});
