/* Exploded view: an engineered, isometric teardown of a document AI platform.
   Each layer is drawn once, in fine detail, to its own offscreen canvas; scrolling
   only moves those bitmaps along one clean vertical axis, so it stays smooth on phones. */
(function () {
  'use strict';

  var section = document.querySelector('.explode');
  if (!section) return;
  var canvas = section.querySelector('.explode__canvas');
  var head = section.querySelector('.explode__head');
  var headBottom = 0; // px from the canvas top to the bottom of the heading
  var ctx = canvas.getContext('2d');
  var doc = document.documentElement;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  var LAYERS = [ // bottom to top
    { key: 'cloud', name: 'Cloud', tech: 'GCP · AWS · 99.99% uptime', head: 12 },
    { key: 'k8s', name: 'Orchestration', tech: 'Kubernetes · autoscaling', head: 8 },
    { key: 'containers', name: 'Containers', tech: 'Docker', head: 16 },
    { key: 'bus', name: 'Event bus', tech: 'RabbitMQ orchestration', head: 8 },
    { key: 'services', name: 'Services', tech: 'Python · FastAPI microservices', head: 18 },
    { key: 'ai', name: 'Generative AI', tech: 'RAG · vector DBs · LLMs', head: 44 },
    { key: 'docs', name: 'Documents', tech: '10M+ processed daily', head: 30 }
  ];

  var DPR = 1, W = 0, H = 0, S = 0, T = 0, mobile = false, parts = 0;
  var pal = null, fontFamily = 'system-ui, sans-serif';
  var particles = [];
  var running = false, lastT = 0;

  /* ---------------- helpers ---------------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rng(seed) { // mulberry32: same drawing every time
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function parse(c) {
    c = (c || '').trim();
    if (c[0] === '#') {
      if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
      return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)];
    }
    var m = c.match(/[\d.]+/g);
    return m ? [+m[0], +m[1], +m[2]] : [128, 128, 128];
  }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function rgba(c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a == null ? 1 : a) + ')'; }
  function easeOutBack(t) { var c1 = 0.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  function smooth(t) { return t * t * (3 - 2 * t); }

  function readPalette() {
    var cs = getComputedStyle(doc);
    var dark = doc.getAttribute('data-theme') === 'dark';
    var surf = parse(cs.getPropertyValue('--surface'));
    var surf2 = parse(cs.getPropertyValue('--surface-2'));
    var text = parse(cs.getPropertyValue('--text'));
    var black = [0, 0, 0];
    fontFamily = cs.getPropertyValue('--font') || fontFamily;
    pal = {
      dark: dark,
      text: text,
      top: dark ? mix(surf2, text, 0.05) : mix(surf, surf2, 0.4),
      left: mix(surf, black, dark ? 0.35 : 0.1),
      right: mix(surf, black, dark ? 0.5 : 0.2),
      paper: dark ? mix(surf2, text, 0.1) : [255, 255, 255],
      acc: parse(cs.getPropertyValue('--c1')),
      acc2: parse(cs.getPropertyValue('--c2')),
      acc3: parse(cs.getPropertyValue('--c4'))
    };
  }

  /* ---------------- isometric drawing on a layer bitmap ---------------- */
  function Layer(def) {
    this.def = def;
    this.pad = 8;
    this.head = Math.round(def.head * (S / 520));
    this.w = S + this.pad * 2;
    this.h = this.pad * 2 + this.head + S / 2 + T;
    this.ox = this.pad + S / 2;
    this.oy = this.pad + this.head;
    this.c = document.createElement('canvas');
    this.c.width = Math.ceil(this.w * DPR);
    this.c.height = Math.ceil(this.h * DPR);
    this.g = this.c.getContext('2d');
    this.g.scale(DPR, DPR);
  }
  Layer.prototype.p = function (u, v, z) {
    return [this.ox + (u - v) * S / 2, this.oy + (u + v) * S / 4 - (z || 0)];
  };
  Layer.prototype.poly = function (pts, fill, stroke, lw) {
    var g = this.g;
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 0.6; g.stroke(); }
  };
  Layer.prototype.line = function (a, b, stroke, lw) {
    var g = this.g;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]);
    g.strokeStyle = stroke; g.lineWidth = lw || 0.6; g.stroke();
    parts++;
  };
  Layer.prototype.box = function (u, v, du, dv, h, top, stroke, z0) {
    var p = this.p.bind(this), z = z0 || 0;
    this.poly([p(u, v + dv, z), p(u + du, v + dv, z), p(u + du, v + dv, z + h), p(u, v + dv, z + h)], rgba(pal.left), stroke);
    this.poly([p(u + du, v + dv, z), p(u + du, v, z), p(u + du, v, z + h), p(u + du, v + dv, z + h)], rgba(pal.right), stroke);
    this.poly([p(u, v, z + h), p(u + du, v, z + h), p(u + du, v + dv, z + h), p(u, v + dv, z + h)], top || rgba(pal.top), stroke);
    parts++;
  };
  Layer.prototype.dot = function (u, v, z, r, fill) {
    var q = this.p(u, v, z);
    this.g.fillStyle = fill;
    this.g.fillRect(q[0] - r / 2, q[1] - r / 2, r, r);
    parts++;
  };
  Layer.prototype.slab = function () {
    var p = this.p.bind(this);
    var edge = rgba(pal.text, 0.32), fine = rgba(pal.text, 0.12);
    this.poly([p(0, 1, 0), p(1, 1, 0), p(1, 1, -T), p(0, 1, -T)], rgba(pal.left), edge);
    this.poly([p(1, 1, 0), p(1, 0, 0), p(1, 0, -T), p(1, 1, -T)], rgba(pal.right), edge);
    this.poly([p(0, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0, 1, 0)], rgba(pal.top), edge, 0.8);
    // inset border and registration ticks
    var k = 0.025;
    this.poly([p(k, k, 0), p(1 - k, k, 0), p(1 - k, 1 - k, 0), p(k, 1 - k, 0)], null, fine, 0.6);
    var corners = [[k, k], [1 - k, k], [1 - k, 1 - k], [k, 1 - k]];
    var self = this;
    corners.forEach(function (c) {
      self.line(p(c[0] - 0.012, c[1], 0), p(c[0] + 0.012, c[1], 0), rgba(pal.acc, 0.8), 0.8);
      self.line(p(c[0], c[1] - 0.012, 0), p(c[0], c[1] + 0.012, 0), rgba(pal.acc, 0.8), 0.8);
    });
    parts += 3;
  };

  /* ---------------- layer artwork ---------------- */
  var ART = {
    cloud: function (L, r) {
      var n = mobile ? 15 : 24, cell = 0.92 / n, f = 0.66;
      var fine = rgba(pal.text, 0.07);
      for (var i = 0; i <= n; i++) {
        L.line(L.p(0.04 + i * cell, 0.04, 0), L.p(0.04 + i * cell, 0.96, 0), fine, 0.5);
        L.line(L.p(0.04, 0.04 + i * cell, 0), L.p(0.96, 0.04 + i * cell, 0), fine, 0.5);
      }
      var edge = rgba(pal.text, 0.16);
      for (var v = 0; v < n; v++) {
        for (var u = 0; u < n; u++) {
          if (r() < 0.06) continue;
          var h = (3 + Math.floor(r() * 4)) * (S / 520);
          var uu = 0.04 + u * cell + cell * (1 - f) / 2, vv = 0.04 + v * cell + cell * (1 - f) / 2;
          L.box(uu, vv, cell * f, cell * f, h, null, edge);
          var lit = r();
          L.dot(uu + cell * f * 0.3, vv + cell * f * 0.5, h, 1.4, lit < 0.18 ? rgba(pal.acc3, 0.95) : rgba(pal.text, 0.25));
          L.dot(uu + cell * f * 0.65, vv + cell * f * 0.5, h, 1.4, lit > 0.9 ? rgba(pal.acc, 0.95) : rgba(pal.text, 0.18));
        }
      }
    },
    k8s: function (L, r) {
      var n = 4, gap = 0.035, sz = (0.92 - gap * (n - 1)) / n;
      var pods = mobile ? 6 : 9;
      for (var v = 0; v < n; v++) {
        for (var u = 0; u < n; u++) {
          var uu = 0.04 + u * (sz + gap), vv = 0.04 + v * (sz + gap);
          var hh = 3 * (S / 520);
          L.box(uu, vv, sz, sz, hh, null, rgba(pal.text, 0.25));
          var pc = sz / (pods + 1);
          for (var j = 1; j <= pods; j++) {
            for (var i = 1; i <= pods; i++) {
              var x = r();
              var c = x < 0.16 ? rgba(pal.acc, 0.95) : x < 0.2 ? rgba(pal.acc2, 0.9) : rgba(pal.text, x < 0.85 ? 0.32 : 0.1);
              L.dot(uu + i * pc, vv + j * pc, hh, mobile ? 1.6 : 1.8, c);
            }
          }
        }
      }
    },
    containers: function (L, r) {
      var rows = mobile ? 8 : 12, cols = mobile ? 10 : 15;
      var du = 0.9 / cols, dv = 0.9 / rows;
      var edge = rgba(pal.text, 0.2);
      for (var v = 0; v < rows; v++) {
        for (var u = 0; u < cols; u++) {
          if (r() < 0.12) continue;
          var uu = 0.05 + u * du, vv = 0.05 + v * dv;
          var h = 6 * (S / 520);
          var x = r();
          var top = x < 0.1 ? rgba(mix(pal.top, pal.acc, 0.55)) : null;
          L.box(uu, vv, du * 0.82, dv * 0.7, h, top, edge);
          L.line(L.p(uu + du * 0.1, vv + dv * 0.35, h), L.p(uu + du * 0.72, vv + dv * 0.35, h), rgba(pal.text, 0.18), 0.5);
          if (r() < 0.35) {
            L.box(uu, vv, du * 0.82, dv * 0.7, h, x > 0.92 ? rgba(mix(pal.top, pal.acc2, 0.45)) : null, edge, h);
          }
        }
      }
    },
    bus: function (L) {
      var lanes = 6, edge = rgba(pal.text, 0.22), tick = rgba(pal.text, 0.14);
      for (var k = 0; k < lanes; k++) {
        var v = 0.12 + k * 0.14;
        L.poly([L.p(0.05, v, 0), L.p(0.95, v, 0), L.p(0.95, v + 0.06, 0), L.p(0.05, v + 0.06, 0)], rgba(mix(pal.top, pal.text, 0.04)), edge, 0.6);
        for (var u = 0.06; u < 0.95; u += mobile ? 0.03 : 0.015) {
          L.line(L.p(u, v, 0), L.p(u, v + 0.012, 0), tick, 0.5);
        }
        L.dot(0.035, v + 0.03, 0, 3, rgba(pal.acc, 0.9));
        L.dot(0.965, v + 0.03, 0, 3, rgba(pal.acc2, 0.9));
      }
    },
    services: function (L, r) {
      var cols = 4, rows = 3, du = 0.16, dv = 0.2;
      var gu = (0.9 - cols * du) / (cols - 1), gv = (0.88 - rows * dv) / (rows - 1);
      var blocks = [];
      for (var j = 0; j < rows; j++) for (var i = 0; i < cols; i++) blocks.push([0.05 + i * (du + gu), 0.06 + j * (dv + gv)]);
      // copper-like traces between services, drawn first so blocks sit on top
      var tr = rgba(pal.acc, 0.5), via = rgba(pal.acc, 0.9);
      var nTr = mobile ? 40 : 90;
      for (var t = 0; t < nTr; t++) {
        var a = blocks[Math.floor(r() * blocks.length)], b = blocks[Math.floor(r() * blocks.length)];
        if (a === b) continue;
        var off = (r() - 0.5) * 0.12;
        var ax = a[0] + du / 2 + off * 0.5, ay = a[1] + dv / 2 + off, bx = b[0] + du / 2 - off * 0.5, by = b[1] + dv / 2 - off;
        var mx = ax + (bx - ax) * (0.3 + r() * 0.4);
        L.line(L.p(ax, ay, 0), L.p(mx, ay, 0), tr, 0.7);
        L.line(L.p(mx, ay, 0), L.p(mx, by, 0), tr, 0.7);
        L.line(L.p(mx, by, 0), L.p(bx, by, 0), tr, 0.7);
        L.dot(mx, ay, 0, 2, via); L.dot(mx, by, 0, 2, via);
      }
      var h = 13 * (S / 520), edge = rgba(pal.text, 0.3);
      blocks.forEach(function (bl) {
        L.box(bl[0], bl[1], du, dv, h, null, edge);
        for (var k = 0; k < 6; k++) {
          var vv = bl[1] + dv * (0.2 + k * 0.11);
          L.line(L.p(bl[0] + du * 0.15, vv, h), L.p(bl[0] + du * (0.35 + r() * 0.5), vv, h), rgba(pal.text, 0.22), 0.6);
        }
        L.dot(bl[0] + du * 0.85, bl[1] + dv * 0.2, h, 2.2, rgba(pal.acc3, 0.95));
        for (var q = 0; q < 5; q++) L.dot(bl[0] + du * (0.15 + q * 0.17), bl[1] + dv, h * 0.5, 1.6, rgba(pal.text, 0.4));
      });
    },
    ai: function (L, r) {
      var g = L.g, grid = rgba(pal.text, 0.06);
      for (var i = 0; i <= 20; i++) {
        L.line(L.p(0.04 + i * 0.046, 0.04, 0), L.p(0.04 + i * 0.046, 0.96, 0), grid, 0.5);
        L.line(L.p(0.04, 0.04 + i * 0.046, 0), L.p(0.96, 0.04 + i * 0.046, 0), grid, 0.5);
      }
      var clusters = [];
      for (var c = 0; c < 8; c++) clusters.push({ u: 0.18 + r() * 0.64, v: 0.18 + r() * 0.64, z: (10 + r() * 26) * (S / 520), s: 0.04 + r() * 0.05, t: r() });
      function gauss() { return (r() + r() + r() + r() - 2) / 2; }
      var N = mobile ? 4200 : 11000, pts = [];
      for (var n = 0; n < N; n++) {
        var cl = clusters[n % clusters.length];
        var u = clamp(cl.u + gauss() * cl.s * 2.2, 0.05, 0.95), v = clamp(cl.v + gauss() * cl.s * 2.2, 0.05, 0.95);
        var z = Math.max(1, cl.z + gauss() * 10 * (S / 520));
        pts.push([u, v, z, cl.t]);
      }
      // nearest-ish links inside clusters
      var link = rgba(pal.acc, 0.09);
      for (var k = 0; k < (mobile ? 260 : 700); k++) {
        var ai = Math.floor(r() * N), a = pts[ai], b = pts[(ai + clusters.length * (1 + Math.floor(r() * 6))) % N];
        var dist = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
        if (dist < 0.08) L.line(L.p(a[0], a[1], a[2]), L.p(b[0], b[1], b[2]), link, 0.5);
      }
      // faint shadow of the cloud on the slab
      pts.forEach(function (q, i) {
        if (i % 6) return;
        L.dot(q[0], q[1], 0, 1, rgba(pal.text, 0.06));
      });
      pts.sort(function (a, b) { return (a[0] + a[1]) - (b[0] + b[1]); });
      pts.forEach(function (q) {
        var col = mix(pal.acc, pal.acc2, q[3]);
        L.dot(q[0], q[1], q[2], mobile ? 1.3 : 1.2, rgba(col, 0.75));
      });
      g.globalAlpha = 1;
    },
    docs: function (L, r) {
      var sheets = 14, k = S / 520;
      var edge = rgba(pal.text, 0.25);
      // thumbnails of queued documents around the edge
      var tn = mobile ? 7 : 11, ts = 0.92 / tn;
      for (var j = 0; j < tn; j++) {
        for (var i = 0; i < tn; i++) {
          var uu = 0.04 + i * ts, vv = 0.04 + j * ts;
          if (uu > 0.16 && uu < 0.78 && vv > 0.1 && vv < 0.84) continue;
          L.box(uu + ts * 0.15, vv + ts * 0.1, ts * 0.7, ts * 0.8, 1.2 * k, rgba(pal.paper), edge);
          for (var l = 0; l < 3; l++) {
            L.line(L.p(uu + ts * 0.25, vv + ts * (0.28 + l * 0.18), 1.2 * k), L.p(uu + ts * (0.4 + r() * 0.35), vv + ts * (0.28 + l * 0.18), 1.2 * k), rgba(pal.text, 0.25), 0.5);
          }
        }
      }
      // the main stack of pages
      var u0 = 0.24, v0 = 0.14, du = 0.5, dv = 0.66;
      for (var s = 0; s < sheets; s++) {
        var z = s * 1.6 * k, o = (sheets - s) * 0.003;
        L.poly([L.p(u0 + o, v0 - o, z), L.p(u0 + du + o, v0 - o, z), L.p(u0 + du + o, v0 + dv - o, z), L.p(u0 + o, v0 + dv - o, z)], rgba(pal.paper), edge, 0.6);
        parts++;
      }
      var zt = (sheets - 1) * 1.6 * k;
      var txt = rgba(pal.text, 0.4);
      // header block
      L.poly([L.p(u0 + 0.04, v0 + 0.04, zt), L.p(u0 + 0.22, v0 + 0.04, zt), L.p(u0 + 0.22, v0 + 0.09, zt), L.p(u0 + 0.04, v0 + 0.09, zt)], rgba(pal.text, 0.5));
      for (var row = 0; row < 26; row++) {
        var vv2 = v0 + 0.13 + row * 0.019;
        if (vv2 > v0 + dv - 0.04) break;
        var len = row % 7 === 6 ? 0.18 : 0.3 + r() * 0.14;
        L.line(L.p(u0 + 0.04, vv2, zt), L.p(u0 + 0.04 + len, vv2, zt), txt, 0.7);
      }
      // OCR detection boxes
      var ocr = rgba(pal.acc2, 0.9);
      [[0.03, 0.03, 0.2, 0.07], [0.03, 0.12, 0.42, 0.1], [0.03, 0.36, 0.3, 0.12], [0.03, 0.55, 0.44, 0.06]].forEach(function (b) {
        L.poly([L.p(u0 + b[0], v0 + b[1], zt), L.p(u0 + b[0] + b[2], v0 + b[1], zt), L.p(u0 + b[0] + b[2], v0 + b[1] + b[3], zt), L.p(u0 + b[0], v0 + b[1] + b[3], zt)], rgba(pal.acc2, 0.06), ocr, 0.9);
        parts++;
      });
    }
  };

  /* ---------------- build ---------------- */
  var layers = [];
  function build() {
    var rect = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(rect.width));
    H = Math.max(1, Math.round(rect.height));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    mobile = W < 700;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);

    // offsets ignore the heading's own scroll transform; the canvas sits at the panel's top
    headBottom = head && !mqReduce.matches ? head.offsetTop + head.offsetHeight : 0;

    // slab size: leave room on the right for callouts, and make sure the exploded stack
    // fits the full panel height with gaps of at least ~36% of a slab's depth
    S = W < 440 ? W * 0.52 : mobile ? W * 0.58 : Math.min(W * 0.42, 620);
    T = Math.max(5, S * 0.024);
    var fitS = 2 * (H - 128 - 6 * T) / (1 + 6 * 0.36);
    S = Math.max(140, Math.min(S, fitS));
    T = Math.max(5, S * 0.024);

    readPalette();
    parts = 0;
    layers = LAYERS.map(function (def, i) {
      var L = new Layer(def);
      L.slab();
      ART[def.key](L, rng(1000 + i * 77));
      return L;
    });

    // live messages on the event bus
    var r = rng(7);
    particles = [];
    var per = mobile ? 14 : 30;
    for (var k = 0; k < 6; k++) {
      for (var n = 0; n < per; n++) {
        particles.push({ lane: k, u: r(), sp: (0.05 + r() * 0.08) * (k % 2 ? -1 : 1), len: 0.012 + r() * 0.02, c: r() });
      }
    }
    parts += particles.length;
    draw(true);
  }

  /* ---------------- scroll state ---------------- */
  // On phones a fling moves the page very fast, so ease the animation toward the scroll position
  var mqPhone = window.matchMedia('(max-width: 720px)');
  var SP = -1, spT = 0;
  function smoothP(raw) {
    var now = performance.now();
    if (!mqPhone.matches || SP < 0 || now - spT > 250) { SP = raw; spT = now; return raw; }
    var k = 1 - Math.pow(0.88, (now - spT) / 16.7); // about 12% of the gap per frame
    spT = now;
    SP += (raw - SP) * k;
    if (Math.abs(raw - SP) < 0.0004) SP = raw;
    return SP;
  }
  function settling(raw) { return SP >= 0 && Math.abs(raw - SP) > 0.0004; }
  function progress() {
    var r = section.getBoundingClientRect();
    var range = Math.max(1, section.offsetHeight - (window.innerHeight || H));
    return { p: clamp(-r.top / range, 0, 1), visible: r.top < window.innerHeight && r.bottom > 0 };
  }

  // e[k]: how far layer k has lifted from the one below (0 = assembled, 1 = fully exploded)
  function explodeAmounts(P) {
    var e = [0];
    for (var k = 1; k < LAYERS.length; k++) {
      var val;
      if (P < 0.7) {
        var a = clamp((P - 0.08) / 0.42, 0, 1);
        var d = (LAYERS.length - 1 - k) / (LAYERS.length - 1) * 0.35; // top layers lift first
        var t = clamp((a - d) / 0.65, 0, 1);
        val = t <= 0 ? 0 : easeOutBack(t);
      } else {
        var b = clamp((P - 0.7) / 0.22, 0, 1);
        var d2 = (k - 1) / (LAYERS.length - 1) * 0.3; // bottom closes first
        var c = clamp((b - d2) / 0.7, 0, 1);
        val = 1 - easeOutBack(c);
      }
      e.push(clamp(val, -0.06, 1.08));
    }
    return e;
  }

  function draw(force, dt) {
    if (!layers.length) return;
    var reduce = mqReduce.matches;
    var st = progress();
    var P = reduce ? 0 : smoothP(st.p);
    var e = explodeAmounts(P);

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var gapMax = Math.max(18, Math.min((H - 128 - S / 2 - 6 * T) / 6, S * 0.34));
    var lift = [0], total = 0;
    for (var k = 1; k < LAYERS.length; k++) { total += T + gapMax * e[k]; lift.push(total); }
    var stackH = total + S / 2 + T;
    var eAvg = 0; for (k = 1; k < e.length; k++) eAvg += clamp(e[k], 0, 1); eAvg /= (e.length - 1);

    // the heading steps aside while the parts are apart, so the drawing gets the whole panel
    var away = reduce ? 0 : clamp(eAvg * 2.2, 0, 1);
    if (head && !reduce) {
      head.style.opacity = (1 - away).toFixed(3);
      head.style.transform = 'translate3d(0,' + (-away * 40).toFixed(1) + 'px,0) scale(' + (1 - away * 0.06).toFixed(3) + ')';
    } else if (head) { head.style.opacity = ''; head.style.transform = ''; }
    var top0 = headBottom + 12, top1 = 90, bot = H - 34; // top1 clears the floating nav
    var areaTop = top0 + (top1 - top0) * away;
    var midY = (areaTop + bot) / 2;
    var cx = W < 440 ? W * 0.34 : mobile ? W * 0.38 : W * 0.41;
    var bottomY = midY + stackH / 2 - S / 2 - T; // y of the bottom slab's top corner

    // alignment axes through the four corners (only visible when apart)
    if (eAvg > 0.02) {
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = rgba(pal.text, 0.22 * eAvg);
      ctx.lineWidth = 0.8;
      var yTop = bottomY - lift[LAYERS.length - 1];
      [[-S / 2, S / 4], [0, 0], [S / 2, S / 4], [0, S / 2]].forEach(function (c) {
        ctx.beginPath();
        ctx.moveTo(cx + c[0], yTop + c[1] - 10);
        ctx.lineTo(cx + c[0], bottomY + c[1] + T + 10);
        ctx.stroke();
      });
      ctx.restore();
    }

    // slabs, bottom to top
    for (k = 0; k < layers.length; k++) {
      var L = layers[k];
      var y = bottomY - lift[k];
      ctx.drawImage(L.c, cx - L.ox, y - L.oy, L.w, L.h);
      if (L.def.key === 'bus') drawParticles(cx, y, dt || 0, reduce);
    }

    // callouts with leader lines
    var labelX = cx + S / 2 + (mobile ? 14 : 48);
    var fsName = mobile ? 10.5 : 12.5, fsTech = mobile ? 9.5 : 11.5;
    var minGap = fsName + fsTech + 12;
    // label rows never overlap: walk bottom-up and keep each row at least minGap above the last
    var rows = [], prev = Infinity;
    for (k = 0; k < layers.length; k++) {
      var ayk = bottomY - lift[k] + (0.82 + 0.3) * S / 4;
      var ly = Math.min(ayk, prev - minGap);
      rows.push(ly); prev = ly;
    }
    for (k = 0; k < layers.length; k++) {
      var a = clamp((k === 0 ? eAvg : e[k]) * 2.4 - 1.3, 0, 1);
      if (a <= 0 || reduce) continue;
      var yk = bottomY - lift[k];
      var ax = cx + (0.82 - 0.3) * S / 2, ay0 = yk + (0.82 + 0.3) * S / 4, ay = rows[k];
      ctx.globalAlpha = a;
      ctx.strokeStyle = rgba(pal.text, 0.55);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(ax, ay0);
      var elbow = labelX - (mobile ? 10 : 22);
      ctx.lineTo(elbow, ay0);
      ctx.lineTo(elbow + (ay === ay0 ? 0 : 8), ay);
      ctx.lineTo(labelX - 6, ay);
      ctx.stroke();
      ctx.fillStyle = rgba(pal.acc2);
      ctx.beginPath(); ctx.arc(ax, ay0, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = rgba(pal.text);
      ctx.font = '700 ' + fsName + 'px ' + fontFamily;
      ctx.textBaseline = 'alphabetic';
      var num = '0' + (LAYERS.length - k);
      ctx.fillStyle = rgba(pal.acc);
      ctx.fillText(num, labelX, ay + 4);
      var nw = ctx.measureText(num + '  ').width;
      ctx.fillStyle = rgba(pal.text);
      ctx.fillText(LAYERS[k].name.toUpperCase(), labelX + nw, ay + 4);
      ctx.font = '500 ' + fsTech + 'px ' + fontFamily;
      ctx.fillStyle = rgba(pal.text, 0.6);
      var tech = LAYERS[k].tech;
      var room = W - labelX - 8;
      while (ctx.measureText(tech).width > room && tech.indexOf(' · ') > 0) tech = tech.slice(0, tech.lastIndexOf(' · '));
      if (ctx.measureText(tech).width <= room) ctx.fillText(tech, labelX, ay + 4 + fsTech + 5);
      ctx.globalAlpha = 1;
    }

    // drawing caption
    ctx.font = '600 ' + (mobile ? 9.5 : 11) + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = rgba(pal.text, 0.45);
    ctx.textAlign = 'center';
    ctx.fillText('FIG. 01 · DOCUMENT AI PLATFORM · ' + parts.toLocaleString('en-US') + ' PARTS', W / 2, H - 12);
    ctx.textAlign = 'left';
  }

  function drawParticles(cx, y, dt, reduce) {
    var hh = 2.5 * (S / 520);
    function p(u, v) { return [cx + (u - v) * S / 2, y + (u + v) * S / 4 - hh]; }
    ctx.lineWidth = mobile ? 1.6 : 1.8;
    ctx.lineCap = 'round';
    for (var i = 0; i < particles.length; i++) {
      var q = particles[i];
      if (!reduce) { q.u += q.sp * dt; if (q.u > 1) q.u -= 1; if (q.u < 0) q.u += 1; }
      var u = 0.06 + q.u * 0.86, v = 0.12 + q.lane * 0.14 + 0.03;
      var a = p(u, v), b = p(u + q.len * (q.sp > 0 ? -1 : 1), v);
      ctx.strokeStyle = rgba(q.c < 0.5 ? pal.acc : pal.acc2, 0.9);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  /* ---------------- loop ---------------- */
  function loop(now) {
    var st = progress();
    if (!st.visible && !settling(st.p)) { running = false; return; }
    var dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0;
    lastT = now;
    draw(false, dt);
    if (mqReduce.matches) { running = false; return; }
    requestAnimationFrame(loop);
  }
  function kick() {
    if (running) return;
    running = true; lastT = 0;
    requestAnimationFrame(loop);
  }
  window.addEventListener('scroll', kick, { passive: true });

  var lastW = 0, lastH = 0, rt;
  function maybeRebuild() {
    var r = canvas.getBoundingClientRect();
    if (Math.abs(r.width - lastW) > 2 || Math.abs(r.height - lastH) > 40) {
      lastW = r.width; lastH = r.height;
      build();
    }
    kick();
  }
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(maybeRebuild, 150); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { draw(true); });

  // Redraw in the new colours as soon as the theme changes (before the wipe's snapshot)
  new MutationObserver(function () { if (layers.length) build(); }).observe(doc, { attributes: true, attributeFilter: ['data-theme'] });
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', function () { if (layers.length) build(); kick(); });

  // Build lazily, just before the section scrolls into view
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (en) {
      if (en[0].isIntersecting) {
        if (!layers.length) { var r = canvas.getBoundingClientRect(); lastW = r.width; lastH = r.height; build(); }
        kick();
      }
    }, { rootMargin: '600px 0px' });
    io.observe(section);
  } else {
    build(); kick();
  }
})();
