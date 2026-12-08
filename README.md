# SWARM tablet prototype

Handheld factory UI for the SWARM hull cells, rebuilt from the Figma "UI v4" screens
(MCI Project Research, page Week 11). Plain HTML/CSS/JS, no build step.

## Flow

1. **Idle**: swipe up (or tap the arrow). A small face check pop-up scans the face, shows the match, then closes.
2. There is no separate badge step: the face is the sign-in.
3. The UI follows whoever was recognised:
   - **Manasvi Noronha**: supervisor, Clearance 3. Lands on the Floor with pending approvals.
   - **Maitreyi Verma**: operator, Clearance 1. Lands on Cell C1 with an alert for C7.
   - Anyone added in setup gets a role: Operator (CL 1), Materials (CL 1), Maintenance (CL 2) or Supervisor (CL 3).
     Maintenance can mark the paged A5 fault as cleared themselves.
4. **C7 fault**: Page maintenance → the tech clears it after about 8 s (or tap step 03) → Maitreyi taps
   **Request resume · M. Noronha**. The Resume button is locked at CL 3. Tapping it opens a face check that
   only a Clearance 3 face can pass.
5. Sign out from the name pill (top right). Manasvi signs in, opens the request from Pending approvals,
   and taps **Approve resume**. A second face check signs it off, and the resume is logged in Reports.

## Setting up faces (do this once on the iPad)

- Long-press **SWARM** on the idle screen for about 1 second, or open `…/#setup`.
- **Add person**: enter the name and pick a role, then capture five views (front, left, right, chin up, chin down).
  Each view is taken automatically once the head is held in position. Then check the five views and save.
- **Retake views** or **Remove** on any person card. **Test sign-in** checks a face without signing in.
- Samples are stored only in this browser (localStorage). Nothing is uploaded.
- **Reset demo** puts C7 back to held.
- Backup during a crit: tap the camera view in the pop-up 3 times to choose the person by hand.

## Running

- Locally: `python3 -m http.server 8765`, then open http://127.0.0.1:8765. The camera works on localhost.
- On the iPad the camera needs HTTPS, so host the folder on GitHub Pages or Netlify.
  Open the link in Safari, then Share → Add to Home Screen so it opens full screen.

## Direct links (for testing)

`#<user>/<screen>/<cell>/<c7 state>`, for example:

- `#manasvi/cell/c7/cleared`
- `#maitreyi/floor//requested`
- `#none/idle`
- `#reset`

The C7 states are `held`, `paged`, `cleared`, `requested` and `resumed`.

## Files

| Path | What it holds |
| --- | --- |
| `app.js` | Screens, state and flow |
| `face.js` | Camera, detection and matching (face-api / tfjs, runs on device) |
| `art/` | Line art exported from Figma as SVG |
| `feed/` | "Arm A5 camera" loop, from the Blender wrap render |
| `vendor/`, `models/` | face-api library and model weights |
| `test/` | Local test helpers only. Not needed for the demo. |
