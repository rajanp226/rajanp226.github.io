/* Journey: a shaded 3D globe made of land dots. As you scroll, a plane carrying
   Rajan's name flies the great-circle route from Mumbai to Toronto, the camera
   follows it, and the globe zooms out mid-flight and in again for the landing.
   Only canvas drawing per frame; land dots are precomputed in land.js. */
(function () {
  'use strict';

  var section = document.querySelector('.journey');
  if (!section || !window.LAND_ROWS) return;
  var canvas = section.querySelector('.journey__canvas');
  var head = section.querySelector('.journey__head');
  var hud = section.querySelector('.journey__hud');
  var hudBar = section.querySelector('.hud__bar');
  var hudKm = section.querySelector('.hud__km');
  var hudState = section.querySelector('.hud__state');
  var ctx = canvas.getContext('2d');
  var doc = document.documentElement;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var RAD = Math.PI / 180;

  var FROM = { lat: 19.0896, lon: 72.8656, code: 'BOM', name: 'Mumbai' };
  var TO = { lat: 43.6777, lon: -79.6248, code: 'YYZ', name: 'Toronto' };
  var NAME = 'RAJAN';

  var DPR = 1, W = 0, H = 0, R0 = 0, mobile = false, headBottom = 0;
  var pal = null, fontFamily = 'system-ui, sans-serif';
  var running = false, built = false, lastState = '';

  /* ---------------- maths ---------------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function vec(lat, lon) {
    var a = lat * RAD, b = lon * RAD;
    return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
  }
  var A = vec(FROM.lat, FROM.lon), B = vec(TO.lat, TO.lon);
  var OMEGA = Math.acos(A[0] * B[0] + A[1] * B[1] + A[2] * B[2]);
  var DIST_KM = Math.round(OMEGA * 6371);
  function slerp(t) {
    var s = Math.sin(OMEGA), k0 = Math.sin((1 - t) * OMEGA) / s, k1 = Math.sin(t * OMEGA) / s;
    return [A[0] * k0 + B[0] * k1, A[1] * k0 + B[1] * k1, A[2] * k0 + B[2] * k1];
  }
  function toLatLon(v) { return [Math.asin(clamp(v[2], -1, 1)) / RAD, Math.atan2(v[1], v[0]) / RAD]; }

  // camera: (lat0, lon0) faces the viewer; returns view-space [x, y, z], z > 0 is the near side
  var cam = { sl: 0, cl: 1, so: 0, co: 1 };
  function setCam(lat0, lon0) {
    cam.sl = Math.sin(lat0 * RAD); cam.cl = Math.cos(lat0 * RAD);
    cam.so = Math.sin(lon0 * RAD); cam.co = Math.cos(lon0 * RAD);
  }
  function view(v) { // v is a world unit vector
    var x = v[1] * cam.co - v[0] * cam.so; // cos(lat) sin(lon - lon0)
    var c = v[0] * cam.co + v[1] * cam.so; // cos(lat) cos(lon - lon0)
    return [x, cam.cl * v[2] - cam.sl * c, cam.sl * v[2] + cam.cl * c];
  }

  /* ---------------- land dots ---------------- */
  var DX, DY, DZ, NDOTS = 0;
  (function () {
    var rows = window.LAND_ROWS, list = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], lat = r[0], cols = r[1], step = 360 / cols;
      for (var j = 2; j < r.length; j += 2) {
        for (var c = r[j]; c < r[j] + r[j + 1]; c++) list.push(vec(lat, -180 + (c + 0.5) * step));
      }
    }
    NDOTS = list.length;
    DX = new Float32Array(NDOTS); DY = new Float32Array(NDOTS); DZ = new Float32Array(NDOTS);
    for (var k = 0; k < NDOTS; k++) { DX[k] = list[k][0]; DY[k] = list[k][1]; DZ[k] = list[k][2]; }
  })();

  /* ---------------- colours ---------------- */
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
  function readPalette() {
    var cs = getComputedStyle(doc);
    var dark = doc.getAttribute('data-theme') === 'dark';
    var text = parse(cs.getPropertyValue('--text'));
    var bg = parse(cs.getPropertyValue('--bg'));
    var surf2 = parse(cs.getPropertyValue('--surface-2'));
    var c1 = parse(cs.getPropertyValue('--c1')), c2 = parse(cs.getPropertyValue('--c2'));
    fontFamily = cs.getPropertyValue('--font') || fontFamily;
    pal = {
      dark: dark, text: text, bg: bg, c1: c1, c2: c2,
      c3: parse(cs.getPropertyValue('--c3')), c4: parse(cs.getPropertyValue('--c4')),
      seaLit: dark ? mix(surf2, c1, 0.22) : mix([255, 255, 255], c1, 0.08),
      seaDark: dark ? mix(bg, c1, 0.04) : mix(surf2, c1, 0.22),
      land: dark ? mix(text, c1, 0.18) : mix(text, c1, 0.45),
      grid: text
    };
  }

  /* ---------------- layout ---------------- */
  function build() {
    var r = canvas.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    mobile = W < 720;
    headBottom = head && !mqReduce.matches ? head.offsetTop + head.offsetHeight : 0;
    var hudH = hud && !mqReduce.matches ? hud.offsetHeight + 30 : 0;
    var room = H - 90 - hudH;
    R0 = Math.min(W * (mobile ? 0.43 : 0.36), room * 0.46);
    readPalette();
    built = true;
    draw();
  }

  function progress() {
    var r = section.getBoundingClientRect();
    var range = Math.max(1, section.offsetHeight - (window.innerHeight || H));
    return { p: clamp(-r.top / range, 0, 1), visible: r.top < window.innerHeight && r.bottom > 0 };
  }

  /* ---------------- drawing ---------------- */
  var LIGHT = (function () { var l = [-0.45, 0.55, 0.7], n = Math.hypot(l[0], l[1], l[2]); return [l[0] / n, l[1] / n, l[2] / n]; })();
  var BUCKETS = 7;
  var bucketPaths = [];

  function drawGlobe(cx, cy, R) {
    // atmosphere
    var halo = ctx.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 1.22);
    halo.addColorStop(0, rgba(pal.c1, pal.dark ? 0.32 : 0.2));
    halo.addColorStop(0.45, rgba(pal.c2, pal.dark ? 0.08 : 0.05));
    halo.addColorStop(1, rgba(pal.c1, 0));
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.22, 0, Math.PI * 2); ctx.fill();

    // far-side land, faint, seen through the glass
    var i, x, y, z, v = [0, 0, 0];
    var s = mobile ? 1.1 : 1.35;
    ctx.fillStyle = rgba(pal.land, pal.dark ? 0.1 : 0.08);
    ctx.beginPath();
    for (i = 0; i < NDOTS; i++) {
      v[0] = DX[i]; v[1] = DY[i]; v[2] = DZ[i];
      var q = view(v);
      if (q[2] >= 0) continue;
      ctx.rect(cx - q[0] * R - s / 2, cy - q[1] * R - s / 2, s, s);
    }
    ctx.fill();

    // the sphere: lit from the upper left, darker toward the far edge
    var sea = ctx.createRadialGradient(cx + LIGHT[0] * R * 0.55, cy - LIGHT[1] * R * 0.55, R * 0.05, cx, cy, R * 1.02);
    sea.addColorStop(0, rgba(pal.seaLit, pal.dark ? 0.94 : 0.96));
    sea.addColorStop(1, rgba(pal.seaDark, pal.dark ? 0.97 : 0.96));
    ctx.fillStyle = sea;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    // graticule, near side only
    ctx.strokeStyle = rgba(pal.grid, pal.dark ? 0.07 : 0.08);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    var lat, lon, started;
    for (lon = -180; lon < 180; lon += 20) {
      started = false;
      for (lat = -80; lat <= 80; lat += 4) {
        var g = view(vec(lat, lon));
        if (g[2] < 0) { started = false; continue; }
        if (started) ctx.lineTo(cx + g[0] * R, cy - g[1] * R); else ctx.moveTo(cx + g[0] * R, cy - g[1] * R);
        started = true;
      }
    }
    for (lat = -60; lat <= 60; lat += 20) {
      started = false;
      for (lon = -180; lon <= 180; lon += 4) {
        var h = view(vec(lat, lon));
        if (h[2] < 0) { started = false; continue; }
        if (started) ctx.lineTo(cx + h[0] * R, cy - h[1] * R); else ctx.moveTo(cx + h[0] * R, cy - h[1] * R);
        started = true;
      }
    }
    ctx.stroke();

    // near-side land: brightness from the light, dots shrink toward the limb
    for (i = 0; i < BUCKETS; i++) bucketPaths[i] = new Path2D();
    var base = mobile ? 1.7 : 2.1;
    for (i = 0; i < NDOTS; i++) {
      v[0] = DX[i]; v[1] = DY[i]; v[2] = DZ[i];
      var p = view(v);
      z = p[2];
      if (z < 0) continue;
      var lit = clamp(p[0] * LIGHT[0] + p[1] * LIGHT[1] + z * LIGHT[2], 0, 1);
      var b = Math.min(BUCKETS - 1, (lit * BUCKETS) | 0);
      var sz = base * (0.45 + 0.55 * Math.sqrt(z)) * (R / 300 > 1.2 ? 1.2 : R / 300 < 0.7 ? 0.7 : R / 300);
      x = cx + p[0] * R; y = cy - p[1] * R;
      bucketPaths[b].rect(x - sz / 2, y - sz / 2, sz, sz);
    }
    for (i = 0; i < BUCKETS; i++) {
      ctx.fillStyle = rgba(pal.land, 0.22 + 0.78 * (i + 0.5) / BUCKETS);
      ctx.fill(bucketPaths[i]);
    }

    // rim light and a soft specular spot to round it off
    var rim = ctx.createRadialGradient(cx, cy, R * 0.82, cx, cy, R);
    rim.addColorStop(0, rgba(pal.c1, 0));
    rim.addColorStop(1, rgba(pal.c1, pal.dark ? 0.35 : 0.22));
    ctx.fillStyle = rim;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    var spec = ctx.createRadialGradient(cx - R * 0.38, cy - R * 0.42, 0, cx - R * 0.38, cy - R * 0.42, R * 0.55);
    spec.addColorStop(0, 'rgba(255,255,255,' + (pal.dark ? 0.08 : 0.35) + ')');
    spec.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = spec;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  }

  // project a point on the route at altitude h (fraction of the radius); null if hidden by the globe
  function routePoint(t, h, cx, cy, R) {
    var q = view(slerp(t)), k = 1 + h;
    var x = q[0] * k, y = q[1] * k;
    var hidden = q[2] < 0 && x * x + y * y < 1;
    return { x: cx + x * R, y: cy - y * R, z: q[2], hidden: hidden };
  }
  function alt(t) { return 0.2 * Math.sin(Math.PI * t); }

  function drawRoute(cx, cy, R, t) {
    var N = 140, i, a, prev = null;
    // ground track, dotted
    ctx.setLineDash([2, 5]);
    ctx.strokeStyle = rgba(pal.text, pal.dark ? 0.3 : 0.28);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (i = 0; i <= N; i++) {
      a = routePoint(i / N, 0, cx, cy, R);
      if (a.z < 0) { prev = null; continue; }
      if (prev) ctx.lineTo(a.x, a.y); else ctx.moveTo(a.x, a.y);
      prev = a;
    }
    ctx.stroke();
    // planned flight path, faint dashes at altitude
    ctx.setLineDash([5, 6]);
    ctx.strokeStyle = rgba(pal.text, pal.dark ? 0.22 : 0.2);
    ctx.beginPath(); prev = null;
    for (i = 0; i <= N; i++) {
      a = routePoint(i / N, alt(i / N), cx, cy, R);
      if (a.hidden) { prev = null; continue; }
      if (prev) ctx.lineTo(a.x, a.y); else ctx.moveTo(a.x, a.y);
      prev = a;
    }
    ctx.stroke();
    ctx.setLineDash([]);
    // flown path: a gradient contrail
    if (t > 0.002) {
      var M = Math.max(2, Math.ceil(N * t));
      ctx.lineCap = 'round';
      for (i = 1; i <= M; i++) {
        var t0 = (i - 1) / M * t, t1 = i / M * t;
        var p0 = routePoint(t0, alt(t0), cx, cy, R), p1 = routePoint(t1, alt(t1), cx, cy, R);
        if (p0.hidden || p1.hidden) continue;
        var f = i / M;
        ctx.strokeStyle = rgba(mix(pal.c1, pal.c2, f), 0.25 + 0.75 * f);
        ctx.lineWidth = (mobile ? 1.6 : 2.2) * (0.6 + 0.4 * f);
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }
  }

  function drawPin(place, cx, cy, R, alpha, pulse, sub, left) {
    var q = view(vec(place.lat, place.lon));
    if (q[2] < 0.05 || alpha <= 0) return;
    var x = cx + q[0] * R, y = cy - q[1] * R;
    var a = alpha * clamp(q[2] * 3, 0, 1);
    ctx.globalAlpha = a;
    // stem: pins stand off the surface so they read in 3D
    var tip = 14 * (mobile ? 0.85 : 1);
    ctx.strokeStyle = rgba(pal.text, 0.6); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - tip); ctx.stroke();
    ctx.fillStyle = rgba(pal.c4);
    ctx.beginPath(); ctx.ellipse(x, y, 3.2, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    if (pulse > 0) {
      ctx.strokeStyle = rgba(pal.c4, (1 - pulse) * 0.9);
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(x, y, 4 + pulse * 18, 2 + pulse * 9, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = rgba(pal.text);
    ctx.beginPath(); ctx.arc(x, y - tip, 2.6, 0, Math.PI * 2); ctx.fill();
    // label
    var fs = mobile ? 10 : 11.5;
    ctx.font = '700 ' + fs + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = rgba(pal.text);
    ctx.textBaseline = 'middle';
    var ly = y - tip, rest = place.name + (sub ? ' · ' + sub : '');
    var cw = ctx.measureText(place.code + ' ').width;
    ctx.font = '500 ' + fs + 'px ' + fontFamily;
    var rw = ctx.measureText(rest).width;
    var lx = left ? x - 8 - cw - rw : x + 8;
    ctx.font = '700 ' + fs + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(place.code, lx, ly);
    ctx.font = '500 ' + fs + 'px ' + fontFamily;
    ctx.fillStyle = rgba(pal.text, 0.7);
    ctx.fillText(rest, lx + cw, ly);
    ctx.globalAlpha = 1;
  }

  function planePath(g, s) { // top-down airliner, nose pointing along +x
    g.beginPath();
    g.moveTo(14 * s, 0);
    g.quadraticCurveTo(13 * s, -1.9 * s, 10 * s, -1.9 * s);
    g.lineTo(3 * s, -1.9 * s);
    g.lineTo(-3.5 * s, -12.5 * s);
    g.lineTo(-6.5 * s, -12.5 * s);
    g.lineTo(-2.4 * s, -1.9 * s);
    g.lineTo(-8.5 * s, -1.7 * s);
    g.lineTo(-11.5 * s, -5.6 * s);
    g.lineTo(-13.5 * s, -5.6 * s);
    g.lineTo(-12 * s, -1.2 * s);
    g.lineTo(-13 * s, 0);
    g.lineTo(-12 * s, 1.2 * s);
    g.lineTo(-13.5 * s, 5.6 * s);
    g.lineTo(-11.5 * s, 5.6 * s);
    g.lineTo(-8.5 * s, 1.7 * s);
    g.lineTo(-2.4 * s, 1.9 * s);
    g.lineTo(-6.5 * s, 12.5 * s);
    g.lineTo(-3.5 * s, 12.5 * s);
    g.lineTo(3 * s, 1.9 * s);
    g.lineTo(10 * s, 1.9 * s);
    g.quadraticCurveTo(13 * s, 1.9 * s, 14 * s, 0);
    g.closePath();
  }

  function drawPlane(cx, cy, R, t, show) {
    if (show <= 0) return;
    var h = alt(t);
    var p = routePoint(t, h, cx, cy, R);
    var dt = 0.004;
    var ta = clamp(t - dt, 0, 1), tb = clamp(t + dt, 0, 1);
    if (tb - ta < dt) ta = tb - dt;
    var pa = routePoint(ta, alt(ta), cx, cy, R), pb = routePoint(tb, alt(tb), cx, cy, R);
    var ang = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    var g = routePoint(t, 0, cx, cy, R); // the plane's shadow on the ground
    var s = (mobile ? 0.95 : 1.15) * (0.85 + h * 1.2);

    ctx.globalAlpha = show;
    // shadow and the drop line between plane and ground
    if (g.z > 0) {
      ctx.strokeStyle = rgba(pal.text, 0.25); ctx.lineWidth = 0.8; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.setLineDash([]);
      ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(ang); ctx.scale(1, 0.85);
      planePath(ctx, s * 0.9); ctx.fillStyle = rgba(pal.dark ? [0, 0, 0] : pal.text, pal.dark ? 0.45 : 0.16); ctx.fill();
      ctx.restore();
    }
    // the plane
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang);
    ctx.shadowColor = rgba(pal.c2, 0.55); ctx.shadowBlur = 14;
    planePath(ctx, s);
    var body = ctx.createLinearGradient(0, -12 * s, 0, 12 * s);
    body.addColorStop(0, rgba(pal.dark ? [255, 255, 255] : mix(pal.text, pal.c1, 0.2)));
    body.addColorStop(1, rgba(pal.dark ? mix([255, 255, 255], pal.c1, 0.35) : pal.text));
    ctx.fillStyle = body; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(pal.dark ? pal.bg : [255, 255, 255], 0.6); ctx.lineWidth = 0.6; ctx.stroke();
    ctx.restore();

    // name tag riding with the plane
    var fs = mobile ? 11 : 12.5;
    ctx.font = '800 ' + fs + 'px ' + fontFamily;
    var label = NAME, tw = ctx.measureText(label).width;
    var padX = 9, bh = fs + 10, bw = tw + padX * 2 + 14;
    var ox = 22, oy = -30;
    var bx = clamp(p.x + ox, 8, W - bw - 8), by = clamp(p.y + oy - bh / 2, 70, H - bh - 8);
    ctx.strokeStyle = rgba(pal.text, 0.45); ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(p.x + 6, p.y - 5); ctx.lineTo(bx, by + bh / 2); ctx.stroke();
    var grad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    grad.addColorStop(0, rgba(pal.c1)); grad.addColorStop(1, rgba(pal.c2));
    ctx.fillStyle = grad;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, bh / 2); else ctx.rect(bx, by, bw, bh);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(bx + padX + 2, by + bh / 2, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + padX + 12, by + bh / 2 + 0.5);
    ctx.globalAlpha = 1;
  }

  function setHud(t, state) {
    if (!hud) return;
    hudBar.style.transform = 'scaleX(' + t.toFixed(4) + ')';
    hudKm.textContent = Math.round(DIST_KM * t).toLocaleString('en-US') + ' km';
    if (state !== lastState) {
      lastState = state;
      hud.setAttribute('data-state', state);
      hudState.textContent = state === 'landed' ? 'Landed · ' + DIST_KM.toLocaleString('en-US') + ' km' : state === 'air' ? 'In flight' : 'Boarding';
    }
  }

  function draw() {
    if (!built) return;
    var reduce = mqReduce.matches;
    var P = reduce ? 1 : progress().p;
    ctx.clearRect(0, 0, W, H);

    // phases: 0–.14 spin in at Mumbai, .14–.84 flight, .84–1 landing at Toronto
    var intro = smooth(clamp(P / 0.14, 0, 1));
    var t = ease(clamp((P - 0.14) / 0.7, 0, 1));
    if (t > 0.999) t = 1;
    var land = smooth(clamp((P - 0.84) / 0.12, 0, 1));
    var zoom = (0.74 + 0.26 * intro) * (1 - 0.2 * Math.sin(Math.PI * t)) * (1 + 0.28 * land);
    var camT = clamp(t + 0.06 * Math.sin(Math.PI * t), 0, 1);
    var cl = toLatLon(slerp(camT));
    var camLat = cl[0] - 8 * Math.sin(Math.PI * t), camLon = cl[1] + (1 - intro) * 55;
    var away = smooth(clamp((P - 0.1) / 0.12, 0, 1));
    if (reduce) { // one still frame that shows the whole route
      t = 1; land = 1; away = 1; zoom = 0.86;
      cl = toLatLon(slerp(0.5)); camLat = cl[0] - 8; camLon = cl[1];
    }
    setCam(camLat, camLon);

    if (head) {
      head.style.opacity = reduce ? '' : String(1 - away);
      head.style.transform = reduce ? '' : 'translateY(' + (-away * 40).toFixed(1) + 'px) scale(' + (1 - away * 0.06).toFixed(4) + ')';
    }
    var R = R0 * zoom;
    var hudSpace = hud && !reduce ? hud.offsetHeight + 24 : 0;
    var topFree = (headBottom + 12) * (1 - away) + 84 * away;
    var cy = topFree + (H - hudSpace - topFree) / 2;
    var cx = W / 2;

    drawGlobe(cx, cy, R);
    drawRoute(cx, cy, R, t);
    var now = performance.now() / 1000;
    var pulseA = reduce ? 0 : (t < 0.02 ? (now % 1.6) / 1.6 : 0);
    var pulseB = reduce ? 0 : (land > 0.3 ? (now % 1.6) / 1.6 : 0);
    drawPin(FROM, cx, cy, R, 1, pulseA);
    drawPin(TO, cx, cy, R, 1, pulseB, land > 0.3 ? 'since Oct 2024' : '', true);
    drawPlane(cx, cy, R, t, reduce ? 1 : smooth(clamp((P - 0.06) / 0.08, 0, 1)));
    setHud(t, t >= 0.999 ? 'landed' : t > 0.001 ? 'air' : 'boarding');
  }

  /* ---------------- loop ---------------- */
  function loop() {
    var st = progress();
    if (!st.visible) { running = false; return; }
    draw();
    if (mqReduce.matches) { running = false; return; }
    requestAnimationFrame(loop);
  }
  function kick() {
    if (running || !built) return;
    running = true;
    requestAnimationFrame(loop);
  }
  window.addEventListener('scroll', kick, { passive: true });

  var lastW = 0, lastH = 0, rt;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () {
      var r = canvas.getBoundingClientRect();
      if (Math.abs(r.width - lastW) > 2 || Math.abs(r.height - lastH) > 40) { lastW = r.width; lastH = r.height; build(); }
      kick();
    }, 150);
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (built) draw(); });
  new MutationObserver(function () { if (built) { readPalette(); draw(); } }).observe(doc, { attributes: true, attributeFilter: ['data-theme'] });
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', function () { if (built) build(); kick(); });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (en) {
      if (en[0].isIntersecting) {
        if (!built) { var r = canvas.getBoundingClientRect(); lastW = r.width; lastH = r.height; build(); }
        kick();
      }
    }, { rootMargin: '600px 0px' }).observe(section);
  } else {
    build(); kick();
  }
})();
