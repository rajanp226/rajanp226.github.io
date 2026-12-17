/* Journey: a shaded 3D globe made of land dots. As you scroll, a plane carrying
   Rajan's name flies west from Mumbai to Toronto over Europe and the Atlantic, the camera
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
  // Route: head west over the Middle East, Europe and the Atlantic with only a
  // gentle northward bow, rather than the great circle over the Arctic.
  var BOW = 9; // degrees of extra latitude at the middle of the trip
  var DLON = TO.lon - FROM.lon; if (DLON > 0) DLON -= 360; // always fly west
  function rawPath(u) {
    return vec(FROM.lat + (TO.lat - FROM.lat) * u + BOW * Math.sin(Math.PI * u), FROM.lon + DLON * u);
  }
  // sample it and re-time by distance so the plane flies at a steady speed
  var NS = 720, SAMP = [], CUM = [0];
  for (var i = 0; i <= NS; i++) SAMP.push(rawPath(i / NS));
  for (i = 1; i <= NS; i++) {
    var p0 = SAMP[i - 1], p1 = SAMP[i];
    CUM.push(CUM[i - 1] + Math.acos(clamp(p0[0] * p1[0] + p0[1] * p1[1] + p0[2] * p1[2], -1, 1)));
  }
  var OMEGA = CUM[NS];
  var DIST_KM = Math.round(OMEGA * 6371);
  function slerp(t) { // point at fraction t of the route's length
    var d = clamp(t, 0, 1) * OMEGA, lo = 0, hi = NS;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (CUM[m] <= d) lo = m; else hi = m; }
    var seg = CUM[hi] - CUM[lo], f = seg > 0 ? (d - CUM[lo]) / seg : 0;
    var a = SAMP[lo], b = SAMP[hi];
    var v = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    var n = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / n, v[1] / n, v[2] / n];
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
      seaLit: [52, 112, 182],
      seaDark: [10, 30, 72],
      land: [128, 176, 96],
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
    initGL(); sizeGL(); loadTexture();
    built = true;
    draw();
  }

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
    ctx.fillStyle = rgba(pal.land, 0.06);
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
    sea.addColorStop(0, rgba(pal.seaLit, 1));
    sea.addColorStop(1, rgba(pal.seaDark, 1));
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


  /* ---------------- photo-real Earth (WebGL) ----------------
     One full-screen quad; the fragment shader traces each pixel onto the sphere,
     looks up NASA's Blue Marble image (public domain) and lights it. */
  var GL = null, glc = null, glBox = 0, glReady = false, glFailed = false, glU = {}, texLoading = false;
  var VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  var FS = [
    'precision PREC float;',
    'uniform vec2 uC;uniform float uR;uniform vec4 uCam;uniform vec3 uL;uniform sampler2D uTex;',
    'void main(){',
    ' vec2 p=(gl_FragCoord.xy-uC)/uR; float r=length(p); vec3 atm=vec3(.36,.62,1.);',
    ' if(r>1.){ float d=r-1.; float lit=.55+.45*max(dot(normalize(vec3(p,0.)),uL),0.);',
    '  float a=exp(-d*10.)*(1.-smoothstep(0.,.32,d))*.6*lit; gl_FragColor=vec4(atm*a,a); return; }',
    ' float z=sqrt(1.-r*r); vec3 n=vec3(p,z);',
    ' float zw=uCam.y*n.y+uCam.x*n.z; float c=-uCam.x*n.y+uCam.y*n.z;',
    ' float xw=c*uCam.w-n.x*uCam.z; float yw=c*uCam.z+n.x*uCam.w;',
    ' vec2 uv=vec2(atan(yw,xw)/6.2831853+.5,.5-asin(clamp(zw,-1.,1.))/3.1415927);',
    ' vec3 col=texture2D(uTex,uv).rgb; col=pow(col,vec3(.92))*1.08;',
    ' float diff=max(dot(n,uL),0.); float ocean=clamp((col.b-max(col.r,col.g))*4.,0.,1.);',
    ' vec3 h=normalize(uL+vec3(0.,0.,1.)); float spec=pow(max(dot(n,h),0.),38.)*.5*ocean;',
    ' col=col*(.16+1.02*diff)+spec*vec3(.9,.95,1.);',
    ' float fr=pow(1.-z,2.4); col=mix(col,atm,fr*.6);',
    ' float e=1.-smoothstep(1.-1.6/uR,1.,r);',
    ' gl_FragColor=vec4(col*e,e);',
    '}'
  ].join('\n');

  function initGL() {
    if (GL || glFailed) return;
    try {
      glc = document.createElement('canvas');
      GL = glc.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, alpha: true });
    } catch (e) { GL = null; }
    if (!GL) { GL = null; glFailed = true; return; }
    var hp = GL.getShaderPrecisionFormat && GL.getShaderPrecisionFormat(GL.FRAGMENT_SHADER, GL.HIGH_FLOAT);
    var prec = hp && hp.precision > 0 ? 'highp' : 'mediump';
    function sh(type, src) {
      var o = GL.createShader(type); GL.shaderSource(o, src); GL.compileShader(o);
      if (!GL.getShaderParameter(o, GL.COMPILE_STATUS)) throw new Error(GL.getShaderInfoLog(o));
      return o;
    }
    try {
      var prog = GL.createProgram();
      GL.attachShader(prog, sh(GL.VERTEX_SHADER, VS));
      GL.attachShader(prog, sh(GL.FRAGMENT_SHADER, FS.replace('PREC', prec)));
      GL.linkProgram(prog);
      if (!GL.getProgramParameter(prog, GL.LINK_STATUS)) throw new Error('link');
      GL.useProgram(prog);
      var buf = GL.createBuffer();
      GL.bindBuffer(GL.ARRAY_BUFFER, buf);
      GL.bufferData(GL.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), GL.STATIC_DRAW);
      var loc = GL.getAttribLocation(prog, 'a');
      GL.enableVertexAttribArray(loc);
      GL.vertexAttribPointer(loc, 2, GL.FLOAT, false, 0, 0);
      ['uC', 'uR', 'uCam', 'uL', 'uTex'].forEach(function (k) { glU[k] = GL.getUniformLocation(prog, k); });
      GL.uniform3f(glU.uL, LIGHT[0], LIGHT[1], LIGHT[2]);
      GL.uniform1i(glU.uTex, 0);
    } catch (e) { GL = null; glFailed = true; return; }
    glc.addEventListener('webglcontextlost', function (ev) { ev.preventDefault(); glReady = false; glFailed = true; buildCPU(); draw(); });
  }
  var earthImg = null;
  function loadTexture() {
    if (texLoading) return;
    texLoading = true;
    var img = new Image();
    img.decoding = 'async';
    img.onload = function () {
      earthImg = img;
      if (!GL || glFailed) { buildCPU(); draw(); return; }
      var tex = GL.createTexture();
      GL.activeTexture(GL.TEXTURE0);
      GL.bindTexture(GL.TEXTURE_2D, tex);
      GL.texImage2D(GL.TEXTURE_2D, 0, GL.RGB, GL.RGB, GL.UNSIGNED_BYTE, img);
      GL.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.LINEAR);
      GL.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MAG_FILTER, GL.LINEAR);
      GL.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_S, GL.REPEAT);
      GL.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_T, GL.CLAMP_TO_EDGE);
      glReady = true;
      draw();
    };
    img.src = (!GL || glFailed || (W < 720 && DPR < 2) ? 'img/earth-1024.jpg' : 'img/earth-2048.jpg') + '?v=1';
  }

  /* Same Earth, drawn on the CPU at a lower resolution, for browsers without WebGL */
  var tex = null, texW = 0, texH = 0, cpuReady = false;
  var cpuC = null, cpuX = null, cpuN = 0, cpuData = null, cpuIdx = null, cpuNX = null, cpuNY = null, cpuNZ = null, cpuEdge = null;
  function buildCPU() {
    if (cpuReady || !earthImg) return;
    try {
      var c = document.createElement('canvas');
      texW = 1024; texH = 512;
      c.width = texW; c.height = texH;
      var g = c.getContext('2d');
      g.drawImage(earthImg, 0, 0, texW, texH);
      tex = g.getImageData(0, 0, texW, texH).data;
      cpuC = document.createElement('canvas');
      cpuX = cpuC.getContext('2d');
      cpuReady = true;
    } catch (e) { cpuReady = false; }
  }
  function sizeCPU(N) {
    if (N === cpuN) return;
    cpuN = N; cpuC.width = N; cpuC.height = N;
    cpuData = cpuX.createImageData(N, N);
    var idx = [], nx = [], ny = [], nz = [], ed = [];
    for (var j = 0; j < N; j++) {
      for (var i = 0; i < N; i++) {
        var x = (i + 0.5) / N * 2 - 1, y = 1 - (j + 0.5) / N * 2, r2 = x * x + y * y;
        if (r2 >= 1) continue;
        var r = Math.sqrt(r2);
        idx.push((j * N + i) * 4); nx.push(x); ny.push(y); nz.push(Math.sqrt(1 - r2));
        ed.push(clamp((1 - r) * N / 2.2, 0, 1));
      }
    }
    cpuIdx = new Int32Array(idx); cpuNX = new Float32Array(nx); cpuNY = new Float32Array(ny); cpuNZ = new Float32Array(nz); cpuEdge = new Float32Array(ed);
  }
  function drawEarthCPU(cx, cy, R) {
    var halo = ctx.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.3);
    halo.addColorStop(0, 'rgba(92,158,255,0.55)');
    halo.addColorStop(0.35, 'rgba(92,158,255,0.16)');
    halo.addColorStop(1, 'rgba(92,158,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.3, 0, Math.PI * 2); ctx.fill();
    sizeCPU(Math.max(64, Math.min(Math.round(2 * R * DPR), mobile ? 320 : 440)));
    var d = cpuData.data, sl = cam.sl, cl = cam.cl, so = cam.so, co = cam.co;
    var L0 = LIGHT[0], L1 = LIGHT[1], L2 = LIGHT[2];
    var hx = L0, hy = L1, hz = L2 + 1, hl = Math.hypot(hx, hy, hz); hx /= hl; hy /= hl; hz /= hl;
    var TWO_PI = Math.PI * 2;
    for (var k = 0; k < cpuIdx.length; k++) {
      var x = cpuNX[k], y = cpuNY[k], z = cpuNZ[k];
      var zw = cl * y + sl * z, c = -sl * y + cl * z;
      var xw = c * co - x * so, yw = c * so + x * co;
      var u = ((Math.atan2(yw, xw) / TWO_PI + 0.5) * texW) | 0;
      var v = ((0.5 - Math.asin(zw > 1 ? 1 : zw < -1 ? -1 : zw) / Math.PI) * texH) | 0;
      if (u >= texW) u = texW - 1; if (v >= texH) v = texH - 1; if (v < 0) v = 0;
      var t = (v * texW + u) * 4;
      var r = tex[t] * 1.08, g = tex[t + 1] * 1.08, b = tex[t + 2] * 1.08;
      var diff = x * L0 + y * L1 + z * L2; if (diff < 0) diff = 0;
      var lit = 0.16 + 1.02 * diff;
      var oc = (b - (r > g ? r : g)) / 255 * 4; oc = oc < 0 ? 0 : oc > 1 ? 1 : oc;
      var sp = x * hx + y * hy + z * hz; sp = sp > 0 ? Math.pow(sp, 38) * 0.5 * oc * 255 : 0;
      r = r * lit + sp * 0.9; g = g * lit + sp * 0.95; b = b * lit + sp;
      var fr = Math.pow(1 - z, 2.4) * 0.6;
      r += (92 - r) * fr; g += (158 - g) * fr; b += (255 - b) * fr;
      var o = cpuIdx[k];
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255 * cpuEdge[k];
    }
    cpuX.putImageData(cpuData, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(cpuC, cx - R, cy - R, R * 2, R * 2);
  }
  function sizeGL() {
    if (!GL) return;
    glBox = Math.ceil(R0 * 1.3 * 2 * 1.36); // biggest zoom, plus room for the atmosphere
    var px = Math.min(Math.round(glBox * DPR), 4096);
    if (glc.width !== px) { glc.width = px; glc.height = px; }
  }
  function drawEarthGL(cx, cy, R) {
    var px = glc.width, k = px / glBox;
    GL.viewport(0, 0, px, px);
    GL.clearColor(0, 0, 0, 0); GL.clear(GL.COLOR_BUFFER_BIT);
    GL.uniform2f(glU.uC, px / 2, px / 2);
    GL.uniform1f(glU.uR, R * k);
    GL.uniform4f(glU.uCam, cam.sl, cam.cl, cam.so, cam.co);
    GL.drawArrays(GL.TRIANGLE_STRIP, 0, 4);
    ctx.drawImage(glc, cx - glBox / 2, cy - glBox / 2, glBox, glBox);
  }

  // project a point on the route at altitude h (fraction of the radius); null if hidden by the globe
  function routePoint(t, h, cx, cy, R) {
    var q = view(slerp(t)), k = 1 + h;
    var x = q[0] * k, y = q[1] * k;
    var hidden = q[2] < 0.02 || x * x + y * y > 0.98; // never past the edge of the globe
    return { x: cx + x * R, y: cy - y * R, z: q[2], hidden: hidden };
  }
  function alt(t) { return 0.12 * Math.sin(Math.PI * t); }

  function drawRoute(cx, cy, R, t) {
    var N = 140, i, a, prev = null;
    // planned flight path, faint dashes at altitude
    ctx.setLineDash([5, 6]);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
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
        ctx.strokeStyle = rgba(mix(pal.c1, pal.c2, f), (0.25 + 0.75 * f) * clamp(Math.min(p0.z, p1.z) * 5, 0, 1));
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
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - tip); ctx.stroke();
    ctx.fillStyle = rgba(pal.c4);
    ctx.beginPath(); ctx.ellipse(x, y, 3.2, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    if (pulse > 0) {
      ctx.strokeStyle = rgba(pal.c4, (1 - pulse) * 0.9);
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(x, y, 4 + pulse * 18, 2 + pulse * 9, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x, y - tip, 2.6, 0, Math.PI * 2); ctx.fill();
    // label
    var fs = mobile ? 10 : 11.5;
    ctx.font = '700 ' + fs + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    var ly = y - tip, rest = place.name + (sub ? ' · ' + sub : '');
    var cw = ctx.measureText(place.code + ' ').width;
    ctx.font = '500 ' + fs + 'px ' + fontFamily;
    var rw = ctx.measureText(rest).width;
    var lx = left ? x - 12 - cw - rw : x + 12;
    var bh = fs + 9;
    ctx.fillStyle = 'rgba(8,12,28,0.62)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(lx - 6, ly - bh / 2, cw + rw + 12, bh, 6); else ctx.rect(lx - 6, ly - bh / 2, cw + rw + 12, bh);
    ctx.fill();
    ctx.font = '700 ' + fs + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = '#fff';
    ctx.fillText(place.code, lx, ly + 0.5);
    ctx.font = '500 ' + fs + 'px ' + fontFamily;
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.fillText(rest, lx + cw, ly + 0.5);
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
    var s = (mobile ? 0.95 : 1.15) * (0.85 + h * 2);

    ctx.globalAlpha = show;
    // the plane's shadow on the ground
    if (g.z > 0) {
      ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(ang); ctx.scale(1, 0.85);
      planePath(ctx, s * 0.9); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
      ctx.restore();
    }
    // the plane
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang);
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10;
    planePath(ctx, s);
    var body = ctx.createLinearGradient(0, -12 * s, 0, 12 * s);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(1, rgba(mix([255, 255, 255], [150, 175, 210], 0.7)));
    ctx.fillStyle = body; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(20,30,60,0.55)'; ctx.lineWidth = 0.6; ctx.stroke();
    ctx.restore();

    // name tag riding with the plane
    var fs = mobile ? 11 : 12.5;
    ctx.font = '800 ' + fs + 'px ' + fontFamily;
    var label = NAME, tw = ctx.measureText(label).width;
    var padX = 9, bh = fs + 10, bw = tw + padX * 2 + 14;
    var ox = 22, oy = -30;
    var bx = clamp(p.x + ox, 8, W - bw - 8), by = clamp(p.y + oy - bh / 2, 70, H - bh - 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1;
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
    var P = reduce ? 1 : smoothP(progress().p);
    ctx.clearRect(0, 0, W, H);

    // phases: 0–.14 spin in at Mumbai, .14–.84 flight, .84–1 landing at Toronto
    var intro = smooth(clamp(P / 0.14, 0, 1));
    var t = ease(clamp((P - 0.14) / 0.7, 0, 1));
    if (t > 0.999) t = 1;
    var land = smooth(clamp((P - 0.84) / 0.12, 0, 1));
    var zoom = (0.74 + 0.26 * intro) * (1 - 0.2 * Math.sin(Math.PI * t)) * (1 + 0.28 * land);
    var camT = clamp(t + 0.06 * Math.sin(Math.PI * t), 0, 1);
    var cl = toLatLon(slerp(camT));
    var camLat = cl[0] - 14 - 4 * Math.sin(Math.PI * t), camLon = cl[1] + (1 - intro) * 55;
    var away = smooth(clamp((P - 0.1) / 0.12, 0, 1));
    if (reduce) { // one still frame that shows the whole route
      t = 1; land = 1; away = 1; zoom = 0.86;
      cl = toLatLon(slerp(0.5)); camLat = cl[0] - 18; camLon = cl[1];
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

    if (glReady && !glFailed) drawEarthGL(cx, cy, R); else if (cpuReady) drawEarthCPU(cx, cy, R); else drawGlobe(cx, cy, R);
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
    if (!st.visible && !settling(st.p)) { running = false; return; }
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
