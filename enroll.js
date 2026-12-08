// Guided enrolment: details -> five face views captured automatically -> review and save.
// Each view is taken once the head is held in the right position for a moment; a cross-shaped pad shows
// where the head is pointing and which views are done.

const VIEWS = [
  { k: 'front', label: 'Front', say: 'Look straight at the tablet' },
  { k: 'left',  label: 'Left',  say: 'Turn your head slightly left' },
  { k: 'right', label: 'Right', say: 'Now slightly right' },
  { k: 'up',    label: 'Up',    say: 'Tilt your chin up a little' },
  { k: 'down',  label: 'Down',  say: 'Tilt your chin down a little' },
];
const CELL = { front: [1, 1], left: [0, 1], right: [2, 1], up: [1, 0], down: [1, 2] };
const C = 150, G = 14, PAD = 3 * C + 2 * G;   // pad cell size, gap, total
const HOLD_MS = 700, GIVE_UP_MS = 9000;

// Head pose from landmarks, in the mirrored (selfie) frame: yaw < 0 = turned left, pitch grows as the chin drops.
function pose(det) {
  const P = det.landmarks.positions, L = P[36], R = P[45], N = P[30];
  const ex = (L.x + R.x) / 2, ey = (L.y + R.y) / 2, ed = Math.hypot(R.x - L.x, R.y - L.y);
  return { yaw: -(N.x - ex) / ed, pitch: (N.y - ey) / ed };
}

function crop(video, det, size = 300) {
  const b = det.detection.box, s = Math.max(b.width, b.height) * 1.55;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2 - b.height * 0.05;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.translate(size, 0); g.scale(-1, 1);
  g.drawImage(video, cx - s / 2, cy - s / 2, s, s, 0, 0, size, size);
  return c.toDataURL('image/jpeg', 0.82);
}

export function openEnroll(ctx, editId) {
  const { px, clr, esc, ROLES } = ctx;
  const existing = editId ? ctx.people()[editId] : null;
  const st = { step: 'details', full: existing ? existing.full : '', kind: existing ? existing.kind : 'operator', shots: [], base: null };
  let run = 0, viz = null;

  ctx.closeLayer('.layer');
  const dim = document.createElement('div'); dim.className = 'dim layer';
  const box = document.createElement('div'); box.className = 'modal layer enroll'; box.style.cssText = px(120, 100, 1680, 880);
  ctx.overlay.append(dim, box);
  ctx.bands(ctx.overlay);

  const close = () => { run++; if (viz) viz.stop(); ctx.face.stopCamera(); ctx.closeLayer('.layer'); };

  const header = title => {
    const n = ['details', 'capture', 'review'].indexOf(st.step);
    return `<div class="abs" style="${px(40, 30)};font:300 40px var(--sans)">${title}</div>
      ${['Details', 'Views', 'Save'].map((s, i) => `
        <i class="abs" style="${px(1060 + i * 180, 46, 164, 4)};background:${i < n ? 'var(--or)' : i === n ? 'var(--am)' : '#444'}"></i>
        <div class="abs lbl" style="${px(1060 + i * 180, 60)};${i === n ? 'color:var(--am)' : ''}">${i + 1} ${s}</div>`).join('')}
      <button class="abs" data-x="close" style="${px(1608, 22, 48, 48)};font:300 34px var(--sans);opacity:.6">×</button>`;
  };

  const pad = live => `<div class="vpad" id="vpad" style="width:${PAD}px;height:${PAD}px">
      ${VIEWS.map((v, i) => {
        const [cx, cy] = CELL[v.k], shot = st.shots[i];
        const tgt = live && i === st.shots.length;
        return `<div class="vcell${shot ? ' done' : ''}${tgt ? ' tgt' : ''}" id="vc_${v.k}" style="left:${cx * (C + G)}px;top:${cy * (C + G)}px;width:${C}px;height:${C}px">
          ${shot ? `<img src="${shot.img}">` : ''}<span class="lbl">${v.label}</span></div>`;
      }).join('')}
      ${live ? '<i class="vdot" id="vdot"></i>' : ''}</div>`;

  function render() {
    if (st.step === 'details') {
      box.innerHTML = header(existing ? 'Retake views' : 'Add a person') + `
        <div class="abs lbl" style="${px(40, 132)}">Full name</div>
        <input id="ename" class="abs field" style="${px(40, 158, 760, 76)}" value="${esc(st.full)}" placeholder="First and last name" autocomplete="off" autocapitalize="words" spellcheck="false">
        <div class="abs lbl" style="${px(40, 272)}">Role</div>
        ${Object.entries(ROLES).map(([k, r], i) => `
          <button class="abs rolecard${st.kind === k ? ' on' : ''}" data-kind="${k}" style="${px(40 + (i % 2) * 390, 298 + Math.floor(i / 2) * 170, 374, 154)}">
            <span class="rt">${r.role}</span><span class="rd">${r.does}</span><span class="rc">${clr(r.cl)}</span></button>`).join('')}
        <div class="abs" style="${px(900, 150, 740, PAD)};display:flex;justify-content:center">${pad(false)}</div>
        <button class="btn dk" data-x="close" style="${px(1020, 776, 300, 72)};font-size:18px">Cancel</button>
        <button class="btn or" data-x="next" style="${px(1340, 776, 300, 72)};font-size:18px">Capture views</button>`;
      const input = box.querySelector('#ename');
      input.oninput = () => { st.full = input.value; };
      box.querySelectorAll('.rolecard').forEach(b => (b.onclick = () => {
        st.kind = b.dataset.kind; box.querySelectorAll('.rolecard').forEach(x => x.classList.toggle('on', x === b));
      }));
      box.querySelector('[data-x=next]').onclick = () => {
        st.full = input.value.trim().replace(/\s+/g, ' ');
        if (!st.full) { input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); input.focus(); return; }
        input.blur();
        st.step = 'capture'; st.shots = []; st.base = null; capture();
      };
    } else if (st.step === 'capture') {
      box.innerHTML = header(esc(st.full)) + `
        <div class="cam" id="ecam" style="${px(40, 120, 960, 720)}"><video id="evid" playsinline muted autoplay></video>
          <div class="flash" id="eflash"></div><div class="camlbl"><i></i><span id="etxt">STARTING CAMERA</span></div></div>
        <div class="abs lbl" id="ecount" style="${px(1040, 124)}">View 1 / 5</div>
        <div class="abs" id="esay" style="${px(1040, 150, 600)};font:300 38px/1.2 var(--sans)">${VIEWS[0].say}</div>
        <div class="abs" style="${px(1040, 250, 600, PAD)};display:flex;justify-content:center">${pad(true)}</div>
        <div class="abs" style="${px(1040, 748, 600, 6)};border-radius:3px;background:rgba(249,249,249,.1);overflow:hidden"><i id="ehold" style="display:block;height:100%;width:0;background:var(--or)"></i></div>
        <button class="btn dk" data-x="restart" style="${px(1040, 776, 290, 72)};font-size:18px">Start over</button>
        <button class="btn dk" data-x="close" style="${px(1350, 776, 290, 72)};font-size:18px">Cancel</button>`;
      box.querySelector('[data-x=restart]').onclick = () => { st.shots = []; st.base = null; capture(); };
    } else {
      const r = ROLES[st.kind];
      box.innerHTML = header('Check and save') + `
        ${st.shots.map((s, i) => `<div class="abs" style="${px(40 + i * 324, 140, 300, 300)};border-radius:8px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(249,249,249,.25)">
            <img src="${s.img}" style="width:100%;height:100%;object-fit:cover;display:block"></div>
          <div class="abs lbl" style="${px(40 + i * 324, 452)}">${VIEWS[i].label}</div>`).join('')}
        <div class="abs" style="${px(40, 520)};font:300 52px var(--sans)">${esc(st.full)}</div>
        <div class="abs" style="${px(42, 594)};display:flex;align-items:center;gap:14px"><span class="lbl">${r.roleLong}</span>${clr(r.cl)}</div>
        <button class="btn dk" data-x="retake" style="${px(1020, 776, 300, 72)};font-size:18px">Retake views</button>
        <button class="btn or" data-x="save" style="${px(1340, 776, 300, 72)};font-size:18px">Save person</button>`;
      box.querySelector('[data-x=retake]').onclick = () => { st.step = 'capture'; st.shots = []; st.base = null; capture(); };
      box.querySelector('[data-x=save]').onclick = () => {
        const id = existing ? existing.id : `${st.full.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Math.random().toString(36).slice(2, 6)}`;
        close();
        ctx.save({ id, full: st.full, kind: st.kind }, st.shots);
      };
    }
    box.querySelectorAll('[data-x=close]').forEach(b => (b.onclick = close));
  }

  async function capture() {
    const my = ++run;
    render();
    const vid = box.querySelector('#evid'), host = box.querySelector('#ecam');
    const $ = id => box.querySelector('#' + id);
    if (viz) viz.stop();
    viz = new ctx.ScanViz(host); viz.start(vid);
    try { await ctx.face.load(); if (my !== run) return; await ctx.face.startCamera(vid); }
    catch (e) { if (my === run) $('etxt').textContent = `CAMERA UNAVAILABLE · ${(e && e.name) || 'ERROR'}`; return; }
    let holdStart = 0, viewStart = performance.now(), dot = [0, 0];
    while (my === run && st.shots.length < VIEWS.length) {
      const d = await ctx.face.detect(vid).catch(() => null);
      if (my !== run) return;
      viz.setDetection(d);
      const now = performance.now(), v = VIEWS[st.shots.length];
      let ok = false;
      if (d && d.detection.score > 0.6) {
        const p = pose(d), b = st.base || { yaw: 0, pitch: p.pitch };
        const dy = p.yaw - b.yaw, dp = p.pitch - b.pitch;
        const close_ = d.detection.box.width / vid.videoWidth > 0.16;
        ok = close_ && { front: Math.abs(p.yaw) < 0.08, left: dy < -0.12, right: dy > 0.12, up: dp < -0.06, down: dp > 0.06 }[v.k];
        const tx = Math.max(-190, Math.min(190, dy * 1050)), ty = Math.max(-190, Math.min(190, dp * 2100));
        dot = [dot[0] + (tx - dot[0]) * 0.5, dot[1] + (ty - dot[1]) * 0.5];
        $('vdot').style.transform = `translate(${dot[0]}px, ${dot[1]}px)`;
        $('vdot').style.opacity = '1';
        $('etxt').textContent = close_ ? (ok ? 'HOLD STILL' : 'FACE FOUND') : 'MOVE A LITTLE CLOSER';
        $('vdot').classList.toggle('ok', !!ok);
      } else {
        $('vdot').style.opacity = '.25';
        $('etxt').textContent = 'LOOKING FOR A FACE';
      }
      holdStart = ok ? holdStart || now : 0;
      const k = holdStart ? Math.min(1, (now - holdStart) / HOLD_MS) : 0;
      $('ehold').style.width = `${k * 100}%`;
      // take the view once it has been held, or after a while take the best available so nobody gets stuck
      if (d && (k >= 1 || now - viewStart > GIVE_UP_MS)) {
        if (v.k === 'front') st.base = pose(d);
        st.shots.push({ k: v.k, desc: Array.from(d.descriptor), img: crop(vid, d) });
        const fl = $('eflash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
        const cell = $(`vc_${v.k}`); cell.classList.remove('tgt'); cell.classList.add('done');
        cell.insertAdjacentHTML('afterbegin', `<img src="${st.shots[st.shots.length - 1].img}">`);
        const next = VIEWS[st.shots.length];
        if (next) { $(`vc_${next.k}`).classList.add('tgt'); $('esay').textContent = next.say; $('ecount').textContent = `View ${st.shots.length + 1} / 5`; }
        holdStart = 0; viewStart = performance.now(); dot = [0, 0];
        $('ehold').style.width = '0%';
        await ctx.sleep(450);
      }
      await ctx.sleep(30);
    }
    if (my !== run) return;
    viz.hold(); ctx.face.stopCamera(); viz.stop();
    await ctx.sleep(300);
    if (my !== run) return;
    st.step = 'review'; render();
  }

  render();
}
