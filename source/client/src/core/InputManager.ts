/** Converts mouse/touch gestures to world positions, ripples, and drag requests. */
import * as THREE from "three";

export const MODE_ADD_DROPS = 0;
export const MODE_MOVE_SPHERE = 1;
export const MODE_ORBIT_CAMERA = 2;

// Pointer events cover mouse and touch. Capturing the pointer releases drags
// reliably even when the user lifts their finger outside the canvas.
export class InputManager {
  angleX = 90;
  angleY = 180;
  mode = -1;
  mousePoint = new THREE.Vector3(100, 100, 100);
  private activePointer: number | null = null;
  private draggedId: string | null = null;
  private offset = new THREE.Vector3();
  private lastSwipe = -Infinity;
  private swipeDistance = 0;
  onWaterSwipe: ((x: number, z: number) => void) | null = null;
  private lastX = 0;
  private lastY = 0;
  onPointer: ((point: THREE.Vector3 | null) => void) | null = null;
  onAddDrop: ((x: number, z: number) => void) | null = null;
  onGrabObject: ((id: string) => void) | null = null;
  onMoveObject: ((id: string, x: number, z: number) => void) | null = null;
  onReleaseObject: ((id: string) => void) | null = null;
  getTargets: () => { id: string; center: THREE.Vector3; radius: number }[] =
    () => [];
  getContext = () => ({
    center: new THREE.Vector3(),
    radius: 0.25,
    poolWidth: 2,
    poolLength: 2,
  });

  constructor(
    private camera: THREE.Camera,
    private canvas: HTMLElement,
  ) {
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", (event) => this.start(event));
    canvas.addEventListener("pointermove", (event) => this.move(event));
    canvas.addEventListener("pointerup", () => this.stopDrag());
    canvas.addEventListener("pointerleave", () => {
      if (this.activePointer === null) {
        this.mousePoint.set(100, 100, 100);
        this.onPointer?.(null);
      }
    });
    canvas.addEventListener("pointercancel", () => this.stopDrag());
    canvas.addEventListener("lostpointercapture", () => this.stopDrag());
    window.addEventListener("blur", () => {
      this.stopDrag();
      this.onPointer?.(null);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.onPointer?.(null);
    });
  }

  /** Convert screen pixels to a camera ray through the 3D scene. */
  private ray(x: number, y: number) {
    const rect = this.canvas.getBoundingClientRect();
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        (-(y - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    return raycaster.ray;
  }
  private waterPoint(x: number, y: number) {
    return this.ray(x, y).intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      new THREE.Vector3(),
    );
  }
  /** Object hits request a drag lock; otherwise a press makes water ripples. */
  private start(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || this.activePointer !== null)
      return;
    event.preventDefault();
    this.activePointer = event.pointerId;
    this.swipeDistance = 0;
    this.canvas.setPointerCapture(event.pointerId);
    this.lastX = event.clientX;
    this.lastY = event.clientY;
    const point = this.waterPoint(event.clientX, event.clientY);
    const ray = this.ray(event.clientX, event.clientY);
    const hits = this.getTargets()
      .map((target) => {
        const hit = ray.intersectSphere(
          new THREE.Sphere(target.center, target.radius),
          new THREE.Vector3(),
        );
        return {
          target,
          distance: hit ? ray.origin.distanceTo(hit) : Infinity,
        };
      })
      .sort((a, b) => a.distance - b.distance);
    if (hits[0]?.distance < Infinity && point) {
      this.mode = MODE_MOVE_SPHERE;
      this.draggedId = hits[0].target.id;
      this.offset.copy(hits[0].target.center).sub(point);
      this.onGrabObject?.(this.draggedId);
    } else {
      const { poolWidth, poolLength } = this.getContext();
      this.mode =
        point &&
        Math.abs(point.x) < poolWidth / 2 &&
        Math.abs(point.z) < poolLength / 2
          ? MODE_ADD_DROPS
          : MODE_ORBIT_CAMERA;
      if (this.mode === MODE_ADD_DROPS && point)
        this.onAddDrop?.(point.x, point.z);
    }
  }
  /** Hover pushes floats, while sound/ripples require an active pressed pointer. */
  private move(event: PointerEvent) {
    const point = this.waterPoint(event.clientX, event.clientY);
    const { poolWidth, poolLength } = this.getContext();
    if (
      point &&
      Math.abs(point.x) < poolWidth / 2 &&
      Math.abs(point.z) < poolLength / 2
    ) {
      this.mousePoint.copy(point);
      this.onPointer?.(point);
    } else {
      this.mousePoint.set(100, 100, 100);
      this.onPointer?.(null);
    }
    if (event.pointerId !== this.activePointer) return;
    this.swipeDistance += Math.hypot(
      event.clientX - this.lastX,
      event.clientY - this.lastY,
    );
    const moved = this.swipeDistance >= 2;
    if (
      moved &&
      point &&
      (this.mode === MODE_ADD_DROPS || this.mode === MODE_MOVE_SPHERE) &&
      Math.abs(point.x) < poolWidth / 2 &&
      Math.abs(point.z) < poolLength / 2 &&
      performance.now() - this.lastSwipe >= 250
    ) {
      this.lastSwipe = performance.now();
      this.swipeDistance = 0;
      this.onWaterSwipe?.(point.x, point.z);
    }
    if (this.mode === MODE_MOVE_SPHERE && point && this.draggedId) {
      point.add(this.offset);
      this.onMoveObject?.(this.draggedId, point.x, point.z);
    } else if (this.mode === MODE_ADD_DROPS && point) {
      this.onAddDrop?.(point.x, point.z);
    } else if (this.mode === MODE_ORBIT_CAMERA) {
      this.angleY -= event.clientX - this.lastX;
      this.angleX = Math.max(
        -89.999,
        Math.min(89.999, this.angleX - event.clientY + this.lastY),
      );
    }
    this.lastX = event.clientX;
    this.lastY = event.clientY;
  }
  /** Clear local state first: releasing capture can also fire lostpointercapture. */
  stopDrag() {
    const pointer = this.activePointer;
    const id = this.draggedId;
    this.activePointer = null;
    this.draggedId = null;
    this.mode = -1;
    this.swipeDistance = 0;
    if (pointer !== null && this.canvas.hasPointerCapture(pointer))
      this.canvas.releasePointerCapture(pointer);
    if (id) this.onReleaseObject?.(id);
  }
}
