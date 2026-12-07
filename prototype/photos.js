// Photo Sea: many small polaroids made from the user's own photos drift over the screen like a sea.
// Your icons are islands: a clear zone around them stays free of photos. Photos keep changing.
//
// The host (or the browser test page) sends { t:'photos', base, files } with the list of photo URLs.
// Without photos (no folder chosen yet) generated sample pictures are shown instead.
(function () {
  'use strict';
  const THUMB = 192;                       // square thumbnail kept per photo (px)
  const MAX_THUMBS = 260;                  // thumbnails kept in memory
  const FADE = 1.4;                        // fade in / out time (s)
  const FRAMES = [['#fbfbf8', '#ececE6'], ['#f4ead3', '#e6d9b8'], ['#202024', '#121214']];
  const SEAS = [
    { a: '#0a3550', b: '#12809a', line: '255,255,255' },     // deep sea
    { a: '#050a1c', b: '#16294a', line: '150,190,255' },     // midnight
    { a: '#14a0b4', b: '#86e0d2', line: '255,255,255' },     // lagoon
    { a: '#e8dcc2', b: '#c9b38a', line: '90,60,20' }         // sand
  ];

  let files = [], base = '', ver = '', sig = '', srcKey = '', links = {}, hits = [];
  const thumbs = new Map(), loading = new Set(), failed = new Set(), queue = [];
  let active = 0, sprites = new Map(), spriteSize = 0, spriteFrame = -1, spriteScale = 0, spriteStyle = -1;
  let deck = [], parts = [], order = [], needSort = true;
  let R = Math.random, curSeed = 1, lastW = 0, lastH = 0;
  let bg = null, bgKey = '', isl = null, islSig = '', fieldSig = '', field = null, fw = 0, fh = 0;
  let E = null, frameCount = 0;
  // diagnostics: on the desktop the page reports to the host log (host.log) and shows a small hint when no photo can be loaded
  const stats = { ok: 0, fail: 0, at: 0, summarized: false, hint: false };
  function diag(m) { try { if (WALL && window.chrome && window.chrome.webview) window.chrome.webview.postMessage('log|PhotoSea: ' + m); } catch (e) { } }
  const CELL = 8;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = t => t * t * (3 - 2 * t);

  // ---------- sample pictures (before a folder is chosen) ----------
  const DEMO_COUNT = 28;
  function demoThumb(i) {
    const r = (() => { let a = (i * 7919 + 17) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
    const c = document.createElement('canvas'); c.width = c.height = THUMB;
    const g = c.getContext('2d'), s = THUMB;
    const h0 = Math.floor(r() * 360), kind = Math.floor(r() * 4);
    const sky = g.createLinearGradient(0, 0, 0, s);
    sky.addColorStop(0, `hsl(${h0},70%,${kind === 3 ? 18 : 62}%)`);
    sky.addColorStop(1, `hsl(${(h0 + 40) % 360},75%,${kind === 3 ? 34 : 82}%)`);
    g.fillStyle = sky; g.fillRect(0, 0, s, s);
    if (kind === 3) { g.fillStyle = 'rgba(255,255,255,0.8)'; for (let k = 0; k < 24; k++) { g.beginPath(); g.arc(r() * s, r() * s * 0.6, 0.6 + r() * 1.2, 0, 7); g.fill(); } }
    g.fillStyle = kind === 3 ? '#f4efc6' : '#fff3b0'; g.beginPath(); g.arc(s * (0.2 + r() * 0.6), s * (0.2 + r() * 0.2), s * (0.07 + r() * 0.05), 0, 7); g.fill();
    for (let l = 0; l < 3; l++) {
      const y0 = s * (0.5 + l * 0.14 + r() * 0.05), amp = s * (0.05 + r() * 0.08), ph = r() * 6.28, fr = 1 + r() * 1.5;
      g.fillStyle = `hsl(${(h0 + 90 + l * 25) % 360},${35 + l * 8}%,${(kind === 3 ? 12 : 34) + l * 9}%)`;
      g.beginPath(); g.moveTo(0, s);
      for (let x = 0; x <= s; x += 8) g.lineTo(x, y0 + Math.sin(x / s * 6.28 * fr + ph) * amp);
      g.lineTo(s, s); g.closePath(); g.fill();
    }
    if (kind === 1) { g.fillStyle = '#e9e3d6'; const hx = s * (0.3 + r() * 0.4), hy = s * 0.68; g.fillRect(hx, hy, s * 0.14, s * 0.1); g.fillStyle = '#b5432e'; g.beginPath(); g.moveTo(hx - 4, hy); g.lineTo(hx + s * 0.07, hy - s * 0.07); g.lineTo(hx + s * 0.14 + 4, hy); g.fill(); }
    return { c, w: s, h: s };
  }

  // ---------- loading real photos ----------
  // real photos are used unless the list is empty or none of them can be loaded (then the sample pictures show)
  function realPhotos() {
    if (!files.length) return false;
    if (failed.size < 10) return true;
    for (const k of thumbs.keys()) if (!k.startsWith('demo:')) return true;
    return false;
  }
  function keyFor(i) { return realPhotos() ? base + files[i] + (ver ? '?v=' + ver : '') : 'demo:' + (i % DEMO_COUNT); }
  function nextPhoto() {
    const n = realPhotos() ? files.length : DEMO_COUNT;
    if (!deck.length) { deck = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } }
    const url = keyFor(deck.pop());
    request(url);
    return url;
  }
  function request(url) {
    if (thumbs.has(url) || loading.has(url) || failed.has(url)) return;
    if (url.startsWith('demo:')) { thumbs.set(url, demoThumb(+url.slice(5))); return; }
    loading.add(url); queue.push(url); pump();
  }
  function pump() {
    while (active < 3 && queue.length) {
      const url = queue.shift(); active++;
      loadThumb(url).then(t => {
        if (t) { thumbs.set(url, t); if (++stats.ok === 1) diag('first photo loaded: ' + url); stats.hint = false; } else { failed.add(url); stats.fail++; }
      }, err => {
        failed.add(url);
        if (++stats.fail <= 5) diag('could not load ' + url + ' (' + (err && err.message) + ')');
      })
        .then(() => { active--; loading.delete(url); pump(); });
    }
  }
  function loadImg(url, cors) {
    return new Promise((res, rej) => {
      const im = new Image(); if (cors) im.crossOrigin = 'anonymous'; im.decoding = 'async';
      im.onload = () => res(im); im.onerror = () => rej(new Error('load')); im.src = url;
    });
  }
  async function loadThumb(url) {
    let im;
    try { im = await loadImg(url, true); } catch (e) { im = await loadImg(url, false); }   // second try: the canvas becomes tainted (no snapshots) but photos still show
    const nw = im.naturalWidth, nh = im.naturalHeight;
    if (!nw || !nh) return null;
    const k = Math.min(1, 320 / Math.max(nw, nh)), w = Math.max(1, Math.round(nw * k)), h = Math.max(1, Math.round(nh * k));
    let src = im;
    if (window.createImageBitmap) {
      try { src = await createImageBitmap(im, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium', imageOrientation: 'from-image' }); } catch (e) { src = im; }
    }
    const m = Math.min(w, h), c = document.createElement('canvas'); c.width = c.height = THUMB;
    const g = c.getContext('2d');
    if (src === im) g.drawImage(im, (nw - Math.min(nw, nh)) / 2, (nh - Math.min(nw, nh)) / 2, Math.min(nw, nh), Math.min(nw, nh), 0, 0, THUMB, THUMB);
    else g.drawImage(src, (w - m) / 2, (h - m) / 2, m, m, 0, 0, THUMB, THUMB);
    if (src !== im && src.close) src.close();
    im.src = '';
    return { c, w: THUMB, h: THUMB };
  }
  function evict() {
    if (thumbs.size <= MAX_THUMBS) return;
    const used = new Set(parts.map(p => p.url));
    for (const k of thumbs.keys()) { if (thumbs.size <= MAX_THUMBS * 0.85) break; if (!used.has(k)) thumbs.delete(k); }
  }

  // ---------- polaroid sprite ----------
  function spriteFor(url, env) {
    const P = env.P, S = env.S;
    if (spriteSize !== P.size || spriteFrame !== P.frame || spriteScale !== S || spriteStyle !== P.style) { sprites = new Map(); spriteSize = P.size; spriteFrame = P.frame; spriteScale = S; spriteStyle = P.style; }
    let sp = sprites.get(url);
    if (sp) return sp;
    const th = thumbs.get(url);
    if (!th) return null;
    if (P.style === 1) {
      // borderless: just the photo, softly rounded, with a shadow
      const w = P.size, pad = Math.max(6, w * 0.12), r = w * 0.05, cw = w + 2 * pad;
      const c = document.createElement('canvas'); c.width = c.height = Math.ceil(cw * S);
      const g = c.getContext('2d'); g.scale(S, S);
      const path = () => { g.beginPath(); g.moveTo(pad + r, pad); g.arcTo(pad + w, pad, pad + w, pad + w, r); g.arcTo(pad + w, pad + w, pad, pad + w, r); g.arcTo(pad, pad + w, pad, pad, r); g.arcTo(pad, pad, pad + w, pad, r); g.closePath(); };
      g.shadowColor = 'rgba(0,0,0,0.42)'; g.shadowBlur = w * 0.09 * S; g.shadowOffsetY = w * 0.03 * S;
      g.fillStyle = '#222'; path(); g.fill();
      g.shadowColor = 'transparent';
      g.save(); path(); g.clip();
      g.drawImage(th.c, pad, pad, w, w);
      const gl = g.createLinearGradient(pad, pad, pad + w, pad + w);
      gl.addColorStop(0, 'rgba(255,255,255,0.14)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.10)');
      g.fillStyle = gl; g.fillRect(pad, pad, w, w);
      g.restore();
      sp = { c, w: cw, h: cw };
      sprites.set(url, sp);
      return sp;
    }
    const w = P.size, m = w * 0.065, ps = w - 2 * m, h = m + ps + w * 0.2, pad = Math.max(6, w * 0.12);
    const cw = w + 2 * pad, ch = h + 2 * pad;
    const c = document.createElement('canvas'); c.width = Math.ceil(cw * S); c.height = Math.ceil(ch * S);
    const g = c.getContext('2d'); g.scale(S, S);
    const fr = FRAMES[P.frame] || FRAMES[0];
    g.shadowColor = 'rgba(0,0,0,0.42)'; g.shadowBlur = w * 0.09 * S; g.shadowOffsetY = w * 0.03 * S;
    const grad = g.createLinearGradient(pad, pad, pad + w, pad + h);
    grad.addColorStop(0, fr[0]); grad.addColorStop(1, fr[1]);
    g.fillStyle = grad; g.fillRect(pad, pad, w, h);
    g.shadowColor = 'transparent';
    g.drawImage(th.c, pad + m, pad + m, ps, ps);
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1; g.strokeRect(pad + m + 0.5, pad + m + 0.5, ps - 1, ps - 1);
    const gl = g.createLinearGradient(pad + m, pad + m, pad + m + ps, pad + m + ps);
    gl.addColorStop(0, 'rgba(255,255,255,0.16)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.10)');
    g.fillStyle = gl; g.fillRect(pad + m, pad + m, ps, ps);
    sp = { c, w: cw, h: ch };
    sprites.set(url, sp);
    return sp;
  }

  // ---------- free zone around the icons (distance field) ----------
  function iconSig(env) {
    let s = 0;
    for (const ic of env.icons) if (ic.a > 0.05) s = (s * 31 + Math.round(ic.x) * 7 + Math.round(ic.y) * 13 + Math.round(ic.w) * 3 + Math.round(ic.h)) | 0;
    return s + '|' + env.W + 'x' + env.H + '|' + env.P.space + '|' + env.P.size;
  }
  function buildField(env) {
    const W = env.W, H = env.H, P = env.P;
    fw = Math.ceil(W / CELL) + 1; fh = Math.ceil(H / CELL) + 1;
    if (!field || field.length !== fw * fh) field = new Float32Array(fw * fh);
    const keep = P.space + P.size * 0.62;
    const INF = 1e6;
    field.fill(0);
    for (const ic of env.icons) {
      if (ic.a < 0.05) continue;
      const x0 = Math.max(0, Math.floor((ic.x - keep) / CELL)), x1 = Math.min(fw - 1, Math.ceil((ic.x + ic.w + keep) / CELL));
      const y0 = Math.max(0, Math.floor((ic.y - keep) / CELL)), y1 = Math.min(fh - 1, Math.ceil((ic.y + ic.h + keep) / CELL));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) field[y * fw + x] = INF;
    }
    // chamfer distance to the nearest free cell (in px)
    const D = CELL, D2 = CELL * 1.4142;
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const i = y * fw + x; let v = field[i]; if (v === 0) continue;
      if (x > 0) v = Math.min(v, field[i - 1] + D);
      if (y > 0) { v = Math.min(v, field[i - fw] + D); if (x > 0) v = Math.min(v, field[i - fw - 1] + D2); if (x < fw - 1) v = Math.min(v, field[i - fw + 1] + D2); }
      field[i] = v;
    }
    for (let y = fh - 1; y >= 0; y--) for (let x = fw - 1; x >= 0; x--) {
      const i = y * fw + x; let v = field[i]; if (v === 0) continue;
      if (x < fw - 1) v = Math.min(v, field[i + 1] + D);
      if (y < fh - 1) { v = Math.min(v, field[i + fw] + D); if (x < fw - 1) v = Math.min(v, field[i + fw + 1] + D2); if (x > 0) v = Math.min(v, field[i + fw - 1] + D2); }
      field[i] = v;
    }
    // cells that stayed unreachable (everything blocked) are just "very deep"
    for (let i = 0; i < field.length; i++) if (field[i] >= INF) field[i] = 400;
  }
  function fieldAt(x, y) {
    const cx = clamp(Math.round(x / CELL), 0, fw - 1), cy = clamp(Math.round(y / CELL), 0, fh - 1);
    return field[cy * fw + cx];
  }
  function fieldGrad(x, y) {
    const cx = clamp(Math.round(x / CELL), 1, fw - 2), cy = clamp(Math.round(y / CELL), 1, fh - 2), i = cy * fw + cx;
    return [field[i + 1] - field[i - 1], field[i + fw] - field[i - fw]];
  }

  // ---------- particles ----------
  function targetCount(env) {
    const P = env.P, n = env.W * env.H / (P.size * P.size * (P.style === 1 ? 1 : 1.136)) * 1.15 * P.density;
    return clamp(Math.round(n), 6, 420);
  }
  // best of several random spots: the one farthest from the other photos, so the sea stays evenly filled
  function spawnPos(p, env) {
    let bx = R() * env.W, by = R() * env.H, bs = -1;
    for (let i = 0; i < 10; i++) {
      const x = R() * env.W, y = R() * env.H;
      if (field && fieldAt(x, y) > 0) continue;
      let m = 1e12;
      for (const q of parts) { if (q === p) continue; const d = (q.x - x) * (q.x - x) + (q.y - y) * (q.y - y); if (d < m) m = d; }
      if (m > bs) { bs = m; bx = x; by = y; }
    }
    p.x = bx; p.y = by;
  }
  function respawn(p, env, initial) {
    p.url = nextPhoto();
    spawnPos(p, env);
    p.k = 0.84 + R() * 0.36;
    p.rot0 = (R() * 2 - 1);
    p.sp = 0.55 + R() * 0.9;
    p.phase = R() * 6.283; p.rf = 0.25 + R() * 0.35;
    p.life = 16 + R() * 22;
    p.t = initial ? -R() * 6 : 0;            // negative: staggered start so the screen fills in gradually
    p.z = R();
    needSort = true;
  }
  function makePart(env, initial) { const p = {}; respawn(p, env, initial); if (initial) p.t = -R() * 4; return p; }

  function applyCount(env) {
    const n = targetCount(env);
    while (parts.length < n) parts.push(makePart(env, true));
    if (parts.length > n) parts.length = n;
    needSort = true;
  }

  // ---------- background and islands ----------
  const HEX = /^#[0-9a-f]{6}$/i;
  function solidColor(P) { return HEX.test(P.color) ? P.color : '#0f3b57'; }
  function lineColor(P) {
    if (P.bgMode === 1) {
      const c = solidColor(P), l = (0.299 * parseInt(c.substr(1, 2), 16) + 0.587 * parseInt(c.substr(3, 2), 16) + 0.114 * parseInt(c.substr(5, 2), 16)) / 255;
      return l > 0.55 ? '40,40,40' : '255,255,255';
    }
    return P.bgMode === 2 ? '255,255,255' : (SEAS[P.sea] || SEAS[0]).line;
  }

  // photo background: one of the photos, heavily blurred, darkened, changing slowly with a cross-fade
  const BGW = 384;
  let bgCur = null, bgPrev = null, bgFadeT = 0, bgNextAt = 0, bgBusy = false, nowT = 0;
  function bgSmall(img, W, H) {
    const bw = BGW, bh = Math.max(64, Math.round(BGW * H / W));
    const c = document.createElement('canvas'); c.width = bw; c.height = bh;
    const g = c.getContext('2d');
    const iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight;
    const k = Math.max(bw / iw, bh / ih) * 1.1, dw = iw * k, dh = ih * k;
    g.filter = 'blur(5px)';
    g.drawImage(img, (bw - dw) / 2, (bh - dh) / 2, dw, dh);
    return c;
  }
  async function loadBgCanvas(url, W, H) {
    if (url.startsWith('demo:')) return bgSmall(demoThumb(+url.slice(5)).c, W, H);
    let im; try { im = await loadImg(url, true); } catch (e) { im = await loadImg(url, false); }
    let src = im;
    if (window.createImageBitmap && im.naturalWidth && im.naturalHeight) {
      const k = Math.min(1, 640 / Math.max(im.naturalWidth, im.naturalHeight));
      try { src = await createImageBitmap(im, { resizeWidth: Math.max(1, Math.round(im.naturalWidth * k)), resizeHeight: Math.max(1, Math.round(im.naturalHeight * k)), resizeQuality: 'medium', imageOrientation: 'from-image' }); } catch (e) { src = im; }
    }
    const c = bgSmall(src, W, H);
    if (src !== im && src.close) src.close();
    im.src = '';
    return c;
  }
  function updateBgPhoto(env) {
    if (bgBusy || (bgCur && !(env.P.change > 0 && nowT >= bgNextAt))) return;
    bgBusy = true;
    const real = realPhotos(), n = real ? files.length : DEMO_COUNT, url = keyFor(Math.floor(R() * n)), key = srcKey;
    loadBgCanvas(url, env.W, env.H).then(c => c, () => (bgCur ? null : bgSmall(demoThumb(Math.floor(R() * DEMO_COUNT)).c, env.W, env.H))).then(c => {
      bgBusy = false;
      if (key !== srcKey) { bgNextAt = 0; return; }       // the source changed while loading
      if (c) { bgPrev = bgCur; bgCur = c; bgFadeT = nowT; bgNextAt = nowT + 45; } else bgNextAt = nowT + 8;
    });
  }
  function drawBackground(ctx, env, t) {
    const P = env.P, W = env.W, H = env.H, S = env.S, cw = env.cv.width, ch = env.cv.height;
    nowT = t;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (P.bgMode === 1) { ctx.fillStyle = solidColor(P); ctx.fillRect(0, 0, cw, ch); }
    else if (P.bgMode === 2) {
      updateBgPhoto(env);
      ctx.fillStyle = '#0b1722'; ctx.fillRect(0, 0, cw, ch);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
      const f = clamp((t - bgFadeT) / 3, 0, 1);
      if (bgPrev && f < 1) ctx.drawImage(bgPrev, 0, 0, cw, ch);
      if (f >= 1) bgPrev = null;
      if (bgCur) { ctx.globalAlpha = smooth(f); ctx.drawImage(bgCur, 0, 0, cw, ch); ctx.globalAlpha = 1; }
      if (P.bgDim > 0) { ctx.fillStyle = 'rgba(0,0,0,' + P.bgDim + ')'; ctx.fillRect(0, 0, cw, ch); }
    } else {
      const sea = SEAS[P.sea] || SEAS[0], key = P.sea + '|' + cw + 'x' + ch;
      if (!bg || bgKey !== key) {
        bgKey = key;
        bg = document.createElement('canvas'); bg.width = cw; bg.height = ch;
        const g = bg.getContext('2d'); g.scale(S, S);
        const gr = g.createLinearGradient(0, 0, W * 0.4, H); gr.addColorStop(0, sea.a); gr.addColorStop(1, sea.b);
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
        const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.28)');
        g.fillStyle = vg; g.fillRect(0, 0, W, H);
      }
      ctx.drawImage(bg, 0, 0);
    }
    ctx.setTransform(S, 0, 0, S, 0, 0);
  }
  function drawIslands(ctx, env) {
    const P = env.P; if (P.island === 0) return;
    const s = iconSig(env);
    const Q = 0.25, w = Math.max(2, Math.ceil(env.W * Q)), h = Math.max(2, Math.ceil(env.H * Q));
    if (!isl || isl.width !== w || isl.height !== h) { isl = document.createElement('canvas'); isl.width = w; isl.height = h; islSig = ''; }
    if (islSig !== s) {
      islSig = s;
      const g = isl.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.scale(Q, Q);
      const e1 = Math.min(14, P.space * 0.4), e2 = e1 + Math.min(22, P.space * 0.55);
      const rr = (x, y, ww, hh, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + ww, y, x + ww, y + hh, r); g.arcTo(x + ww, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + ww, y, r); g.closePath(); };
      if (P.island === 2) {
        g.filter = 'blur(3px)'; g.fillStyle = 'rgba(6,32,48,0.5)';
        for (const ic of env.icons) { if (ic.a < 0.05) continue; rr(ic.x - e1, ic.y - e1, ic.w + 2 * e1, ic.h + 2 * e1, 22); g.globalAlpha = ic.a; g.fill(); }
        g.globalAlpha = 1;
      }
      // foam: the outline of the union of all padded icon rectangles (fill big, cut out slightly smaller)
      g.filter = 'blur(1px)'; g.fillStyle = 'rgba(255,255,255,0.55)';
      for (const ic of env.icons) { if (ic.a < 0.05) continue; rr(ic.x - e2, ic.y - e2, ic.w + 2 * e2, ic.h + 2 * e2, 26); g.fill(); }
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
      for (const ic of env.icons) { if (ic.a < 0.05) continue; const e3 = e2 - 5; rr(ic.x - e3, ic.y - e3, ic.w + 2 * e3, ic.h + 2 * e3, 22); g.fill(); }
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1; g.filter = 'none';
    }
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(isl, 0, 0, env.W, env.H);
  }
  function drawWaves(ctx, env, t) {
    const W = env.W, H = env.H, a = env.P.wave, line = lineColor(env.P);
    if (a <= 0.01) return;
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const y0 = (i + 0.5) * H / 6, amp = 10 + 14 * a, ph = i * 1.7 + t * (0.25 + i * 0.03) * env.P.flow;
      ctx.strokeStyle = `rgba(${line},${0.05 + 0.05 * a})`;
      ctx.beginPath();
      for (let x = 0; x <= W + 32; x += 32) { const y = y0 + Math.sin(x / 190 + ph) * amp + Math.sin(x / 70 + ph * 1.6) * amp * 0.25; if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }

  // ---------- theme ----------
  IconIsland.theme({
    params: { source: 0, folder: '', subfolders: 0, feed: '', size: 110, density: 1, flow: 1, change: 1, tilt: 0.6, wave: 0.6, sea: 0, frame: 0, space: 36, island: 2, style: 0, bgMode: 0, color: '#0f3b57', bgDim: 0.45 },

    init(env, seed) {
      const keep = parts.length && seed === curSeed && lastW > 0;
      E = env; curSeed = seed; R = env.rng(seed * 7919 + 13);
      if (keep) {
        const sx = env.W / lastW, sy = env.H / lastH;
        for (const p of parts) { p.x *= sx; p.y *= sy; }
      } else { parts = []; deck = []; }
      lastW = env.W; lastH = env.H;
      fieldSig = ''; islSig = '';
      applyCount(env);
    },

    setting(k) {
      if (k === 'size' || k === 'space') fieldSig = '';
      if (k === 'space' || k === 'island') islSig = '';
      if (k === 'style') { fieldSig = ''; if (E) applyCount(E); }
    },

    rebuild(env) {
      bg = null; bgCur = bgPrev = null; isl = null; islSig = ''; fieldSig = ''; sprites = new Map();
      applyCount(env);
    },

    iconsChanged() { fieldSig = ''; },

    photos(m) {
      const nf = Array.isArray(m.files) ? m.files : [], nb = m.base || '', nv = String(m.ver || '');
      links = m.links && typeof m.links === 'object' ? m.links : {};
      const s = nb + '|' + nv + '|' + nf.length + '|' + (nf[0] || '') + '|' + (nf[nf.length - 1] || '') + '|' + (nf[nf.length >> 1] || '');
      if (s === sig) return;
      const sk = (m.feed || '') + '|' + (m.folder || '') + '|' + nb + '|' + nv;
      if (sk === srcKey && files.length && nf.length) {
        // same source, only the list changed (rescan, feed refresh): keep what is on screen and just use the new list from now on
        sig = s; files = nf; deck = [];
        diag('photo list updated: ' + nf.length + ' files');
        return;
      }
      sig = s; srcKey = sk; files = nf; base = nb; ver = nv; deck = [];
      stats.ok = 0; stats.fail = 0; stats.at = performance.now(); stats.summarized = false; stats.hint = false;
      diag('photo list received: ' + nf.length + ' files, base ' + nb + (nf.length ? ', first ' + nf[0] : ''));
      thumbs.clear(); failed.clear(); loading.clear(); queue.length = 0; sprites = new Map();
      bgNextAt = 0;
      if (E) { for (const p of parts) respawn(p, E, true); }      // everything comes back with the new photos
    },

    // triple-click on the desktop (the host sends where): the photo under the cursor opens its web page,
    // or - for a photo from your own folder - is shown in Explorer
    tripleclick(m) {
      for (let i = hits.length - 1; i >= 0; i--) {
        const h = hits[i], dx = m.x - h.x, dy = m.y - h.y, c = Math.cos(-h.rot), s = Math.sin(-h.rot);
        const lx = dx * c - dy * s, ly = dx * s + dy * c;
        if (Math.abs(lx) > h.hw || Math.abs(ly) > h.hh) continue;
        const u = h.url, wv = window.chrome && window.chrome.webview;
        if (!wv || u.startsWith('demo:')) return;
        if (base && u.startsWith(base)) wv.postMessage('reveal|' + u.slice(base.length).split('?')[0]);
        else if (/^https:/i.test(u)) wv.postMessage('open|' + (links[u] || u));
        return;
      }
    },

    frame(ctx, t, dt, env) {
      const P = env.P, W = env.W, H = env.H, S = env.S;
      drawBackground(ctx, env, t);
      drawWaves(ctx, env, t);

      const sg = iconSig(env);
      if (sg !== fieldSig) { fieldSig = sg; buildField(env); }
      if (frameCount++ % 60 === 0) evict();

      const flow = P.flow, wave = P.wave, size = P.size;
      const ang = 0.28 + 0.4 * Math.sin(t * 0.015 + curSeed), cx = Math.cos(ang), cy = Math.sin(ang);
      const margin = size * 1.3, pushK = 1 - Math.exp(-dt * 5);
      const swapScale = P.change > 0 ? 1 / P.change : 0;
      let resort = false;

      for (const p of parts) {
        // wait until the photo is ready; time only starts running then
        const sp = spriteFor(p.url, env);
        if (!sp) {
          if (failed.has(p.url)) respawn(p, env, false);
          else if (!thumbs.has(p.url) && !loading.has(p.url)) request(p.url);
          continue;
        }
        p.t += dt;
        if (p.t < 0) continue;
        const life = swapScale ? p.life * swapScale : Infinity;
        if (p.t > life) { respawn(p, env, false); continue; }

        // drift with one shared current (no clumping); every photo has its own speed and a gentle sway
        const base = 16 * flow * p.sp;
        p.x += (cx * base + Math.sin(t * 0.13 + p.phase) * 9 * flow) * dt;
        p.y += (cy * base + Math.cos(t * 0.11 + p.phase * 1.7) * 9 * flow) * dt;
        if (p.x > W + margin) p.x -= W + 2 * margin; else if (p.x < -margin) p.x += W + 2 * margin;
        if (p.y > H + margin) p.y -= H + 2 * margin; else if (p.y < -margin) p.y += H + 2 * margin;

        // keep out of the island zones: slide towards the nearest free spot
        const d = fieldAt(p.x, p.y);
        if (d > 0) {
          const gx = fieldGrad(p.x, p.y), gl = Math.hypot(gx[0], gx[1]) || 1;
          const move = Math.min(d, 60) * pushK + 0.4;
          p.x -= gx[0] / gl * move; p.y -= gx[1] / gl * move;
        }

        // appearance
        const fin = smooth(clamp(p.t / FADE, 0, 1)), fout = life === Infinity ? 1 : smooth(clamp((life - p.t) / FADE, 0, 1));
        const a = Math.min(fin, fout);
        if (a <= 0.01) continue;
        const bob = Math.sin(t * 0.8 + p.phase) * 5 * wave, bobx = Math.cos(t * 0.6 + p.phase * 1.3) * 3 * wave;
        const rot = (p.rot0 * 0.42 * P.tilt) + Math.sin(t * p.rf + p.phase) * 0.06 * wave;
        const sc = p.k * (0.9 + 0.1 * fin) * (0.97 + 0.03 * fout);
        const px = p.x + bobx, py = p.y + bob, hw = sp.w * sc * 0.5, hh = sp.h * sc * 0.5, rr = Math.hypot(hw, hh);
        if (px < -rr || px > W + rr || py < -rr || py > H + rr) continue;
        p.draw = { a, rot, sc, px, py, sp };
        p.vis = true;
      }

      if (needSort) { order = parts.slice().sort((a, b) => a.z - b.z); needSort = false; }
      hits.length = 0;
      for (const p of order) {
        if (!p.vis) continue; p.vis = false;
        const q = p.draw, c = Math.cos(q.rot) * S, s = Math.sin(q.rot) * S;
        ctx.setTransform(c, s, -s, c, q.px * S, q.py * S);
        ctx.globalAlpha = q.a;
        ctx.drawImage(q.sp.c, -q.sp.w * q.sc / 2, -q.sp.h * q.sc / 2, q.sp.w * q.sc, q.sp.h * q.sc);
        if (q.a > 0.5) hits.push({ url: p.url, x: q.px, y: q.py, hw: q.sp.w * q.sc / 2, hh: q.sp.h * q.sc / 2, rot: q.rot });
      }
      ctx.globalAlpha = 1; ctx.setTransform(S, 0, 0, S, 0, 0);
      drawIslands(ctx, env);
      if (files.length && !stats.summarized && performance.now() - stats.at > 8000) {
        stats.summarized = true;
        diag('after 8 s: ' + stats.ok + ' loaded, ' + stats.fail + ' failed, ' + queue.length + ' waiting');
        if (stats.ok === 0 && stats.fail > 0) stats.hint = true;
      }
      if (stats.hint) {
        ctx.font = '600 14px Segoe UI, sans-serif'; ctx.textBaseline = 'middle';
        const msg = 'Photo Sea: your photos could not be loaded. Showing sample pictures. See host.log';
        const w = ctx.measureText(msg).width + 24, y = H - TASKBAR - 30;
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(110, y - 14, w, 28);
        ctx.fillStyle = '#fff'; ctx.fillText(msg, 122, y);
      }
    }
  });
})();
