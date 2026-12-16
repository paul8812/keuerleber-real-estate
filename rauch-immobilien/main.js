(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* Hero: Buchstaben einzeln einfahren */
  $$('[data-split]').forEach(el => {
    const t = el.textContent; el.textContent = '';
    [...t].forEach((c, i) => {
      const s = document.createElement('span');
      s.className = 'ch'; s.style.setProperty('--i', i); s.textContent = c;
      el.appendChild(s);
    });
  });

  /* Hero: Name auf volle Breite einpassen, dann einfahren */
  const hero = $('.hero'), name = $('.hero__name'), wide = $$('.hero__word').pop();
  const fit = () => {
    name.style.fontSize = '';
    const cs = getComputedStyle(name), fs = parseFloat(cs.fontSize);
    const ls = Math.abs(parseFloat(cs.letterSpacing)) || 0;
    name.style.fontSize = (fs * name.clientWidth / (wide.scrollWidth - ls) * 0.998).toFixed(2) + 'px';
  };
  let started = false;
  const start = () => { if (started) return; started = true; fit(); hero.classList.add('is-in'); };
  (document.fonts ? document.fonts.load('800 100px Syne') : Promise.resolve()).then(start, start);
  setTimeout(start, 400);
  addEventListener('resize', fit);

  /* Einblenden beim Scrollen, Geschwister gestaffelt */
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('is-in'); io.unobserve(e.target);
  }), { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
  $$('.rv').forEach(el => {
    const sib = [...el.parentElement.children].filter(n => n.classList.contains('rv'));
    el.style.setProperty('--d', sib.indexOf(el));
    io.observe(el);
  });

  /* Scroll: Fortschritt, Navigation, Parallax, Laufbänder */
  const bar = $('.progress'), nav = $('#nav');
  const par = $$('[data-parallax]').map(w => ({ w, img: $('img', w) }));
  const sl = $$('[data-slide]').map(el => ({ el, dir: +el.dataset.slide }));
  const mq = $$('[data-marquee]').map(r => ({ r, dir: +r.dataset.marquee }));
  const heroImg = $('.hero__photo img');
  let last = 0, ticking = false;
  const frame = () => {
    ticking = false;
    const y = scrollY, vh = innerHeight, max = document.documentElement.scrollHeight - vh;
    bar.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    nav.classList.toggle('is-hidden', y > last && y > 400);
    last = y;
    if (reduce) return;
    par.forEach(({ w, img }) => {
      const b = w.getBoundingClientRect();
      if (b.bottom < -100 || b.top > vh + 100) return;
      const p = (b.top + b.height / 2 - vh / 2) / (vh + b.height); // -0.5 … 0.5
      const extra = img.offsetHeight - b.height;
      img.style.transform = `translate3d(0,${(-extra / 2 + p * extra).toFixed(1)}px,0)`;
    });
    sl.forEach(({ el, dir }) => {
      const b = el.getBoundingClientRect();
      if (b.bottom < -50 || b.top > vh + 50) return;
      const p = Math.min(1, Math.max(0, (vh - b.top) / (vh * 0.75)));
      const d = innerWidth < 900 ? 1 : dir;
      el.style.transform = `translate3d(${(d * (1 - p) * 14).toFixed(2)}vw,0,0)`;
      el.style.opacity = (0.15 + p * 0.85).toFixed(2);
    });
    mq.forEach(({ r, dir }) => {
      const b = r.getBoundingClientRect();
      if (b.bottom < 0 || b.top > vh) return;
      const p = 1 - (b.top + b.height) / (vh + b.height);
      const shift = dir < 0 ? -p * 28 : -28 + p * 28;
      r.style.transform = `translate3d(${shift.toFixed(2)}vw,0,0)`;
    });
    if (heroImg && y < vh && hero.classList.contains('is-in')) heroImg.style.translate = `0 ${(y * 0.08).toFixed(1)}px`;
  };
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  frame();

  /* Leistungen: Akkordeon, immer eines offen */
  const items = $$('.acc__item');
  items.forEach(it => $('button', it).addEventListener('click', () => {
    const open = it.classList.contains('is-open');
    items.forEach(o => { o.classList.remove('is-open'); $('button', o).setAttribute('aria-expanded', 'false'); });
    if (!open) { it.classList.add('is-open'); $('button', it).setAttribute('aria-expanded', 'true'); }
  }));

  /* Magnetische Buttons (nur mit Maus) */
  if (!reduce && matchMedia('(hover:hover) and (pointer:fine)').matches) {
    $$('.btn').forEach(b => {
      b.addEventListener('pointermove', e => {
        const r = b.getBoundingClientRect();
        b.style.transform = `translate(${((e.clientX - r.left) / r.width - .5) * 14}px,${((e.clientY - r.top) / r.height - .5) * 10}px)`;
      });
      b.addEventListener('pointerleave', () => { b.style.transform = ''; });
    });
  }

  /* Paket-Konfigurator */
  const pack = $('#pack'), count = $('#count'), picked = $('#picked'), msg = $('#msg');
  const boxes = $$('input[name=l]', pack);
  const empty = picked.innerHTML;
  const chosen = () => boxes.filter(b => b.checked).map(b => b.value);
  const render = () => {
    const c = chosen();
    if (count.textContent !== String(c.length)) {
      count.textContent = c.length;
      count.classList.remove('bump'); void count.offsetWidth; count.classList.add('bump');
    }
    picked.innerHTML = c.length ? c.map(v => `<li class="tag">${v}</li>`).join('') : empty;
  };
  pack.addEventListener('change', render);
  $$('[data-preset]', pack).forEach(btn => btn.addEventListener('click', () => {
    const p = btn.dataset.preset;
    boxes.forEach(b => { b.checked = p === 'full' ? true : p === 'nk' ? b.hasAttribute('data-nk') : false; });
    render();
  }));
  pack.addEventListener('submit', e => {
    e.preventDefault();
    const c = chosen(), f = new FormData(pack);
    msg.value = `Guten Tag,\n\nich interessiere mich für ein Angebot.\n\nObjekt in: ${f.get('ort')}\nZusammenarbeit: ${f.get('weg')}\nGewünschte Leistungen: ${c.length ? c.join(', ') : 'noch offen – bitte um Beratung'}\n\nAngaben zum Objekt (Einheiten, Adresse):\n`;
    $('#kontakt').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    setTimeout(() => $('#form input[name=Name]').focus({ preventScroll: true }), 900);
  });
  render();

  /* Kontaktformular: öffnet das E-Mail-Programm mit fertiger Nachricht */
  const form = $('#form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const f = new FormData(form);
    const body = `${f.get('Nachricht')}\n\nName: ${f.get('Name')}\nE-Mail: ${f.get('E-Mail')}\nTelefon: ${f.get('Telefon') || '–'}\nRückruf gewünscht: ${f.get('Rückruf') ? 'ja' : 'nein'}`;
    location.href = `mailto:kontakt@rauch-immobilien.com?subject=${encodeURIComponent('Anfrage über die Website')}&body=${encodeURIComponent(body)}`;
    $('#hint').textContent = 'Ihr E-Mail-Programm öffnet sich mit der fertigen Nachricht.';
  });
})();
