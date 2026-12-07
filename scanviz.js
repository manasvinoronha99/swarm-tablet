// Face scan visual: the camera is redrawn as a halftone dot field, with a landmark mesh, bounding boxes,
// feature crops (eyes, nose, mouth) and instrument marks drawn over it. Runs on its own animation loop;
// detections arrive about 10 times a second and the overlay eases toward each new one.

const W_ = '249,249,249';
const RED = '#E0301E';
const OR = '#E85002';

// Mesh edges over the 68-point landmark set (jaw 0-16, brows 17-26, nose 27-35, eyes 36-47, mouth 48-59).
const chain = (a, b, loop) => { const e = []; for (let i = a; i < b; i++) e.push([i, i + 1]); if (loop) e.push([b, a]); return e; };
const EDGES = [
  ...chain(0, 16), ...chain(17, 21), ...chain(22, 26), ...chain(27, 30), ...chain(31, 35),
  ...chain(36, 41, true), ...chain(42, 47, true), ...chain(48, 59, true),
  [0, 17], [16, 26], [17, 36], [21, 39], [22, 42], [26, 45], [21, 27], [22, 27], [27, 39], [27, 42],
  [39, 31], [42, 35], [30, 31], [30, 35], [31, 48], [35, 54], [33, 51], [1, 36], [15, 45], [2, 31], [14, 35],
  [3, 48], [4, 48], [13, 54], [12, 54], [5, 59], [11, 55], [6, 58], [10, 56], [8, 57], [7, 58], [9, 56],
  [41, 31], [46, 35], [2, 41], [14, 46], [31, 3], [35, 13],
];
const KEY = [8, 19, 24, 27, 30, 33, 36, 39, 42, 45, 48, 54, 57];
const FEATURES = [[36, 41], [42, 47], [27, 35], [48, 59]];  // crops shown in the strip

export class ScanViz {
  constructor(host) {
    this.host = host;
    host.querySelectorAll('canvas.sv').forEach(c => c.remove());
    const mk = cls => { const c = document.createElement('canvas'); c.className = `sv ${cls}`; host.appendChild(c); return c; };
    this.glow = mk('sv-glow');
    this.ht = mk('sv-ht');
    this.ov = mk('sv-ov');
    this.small = document.createElement('canvas');
    this.state = 'scan';
    this.det = null; this.pts = null; this.box = null; this.seen = 0;
    this.t0 = performance.now();
    this.run = false;
  }

  start(video) {
    this.video = video;
    this.run = true;
    const loop = now => { if (!this.run) return; this.frame(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  stop() { this.run = false; }
  // Freeze the last camera frame (used once the camera is switched off after a match).
  hold() { this.held = true; }
  resume() { this.held = false; this.det = null; this.pts = null; this.box = null; }
  setState(s) { this.state = s; }

  setDetection(det) {
    if (!det) { this.det = null; return; }
    this.det = det;
    this.seen = performance.now();
  }

  size() {
    const w = this.host.clientWidth * 2, h = this.host.clientHeight * 2;
    for (const c of [this.glow, this.ht, this.ov]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return [w, h];
  }

  // Map video pixel coords to canvas coords (object-fit: cover, mirrored like a selfie view).
  mapper(W, H) {
    const v = this.video, vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.max(W / vw, H / vh), ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
    return { s, ox, oy, vw, vh, f: (x, y) => [W - (ox + x * s), oy + y * s] };
  }

  frame(now) {
    const [W, H] = this.size();
    if (!W || !H) return;
    const v = this.video;
    const ready = v && v.videoWidth;
    if (!this.held) this.halftone(W, H, ready && v.readyState >= 2);
    const o = this.ov.getContext('2d');
    o.clearRect(0, 0, W, H);
    this.instruments(o, W, H, now);
    if (!ready) return;
    const m = this.mapper(W, H);
    if (this.held) { if (this.pts) this.overlay(o, W, H, now, m); return; }
    // ease the landmark set toward the latest detection
    const fresh = this.det && now - this.seen < 700;
    if (fresh) {
      const tgt = this.det.landmarks.positions.map(p => m.f(p.x, p.y));
      const b = this.det.detection.box;
      const [x1, y1] = m.f(b.x + b.width, b.y), [x2, y2] = m.f(b.x, b.y + b.height);
      const tb = [x1, y1, x2 - x1, y2 - y1];
      const k = 0.3;
      this.pts = this.pts ? this.pts.map((p, i) => [p[0] + (tgt[i][0] - p[0]) * k, p[1] + (tgt[i][1] - p[1]) * k]) : tgt;
      this.box = this.box ? this.box.map((q, i) => q + (tb[i] - q) * k) : tb;
    } else if (!this.det) { this.pts = null; this.box = null; }
    if (this.pts) this.overlay(o, W, H, now, m);
    else this.sweep(o, W, H, now);
  }

  // Video -> halftone dots. Brightness sets the dot size.
  halftone(W, H, ready) {
    const g = this.ht.getContext('2d');
    g.clearRect(0, 0, W, H);
    if (!ready) { this.glow.getContext('2d').clearRect(0, 0, W, H); return; }
    const cell = Math.max(7, Math.round(W / 150));
    const cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
    const sm = this.small; if (sm.width !== cols || sm.height !== rows) { sm.width = cols; sm.height = rows; }
    const sc = sm.getContext('2d', { willReadFrequently: true });
    const v = this.video, s = Math.max(W / v.videoWidth, H / v.videoHeight);
    const sw = W / s, sh = H / s, sx = (v.videoWidth - sw) / 2, sy = (v.videoHeight - sh) / 2;
    sc.save(); sc.translate(cols, 0); sc.scale(-1, 1);
    sc.drawImage(v, sx, sy, sw, sh, 0, 0, cols, rows);
    sc.restore();
    const d = sc.getImageData(0, 0, cols, rows).data;
    // normalise contrast so the face reads under any light
    let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 16) { const l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; if (l < lo) lo = l; if (l > hi) hi = l; }
    const span = Math.max(40, hi - lo);
    g.fillStyle = `rgba(${W_},.92)`;
    g.beginPath();
    const rMax = cell * 0.58;
    // the face glows: brightness is lifted inside an ellipse around the face box
    const b = this.box, fx = b ? (b[0] + b[2] / 2) / cell : 0, fy = b ? (b[1] + b[3] / 2) / cell : 0;
    const rx = b ? (b[2] / cell) * 0.95 : 1, ry = b ? (b[3] / cell) * 1.35 : 1;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        let l = ((d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) - lo) / span;
        l = Math.pow(Math.max(0, Math.min(1, l)), 0.9);
        if (b) { const dx = (x - fx) / rx, dy = (y - fy) / ry, q = dx * dx + dy * dy; if (q < 1) l = l * 0.85 + 0.22 * (1 - q); else l *= 0.55; }
        const r = rMax * (0.07 + 0.93 * Math.min(1, l));
        if (r < 0.6) continue;
        const cx = x * cell + cell / 2 + (y % 2 ? cell / 2 : 0), cy = y * cell + cell / 2;
        g.moveTo(cx + r, cy); g.arc(cx, cy, r, 0, 6.2832);
      }
    }
    g.fill();
    const gl = this.glow.getContext('2d');
    gl.clearRect(0, 0, W, H); gl.drawImage(this.ht, 0, 0);
  }

  // Edge rulers and crosshairs: always on, they make the frame read as an instrument.
  instruments(o, W, H, now) {
    o.save();
    o.strokeStyle = `rgba(${W_},.35)`; o.lineWidth = 1.5;
    o.beginPath();
    for (let x = 0; x <= W; x += 24) { const L = x % 192 === 0 ? 18 : 8; o.moveTo(x, 0); o.lineTo(x, L); }
    for (let y = 0; y <= H; y += 24) { const L = y % 192 === 0 ? 18 : 8; o.moveTo(0, y); o.lineTo(L, y); }
    o.stroke();
    o.strokeStyle = `rgba(${W_},.7)`; o.lineWidth = 2;
    for (const [fx, fy] of [[0.14, 0.2], [0.86, 0.2], [0.14, 0.8], [0.86, 0.8]]) {
      const x = W * fx, y = H * fy, a = 14;
      o.beginPath(); o.moveTo(x - a, y); o.lineTo(x + a, y); o.moveTo(x, y - a); o.lineTo(x, y + a); o.stroke();
    }
    o.restore();
  }

  // Before a face is found: a thin line sweeps the frame.
  sweep(o, W, H, now) {
    const t = ((now - this.t0) / 2200) % 1;
    const y = H * (0.08 + 0.84 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)));
    const g = o.createLinearGradient(0, y - 60, 0, y);
    g.addColorStop(0, `rgba(${W_},0)`); g.addColorStop(1, `rgba(${W_},.12)`);
    o.fillStyle = g; o.fillRect(0, y - 60, W, 60);
    o.strokeStyle = `rgba(${W_},.7)`; o.lineWidth = 2;
    o.beginPath(); o.moveTo(0, y); o.lineTo(W, y); o.stroke();
  }

  overlay(o, W, H, now, m) {
    const P = this.pts, st = this.state;
    const ink = st === 'deny' ? RED : `rgba(${W_},1)`;
    const pulse = 0.5 + 0.5 * Math.sin(now / 260);
    // forehead point, extrapolated up from the nose bridge
    const fh = [P[27][0] + (P[27][0] - P[30][0]) * 1.1, P[27][1] + (P[27][1] - P[30][1]) * 1.1];
    // mesh
    o.save();
    o.beginPath();
    for (const [a, b] of EDGES) { o.moveTo(P[a][0], P[a][1]); o.lineTo(P[b][0], P[b][1]); }
    o.moveTo(P[27][0], P[27][1]); o.lineTo(fh[0], fh[1]);
    o.moveTo(P[19][0], P[19][1]); o.lineTo(fh[0], fh[1]); o.lineTo(P[24][0], P[24][1]);
    o.lineJoin = 'round';
    o.lineWidth = 4.5; o.strokeStyle = 'rgba(0,0,0,.55)'; o.stroke();   // dark outline so the mesh reads over bright dots
    o.lineWidth = 1.6;
    o.strokeStyle = st === 'deny' ? 'rgba(224,48,30,.9)' : `rgba(${W_},${st === 'match' ? .95 : .8})`;
    o.stroke();
    for (const p of P) { o.fillStyle = 'rgba(0,0,0,.6)'; o.beginPath(); o.arc(p[0], p[1], 4, 0, 6.2832); o.fill(); o.fillStyle = `rgba(${W_},.9)`; o.beginPath(); o.arc(p[0], p[1], 2.4, 0, 6.2832); o.fill(); }
    o.fillStyle = ink;
    for (const i of KEY) { o.beginPath(); o.arc(P[i][0], P[i][1], 4, 0, 6.2832); o.fill(); }
    o.beginPath(); o.arc(fh[0], fh[1], 4, 0, 6.2832); o.fill();
    o.restore();

    // face box: thin frame, corner marks, red centre
    const [bx, by, bw, bh] = this.box;
    o.save();
    o.strokeStyle = st === 'deny' ? RED : `rgba(${W_},.85)`; o.lineWidth = 1.5;
    o.strokeRect(bx, by, bw, bh);
    o.lineWidth = 4; const c = Math.min(bw, bh) * 0.16;
    o.beginPath();
    for (const [x, y, sx, sy] of [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]]) {
      o.moveTo(x, y + sy * c); o.lineTo(x, y); o.lineTo(x + sx * c, y);
    }
    o.stroke();
    o.fillStyle = RED;
    o.beginPath(); o.arc(bx + bw / 2, by + bh / 2, 5 + pulse * 1.5, 0, 6.2832); o.fill();
    // scan band inside the box while matching
    if (st === 'scan') {
      const t = ((now - this.t0) / 1400) % 1, yy = by + bh * (0.5 - 0.5 * Math.cos(t * 6.2832));
      o.strokeStyle = OR; o.lineWidth = 2; o.globalAlpha = .9;
      o.beginPath(); o.moveTo(bx, yy); o.lineTo(bx + bw, yy); o.stroke(); o.globalAlpha = 1;
    }
    o.restore();

    // feature boxes (eyes, nose, mouth) with red centres, and the crop strip they feed
    const boxes = FEATURES.map(([a, b]) => {
      let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
      for (let i = a; i <= b; i++) { x1 = Math.min(x1, P[i][0]); y1 = Math.min(y1, P[i][1]); x2 = Math.max(x2, P[i][0]); y2 = Math.max(y2, P[i][1]); }
      const pw = (x2 - x1) * 0.35 + 8, ph = (y2 - y1) * 0.6 + 8;
      return [x1 - pw, y1 - ph, x2 - x1 + pw * 2, y2 - y1 + ph * 2];
    });
    o.save();
    o.strokeStyle = `rgba(${W_},.75)`; o.lineWidth = 1.2;
    for (const [x, y, w, h] of boxes) {
      o.strokeRect(x, y, w, h);
      o.fillStyle = RED; o.beginPath(); o.arc(x + w / 2, y + h / 2, 3.2, 0, 6.2832); o.fill();
    }
    o.restore();
    this.strip(o, W, H, boxes, m, [bx, by, bw, bh]);
  }

  // Live crops of each feature, in a strip along the bottom right, linked to the face box by an arc.
  strip(o, W, H, boxes, m, fb) {
    const n = boxes.length, tw = Math.round(W * 0.125), th = Math.round(tw * 0.58), gap = 10;
    const x0 = W - 24 - n * tw - (n - 1) * gap, y0 = H - 24 - th;
    const v = this.video;
    const tc = this.tiles || (this.tiles = document.createElement('canvas'));
    const TW = n * tw + (n - 1) * gap;
    if (TW < 1 || th < 1) return;
    if (tc.width !== TW || tc.height !== th) { tc.width = TW; tc.height = th; }
    if (!this.held && v.readyState >= 2) {
      const t = tc.getContext('2d');
      t.clearRect(0, 0, TW, th);
      const faceW = fb[2] / m.s;                 // face width in video pixels
      boxes.forEach(([x, y, w, h], i) => {
        const tx = i * (tw + gap);
        const cxv = (W - (x + w / 2) - m.ox) / m.s, cyv = (y + h / 2 - m.oy) / m.s;  // feature centre, video coords
        const cw = faceW * 0.46, ch = cw * th / tw;
        t.save(); t.translate(tx + tw, 0); t.scale(-1, 1);
        try { t.drawImage(v, cxv - cw / 2, cyv - ch / 2, cw, ch, 0, 0, tw, th); } catch {}
        t.restore();
      });
    }
    o.save();
    o.drawImage(tc, x0, y0);
    for (let i = 0; i < n; i++) {
      const tx = x0 + i * (tw + gap);
      o.fillStyle = 'rgba(0,0,0,.18)'; o.fillRect(tx, y0, tw, th);
      o.strokeStyle = `rgba(${W_},.8)`; o.lineWidth = 1.5; o.strokeRect(tx, y0, tw, th);
      o.fillStyle = RED; o.beginPath(); o.arc(tx + tw / 2, y0 + th / 2, 3, 0, 6.2832); o.fill();
    }
    // connector arc from the face box to the strip, with an arrowhead
    const sx = fb[0] + fb[2], sy = fb[1] + fb[3] * 0.75, ex = x0 + (n * tw + (n - 1) * gap) * 0.5, ey = y0 - 6;
    const cx = Math.max(sx, ex) + 60, cy = (sy + ey) / 2;
    o.strokeStyle = `rgba(${W_},.55)`; o.lineWidth = 1.5;
    o.beginPath(); o.moveTo(sx, sy); o.quadraticCurveTo(cx, cy, ex, ey); o.stroke();
    const ang = Math.atan2(ey - cy, ex - cx), a = 12;
    o.beginPath(); o.moveTo(ex, ey); o.lineTo(ex - a * Math.cos(ang - .45), ey - a * Math.sin(ang - .45));
    o.moveTo(ex, ey); o.lineTo(ex - a * Math.cos(ang + .45), ey - a * Math.sin(ang + .45)); o.stroke();
    o.restore();
  }
}
