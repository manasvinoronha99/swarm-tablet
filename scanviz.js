// Face scan overlay: the colour camera feed stays as it is; a light layer on top marks what is being read:
// corner brackets around the face, a sparse landmark mesh, an eye window, a mouth box and two crosshairs.
// Runs on its own animation loop; detections arrive about 10 times a second and the overlay eases toward each one.

const W_ = '249,249,249';
const RED = '224,48,30';
const OR = '#E85002';

// A sparse mesh over the 68-point landmark set: jaw, brows, nose, eye corners and mouth.
const EDGES = [
  [0, 4], [4, 8], [8, 12], [12, 16],
  [17, 19], [19, 21], [22, 24], [24, 26], [21, 27], [22, 27],
  [27, 30], [30, 31], [30, 35], [31, 33], [33, 35],
  [36, 39], [42, 45], [39, 27], [27, 42], [17, 36], [26, 45],
  [31, 48], [35, 54], [48, 51], [51, 54], [54, 57], [57, 48],
  [4, 48], [12, 54], [8, 57], [0, 36], [16, 45],
];
const POINTS = [0, 4, 8, 12, 16, 17, 19, 21, 22, 24, 26, 27, 30, 31, 33, 35, 36, 39, 42, 45, 48, 51, 54, 57];

export class ScanViz {
  constructor(host) {
    this.host = host;
    host.querySelectorAll('canvas.sv').forEach(c => c.remove());
    const mk = cls => { const c = document.createElement('canvas'); c.className = `sv ${cls}`; host.appendChild(c); return c; };
    this.still = mk('sv-still');   // last camera frame, shown once the camera is switched off
    this.ov = mk('sv-ov');
    this.state = 'scan';
    this.det = null; this.pts = null; this.box = null; this.seen = 0; this.matchAt = 0;
    this.t0 = performance.now();
    this.run = false; this.held = false;
  }

  start(video) {
    this.video = video;
    this.run = true;
    const loop = now => { if (!this.run) return; this.frame(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  stop() { this.run = false; }
  setState(s) { if (s === 'match' && this.state !== 'match') this.matchAt = performance.now(); this.state = s; }
  setDetection(det) { this.det = det || null; if (det) this.seen = performance.now(); }

  // Freeze on the last frame (the camera is switched off after a match or a refusal).
  hold() {
    this.held = true;
    const v = this.video, [W, H] = this.size();
    if (!v || !v.videoWidth || !W) return;
    const g = this.still.getContext('2d'), m = this.mapper(W, H);
    g.save(); g.translate(W, 0); g.scale(-1, 1);
    g.drawImage(v, m.ox, m.oy, v.videoWidth * m.s, v.videoHeight * m.s);
    g.restore();
    this.still.style.opacity = '1';
  }
  resume() {
    this.held = false; this.det = null; this.pts = null; this.box = null;
    this.still.style.opacity = '0';
  }

  size() {
    const w = this.host.clientWidth * 2, h = this.host.clientHeight * 2;
    for (const c of [this.still, this.ov]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return [w, h];
  }

  // Video pixel coords -> canvas coords (object-fit: cover, mirrored like a selfie view).
  mapper(W, H) {
    const v = this.video, s = Math.max(W / v.videoWidth, H / v.videoHeight);
    const ox = (W - v.videoWidth * s) / 2, oy = (H - v.videoHeight * s) / 2;
    return { s, ox, oy, f: (x, y) => [W - (ox + x * s), oy + y * s] };
  }

  frame(now) {
    const [W, H] = this.size();
    if (!W || !H) return;
    const o = this.ov.getContext('2d');
    o.clearRect(0, 0, W, H);
    const v = this.video;
    if (!v || !v.videoWidth) return;
    if (!this.held) {
      const m = this.mapper(W, H);
      if (this.det && now - this.seen < 700) {
        const tgt = this.det.landmarks.positions.map(p => m.f(p.x, p.y));
        const b = this.det.detection.box;
        const [x1, y1] = m.f(b.x + b.width, b.y), [x2, y2] = m.f(b.x, b.y + b.height);
        const tb = [x1, y1, x2 - x1, y2 - y1], k = 0.3;
        this.pts = this.pts ? this.pts.map((p, i) => [p[0] + (tgt[i][0] - p[0]) * k, p[1] + (tgt[i][1] - p[1]) * k]) : tgt;
        this.box = this.box ? this.box.map((q, i) => q + (tb[i] - q) * k) : tb;
      } else if (!this.det) { this.pts = null; this.box = null; }
    }
    if (this.pts) this.overlay(o, now);
    else if (!this.held) this.sweep(o, W, H, now);
  }

  // No face yet: a faint line drifts down the frame.
  sweep(o, W, H, now) {
    const t = ((now - this.t0) / 2600) % 1;
    const y = H * (0.1 + 0.8 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)));
    o.strokeStyle = `rgba(${W_},.45)`; o.lineWidth = 2;
    o.beginPath(); o.moveTo(W * 0.2, y); o.lineTo(W * 0.8, y); o.stroke();
  }

  overlay(o, now) {
    const P = this.pts, st = this.state;
    const ink = a => (st === 'deny' ? `rgba(${RED},${a})` : `rgba(${W_},${a})`);
    const since = st === 'match' ? Math.min(1, (now - this.matchAt) / 500) : 0;
    const [bx, by, bw, bh] = this.box;
    o.save();
    o.lineCap = 'round'; o.lineJoin = 'round';
    o.shadowColor = 'rgba(0,0,0,.45)'; o.shadowBlur = 6;

    // corner brackets; they close in slightly on a match
    const pad = 18 * (1 - since), c = Math.min(bw, bh) * 0.2;
    const x0 = bx - pad, y0 = by - pad, x1 = bx + bw + pad, y1 = by + bh + pad;
    o.strokeStyle = ink(.95); o.lineWidth = 3.5;
    o.beginPath();
    o.moveTo(x0, y0 + c); o.lineTo(x0, y0); o.lineTo(x0 + c, y0);
    o.moveTo(x1 - c, y0); o.lineTo(x1, y0); o.lineTo(x1, y0 + c);
    o.moveTo(x0, y1 - c); o.lineTo(x0, y1); o.lineTo(x0 + c, y1);
    o.moveTo(x1 - c, y1); o.lineTo(x1, y1); o.lineTo(x1, y1 - c);
    o.stroke();

    // sparse mesh
    o.strokeStyle = ink(.45 + .3 * since); o.lineWidth = 1.5;
    o.beginPath();
    for (const [a, b] of EDGES) { o.moveTo(P[a][0], P[a][1]); o.lineTo(P[b][0], P[b][1]); }
    o.stroke();
    o.fillStyle = ink(.95);
    for (const i of POINTS) { o.beginPath(); o.arc(P[i][0], P[i][1], 3.4, 0, 6.2832); o.fill(); }

    // eye window across both eyes, and a box on the mouth
    const span = (a, b, px, py) => {
      let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
      for (let i = a; i <= b; i++) { x1 = Math.min(x1, P[i][0]); y1 = Math.min(y1, P[i][1]); x2 = Math.max(x2, P[i][0]); y2 = Math.max(y2, P[i][1]); }
      return [x1 - px, y1 - py, x2 - x1 + px * 2, y2 - y1 + py * 2];
    };
    const eyeW = Math.abs(P[45][0] - P[36][0]);
    o.strokeStyle = ink(.7); o.lineWidth = 1.5;
    o.strokeRect(...span(36, 47, eyeW * 0.18, eyeW * 0.16));
    o.strokeRect(...span(48, 59, eyeW * 0.1, eyeW * 0.08));

    // two crosshairs off the face, like registration marks
    const cross = (x, y, a) => { o.moveTo(x - a, y); o.lineTo(x + a, y); o.moveTo(x, y - a); o.lineTo(x, y + a); };
    o.strokeStyle = ink(.8); o.lineWidth = 1.5;
    o.beginPath(); cross(bx + bw * 1.08, by + bh * 0.05, 12); cross(bx - bw * 0.1, by + bh * 0.95, 12); o.stroke();

    // while matching, a thin orange line reads down the face
    if (st === 'scan') {
      const t = ((now - this.t0) / 1500) % 1, yy = by + bh * (0.5 - 0.5 * Math.cos(t * 6.2832));
      o.shadowBlur = 0; o.strokeStyle = OR; o.lineWidth = 2; o.globalAlpha = .85;
      o.beginPath(); o.moveTo(bx, yy); o.lineTo(bx + bw, yy); o.stroke();
    }
    o.restore();
  }
}
