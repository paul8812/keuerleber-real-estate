/* Keuerleber Immobilien – Abschnitt „Rechnung“ (Startseite)
   Eine durchgerechnete Beispielwohnung (fiktive Zahlen). Alles wird aus den Eingangswerten berechnet.
   Global: nur window.kreRechnung. Keine Abhängigkeiten. */
(function () {
  'use strict';

  /* ---------- Eingangswerte (fest) ---------- */
  var E = {
    kp: 200000,          // Kaufpreis (fiktives Rechenbeispiel)
    nkSatz: 0.055,       // Kaufnebenkosten
    darlQuote: 0.8,      // Darlehen = 80 % des Kaufpreises
    zins: 0.044,         // Sollzins p. a.
    tilg: 0.015,         // anfängliche Tilgung p. a.
    miete: 830,          // Kaltmiete im Monat
    hausgeld: 145,       // nicht umlagefähig, im Monat
    gebAnteil: 0.85,     // Gebäudeanteil an Kaufpreis + Nebenkosten
    afaSatz: 0.0526      // Abschreibung p. a. (Restnutzungsdauer 19 Jahre)
  };
  var SAETZE = [0.30, 0.35, 0.42, 0.45];
  var WZ = [0, 0.01, 0.02, 0.03];
  var ST_START = 0.42, WZ_START = 0.02, JAHRE = 20;

  /* kaufmännisch runden */
  function rd(x) { return Math.floor(x + 0.5 + 1e-9); }
  function rd2(x) { return rd(x * 100) / 100; }

  /* ---------- Rechnung ---------- */
  var FIX = (function () {
    var f = {};
    f.kp = E.kp;
    f.nk = rd(E.kp * E.nkSatz);
    f.ges = f.kp + f.nk;
    f.darl = rd(E.kp * E.darlQuote);
    f.ek = f.ges - f.darl;
    f.rate = f.darl * (E.zins + E.tilg) / 12;
    f.geb = rd(f.ges * E.gebAnteil);
    f.afa = rd(f.geb * E.afaSatz);
    f.mieteJ = E.miete * 12;
    f.hgJ = rd(E.hausgeld * 12);
    /* Tilgungsplan, monatlich annuitätisch */
    var rest = f.darl, zinsJ1 = 0, m;
    f.rest = [rest];
    for (m = 1; m <= JAHRE * 12; m++) {
      var z = rest * E.zins / 12;
      if (m <= 12) zinsJ1 += z;
      rest -= f.rate - z;
      if (m % 12 === 0) f.rest.push(rest);
    }
    f.zinsJ = rd(zinsJ1);
    f.tilgJ = rd(f.darl - f.rest[1]);
    f.tilgM = f.tilgJ / 12;
    f.erg = f.mieteJ - f.afa - f.zinsJ - f.hgJ;          // steuerliches Ergebnis
    f.vorSt = E.miete - f.rate - E.hausgeld;             // Monat vor Steuern
    f.nachRate = E.miete - f.rate;
    return f;
  })();

  function wert(wz, jahr) { return FIX.kp * Math.pow(1 + wz, jahr); }

  function rechne(st, wz) {
    var f = FIX, r = {};
    for (var k in f) if (Object.prototype.hasOwnProperty.call(f, k)) r[k] = f[k];
    r.st = st; r.wz = wz;
    r.ersp = rd(-f.erg * st);                 // Steuerersparnis pro Jahr
    r.erspM = r.ersp / 12;
    r.bleibt = f.vorSt + r.erspM;             // Monat nach Steuern
    r.ueberJ = rd(r.bleibt * 12);
    r.wzJ = rd(f.kp * wz);
    r.vermJ = f.tilgJ + r.wzJ + r.ueberJ;     // Vermögen pro Jahr
    r.w10 = rd(wert(wz, 10)); r.w20 = rd(wert(wz, 20));
    r.r10 = rd(f.rest[10]);   r.r20 = rd(f.rest[20]);
    r.v10 = r.w10 - r.r10;    r.v20 = r.w20 - r.r20;
    return r;
  }

  /* ---------- Zahlenformat deutsch ---------- */
  var NB = ' ', MINUS = '−';
  function zahl(x, nk) {
    var neg = x < 0, s = (nk ? rd2(Math.abs(x)).toFixed(2) : String(rd(Math.abs(x)))).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? MINUS : '') + s[0] + (nk ? ',' + s[1] : '');
  }
  function eur(x, nk) { return zahl(x, nk) + NB + '€'; }
  function eurVz(x, nk) {                       // mit Vorzeichen
    var null_ = nk ? rd2(Math.abs(x)) === 0 : rd(Math.abs(x)) === 0;
    return (null_ ? '' : x < 0 ? MINUS : '+') + zahl(Math.abs(x), nk) + NB + '€';
  }
  function pct(x) {
    var p = Math.round(x * 10000) / 100;
    return String(p).replace('.', ',') + NB + '%';
  }

  /* Welche Zahl wie dargestellt wird: [Format, Vorzeichenfaktor] */
  var FELDER = {
    ersp: 'e0', erspM: 'e2', erspMvz: ['v2', 'erspM'], tilgM: 'e0', tilgJ: 'e0', wzJ: 'e0',
    bleibt: 'v2', vermJ: 'v0', ueberJ: 'v0', vorSt: 'v2', erg: 'e0', ergAbs: ['e0', 'erg', -1],
    w10: 'e0', r10: 'e0', v10: 'e0', w20: 'e0', r20: 'e0', v20: 'e0',
    kp: 'e0', nk: 'e0', ges: 'e0', darl: 'e0', ek: 'e0', geb: 'e0',
    miete: ['v2', 'miete'], rate: ['v2', 'rate', -1], hausgeld: ['v2', 'hausgeld', -1],
    mieteJ: 'e0', afa: ['e0', 'afa', -1], zinsJ: ['e0', 'zinsJ', -1], hgJ: ['e0', 'hgJ', -1],
    st: 'p', wz: 'p'
  };
  function text(key, r, faktor) {
    var d = FELDER[key]; if (!d) return '';
    var fmt = d, quelle = key, vz = 1;
    if (typeof d !== 'string') { fmt = d[0]; quelle = d[1]; vz = d[2] || 1; }
    var v = (quelle === 'miete' || quelle === 'hausgeld') ? E[quelle] : r[quelle];
    v = v * vz * (faktor == null ? 1 : faktor);
    return fmt === 'e0' ? eur(v, 0) : fmt === 'e2' ? eur(v, 1) : fmt === 'v0' ? eurVz(v, 0)
      : fmt === 'v2' ? eurVz(v, 1) : pct(v);
  }

  /* ---------- Selbsttest gegen die Sollzahlen ---------- */
  function pruefe() {
    var f = FIX, ok = true;
    function a(b, t) { if (!b) { ok = false; } if (typeof console !== 'undefined' && console.assert) console.assert(b, 'kreRechnung: ' + t); }
    function nah(x, y) { return Math.abs(x - y) < 0.005; }
    a(f.nk === 11000, 'Nebenkosten'); a(f.ges === 211000, 'Gesamtinvestition');
    a(f.darl === 160000, 'Darlehen'); a(f.ek === 51000, 'Eigenkapital');
    a(nah(f.rate, 786.67), 'Monatsrate'); a(f.geb === 179350, 'Gebäudeanteil');
    a(f.afa === 9434, 'Abschreibung'); a(f.zinsJ === 6991, 'Schuldzinsen');
    a(f.tilgJ === 2449, 'Tilgung'); a(rd(f.tilgM) === 204, 'Tilgung im Monat');
    a(f.hgJ === 1740, 'Hausgeld Jahr'); a(f.erg === -8205, 'steuerliches Ergebnis');
    a(nah(f.vorSt, -101.67), 'Monat vor Steuern');
    var soll = [[0.30, 2462, 103.50], [0.35, 2872, 137.67], [0.42, 3446, 185.50], [0.45, 3692, 206.00]];
    for (var i = 0; i < soll.length; i++) {
      var r = rechne(soll[i][0], 0.02);
      a(r.ersp === soll[i][1], 'Steuerersparnis ' + soll[i][0]);
      a(nah(rd2(r.bleibt), soll[i][2]), 'Monat nach Steuern ' + soll[i][0]);
    }
    var s = rechne(0.42, 0.02);
    a(s.wzJ === 4000, 'Wertzuwachs'); a(s.w10 === 243799, 'Wert 10'); a(s.w20 === 297189, 'Wert 20');
    a(s.r10 === 129920, 'Restschuld 10'); a(s.r20 === 83253, 'Restschuld 20');
    return ok;
  }

  var api = { eingaben: E, fix: FIX, rechne: rechne, pruefe: pruefe, eur: eur, eurVz: eurVz, pct: pct };
  if (typeof window !== 'undefined') window.kreRechnung = api;
  pruefe();
  if (typeof document === 'undefined') return;

  /* =====================================================================
     Darstellung
     ===================================================================== */
  function start() {
    var root = document.getElementById('rechnung');
    if (!root || root.getAttribute('data-kr-bereit')) return;
    root.setAttribute('data-kr-bereit', '1');

    var ruhig = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var bewegt = !ruhig && 'IntersectionObserver' in window && !!window.requestAnimationFrame;

    /* Zustand: Zielwerte und gerade gezeigte (getweente) Werte */
    var ziel = { st: ST_START, wz: WZ_START, fT: 1, fS: 1 };
    var jetzt = { st: ST_START, wz: WZ_START, fT: bewegt ? 0 : 1, fS: bewegt ? 0 : 1 };
    var tw = {}, raf = 0;

    function q(sel, el) { return Array.prototype.slice.call((el || root).querySelectorAll(sel)); }
    var elZahl = q('[data-kr]'), elZiel = q('[data-kr-ziel]'), elBar = q('[data-kr-bar]');
    var elNull = q('[data-kr-null]'), live = root.querySelector('[data-kr-live]');
    var elHinweis = root.querySelector('[data-kr-hinweis]');

    /* ----- Diagramm ----- */
    var svg = root.querySelector('[data-kr-svg]'), box = root.querySelector('[data-kr-chart]');
    var C = svg ? {
      gitter: svg.querySelector('[data-c="gitter"]'), xachse: svg.querySelector('[data-c="x"]'),
      flaeche: svg.querySelector('[data-c="flaeche"]'), wert: svg.querySelector('[data-c="wert"]'),
      schuld: svg.querySelector('[data-c="schuld"]'), marken: svg.querySelector('[data-c="marken"]'),
      lw: svg.querySelector('[data-c="lw"]'), ls: svg.querySelector('[data-c="ls"]'),
      desc: svg.querySelector('desc')
    } : null;
    var L = null, YMAX = 320000, NS = 'http://www.w3.org/2000/svg';

    function sv(name, attrs, txt) {
      var e = document.createElementNS(NS, name);
      for (var k in attrs) e.setAttribute(k, attrs[k]);
      if (txt != null) e.textContent = txt;
      return e;
    }
    function leer(e) { while (e.firstChild) e.removeChild(e.firstChild); }
    function n1(x) { return Math.round(x * 10) / 10; }

    function messe(breite) {
      if (!svg) return;
      var W = Math.max(280, Math.round(breite || box.clientWidth || 720));
      var schmal = W < 560;
      var H = schmal ? 340 : Math.round(Math.min(440, Math.max(340, W * 0.42)));
      L = { W: W, H: H, schmal: schmal, l: schmal ? 46 : 78, r: schmal ? 10 : 22, t: 18, b: 34 };
      L.pw = W - L.l - L.r; L.ph = H - L.t - L.b;
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      /* Gitter und Achsen (statisch je Breite) */
      leer(C.gitter); leer(C.xachse);
      for (var v = 0; v <= 300000; v += 100000) {
        var y = n1(py(v));
        C.gitter.appendChild(sv('line', { x1: L.l, x2: W - L.r, y1: y, y2: y, 'class': v ? 'kr-c-grid' : 'kr-c-null' }));
        C.gitter.appendChild(sv('text', { x: L.l - 10, y: y + 4, 'text-anchor': 'end', 'class': 'kr-c-achse' },
          schmal ? (v ? v / 1000 + NB + 'T€' : '0') : eur(v, 0)));
      }
      var xs = [[0, 'Heute'], [5, schmal ? '5' : '5 Jahre'], [10, '10 Jahre'], [15, schmal ? '15' : '15 Jahre'], [20, '20 Jahre']];
      for (var i = 0; i < xs.length; i++) {
        C.xachse.appendChild(sv('text', {
          x: n1(px(xs[i][0])), y: H - 10, 'class': 'kr-c-achse',
          'text-anchor': i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle'
        }, xs[i][1]));
      }
    }
    function px(j) { return L.l + L.pw * j / JAHRE; }
    function py(v) { return L.t + L.ph * (1 - v / YMAX); }

    function zeichne(r) {
      if (!svg || !L) return;
      var j, o = '', u = '', rueck = '';
      for (j = 0; j <= JAHRE; j++) {
        var x = n1(px(j)), yw = n1(py(wert(r.wz, j))), ys = n1(py(FIX.rest[j]));
        o += (j ? 'L' : 'M') + x + ' ' + yw;
        u += (j ? 'L' : 'M') + x + ' ' + ys;
        rueck = 'L' + x + ' ' + ys + rueck;
      }
      C.wert.setAttribute('d', o); C.schuld.setAttribute('d', u);
      C.flaeche.setAttribute('d', o + rueck + 'Z');
      /* Linienbeschriftung */
      var xl = n1(px(L.schmal ? 0.5 : 0.7));
      var jEnde = (L.schmal ? 0.5 : 0.7) + (L.schmal ? 118 : 128) / L.pw * JAHRE;   // Ende des Schriftzugs
      C.lw.setAttribute('x', xl); C.lw.setAttribute('y', n1(py(wert(r.wz, jEnde)) - 11));
      C.ls.setAttribute('x', xl); C.ls.setAttribute('y', n1(py(FIX.rest[1]) + 26));
      /* Marken bei Jahr 10 und 20 */
      leer(C.marken);
      [10, 20].forEach(function (jahr) {
        var x = n1(px(jahr)), yw = n1(py(wert(r.wz, jahr))), ys = n1(py(FIX.rest[jahr]));
        var v = rd(wert(r.wz, jahr)) - rd(FIX.rest[jahr]);
        /* Beschriftung sitzt links der Marke: Platz am linken Textende messen */
        var jl = Math.max(0, jahr - (L.schmal ? 112 : 124) / L.pw * JAHRE);
        var oben = py(wert(r.wz, jl)), unten = py(FIX.rest[Math.floor(jl)]), platz = unten - oben;
        var mitte = (oben + unten) / 2, hoch = L.schmal ? 19 : 22;
        C.marken.appendChild(sv('line', { x1: x, x2: x, y1: yw, y2: ys, 'class': 'kr-c-spanne' }));
        C.marken.appendChild(sv('circle', { cx: x, cy: yw, r: 5, 'class': 'kr-c-pw' }));
        C.marken.appendChild(sv('circle', { cx: x, cy: ys, r: 5, 'class': 'kr-c-ps' }));
        if (platz >= hoch + 30) {
          C.marken.appendChild(sv('text', { x: x - 12, y: n1(mitte - 5), 'text-anchor': 'end', 'class': 'kr-c-mlabel' }, 'Ihr Vermögen'));
          C.marken.appendChild(sv('text', { x: x - 12, y: n1(mitte + hoch - 3), 'text-anchor': 'end', 'class': 'kr-c-mwert' }, eur(v, 0)));
        } else {
          C.marken.appendChild(sv('text', { x: x - 12, y: n1(mitte + hoch * 0.34), 'text-anchor': 'end', 'class': 'kr-c-mwert' }, eur(v, 0)));
        }
      });
    }
    function beschreibe(r) {
      if (!C || !C.desc) return;
      C.desc.textContent = 'Bei ' + pct(r.wz) + ' Wertzuwachs pro Jahr: Nach 10 Jahren ist die Wohnung ' +
        eur(r.w10, 0) + ' wert, die Restschuld beträgt ' + eur(r.r10, 0) + ', das Vermögen ' + eur(r.v10, 0) +
        '. Nach 20 Jahren ist die Wohnung ' + eur(r.w20, 0) + ' wert, die Restschuld beträgt ' + eur(r.r20, 0) +
        ', das Vermögen ' + eur(r.v20, 0) + '.';
    }

    /* ----- Monatsbilanz: Balken ----- */
    function balken(r) {
      var lo = Math.min(0, FIX.vorSt, r.bleibt), hi = Math.max(E.miete, r.bleibt), sp = hi - lo;
      function p(x) { return (x - lo) / sp * 100; }
      var seg = {
        miete: [0, E.miete], rate: [FIX.nachRate, E.miete], hg: [FIX.vorSt, FIX.nachRate],
        st: [FIX.vorSt, r.bleibt], bleibt: [Math.min(0, r.bleibt), Math.max(0, r.bleibt)]
      };
      elBar.forEach(function (b) {
        var s = seg[b.getAttribute('data-kr-bar')]; if (!s) return;
        b.style.left = n1(p(s[0])) + '%';
        b.style.width = Math.max(0.6, n1(p(s[1]) - p(s[0]))) + '%';
      });
      elNull.forEach(function (n) { n.style.left = n1(p(0)) + '%'; });
    }

    /* ----- alles schreiben ----- */
    function schreibe() {
      var r = rechne(jetzt.st, jetzt.wz);
      elZahl.forEach(function (el) {
        var fk = el.getAttribute('data-kr-f');
        var t = text(el.getAttribute('data-kr'), r, fk ? jetzt['f' + fk] : null);
        if (el.textContent !== t) el.textContent = t;
      });
      balken(r); zeichne(r);
    }
    function schreibeZiel() {
      var r = rechne(ziel.st, ziel.wz);
      elZiel.forEach(function (el) {
        var t = text(el.getAttribute('data-kr-ziel'), r);
        if (el.textContent !== t) el.textContent = t;
      });
      beschreibe(r);
      if (elHinweis) {
        elHinweis.textContent = FIX.vorSt >= 0 ? 'Die Wohnung trägt sich schon vor Steuern selbst.'
          : r.bleibt >= 0
            ? 'Vor Steuern fehlen ' + eur(-FIX.vorSt, 1) + ' im Monat. Die Steuerersparnis gleicht das mehr als aus.'
            : 'Vor Steuern fehlen ' + eur(-FIX.vorSt, 1) + ' im Monat. Die Steuerersparnis gleicht das zum Teil aus.';
      }
      root.setAttribute('data-kr-vz', r.bleibt >= 0 ? 'plus' : 'minus');
    }

    /* ----- Tween ----- */
    function ease(t) { return 1 - Math.pow(1 - t, 3); }
    function tick(t) {
      var offen = false;
      for (var k in tw) {
        var w = tw[k]; if (!w) continue;
        if (w.t0 == null) w.t0 = t;
        var p = Math.min(1, (t - w.t0) / w.d);
        jetzt[k] = p >= 1 ? w.b : w.a + (w.b - w.a) * ease(p);
        if (p >= 1) tw[k] = null; else offen = true;
      }
      schreibe();
      raf = offen ? window.requestAnimationFrame(tick) : 0;
    }
    function gehe(key, wert_, dauer) {
      ziel[key] = wert_;
      if (!bewegt || jetzt[key] === wert_) { jetzt[key] = wert_; tw[key] = null; if (!raf) schreibe(); return; }
      tw[key] = { a: jetzt[key], b: wert_, d: dauer || 900, t0: null };
      if (!raf) raf = window.requestAnimationFrame(tick);
    }

    /* ----- Umschalter ----- */
    function ansage() {
      if (!live) return;
      var r = rechne(ziel.st, ziel.wz);
      live.textContent = 'Steuersatz ' + pct(r.st) + ', Wertzuwachs ' + pct(r.wz) + ' pro Jahr. Steuerersparnis ' +
        eur(r.ersp, 0) + ' pro Jahr. ' + (r.bleibt >= 0 ? 'Im Monat bleiben ' : 'Im Monat fehlen ') + eur(Math.abs(r.bleibt), 1) +
        '. Vermögensaufbau ' + eur(r.vermJ, 0) + ' pro Jahr.';
    }
    function setze(art, v, still) {
      var liste = art === 'st' ? SAETZE : WZ, gefunden = false;
      for (var i = 0; i < liste.length; i++) if (Math.abs(liste[i] - v) < 1e-9) { v = liste[i]; gefunden = true; }
      if (!gefunden) return;
      q('[data-kr-' + art + ']').forEach(function (b) {
        var an = Math.abs(parseFloat(b.getAttribute('data-kr-' + art)) - v) < 1e-9;
        b.setAttribute('aria-pressed', an ? 'true' : 'false');
      });
      gehe(art, v, 700);
      schreibeZiel();
      if (!still) ansage();
    }
    root.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('button[data-kr-st],button[data-kr-wz],[data-kr-booking]') : null;
      if (!b || !root.contains(b)) return;
      if (b.hasAttribute('data-kr-booking')) {
        if (typeof window.openBooking === 'function') { ev.preventDefault(); window.openBooking(); }
        return;
      }
      if (b.hasAttribute('data-kr-st')) setze('st', parseFloat(b.getAttribute('data-kr-st')));
      else setze('wz', parseFloat(b.getAttribute('data-kr-wz')));
    });
    /* Pfeiltasten innerhalb einer Gruppe */
    root.addEventListener('keydown', function (ev) {
      var d = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
      if (!d || !ev.target.closest) return;
      var g = ev.target.closest('[data-kr-gruppe]'); if (!g) return;
      var bs = q('button', g), i = bs.indexOf(ev.target); if (i < 0) return;
      var n = bs[Math.max(0, Math.min(bs.length - 1, i + d))];
      if (n !== ev.target) { ev.preventDefault(); n.focus(); n.click(); }
    });

    /* ----- Einscrollen ----- */
    if (bewegt) {
      root.classList.add('kr-motion');
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (!e.isIntersecting) return;
          io.unobserve(e.target);
          e.target.classList.add('kr-in');
          var f = e.target.getAttribute('data-kr-reveal');
          if (f) gehe('f' + f, 1, 900);
        });
      }, { threshold: 0.25, rootMargin: '0px 0px -6% 0px' });
      q('[data-kr-reveal]').forEach(function (el) { io.observe(el); });
    }

    /* ----- Größe ----- */
    if (svg) {
      messe();
      var letzte = L.W, warte = 0;
      var neu = function () {
        var b = box.clientWidth; if (!b || b === letzte) return;
        letzte = b; messe(b); schreibe();
      };
      if ('ResizeObserver' in window) new ResizeObserver(neu).observe(box);
      else window.addEventListener('resize', function () { clearTimeout(warte); warte = setTimeout(neu, 120); });
    }

    schreibeZiel();
    schreibe();

    api.setze = function (art, v) { setze(art, v, true); };
    api.zustand = function () { return { st: ziel.st, wz: ziel.wz }; };
    api._layout = function (b) { messe(b); schreibe(); };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  api.start = start;
})();
