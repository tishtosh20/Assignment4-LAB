# Moonlit Water — Assignment 4: Collaboration

A shared moonlit pool for two people. Visitors join through an invite link, make ripples, add ducks/donuts/paper boats, and push or drag each other's objects. The browser renders the water with Three.js; a Node.js WebSocket server keeps participants in the same session and shares their interactions.

## Run locally

Run these commands from the repository's main folder:

```bash
npm install
npm run server
```

In a second terminal:

```bash
npm run client
```

Open the address printed by Vite. Use **Copy invite link** to open the same session in another browser/private window. Opening the website without the session code creates a different room. Restart the server after editing server code; Vite reloads client changes automatically.

## Controls and collaboration

- Press and drag on the water to create ripples and water-swipe sounds.
- Hover near objects to push them using the original duck physics.
- Click a model preview to add it to the shared water; drag the preview to rotate it.
- Both people can drag any floating object. The first grab holds the object until release, preventing competing drags.
- Each session admits two browser connections and up to 12 objects. A third visitor sees **Session full**.
- The panel shows connection status and an invite link. **Play music** enables looping background music, with a separate pause control.

Each tab counts as one participant; there are no accounts. Leaving removes objects added by that connection and releases its drag locks. The initial duck belongs to the pool. Empty rooms are deleted; restarting the server resets in-memory sessions.

## Code map

| File                                                          | Responsibility                                                                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `source/server/main.js`                                       | Room admission, message validation, object state, drag locks, and physics-host election           |
| `source/client/src/main.ts`                                   | Starts the scene/UI/audio and connects network callbacks                                          |
| `source/client/src/network.ts`                                | WebSocket connection, invite panel, status, and message transport                                 |
| `source/client/src/sharedTypes.ts`                            | Browser message and object-state definitions                                                      |
| `source/client/src/app.ts`                                    | Scene setup, resizing, input callbacks, and animation loop                                        |
| `source/client/src/core/InputManager.ts`                      | Pointer hit testing, dragging, hover positions, and swipe detection                               |
| `source/client/src/core/SharedObjects.ts`                     | Loads shared models, applies snapshots, runs host physics, and smooths rendering                  |
| `source/client/src/core/Physics.ts`                           | Original floating-object buoyancy, gravity, viscosity, pointer repulsion, and wall/floor response |
| `source/client/src/core/Water.ts`                             | GPU water simulation and surface sampling                                                         |
| `source/client/src/core/Renderer.ts`                          | Pool, lighting, reflections/refraction, and offscreen rendering                                   |
| `source/client/src/shaders/`                                  | GLSL water simulation and appearance                                                              |
| `source/client/src/modelPanel.ts`                             | Interactive 3D object picker                                                                      |
| `source/client/src/backgroundMusic.ts` / `waterSwipeSound.ts` | Local music and shared swipe-event playback                                                       |
| `source/client/public/`                                       | Model, image, and audio assets                                                                    |

`source/client/main.jsx` and `index-template.html` are retained class-template examples. The active page is `source/client/index.html`, which loads `src/main.ts`.

## How messages work

1. The page reads or generates a `?session=...` code and opens a WebSocket connection carrying that code.
2. The server validates the code, admits at most two clients, and sends a welcome message, participant count, physics role, and object snapshot.
3. A local water interaction renders immediately and sends a JSON message such as `{ "type": "ripple", "x": 0.2, "z": 0.8 }`. Positions use fractions of the pool so different window sizes share the same relative location.
4. The server forwards the ripple/swipe to the partner, excluding the creator to avoid duplicate playback. Received events are applied without being sent back again.
5. Object add/grab/move/release requests are validated by the server. The server broadcasts the approved object state to both clients.

The main messages are `ripple`, `pointer`, `water_swipe`, `add_object`, `grab_object`, `move_object`, `release_object`, and `physics_frame`. Server replies include `welcome`, `presence`, `objects`, `physics_role`, and full/invalid-session errors.

### Shared floating physics

One visible browser runs the original `PhysicsEngine` for each float and sends motion at up to 20 updates per second. Both users' hover positions reach that physics host. The other browser follows server-approved motion rather than calculating a competing result. Display interpolation smooths incoming updates.

The server changes the physics host when needed. An **epoch** identifies the current host assignment, and each drag increments an object's **revision**. Old-host or stale-revision physics frames are rejected; physics cannot move an object while someone holds it. A heartbeat removes broken connections and frees their slots.

Object motion is shared, but the exact water height field is simulated separately in each browser. Small differences in waves and network delay are possible. If neither browser is actively rendering, motion can pause until a visible browser resumes.

## Sound and appearance

Music starts only after clicking its control. Swipe audio is unlocked by the visitor's first click/tap/key interaction, then plays for deliberate local/partner swipes. Hovering and holding still are silent. Music is local and not synchronized; swipe playback has a cooldown and an overlap limit.

Current volume settings are `music.volume = 0.4` in `backgroundMusic.ts` and `gain.gain.value = 0.1` in `waterSwipeSound.ts`. The panel styles are in the corresponding CSS files. Moonlit water colors/highlights and tile repetition are in the shader files.

## Publishing

- **Server:** [Render service](https://assignment4-lab.onrender.com/), using `npm install` and `npm run server`.
- **Website:** GitHub Pages, deployed by the template's `.github/workflows/deploy.yml` after pushing to `main`.
- `source/client/.env.production` supplies the public `wss://assignment4-lab.onrender.com/` address. It is not a secret. Local development uses `ws://127.0.0.1:3000/`.
- Image/model/audio paths include Vite's base path so they work under the GitHub Pages repository folder.

Share the **published website's invite URL**, not the Render server URL. A localhost invite only works on the same computer.

## Checks and formatting

```bash
npm run check
npm run build
```

`check` runs TypeScript checking and Node's server syntax check. `tsconfig.json` and `vite-env.d.ts` provide the browser/Vite types used by `import.meta.env`. `.prettierrc.json` defines consistent formatting; the workspace settings use the installed Prettier extension when saving code.

Manual test checklist:

1. Open the same published invite URL in two browsers; both show **2/2 connected**.
2. Make ripples and add an object from either browser; verify both receive the action.
3. Drag, release, and hover-push an object from both users; verify shared movement.
4. Try grabbing the same object at once; only one drag should control it.
5. Open a third client in that session; verify the full-session message.
6. Close the physics host; verify the remaining person can still interact.
7. Check music play/pause and swipe audio after each visitor interacts once.

## References and process

- [Assignment 4 template](https://github.com/PUDT3101C-Fall2026/assignment-4-template): initial Vite/Node/WebSocket structure and publishing workflow.
- [idootop WebGL2 Water](https://github.com/idootop/webgl2-water): starting Three.js pool, water simulation, rendering/shaders, original duck physics, and bundled assets. Source headers distinguish these adaptations from the collaboration code.
- [Evan Wallace WebGL Water](https://github.com/evanw/webgl-water): original water demo underlying the adaptation.
- **OpenAI Codex:** used throughout development for explanations, code generation and edits, debugging, testing, and documentation. Its contributions are described below.

### AI disclosure

I used OpenAI Codex as a coding assistant throughout this project.

Codex helped combine the class assignment template with the existing Three.js water demo; implement shared ripples, two-person invite sessions, object creation and dragging; add sound and panel controls; configure the Render/GitHub Pages connection; and fix TypeScript configuration errors.

#### Main prompts I used

These are representative prompts from my development conversation, with spelling normalized for readability:

- “How do I combine Assignment 4 and the WebGL2 water together?” — setup guidance and integration of the water scene with the class client/server structure.
- “Help me connect the water webgl physics so both clients can see each other's ripples?” — sending normalized ripple positions through WebSockets and applying received events.
- “How to add a session limit” — server-enforced room admission, invite URLs, and participant status.
- “Can you walk me through making it so clicking a model in the panel adds it to the water and both users can move it?” — shared object snapshots and drag locks.
- “Can you help me fix it so the objects float and move with the water again but both users can still drag them?” — shared floating physics and protection against conflicting drag/physics updates.
- I made it make the README more descriptive so that the project is fully understandable in terms with the changes I made and the existing Water WebGL model.

#### How AI helped with the physics

    it helped me run checks to make sure that my development didnt keep breaking.

### Asset credits

- **Added 3D models:** sourced from Sketchfab. Individual model-page links, creator names, and license details still need to be added for the donut and paper boat (and any other retained downloads).
- **Background music:** instrumental version of “Moonlight on the River” by Mac DeMarco, used as `background-music.mp3`. The specific recording/source link has not been documented. The project author has not obtained permission to use or redistribute this recording.
- **Water-swipe effects:** recordings described by the project author as free to use, saved as `water-swipe(1).mp3` and `water-swipe(2).mp3`. Original source links, creators, and license terms have not yet been recorded.
- **Moon tile:** `moon-tile.png` was found on Pinterest. The original image creator, source page, and license/permission details are unknown.

Unused flamingo/hot-dog/moon files remain in `public/` from earlier experiments and are not loaded by the current picker.

## Moon panel controls

Both panels share the moonlit pixel styling in `panels.css` and the hide/reopen behavior in `panelControls.ts`. The corner × hides only that panel. A small Objects/Session button restores it; hiding the invitation panel does not disconnect the visitor. The 3D preview renderer pauses while its panel is hidden. Close/reopen controls support keyboard focus and Escape.

## Add-item sound

Each model selection pauses and rewinds the add-item recording before playing it again. The supplied `add-item.mp3` contained a QuickTime movie rather than MP3 audio, so its soundtrack was converted to `add-item.m4a` for the browser. The original file is retained but not loaded. The menu sound uses volume 0.4 in `modelPanel.ts`. Include the recording source in the asset credits.
