/* Rajan Paul Cheenappilly · portfolio
   Scroll-driven motion with plain JS. Everything moves with transform/opacity,
   runs in one requestAnimationFrame loop, and switches off for reduced motion. */
(function () {
  'use strict';

  var doc = document.documentElement;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var RM = mqReduce.matches;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInCubic(t) { return t * t * t; }
  function easeOutBack(t) { var c1 = 2.2, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

  $$('[data-year]').forEach(function (e) { e.textContent = new Date().getFullYear(); });

  /* ------------------------------------------------------------------ */
  /* Jelly wobble helper                                                 */
  /* ------------------------------------------------------------------ */
  function wobble(el) {
    if (RM || !el) return;
    el.classList.remove('wobble');
    void el.offsetWidth; // restart the animation
    el.classList.add('wobble');
  }
  document.addEventListener('animationend', function (e) {
    if (e.animationName === 'jelly') e.target.classList.remove('wobble');
  });

  /* ------------------------------------------------------------------ */
  /* Split headings into letters                                          */
  /* ------------------------------------------------------------------ */
  $$('[data-split]').forEach(function (el) {
    var text = el.textContent.trim();
    el.textContent = '';
    var i = 0;
    Array.from(text).forEach(function (chr) {
      var outer = document.createElement('span');
      outer.className = 'ch';
      outer.setAttribute('aria-hidden', 'true');
      if (chr === ' ') { outer.classList.add('ch--space'); el.appendChild(outer); return; }
      var inner = document.createElement('span');
      inner.className = 'ch__in';
      inner.textContent = chr;
      inner.style.setProperty('--i', i++);
      outer.appendChild(inner);
      el.appendChild(outer);
    });
  });

  // Letters wobble on hover / tap, nudging their neighbours too
  $$('.jelly-word').forEach(function (word) {
    var letters = $$('.ch__in', word);
    function hit(target) {
      var idx = letters.indexOf(target);
      if (idx < 0) return;
      wobble(letters[idx]);
      [idx - 1, idx + 1].forEach(function (n, k) {
        if (letters[n]) setTimeout(function () { wobble(letters[n]); }, 70 + k * 20);
      });
    }
    word.addEventListener('pointerover', function (e) {
      if (e.pointerType === 'mouse' && e.target.classList.contains('ch__in')) hit(e.target);
    });
    word.addEventListener('pointerdown', function (e) {
      if (e.target.classList.contains('ch__in')) hit(e.target);
    });
  });

  var heroTitle = $('.hero__title');
  requestAnimationFrame(function () {
    requestAnimationFrame(function () { heroTitle && heroTitle.classList.add('is-ready'); });
  });

  /* ------------------------------------------------------------------ */
  /* Intro: split into words that light up with scroll                    */
  /* ------------------------------------------------------------------ */
  var introEl = $('[data-words]');
  var words = [];
  if (introEl) {
    var hi = { production: 1, generative: 1, ai: 1, machine: 1, learning: 1, '7+': 1 };
    var parts = introEl.textContent.trim().split(/\s+/);
    introEl.setAttribute('aria-label', introEl.textContent.trim());
    introEl.textContent = '';
    parts.forEach(function (w, i) {
      var s = document.createElement('span');
      s.className = 'w';
      s.setAttribute('aria-hidden', 'true');
      s.textContent = w;
      if (hi[w.toLowerCase().replace(/[^a-z0-9+]/g, '')]) s.classList.add('w--hi');
      introEl.appendChild(s);
      if (i < parts.length - 1) introEl.appendChild(document.createTextNode(' '));
      words.push(s);
    });
    introEl.setAttribute('role', 'text');
  }

  /* ------------------------------------------------------------------ */
  /* Reveal on enter (spring easing lives in CSS)                         */
  /* ------------------------------------------------------------------ */
  $$('.skill-groups, .edu-grid').forEach(function (g) {
    $$('.reveal', g).forEach(function (el, i) {
      el.style.setProperty('--d', ((i % 3) * 0.09) + 's');
      el.style.setProperty('--r', (i % 2 ? -2 : 2) + 'deg');
    });
  });
  var contactTitle = $('.contact__title');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add(en.target === contactTitle ? 'is-ready' : 'in');
        io.unobserve(en.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    $$('.reveal').forEach(function (el) { io.observe(el); });
    if (contactTitle) io.observe(contactTitle);

    // Active nav link
    var links = $$('.nav__links a');
    var navIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) {
          a.classList.toggle('is-active', a.getAttribute('href') === '#' + en.target.id);
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    $$('main section[id]').forEach(function (s) { navIo.observe(s); });
  } else {
    $$('.reveal').forEach(function (el) { el.classList.add('in'); });
    contactTitle && contactTitle.classList.add('is-ready');
  }

  // Bouncy chips and buttons
  $$('.chips li, .btn').forEach(function (el) {
    el.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') wobble(el); });
    el.addEventListener('pointerdown', function () { wobble(el); });
  });

  /* ------------------------------------------------------------------ */
  /* Elements driven by the scroll loop                                   */
  /* ------------------------------------------------------------------ */
  var progressBar = $('.progress span');
  var hero = $('.hero');
  var heroSticky = $('.hero__sticky');
  var heroLetters = $$('.hero__title .ch');
  var heroMeta = $('.hero__meta');
  var heroHi = $('.hero__hi');
  var scrollCue = $('.scroll-cue');
  var impact = $('.impact');
  var impactSticky = $('.impact__sticky');
  var stats = $$('.stat');
  var dotsWrap = $('.impact__dots');
  var timeline = $('.timeline');
  var tlFill = $('.timeline__line span');
  var work = $('.work');
  var track = $('.work__track');
  var cards = $$('.card');
  var workBar = $('.work__bar span');
  var marquees = $$('.marquee');

  var dots = stats.map(function () {
    var i = document.createElement('i');
    dotsWrap && dotsWrap.appendChild(i);
    return i;
  });

  // Duplicate marquee text so it can loop seamlessly
  marquees.forEach(function (m) {
    var inner = $('.marquee__inner', m);
    var span = inner.firstElementChild;
    inner.appendChild(span.cloneNode(true));
    inner.appendChild(span.cloneNode(true));
  });

  // Per-letter scatter directions for the hero
  var scatter = heroLetters.map(function (el, i, arr) {
    var mid = (arr.length - 1) / 2;
    var vx = mid ? (i - mid) / mid : 0;
    return { el: el, vx: vx, vy: Math.sin(i * 2.4 + 1) * 1.2, rot: (i % 2 ? 1 : -1) * (40 + i * 18) };
  });

  /* ------------------------------------------------------------------ */
  /* Layout cache                                                         */
  /* ------------------------------------------------------------------ */
  var L = { vw: 0, vh: 0, heroTop: 0, heroH: 0, impTop: 0, impH: 0, tlTop: 0, tlH: 0, workTop: 0, workDist: 0, marq: [], cards: [], docH: 0 };
  var lastW = 0, lastH = 0;
  // Phones: animations follow an eased copy of the scroll position and move less, so a fast fling stays calm
  var mqPhone = window.matchMedia('(max-width: 720px)');
  var PHONE = mqPhone.matches;
  var WORK_STRETCH = 1; // scroll distance per pixel of sideways card travel

  function pageTop(el) { return el.getBoundingClientRect().top + window.pageYOffset; }

  function layout() {
    PHONE = mqPhone.matches;
    WORK_STRETCH = PHONE ? 1.7 : 1;
    L.vw = doc.clientWidth;
    // the sticky panels use 100svh, so they give a height that ignores the mobile URL bar
    L.vh = (heroSticky && !RM ? heroSticky.offsetHeight : 0) || window.innerHeight;

    if (work && track) {
      if (RM) {
        work.classList.remove('is-pinned');
        work.style.height = '';
        track.style.transform = '';
      } else {
        work.classList.add('is-pinned');
        L.workDist = Math.max(0, track.scrollWidth - L.vw);
        work.style.height = (L.workDist * WORK_STRETCH + L.vh) + 'px';
      }
    }

    L.heroTop = hero ? pageTop(hero) : 0;
    L.heroH = hero ? hero.offsetHeight : 0;
    L.impTop = impact ? pageTop(impact) : 0;
    L.impH = impact ? impact.offsetHeight : 0;
    L.tlTop = timeline ? pageTop(timeline) : 0;
    L.tlH = timeline ? timeline.offsetHeight : 0;
    L.workTop = work ? pageTop(work) : 0;
    L.cards = cards.map(function (c) { return { el: c, left: c.offsetLeft, w: c.offsetWidth }; });
    L.marq = marquees.map(function (m) {
      var inner = $('.marquee__inner', m);
      return { inner: inner, top: pageTop(m), h: m.offsetHeight, w: inner.firstElementChild.offsetWidth, dir: +m.getAttribute('data-dir') || 1 };
    });
    L.docH = doc.scrollHeight;
    lastW = window.innerWidth;
    lastH = window.innerHeight;
    dirty = true;
  }

  /* ------------------------------------------------------------------ */
  /* Goo blobs in the hero                                                */
  /* ------------------------------------------------------------------ */
  var goo = $('.goo');
  var gooGroup = $('.goo__group');
  var blobs = [];
  var blobDefs = [
    [0.14, 0.24, 1.25, 0.6, 0.0], [0.86, 0.2, 1.0, 0.8, 1.3], [0.82, 0.8, 1.15, 0.5, 2.1],
    [0.18, 0.82, 0.95, 0.7, 3.4], [0.5, 0.1, 0.7, 0.9, 4.2], [0.52, 0.92, 0.85, 0.65, 5.0]
  ];
  var pointerBlob = null;
  if (gooGroup) {
    var NS = 'http://www.w3.org/2000/svg';
    blobDefs.forEach(function (d) {
      var c = document.createElementNS(NS, 'circle');
      gooGroup.appendChild(c);
      blobs.push({ el: c, bx: d[0], by: d[1], rf: d[2], sp: d[3], ph: d[4] });
    });
    pointerBlob = document.createElementNS(NS, 'circle');
    gooGroup.appendChild(pointerBlob);
  }

  /* ------------------------------------------------------------------ */
  /* Pointer + cursor blob                                                */
  /* ------------------------------------------------------------------ */
  var ptr = { x: -999, y: -999, has: false };
  var cur = { x: -999, y: -999 };
  var pb = { x: 0, y: 0, init: false };
  var cursorBlob = $('.cursor-blob');
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  window.addEventListener('pointermove', function (e) {
    ptr.x = e.clientX; ptr.y = e.clientY;
    if (!ptr.has) { ptr.has = true; cur.x = ptr.x; cur.y = ptr.y; }
    kick();
  }, { passive: true });
  document.addEventListener('pointerover', function (e) {
    if (!cursorBlob) return;
    var big = e.target.closest && e.target.closest('a, button, .chips li, .ch__in');
    cursorBlob.classList.toggle('is-big', !!big);
  });

  /* ------------------------------------------------------------------ */
  /* Main loop                                                            */
  /* ------------------------------------------------------------------ */
  var dirty = true;
  var running = false;
  var lastY = window.pageYOffset;
  var skew = 0, skewV = 0;
  var ay = -1, ayT = 0; // eased scroll position that drives the animations

  function kick() {
    if (!running) { running = true; requestAnimationFrame(frame); }
  }
  window.addEventListener('scroll', function () { dirty = true; kick(); }, { passive: true });

  function frame(now) {
    var sy = window.pageYOffset;
    var vh = L.vh, vw = L.vw;
    var keepGoing = false;

    // y below is the position the animations use: the real one on desktop, an eased one on phones
    var y = sy;
    if (PHONE && !RM) {
      if (ay < 0 || Math.abs(sy - ay) > vh * 3) ay = sy;
      else {
        var kf = 1 - Math.pow(0.88, Math.min(64, now - (ayT || now)) / 16.7);
        ay += (sy - ay) * kf;
        if (Math.abs(sy - ay) < 0.5) ay = sy; else keepGoing = true;
      }
      y = ay;
    } else ay = sy;
    ayT = now;
    var calm = PHONE ? 0.5 : 1; // how much of the desktop movement phones get

    // Scroll velocity -> springy skew (the "jelly")
    var vel = sy - lastY;
    lastY = sy;
    var target = RM ? 0 : PHONE ? clamp(vel * 0.07, -4, 4) : clamp(vel * 0.22, -14, 14);
    skewV += (target - skew) * 0.09;
    skewV *= 0.8;
    skew += skewV;
    if (Math.abs(skew) > 0.01 || Math.abs(skewV) > 0.01 || vel !== 0) keepGoing = true;
    else skew = 0;

    var maxScroll = Math.max(1, L.docH - window.innerHeight);
    if (progressBar) progressBar.style.transform = 'scaleX(' + clamp(sy / maxScroll, 0, 1).toFixed(4) + ')';

    if (!RM) {
      /* --- hero: letters fly apart and zoom; content drifts up --- */
      var heroRange = Math.max(1, L.heroH - vh);
      var hp = clamp((y - L.heroTop) / heroRange, 0, 1);
      var heroVisible = y < L.heroTop + L.heroH;
      if (heroVisible && (dirty || keepGoing)) {
        var he = easeInCubic(hp) * 0.6 + hp * 0.4;
        scatter.forEach(function (s) {
          var tx = s.vx * he * vw * 0.55 * (PHONE ? 0.65 : 1);
          var ty = (s.vy * he * vh * 0.45 - he * vh * 0.1) * (PHONE ? 0.6 : 1);
          var sc = 1 + he * 1.8 * calm;
          s.el.style.transform = 'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0) rotate(' + (s.rot * he * calm).toFixed(1) + 'deg) scale(' + sc.toFixed(3) + ') skewY(' + (skew * 0.6).toFixed(2) + 'deg)';
          s.el.style.opacity = clamp(1 - (hp - 0.55) * 2.4, 0, 1).toFixed(3);
        });
        if (heroMeta) {
          heroMeta.style.transform = 'translate3d(0,' + (-hp * vh * 0.35).toFixed(1) + 'px,0) scale(' + (1 - hp * 0.25).toFixed(3) + ')';
          heroMeta.style.opacity = clamp(1 - hp * 2.2, 0, 1).toFixed(3);
        }
        if (heroHi) heroHi.style.opacity = clamp(1 - hp * 3, 0, 1).toFixed(3);
        if (scrollCue) scrollCue.style.opacity = clamp(1 - hp * 5, 0, 1).toFixed(3);
      }

      /* --- goo blobs: drift with time, follow pointer, scatter & zoom with scroll --- */
      if (heroVisible && blobs.length) {
        keepGoing = true;
        var t = now / 1000;
        var base = Math.min(Math.max(vw, vh) * 0.07, 96);
        var cx = vw / 2, cy = vh / 2;
        var offX = ptr.has ? (ptr.x - cx) / vw : 0;
        var offY = ptr.has ? (ptr.y - cy) / vh : 0;
        blobs.forEach(function (b, i) {
          var bx = b.bx * vw + Math.sin(t * b.sp + b.ph) * base * 0.6 + offX * base * (0.5 + i * 0.15);
          var by = b.by * vh + Math.cos(t * b.sp * 0.8 + b.ph) * base * 0.5 + offY * base * (0.5 + i * 0.1);
          // push outward from the centre and grow as the hero scrolls away
          var push = 1 + hp * 1.4 * calm;
          bx = cx + (bx - cx) * push;
          by = cy + (by - cy) * push - hp * vh * 0.2;
          var r = base * b.rf * (1 + hp * 1.2) * (1 + Math.sin(t * 1.7 + b.ph) * 0.08);
          b.el.setAttribute('cx', bx.toFixed(1));
          b.el.setAttribute('cy', by.toFixed(1));
          b.el.setAttribute('r', r.toFixed(1));
        });
        if (pointerBlob) {
          var tx2 = ptr.has ? ptr.x : cx + Math.sin(t * 0.5) * vw * 0.25;
          var ty2 = ptr.has ? ptr.y : cy + Math.cos(t * 0.4) * vh * 0.28;
          if (!pb.init) { pb.x = tx2; pb.y = ty2; pb.init = true; }
          pb.x += (tx2 - pb.x) * 0.08;
          pb.y += (ty2 - pb.y) * 0.08;
          pointerBlob.setAttribute('cx', pb.x.toFixed(1));
          pointerBlob.setAttribute('cy', pb.y.toFixed(1));
          pointerBlob.setAttribute('r', (base * 0.55 * (1 - hp * 0.5)).toFixed(1));
        }
      }

      /* --- intro words --- */
      if (words.length && introEl && (dirty || keepGoing)) {
        var r = introEl.getBoundingClientRect();
        var ip = clamp((vh * 0.85 - r.top) / (r.height + vh * 0.35), 0, 1);
        var on = Math.round(ip * words.length);
        for (var i = 0; i < words.length; i++) {
          var shouldOn = i < on;
          if (words[i]._on !== shouldOn) { words[i]._on = shouldOn; words[i].classList.toggle('on', shouldOn); }
        }
      }

      /* --- impact: numbers zoom in, hold, then zoom past the camera --- */
      if (impact && y > L.impTop - vh && y < L.impTop + L.impH && (dirty || keepGoing)) {
        var range = Math.max(1, L.impH - vh);
        var P = clamp((y - L.impTop) / range, 0, 1);
        impactSticky.style.setProperty('--p', P.toFixed(4));
        var N = stats.length;
        var active = clamp(Math.floor(P * N + 0.2), 0, N - 1);
        stats.forEach(function (st, i) {
          var local = P * N - i + 0.2;
          if (i === N - 1) local = Math.min(local, 0.7);
          if (i === 0) local = Math.max(local, 0.35);
          var o, sx, sy, ty;
          if (local <= 0 || local >= 1) {
            o = 0; sx = sy = 0.3; ty = 0;
          } else if (local < 0.35) {
            var e = local / 0.35;
            var s = lerp(0.3, 1, easeOutBack(e));
            var jig = Math.sin(e * Math.PI * 2.5) * (1 - e) * 0.18;
            sx = s * (1 + jig); sy = s * (1 - jig);
            ty = (1 - easeOutCubic(e)) * 90 * calm;
            o = clamp(e * 2.5, 0, 1);
          } else if (local < 0.7) {
            sx = sy = 1 + (local - 0.35) * 0.15;
            ty = 0; o = 1;
          } else {
            var x = (local - 0.7) / 0.3;
            sx = sy = 1.05 + easeInCubic(x) * 3.2 * (PHONE ? 0.4 : 1);
            ty = -x * 40 * calm;
            o = clamp(1 - x * 1.5, 0, 1);
          }
          st.style.opacity = o.toFixed(3);
          st.style.visibility = o > 0.001 ? 'visible' : 'hidden';
          st.style.transform = 'translate3d(0,' + ty.toFixed(1) + 'px,0) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ')';
        });
        dots.forEach(function (d, i) { d.classList.toggle('on', i === active); });
      }

      /* --- timeline line draws as you go --- */
      if (timeline && tlFill && (dirty || keepGoing)) {
        var tp = clamp((y + vh * 0.6 - L.tlTop) / Math.max(1, L.tlH), 0, 1);
        tlFill.style.transform = 'scaleY(' + tp.toFixed(4) + ')';
      }

      /* --- work: vertical scroll drives horizontal track; cards zoom near centre --- */
      if (work && track && L.workDist > 0 && y > L.workTop - vh && y < L.workTop + L.workDist * WORK_STRETCH + vh) {
        var wp = clamp((y - L.workTop) / (L.workDist * WORK_STRETCH), 0, 1);
        var xOff = -wp * L.workDist;
        track.style.transform = 'translate3d(' + xOff.toFixed(1) + 'px,0,0)';
        if (workBar) workBar.style.transform = 'scaleX(' + wp.toFixed(4) + ')';
        L.cards.forEach(function (c) {
          var center = c.left + c.w / 2 + xOff;
          var d = (center - vw / 2) / vw;
          var ad = Math.min(Math.abs(d), 1);
          var sc = 1 - ad * 0.16;
          c.el.style.transform = 'translate3d(0,' + (ad * 46 * calm).toFixed(1) + 'px,0) rotate(' + (d * 6 * calm).toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ') skewX(' + (-skew * 0.6).toFixed(2) + 'deg)';
        });
      }

      /* --- marquees: move with scroll, wobble with scroll speed --- */
      L.marq.forEach(function (m) {
        if (y + vh < m.top - 50 || y > m.top + m.h + 50 || !m.w) return;
        var off = ((y * (PHONE ? 0.25 : 0.45)) % m.w + m.w) % m.w;
        var mx = m.dir > 0 ? -off : off - m.w;
        m.inner.style.transform = 'translate3d(' + mx.toFixed(1) + 'px,0,0) skewX(' + (-skew * m.dir).toFixed(2) + 'deg)';
      });
    }

    /* --- cursor blob: springy follow, stretches along its motion --- */
    if (cursorBlob && finePointer && !RM && ptr.has) {
      var dx = ptr.x - cur.x, dy = ptr.y - cur.y;
      cur.x += dx * 0.2;
      cur.y += dy * 0.2;
      var speed = Math.min(Math.hypot(dx, dy) / 120, 0.6);
      var ang = Math.atan2(dy, dx) * 180 / Math.PI;
      cursorBlob.style.transform = 'translate3d(' + cur.x.toFixed(1) + 'px,' + cur.y.toFixed(1) + 'px,0) rotate(' + ang.toFixed(1) + 'deg) scale(' + (1 + speed).toFixed(3) + ',' + (1 - speed * 0.5).toFixed(3) + ')';
      if (Math.abs(dx) + Math.abs(dy) > 0.3) keepGoing = true;
    }

    dirty = false;
    if (keepGoing) requestAnimationFrame(frame);
    else running = false;
  }

  /* ------------------------------------------------------------------ */
  /* Resize / motion preference changes                                   */
  /* ------------------------------------------------------------------ */
  function resetInline() {
    $$('.hero__title .ch, .hero__meta, .hero__hi, .scroll-cue, .stat, .work__track, .card, .marquee__inner, .timeline__line span').forEach(function (el) {
      el.style.transform = ''; el.style.opacity = ''; el.style.visibility = '';
    });
  }
  var resizeT;
  window.addEventListener('resize', function () {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () {
      // ignore the small height changes caused by the mobile URL bar
      if (window.innerWidth !== lastW || Math.abs(window.innerHeight - lastH) > 160) { layout(); kick(); }
    }, 120);
  });
  window.addEventListener('load', function () { layout(); kick(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { layout(); kick(); });
  function onMotionChange() { RM = mqReduce.matches; resetInline(); layout(); kick(); }
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', onMotionChange);
  else if (mqReduce.addListener) mqReduce.addListener(onMotionChange);

  layout();
  kick();

  /* ------------------------------------------------------------------ */
  /* Dark mode wipe: the new theme spreads from the switch like paint      */
  /* ------------------------------------------------------------------ */
  var toggle = $('.theme-toggle');
  var BG = { light: '#faf8ff', dark: '#0b0a12' };

  function currentTheme() { return doc.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function labelToggle() {
    if (toggle) toggle.setAttribute('aria-label', currentTheme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }
  function applyTheme(t) {
    doc.setAttribute('data-theme', t);
    try { localStorage.setItem('theme', t); } catch (e) {}
    labelToggle();
  }

  // An organic, wobbly circle that settles into a clean edge as it spreads
  function paintFrames(x, y, w, h) {
    var R = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
    var K = 16, PTS = 44;
    var s1 = Math.random() * 6.28, s2 = Math.random() * 6.28, s3 = Math.random() * 6.28;
    var frames = [];
    for (var k = 0; k <= K; k++) {
      var t = k / K;
      var r = R * 1.15 * t;
      var amp = 0.2 * (1 - t) + 0.02;
      var pts = [];
      for (var j = 0; j < PTS; j++) {
        var a = j / PTS * Math.PI * 2;
        var n = Math.sin(a * 3 + s1 + t * 5) * 0.5 + Math.sin(a * 5 + s2 - t * 7) * 0.3 + Math.sin(a * 9 + s3 + t * 11) * 0.2;
        var rr = Math.max(0, r * (1 + n * amp));
        pts.push((x + Math.cos(a) * rr).toFixed(1) + 'px ' + (y + Math.sin(a) * rr).toFixed(1) + 'px');
      }
      frames.push({ clipPath: 'polygon(' + pts.join(',') + ')' });
    }
    return frames;
  }

  var switching = false;
  function switchTheme() {
    if (switching) return;
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    var rect = toggle.getBoundingClientRect();
    var x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    var w = window.innerWidth, h = window.innerHeight;
    var opts = { duration: /[?&]wipe=slow/.test(location.search) ? 12000 : 1100, easing: 'cubic-bezier(.6,0,.25,1)', fill: 'both' };

    if (RM || !Element.prototype.animate) { applyTheme(next); return; }

    switching = true;
    if (document.startViewTransition) {
      var vt = document.startViewTransition(function () { applyTheme(next); });
      vt.ready.then(function () {
        opts.pseudoElement = '::view-transition-new(root)';
        doc.animate(paintFrames(x, y, w, h), opts);
      }).catch(function () {});
      vt.finished.then(function () { switching = false; }, function () { switching = false; });
      return;
    }

    // Fallback: paint a layer in the new background colour, then swap the theme underneath
    var layer = document.createElement('div');
    layer.className = 'wipe-fallback';
    layer.style.background = BG[next];
    document.body.appendChild(layer);
    var anim = layer.animate(paintFrames(x, y, w, h), opts);
    anim.onfinish = function () {
      applyTheme(next);
      var fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: 'ease-out', fill: 'forwards' });
      fade.onfinish = function () { layer.remove(); switching = false; };
    };
  }

  if (toggle) {
    labelToggle();
    toggle.addEventListener('click', function () { wobble(toggle); switchTheme(); });
  }
  // Follow the system setting until the visitor picks one
  var mqDark = window.matchMedia('(prefers-color-scheme: dark)');
  function onSystemTheme(e) {
    var stored = null;
    try { stored = localStorage.getItem('theme'); } catch (err) {}
    if (!stored) { doc.setAttribute('data-theme', e.matches ? 'dark' : 'light'); labelToggle(); }
  }
  if (mqDark.addEventListener) mqDark.addEventListener('change', onSystemTheme);

  // Back to top: the header is fixed, so a plain #top jump can do nothing; scroll the page itself
  var mqCalm = window.matchMedia('(prefers-reduced-motion: reduce)');
  Array.prototype.forEach.call(document.querySelectorAll('a[href="#top"]'), function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      window.scrollTo({ top: 0, left: 0, behavior: mqCalm.matches ? 'auto' : 'smooth' });
      if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    });
  });
})();
