(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* Hero fährt direkt beim Laden ein */
  const hero = $('.hero');
  requestAnimationFrame(() => requestAnimationFrame(() => hero.classList.add('is-in')));

  /* Einblenden beim Scrollen, Geschwister gestaffelt */
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('is-in'); io.unobserve(e.target);
    $$('[data-count]', e.target).forEach(countUp);
  }), { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
  $$('.rv').forEach(el => {
    const sib = [...el.parentElement.children].filter(n => n.classList.contains('rv'));
    el.style.setProperty('--d', sib.indexOf(el));
    io.observe(el);
  });
  /* Bildrahmen: der Rahmen ist zunächst zugeklappt, deshalb den Elternblock beobachten */
  const ioImg = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    $$('.rv-img', e.target).forEach(f => f.classList.add('is-in')); ioImg.unobserve(e.target);
  }), { rootMargin: '0px 0px -12% 0px' });
  $$('.rv-img').forEach(f => ioImg.observe(f.parentElement));

  /* Zahlen hochzählen */
  function countUp(el) {
    const to = +el.dataset.count;
    if (reduce || to < 2) return;
    const t0 = performance.now(), dur = 900;
    const tick = t => {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    el.textContent = '0'; requestAnimationFrame(tick);
  }

  /* Scroll: Fortschritt, Navigation, Parallax, Ortsband */
  const bar = $('.progress'), nav = $('#nav');
  const par = $$('[data-parallax]').map(w => ({ w, img: $('img', w) }));
  const track = $('[data-marquee]');
  let last = 0, ticking = false;
  const frame = () => {
    ticking = false;
    const y = scrollY, vh = innerHeight, max = document.documentElement.scrollHeight - vh;
    bar.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    nav.classList.toggle('is-scrolled', y > 10);
    nav.classList.toggle('is-hidden', y > last && y > 500 && !menu.classList.contains('is-open'));
    last = y;
    if (reduce) return;
    par.forEach(({ w, img }) => {
      const b = w.getBoundingClientRect();
      if (b.bottom < -100 || b.top > vh + 100) return;
      const p = (b.top + b.height / 2 - vh / 2) / (vh + b.height);
      const extra = img.offsetHeight - b.height;
      img.style.transform = `translate3d(0,${(-extra / 2 + p * extra).toFixed(1)}px,0)`;
    });
    if (track) {
      const b = track.getBoundingClientRect();
      if (b.bottom > 0 && b.top < vh) track.style.transform = `translate3d(${(-(1 - b.top / vh) * 18).toFixed(2)}%,0,0)`;
    }
  };
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };

  /* Handy-Menü */
  const menu = $('#menu'), toggle = $('.nav__toggle');
  const setMenu = open => {
    menu.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open);
    toggle.setAttribute('aria-label', open ? 'Menü schließen' : 'Menü öffnen');
  };
  toggle.addEventListener('click', () => setMenu(!menu.classList.contains('is-open')));
  $$('a', menu).forEach(a => a.addEventListener('click', () => setMenu(false)));

  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  frame();

  /* Leistungen: Reiter mit wandernder Markierung */
  const tabs = $$('.tabs [role=tab]'), pill = $('.tabs__pill');
  const movePill = () => {
    const t = tabs.find(b => b.getAttribute('aria-selected') === 'true');
    pill.style.width = t.offsetWidth + 'px';
    pill.style.transform = `translateX(${t.offsetLeft}px)`;
  };
  const select = (t, focus) => {
    tabs.forEach(b => {
      const on = b === t;
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1;
      $('#' + b.getAttribute('aria-controls')).classList.toggle('is-active', on);
    });
    movePill(); if (focus) t.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') select(tabs[(i + 1) % tabs.length], true);
      if (e.key === 'ArrowLeft') select(tabs[(i - 1 + tabs.length) % tabs.length], true);
    });
  });
  $$('.items').forEach(l => $$('li', l).forEach((li, i) => li.style.setProperty('--i', i)));
  movePill(); addEventListener('resize', movePill);
  if (document.fonts) document.fonts.ready.then(movePill);

  /* Buttons folgen dem Mauszeiger ein kleines Stück */
  if (!reduce && matchMedia('(hover:hover) and (pointer:fine)').matches) {
    $$('.btn').forEach(b => {
      b.addEventListener('pointermove', e => {
        const r = b.getBoundingClientRect();
        b.style.transform = `translate(${((e.clientX - r.left) / r.width - .5) * 8}px,${((e.clientY - r.top) / r.height - .5) * 6}px)`;
      });
      b.addEventListener('pointerleave', () => { b.style.transform = ''; });
    });
  }

  /* Paket-Konfigurator */
  const pack = $('#pack'), count = $('#count'), word = $('#countword'), picked = $('#picked'), msg = $('#msg');
  const boxes = $$('input[name=l]', pack);
  const empty = picked.innerHTML;
  const chosen = () => boxes.filter(b => b.checked).map(b => b.value);
  const render = () => {
    const c = chosen();
    if (count.textContent !== String(c.length)) {
      count.textContent = c.length;
      word.textContent = c.length === 1 ? 'Leistung' : 'Leistungen';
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
