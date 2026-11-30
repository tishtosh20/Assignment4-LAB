import { addPanelControls } from "./panelControls";
/** Three interactive model previews; clicking requests an object from the server. */
import * as THREE from "three";
import type { FloatType } from "./sharedTypes";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

// Preview scenes share one renderer. Clicking requests a shared pool object.
export function createModelPanel(addObject: (kind: FloatType) => void) {
  let connected = false;
  // Sound played when selecting an object from the menu.
  const addItemSound = new Audio(import.meta.env.BASE_URL + "add-item.m4a");
  addItemSound.volume = 0.4;
  addItemSound.preload = "auto";
  const panel = document.createElement("aside");
  // making da panel
  panel.id = "model-panel";
  panel.setAttribute("aria-label", "3D object previews");
  const heading = document.createElement("h2");
  heading.textContent = "Objects";
  panel.append(heading);
  addPanelControls(panel, heading, "Objects", "left");
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.setScissorTest(true);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  renderer.domElement.className = "model-panel-canvas";
  renderer.domElement.setAttribute("aria-hidden", "true");
  panel.append(renderer.domElement);
  document.body.append(panel);

  const loader = new GLTFLoader();
  const previews: {
    slot: HTMLElement;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    turntable: THREE.Group;
    dragging: boolean;
  }[] = [];

  for (const item of [
    { name: "Duck", file: "duck.glb", kind: "duck" as const },
    { name: "Donut", file: "donut_2.0.glb", kind: "donut" as const },
    { name: "Paper boat", file: "paper_boat.glb", kind: "boat" as const },
  ]) {
    const card = document.createElement("button");
    card.className = "model-card";
    card.type = "button";
    card.setAttribute(
      "aria-label",
      `Add ${item.name.toLowerCase()} to shared pool`,
    );
    const slot = document.createElement("div");
    slot.className = "model-preview";
    slot.setAttribute("role", "img");
    slot.setAttribute("aria-label", `Rotating 3D ${item.name.toLowerCase()}`);
    const label = document.createElement("span");
    label.className = "model-name";
    label.textContent = item.name;
    const status = document.createElement("span");
    status.className = "model-loading";
    status.textContent = "Loading…";
    slot.append(status);
    card.append(slot, label);
    panel.append(card);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7182a5, 0));
    const key = new THREE.DirectionalLight(0xfff2db, 3);
    key.position.set(3, 5, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xb6d7ff, 1.5);
    fill.position.set(-3, 1, -2);
    scene.add(fill);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    camera.position.set(0, 1.5, 4.2);
    camera.lookAt(0, 0, 0);
    const turntable = new THREE.Group();
    turntable.rotation.y = -0.4;
    scene.add(turntable);
    const preview = { slot, scene, camera, turntable, dragging: false };
    previews.push(preview);

    // Drag the miniature to inspect it without disturbing the water.
    let lastX = 0;
    let startX = 0;
    let moved = false;
    card.addEventListener("click", () => {
      if (moved) {
        moved = false;
        return;
      }
      if (!connected) {
        hint.textContent = "Connect to add objects";
        return;
      }
      if (slot.dataset.loaded !== "true") return;
      // Restart the short sound for every model selection.
      addItemSound.pause();
      addItemSound.currentTime = 0;
      void addItemSound.play().catch((error: unknown) => {
        // A new click can interrupt playback that is still starting.
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        console.warn("Add-item sound could not play:", error);
      });
      addObject(item.kind);
      hint.textContent = "Added — both people can drag it";
    });
    slot.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      preview.dragging = true;
      lastX = event.clientX;
      startX = lastX;
      moved = false;
      slot.setPointerCapture(event.pointerId);
    });
    slot.addEventListener("pointermove", (event) => {
      if (!preview.dragging) return;
      if (Math.abs(event.clientX - startX) > 5) moved = true;
      turntable.rotation.y += (event.clientX - lastX) * 0.02;
      lastX = event.clientX;
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      slot.addEventListener(event, () => {
        preview.dragging = false;
      });
    }

    loader.load(
      import.meta.env.BASE_URL + item.file,
      (gltf) => {
        const model = gltf.scene;
        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        const largest = Math.max(size.x, size.y, size.z);
        if (!Number.isFinite(largest) || largest <= 0) {
          status.textContent = "Preview unavailable";
          return;
        }
        model.position.sub(bounds.getCenter(new THREE.Vector3()));
        const fit = new THREE.Group();
        fit.add(model);
        fit.scale.setScalar(1.8 / largest);
        turntable.add(fit);
        status.remove();
        slot.dataset.loaded = "true";
      },
      undefined,
      (error) => {
        status.textContent = "Preview unavailable";
        console.error(`Could not load ${item.name} preview:`, error);
      },
    );
  }
  const hint = document.createElement("p");
  hint.className = "model-panel-hint";
  hint.setAttribute("role", "status");
  hint.textContent = "Connect to add objects";
  panel.append(hint);

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let previousTime = 0;
  function draw(time: number) {
    requestAnimationFrame(draw);
    if (document.hidden || panel.hidden) {
      previousTime = time;
      return;
    }
    if (time - previousTime < 33) return;
    const delta = previousTime
      ? Math.min((time - previousTime) / 1000, 0.1)
      : 0;
    previousTime = time;
    const bounds = panel.getBoundingClientRect();
    if (
      renderer.domElement.width !==
        Math.round(bounds.width * renderer.getPixelRatio()) ||
      renderer.domElement.height !==
        Math.round(bounds.height * renderer.getPixelRatio())
    ) {
      renderer.setSize(bounds.width, bounds.height, false);
    }
    for (const preview of previews) {
      const rect = preview.slot.getBoundingClientRect();
      const x = rect.left - bounds.left;
      const y = bounds.bottom - rect.bottom;
      renderer.setViewport(x, y, rect.width, rect.height);
      renderer.setScissor(x, y, rect.width, rect.height);
      renderer.clear();
      preview.camera.aspect = rect.width / rect.height;
      preview.camera.updateProjectionMatrix();
      if (!reducedMotion.matches && !preview.dragging)
        preview.turntable.rotation.y += delta * 0.12;
      renderer.render(preview.scene, preview.camera);
    }
  }
  requestAnimationFrame(draw);
  return {
    setConnected(value: boolean) {
      connected = value;
      hint.textContent = value
        ? "Click to add · drag preview to rotate"
        : "Connect to add objects";
    },
    showMessage(message: string) {
      hint.textContent = message;
    },
  };
}
