/** Coordinates rendering and local input; network transport stays in network.ts. */
import * as THREE from "three";
import { Water } from "./core/Water";
import { Renderer } from "./core/Renderer";
import { PhysicsEngine } from "./core/Physics";
import { InputManager } from "./core/InputManager";
import { SharedObjects } from "./core/SharedObjects";
import type { SharedFloat, ObjectAction } from "./sharedTypes";

export class Application {
  sceneRenderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;

  water: Water;
  renderer: Renderer;
  physics: PhysicsEngine;
  inputManager: InputManager;
  sharedObjects: SharedObjects;
  onObjectAction: ((action: ObjectAction) => void) | null = null;

  /** Apply a server snapshot without creating a second outgoing action. */
  setSharedObjects(objects: SharedFloat[]) {
    this.sharedObjects.applyState(objects);
  }
  skyTexture: THREE.Texture | null = null;

  // The application reports local clicks; network.ts handles their transmission.
  onLocalSwipe: ((x: number, z: number) => void) | null = null;
  onLocalRipple: ((x: number, z: number) => void) | null = null;

  // Received coordinates are fractions of the pool, independent of screen size.
  // Do not call onLocalRipple here: that would send the ripple back again.
  addRemoteRipple(x: number, z: number) {
    const worldX = (x - 0.5) * this.physics.poolWidth;
    const worldZ = (z - 0.5) * this.physics.poolLength;
    this.water.addDrop(this.sceneRenderer, worldX, worldZ, 0.03, 0.02);
  }

  // App Config
  containerHeight = 1.4;
  waterFillRatio = 0.9;
  dist = 8;

  constructor() {
    this.sceneRenderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    this.sceneRenderer.setClearColor(new THREE.Color(0, 0, 0));

    this.camera = new THREE.PerspectiveCamera(
      45,
      window.innerWidth / window.innerHeight,
      0.01,
      100,
    );

    // Check capabilities
    this.checkCapabilities();
    const textureType = this.getTextureType();

    // Initialize Modules
    this.water = new Water(textureType);
    this.renderer = new Renderer(textureType);
    this.physics = new PhysicsEngine();
    this.inputManager = new InputManager(
      this.camera,
      this.sceneRenderer.domElement,
    );

    this.sharedObjects = new SharedObjects(this.renderer);

    // Wire up events
    this.setupEvents();

    // Initial Setup
    // Shared models use the same scene lighting as the original duck.
    this.renderer.scene.add(new THREE.AmbientLight(0xffffff, 0.3));
    this.renderer.dirLight = new THREE.DirectionalLight(0xffffff, 1);
    this.renderer.dirLight.position
      .copy(this.renderer.lightDir)
      .multiplyScalar(10);
    this.renderer.scene.add(this.renderer.dirLight);
    document.body.appendChild(this.sceneRenderer.domElement);

    this.loadSkyTexture();
    this.initWaterDrops();

    this.updatePoolDimensions();
    this.onResize(); // Initial resize
    this.setSharedObjects([
      {
        id: "starter-duck",
        owner: "pool",
        kind: "duck",
        x: 0.5,
        z: 0.5,
        heldBy: null,
        revision: 0,
        y: 0,
        vx: 0,
        vz: 0,
        vy: 0,
        nx: 0,
        nz: 0,
      },
    ]);

    // Provide context to InputManager
    this.inputManager.getContext = () => ({
      center: this.physics.center,
      radius: this.physics.radius,
      poolWidth: this.physics.poolWidth,
      poolLength: this.physics.poolLength,
    });
  }

  private checkCapabilities() {
    if (
      !this.sceneRenderer.capabilities.isWebGL2 &&
      !this.sceneRenderer.extensions.get("OES_texture_float")
    ) {
      throw new Error(
        "Rendering to floating-point textures is required but not supported",
      );
    }

    // Explicitly enable EXT_float_blend to suppress warning and ensure portability
    this.sceneRenderer.extensions.get("EXT_float_blend");
  }

  private getTextureType(): THREE.TextureDataType {
    let textureType: THREE.TextureDataType = THREE.FloatType;
    if (!this.sceneRenderer.extensions.get("OES_texture_float_linear")) {
      textureType = THREE.HalfFloatType;
    }
    return textureType;
  }

  private loadSkyTexture() {
    const skyImg = document.getElementById("sky") as HTMLImageElement;
    if (skyImg) {
      this.skyTexture = new THREE.Texture(skyImg);
      this.skyTexture.wrapS = THREE.ClampToEdgeWrapping;
      this.skyTexture.wrapT = THREE.ClampToEdgeWrapping;
      this.skyTexture.minFilter = THREE.LinearFilter;
      this.skyTexture.needsUpdate = true;
    }
  }

  private initWaterDrops() {
    for (let i = 0; i < 20; i++) {
      this.water.addDrop(
        this.sceneRenderer,
        Math.random() * 2 - 1,
        Math.random() * 2 - 1,
        0.03,
        i & 1 ? 0.01 : -0.01,
      );
    }
  }

  /** Translate canvas input into pool fractions and optional network callbacks. */
  private setupEvents() {
    window.addEventListener("resize", this.onResize.bind(this));

    // Input -> Physics/Water interaction
    this.inputManager.onAddDrop = (x, z) => {
      this.water.addDrop(this.sceneRenderer, x, z, 0.03, 0.02);

      // Convert world coordinates to 0..1 before sharing with another browser.
      const relativeX = x / this.physics.poolWidth + 0.5;
      const relativeZ = z / this.physics.poolLength + 0.5;
      if (
        relativeX >= 0 &&
        relativeX <= 1 &&
        relativeZ >= 0 &&
        relativeZ <= 1
      ) {
        this.onLocalRipple?.(relativeX, relativeZ);
      }
    };

    this.inputManager.onWaterSwipe = (x, z) => {
      this.onLocalSwipe?.(
        x / this.physics.poolWidth + 0.5,
        z / this.physics.poolLength + 0.5,
      );
    };
    // Limit hover messages while still sending a leave/clear message immediately.
    let lastPointerSent = 0;
    this.inputManager.onPointer = (point) => {
      const now = performance.now();
      if (point && now - lastPointerSent < 30) return;
      lastPointerSent = now;
      this.onObjectAction?.({
        type: "pointer",
        x: point ? point.x / this.physics.poolWidth + 0.5 : null,
        z: point ? point.z / this.physics.poolLength + 0.5 : null,
      });
    };
    this.inputManager.getTargets = () =>
      this.sharedObjects.targets(
        this.physics.poolWidth,
        this.physics.poolLength,
      );
    this.inputManager.onGrabObject = (id) =>
      this.onObjectAction?.({ type: "grab_object", id });
    this.inputManager.onMoveObject = (id, x, z) => {
      const nx = Math.max(
        0.04,
        Math.min(0.96, x / this.physics.poolWidth + 0.5),
      );
      const nz = Math.max(
        0.04,
        Math.min(0.96, z / this.physics.poolLength + 0.5),
      );
      this.onObjectAction?.({ type: "move_object", id, x: nx, z: nz });
    };
    this.inputManager.onReleaseObject = (id) =>
      this.onObjectAction?.({ type: "release_object", id });
  }

  private updatePoolDimensions() {
    const waterDepth = this.containerHeight * this.waterFillRatio;
    const wallHeight = this.containerHeight * (1 - this.waterFillRatio);

    this.physics.poolDepth = waterDepth;
    this.renderer.updateDimensions(
      this.physics.poolWidth,
      this.physics.poolLength,
      waterDepth,
      wallHeight,
    );
    this.water.updateDimensions(
      this.physics.poolWidth,
      this.physics.poolLength,
    );
  }

  /** Resize the viewport and pool together while retaining circular water drops. */
  private onResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.sceneRenderer.setSize(width, height);
    this.sceneRenderer.setPixelRatio(window.devicePixelRatio || 1);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    // Auto-resize pool to fill screen (top-down view)
    const visibleHeight = 2 * this.dist * Math.tan((45 * Math.PI) / 360);
    const visibleWidth = visibleHeight * this.camera.aspect;

    this.physics.poolWidth = visibleWidth;
    this.physics.poolLength = visibleHeight;
    this.updatePoolDimensions();
  }

  start() {
    const loading = document.getElementById("loading");
    if (loading) {
      loading.innerHTML = "";
    }

    let prevTime = new Date().getTime();

    const animate = () => {
      const nextTime = new Date().getTime();
      this.update((nextTime - prevTime) / 1000);
      this.draw();
      prevTime = nextTime;
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  /** Advance shared-object physics first, then the GPU water and its lighting. */
  private update(seconds: number) {
    if (seconds > 1) return;

    // One elected browser simulates floating; both render the approved motion.
    this.sharedObjects.update(
      this.physics.poolWidth,
      this.physics.poolLength,
      seconds,
      this.water,
      this.sceneRenderer,
    );

    // Water Simulation Steps
    for (let i = 0; i < 4; i++) {
      this.water.stepSimulation(this.sceneRenderer);
    }
    this.water.updateNormals(this.sceneRenderer);
    this.renderer.updateCaustics(this.sceneRenderer, this.water);
  }

  /** Position the camera and render the latest water/object state. */
  private draw() {
    // Camera Orbit
    const radX = (this.inputManager.angleX * Math.PI) / 180;
    const radY = (this.inputManager.angleY * Math.PI) / 180;

    this.camera.position.x = Math.sin(radY) * this.dist * Math.cos(radX);
    this.camera.position.y = Math.sin(radX) * this.dist;
    this.camera.position.z = Math.cos(radY) * this.dist * Math.cos(radX);
    this.camera.lookAt(new THREE.Vector3(0, 0.5, 0));

    // Render
    this.renderer.sphereCenter = new THREE.Vector3(0, -1000, 0);
    this.renderer.sphereRadius = 0.001;
    if (this.skyTexture) {
      this.renderer.render(
        this.sceneRenderer,
        this.camera,
        this.water,
        this.skyTexture,
      );
    }
  }
}
