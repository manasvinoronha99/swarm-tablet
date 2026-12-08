// Live link to the Blender model: posts the app state to a private ntfy.sh topic, which the
// swarm_live.py script inside Blender listens to. Sends only when the state changes; no names or face data.
export const LINK_TOPIC = 'swarm-5f88f3618fb6';
const URL = `https://ntfy.sh/${LINK_TOPIC}`;

let last = '', timer = null;

function post(body) {
  fetch(URL, { method: 'POST', body, keepalive: true }).catch(() => {});
}

// state: { c7, c1paused, role, view }
export function publish(state) {
  const body = JSON.stringify(state);
  if (body === last) return;
  last = body;
  clearTimeout(timer);
  timer = setTimeout(() => post(body), 150);   // coalesce quick bursts (screen + state change together)
}

export function event(name) {
  post(JSON.stringify({ event: name, t: Date.now() }));
}
