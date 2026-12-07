// Face check: camera, detection and matching. Runs entirely in the browser (face-api / tfjs);
// face samples are stored in this browser's localStorage and never sent anywhere.
import * as faceapi from './vendor/face-api.esm.js';

const KEY = 'swarm_faces';
export const THRESHOLD = 0.5;   // lower = stricter match
let ready = null;
let stream = null;

export function load() {
  if (!ready) {
    ready = (async () => {
      await faceapi.tf.ready();
      const uri = new URL('./models', import.meta.url).href;
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(uri),
        faceapi.nets.faceLandmark68Net.loadFromUri(uri),
        faceapi.nets.faceRecognitionNet.loadFromUri(uri),
      ]);
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}

export async function startCamera(video) {
  stopCamera();
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
  });
  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  await video.play();
  if (!video.videoWidth) await new Promise(r => video.addEventListener('loadedmetadata', r, { once: true }));
}

export function stopCamera() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
}

const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });

export async function detect(video) {
  if (!video || video.readyState < 2) return null;
  return (await faceapi.detectSingleFace(video, options).withFaceLandmarks().withFaceDescriptor()) || null;
}

export function enrolled() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}

export function addSample(id, descriptor) {
  const all = enrolled();
  (all[id] = all[id] || []).push(Array.from(descriptor));
  localStorage.setItem(KEY, JSON.stringify(all));
  return all[id].length;
}

export function clearSamples(id) {
  const all = enrolled();
  delete all[id];
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function exportSamples() { return JSON.stringify(enrolled()); }

// Returns the number of samples imported, or null if the text isn't sample data.
export function importSamples(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== 'object') return null;
  const all = enrolled();
  let n = 0;
  for (const [id, list] of Object.entries(data)) {
    if (!Array.isArray(list)) continue;
    const ok = list.filter(d => Array.isArray(d) && d.length === 128);
    all[id] = (all[id] || []).concat(ok);
    n += ok.length;
  }
  if (!n) return null;
  localStorage.setItem(KEY, JSON.stringify(all));
  return n;
}

export function matcher() {
  const labeled = Object.entries(enrolled())
    .filter(([, v]) => v && v.length)
    .map(([k, v]) => new faceapi.LabeledFaceDescriptors(k, v.map(a => new Float32Array(a))));
  return labeled.length ? new faceapi.FaceMatcher(labeled, THRESHOLD) : null;
}

// Draw the 68 landmark points over a <canvas> that sits on top of an object-fit:cover <video>.
export function drawLandmarks(canvas, video, det) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width = canvas.clientWidth * 2, H = canvas.height = canvas.clientHeight * 2;
  ctx.clearRect(0, 0, W, H);
  if (!det || !video.videoWidth) return;
  const s = Math.max(W / video.videoWidth, H / video.videoHeight);
  const ox = (W - video.videoWidth * s) / 2, oy = (H - video.videoHeight * s) / 2;
  const pts = det.landmarks.positions.map(p => [ox + p.x * s, oy + p.y * s]);
  ctx.strokeStyle = 'rgba(249,249,249,.22)';
  ctx.lineWidth = 1.5;
  for (const [a, b] of [[0, 17], [17, 22], [22, 27], [27, 31], [31, 36], [36, 42], [42, 48], [48, 60], [60, 68]]) {
    ctx.beginPath();
    pts.slice(a, b).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(249,249,249,.9)';
  for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill(); }
}
