# Moonlit Water — Assignment 4

An interactive water scene adapted from idootop's WebGL2 Water project, with moonlit colors and repeating moon tiles. The project uses the Assignment 4 template's Node.js server and Vite client setup.

## Run locally

Install dependencies once with `npm install`. Open two terminals in the project folder:

- `npm run server` starts the Node.js WebSocket server on port 3000.
- `npm run client` starts the website. Open the address printed by Vite.

Restart the server after editing its code; Vite reloads client changes automatically.

## Where the code lives

- `source/server/main.js`: starts the server, accepts connections, parses JSON, and handles message types.
- `source/client/src/network.ts`: connects the browser to the server and handles connection events and incoming messages.
- `source/client/src/main.ts`: starts the water application and the network connection.
- `source/client/src/app.ts`: water interactions and animation.
- `source/client/src/shaders/`: water appearance, simulation, and lighting.
- `source/client/public/`: textures and models.

`source/client/main.jsx` and `index-template.html` are retained template examples, not the active water entry point.

## Current message flow

1. The browser opens a WebSocket connection.
2. The server checks the session code in the connection URL, admits up to two sockets to that room, and sends a `welcome` message. A third socket receives `session_full` and is closed.
3. The browser sends `{ "type": "hello" }` after connecting.
4. The server logs that the client confirmed the connection.

Local clicks and drags now send `{ "type": "ripple", "x": 0.2, "z": 0.8 }`, where x and z are fractions of the pool between 0 and 1. The server validates and forwards each ripple only to the other browser in the same session, excluding its creator. Receiving browsers convert the position to their own pool dimensions and add the ripple without sending it again.

To try sharing locally, run both commands above and open the client URL. The page creates a session URL and shows a connection panel. Copy the invite link into a second browser window (opening the bare URL again creates a separate room). Click the water away from floating objects in either window. Both windows should show the disturbance at the same relative pool position.

Each room allows two browser connections, not two authenticated identities; each tab uses one slot. The panel shows 1/2 or 2/2 connected. A third visitor sees a full-session message and can retry after someone leaves or start a new pool. Disconnecting releases a slot; a heartbeat also removes broken connections. Empty rooms are deleted. Rooms are held in memory and reset when the server restarts; refresh to reconnect.

Ripple actions and object positions are shared; exact wave states are not synchronized. The Render server URL is configured in `source/client/.env.production`. Localhost invite links work only on the same computer; use the published GitHub Pages session link for separate laptops. Final published deployment must still be tested across devices.

### Check the two-person limit

1. Open the website and copy its invite URL into a second window: both show 2/2.
2. Open that exact URL in a third window: it shows Session full.
3. Close one admitted window, then retry in the third: it joins.
4. Start a new pool: its ripples stay separate from the first session.

## Hosting setup

The server is hosted at https://assignment4-lab.onrender.com/. `source/client/.env.production` sets `VITE_SERVER_URL=wss://assignment4-lab.onrender.com/` for production builds. The GitHub Pages workflow builds the client with the repository name as its base path. Texture images and GLB model paths use that base. Local development still connects to `ws://127.0.0.1:3000/`. After pushing these files, verify the GitHub Pages deployment and share its session invite URL (not the Render server URL).

## Resources and process

- [Assignment 4 template](https://github.com/PUDT3101C-Fall2026/assignment-4-template): initial client/server structure.
- [idootop WebGL2 Water](https://github.com/idootop/webgl2-water): water scene, shaders, and simulation.
- [Evan Wallace WebGL Water](https://github.com/evanw/webgl-water): original project underlying the adaptation.
- OpenAI Codex: setup guidance, lighting and tile edits, and the client/server connection, shared ripple events, and two-person sessions. Example requests included “fix the moon back to sky” and “I need all the server stuff to be in a good readable way so that my professor can grade it.”

Add the moon tile image's source/credit and any other resources used before submission.


## Click to add shared objects

The pool starts with one shared duck. Click a 3D preview to add a duck, donut, or paper boat. Each click creates a new object, up to 12 per room. Drag a preview to rotate it without adding. Both users can drag any object in the water; the server grants the first grab until release. Positions, buoyancy, drifting, and surface tilt are shared. One visible browser samples its water simulation and publishes object motion at up to 20 updates per second; the server validates those updates and forwards them to both users. Moving an object disturbs each browser's water.

`modelPanel.ts` creates previews and add requests; `sharedTypes.ts` defines messages; `core/SharedObjects.ts` loads and places shared models; `core/InputManager.ts` handles dragging; `network.ts` exchanges messages; `source/server/main.js` stores room objects, validates positions, and enforces drag locks. Late joiners receive an object snapshot. Leaving removes objects added by that connection and releases its locks. The starter duck remains until the room empties. Exact wave states are not synchronized, so the elected browser supplies the common object motion.

## Original duck physics with shared objects

`SharedObjects.ts` now uses an actual `PhysicsEngine` instance per object rather than a substitute spring/slope animation. That is the original `Physics.ts` implementation: gravity, submerged-volume buoyancy, viscosity, wall/floor bounce, water displacement (radius 0.25, impact strength 0.04), and cursor repulsion. Hovering near a float pushes it without clicking, as in the original demo. Both participants' cursor positions are sent to the physics host. Models turn toward their velocity and use the original visual offset.

One elected visible browser runs physics and sends motion through the server to both users. Drag locks and revisions prevent physics from overriding a grab. A released object resumes the original physics. The host changes when needed; exact water fields remain local. Server v2 must be restarted after this update. A client connected to an older server shows an explicit restart message rather than silently leaving floats static.
