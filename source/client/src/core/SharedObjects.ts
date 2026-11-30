/** Displays room objects and runs original duck physics only in the elected host. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { PhysicsEngine } from "./Physics";
import { MODE_MOVE_SPHERE } from "./InputManager";
import type { InputManager } from "./InputManager";
import type { SharedFloat, ObjectAction } from "../sharedTypes";
import type { Renderer } from "./Renderer";
import type { Water } from "./Water";

const files = {
  donut: "donut_2.0.glb",
  duck: "duck.glb",
  boat: "paper_boat.glb",
};

// One elected browser runs the original PhysicsEngine for each room object.
// The other browser displays server-approved positions instead of simulating its own.
export class SharedObjects {
  objects: SharedFloat[] = [];
  private motions = new Map<string, SharedFloat>();
  private waterPositions = new Map<string, THREE.Vector3>();
  private engines = new Map<
    string,
    { engine: PhysicsEngine; revision: number }
  >();
  private pointers: { x: number; z: number }[] = [];

  setPointers(pointers: { x: number; z: number }[]) {
    this.pointers = pointers;
  }
  private models = new Map<string, { kind: string; mesh: THREE.Group }>();
  private pending = new Map<string, string>();
  private authority = false;
  private needsAuthoritySnapshot = false;
  private epoch = 0;
  private sendTime = 0;
  private dimensions = "";
  onLoadError: (() => void) | null = null;
  onPhysicsFrame: ((action: ObjectAction) => void) | null = null;

  constructor(private renderer: Renderer) {}

  /** Start from the last approved snapshot when physics responsibility changes. */
  setAuthority(isHost: boolean, epoch: number) {
    if (isHost === this.authority && epoch === this.epoch) return;
    this.authority = isHost;
    this.epoch = epoch;
    this.needsAuthoritySnapshot = true;
    this.engines.clear();
    this.sendTime = 0;
    this.motions = new Map(
      this.objects.map((object) => [object.id, { ...object }]),
    );
  }

  /** Reconcile additions/removals and honor newer drag revisions from the server. */
  applyState(objects: SharedFloat[]) {
    this.objects = objects;
    const ids = new Set(objects.map((object) => object.id));
    for (const id of this.models.keys()) if (!ids.has(id)) this.removeModel(id);
    for (const id of this.motions.keys()) {
      if (!ids.has(id)) {
        this.motions.delete(id);
        this.waterPositions.delete(id);
        this.engines.delete(id);
      }
    }
    for (const object of objects) {
      const current = this.motions.get(object.id);
      // Do not rewind the host's ongoing integration to its own delayed echo.
      // A drag increments revision, so it always overrides a physics prediction.
      if (
        this.needsAuthoritySnapshot ||
        !this.authority ||
        !current ||
        current.revision !== object.revision ||
        object.heldBy
      ) {
        this.motions.set(object.id, { ...object });
      }
      if (
        !this.models.has(object.id) &&
        this.pending.get(object.id) !== object.kind
      )
        void this.load(object);
    }
    this.needsAuthoritySnapshot = false;
  }

  /** Fit different GLB origins/sizes to the same floating-object interaction area. */
  private async load(object: SharedFloat) {
    this.pending.set(object.id, object.kind);
    try {
      const gltf = await new GLTFLoader().loadAsync(
        import.meta.env.BASE_URL + files[object.kind],
      );
      if (
        !this.objects.some(
          (item) => item.id === object.id && item.kind === object.kind,
        )
      ) {
        this.dispose(gltf.scene);
        return;
      }
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      if (!Number.isFinite(maxDim) || maxDim <= 0) {
        this.dispose(model);
        return;
      }
      model.position.sub(box.getCenter(new THREE.Vector3()));
      const mesh = new THREE.Group();
      mesh.add(model);
      mesh.scale.setScalar(0.5 / maxDim);
      this.removeModel(object.id);
      this.models.set(object.id, { kind: object.kind, mesh });
      this.renderer.scene.add(mesh);
      this.renderer.sharedFloatCount = this.models.size;
    } catch (error) {
      console.error("Could not load shared float:", error);
      this.onLoadError?.();
    } finally {
      if (this.pending.get(object.id) === object.kind)
        this.pending.delete(object.id);
    }
  }

  update(
    width: number,
    length: number,
    seconds: number,
    water: Water,
    gl: THREE.WebGLRenderer,
  ) {
    const dt = Math.max(0, Math.min(seconds, 0.1));
    const dimensions = `${width}:${length}`;
    if (dimensions !== this.dimensions) {
      this.waterPositions.clear();
      this.dimensions = dimensions;
    }
    if (this.authority) {
      for (const object of this.objects) {
        const motion = this.motions.get(object.id)!;
        let body = this.engines.get(object.id);
        if (!body) {
          body = { engine: new PhysicsEngine(), revision: -1 };
          body.engine.oldCenter.set(
            (motion.x - 0.5) * width,
            motion.y,
            (motion.z - 0.5) * length,
          );
          this.engines.set(object.id, body);
        }
        const engine = body.engine;
        if (body.revision !== motion.revision) {
          engine.center.set(
            (motion.x - 0.5) * width,
            motion.y,
            (motion.z - 0.5) * length,
          );
          engine.velocity.set(motion.vx * width, motion.vy, motion.vz * length);
          body.revision = motion.revision;
        }
        engine.poolWidth = width;
        engine.poolLength = length;
        engine.poolDepth = this.renderer.poolHeight;

        // Use the nearest cursor from EITHER user with the original repulsion rule.
        let mousePoint = new THREE.Vector3(100, 100, 100);
        let nearest = Infinity;
        for (const pointer of this.pointers) {
          const point = new THREE.Vector3(
            (pointer.x - 0.5) * width,
            0,
            (pointer.z - 0.5) * length,
          );
          const distance = Math.hypot(
            point.x - engine.center.x,
            point.z - engine.center.z,
          );
          if (distance < nearest) {
            nearest = distance;
            mousePoint = point;
          }
        }
        const input = {
          mode: object.heldBy ? MODE_MOVE_SPHERE : -1,
          mousePoint,
        } as InputManager;
        // This is the SAME update used by the original duck: gravity, submerged
        // volume, buoyancy, viscosity, pointer repulsion, wall/floor bounce, splash.
        const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
        for (let i = 0; i < steps; i++)
          engine.update(dt / steps, water, input, gl);
        motion.x = engine.center.x / width + 0.5;
        motion.z = engine.center.z / length + 0.5;
        motion.y = engine.center.y;
        motion.vx = engine.velocity.x / width;
        motion.vz = engine.velocity.z / length;
        motion.vy = engine.velocity.y;
        motion.nx = motion.nz = 0;
      }
    }

    // Simulate each frame, but publish motion at no more than 20 updates/second.
    this.sendTime += dt;
    if (this.authority && this.sendTime >= 1 / 20) {
      this.sendTime = 0;
      this.onPhysicsFrame?.({
        type: "physics_frame",
        epoch: this.epoch,
        objects: this.objects
          .filter((object) => !object.heldBy)
          .map((object) => {
            const { id, revision, x, z, y, vx, vz, vy, nx, nz } =
              this.motions.get(object.id)!;
            return { id, revision, x, z, y, vx, vz, vy, nx, nz };
          }),
      });
    }

    const up = new THREE.Vector3(0, 1, 0);
    for (const object of this.objects) {
      const motion = this.motions.get(object.id)!;
      const center = new THREE.Vector3(
        (motion.x - 0.5) * width,
        motion.y,
        (motion.z - 0.5) * length,
      );
      const position = center.clone();
      position.y -= 0.1; // Original duck visual offset from its physics center.
      const previous = this.waterPositions.get(object.id);
      // Buoyancy and drifting displace the water as in the original duck physics.
      if (!this.authority && previous) {
        water.moveSphere(gl, previous, center, 0.25, 0.04);
      }
      this.waterPositions.set(object.id, center.clone());
      const model = this.models.get(object.id);
      if (!model) continue;
      // Interpolation smooths network updates without running competing physics.
      const blend = 1 - Math.exp(-18 * dt);
      if (!model.mesh.userData.placed) {
        model.mesh.position.copy(position);
        model.mesh.userData.placed = true;
      } else model.mesh.position.lerp(position, blend);
      // Restore the original duck's turn toward its travel direction.
      const velocity = new THREE.Vector3(
        motion.vx * width,
        0,
        motion.vz * length,
      );
      if (velocity.lengthSq() > 0.001) {
        const forward = velocity.normalize();
        const right = new THREE.Vector3().crossVectors(up, forward).normalize();
        const rotation = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(right, up, forward),
        );
        model.mesh.quaternion.slerp(rotation, 1 - Math.exp(-3 * dt));
      }
    }
  }

  /** Hit-test the visible positions rather than older network coordinates. */
  targets(width: number, length: number) {
    return this.objects.map((object) => {
      const model = this.models.get(object.id);
      const motion = this.motions.get(object.id)!;
      return {
        id: object.id,
        radius: 0.32,
        center: model
          ? model.mesh.position.clone()
          : new THREE.Vector3(
              (motion.x - 0.5) * width,
              motion.y,
              (motion.z - 0.5) * length,
            ),
      };
    });
  }

  private removeModel(id: string) {
    const model = this.models.get(id);
    if (!model) return;
    this.renderer.scene.remove(model.mesh);
    this.dispose(model.mesh);
    this.models.delete(id);
    this.renderer.sharedFloatCount = this.models.size;
  }
  /** Free GPU resources when a participant/object leaves the scene. */
  private dispose(object: THREE.Object3D) {
    const textures = new Set<THREE.Texture>();
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      for (const material of Array.isArray(child.material)
        ? child.material
        : [child.material]) {
        for (const value of Object.values(material))
          if (value instanceof THREE.Texture) textures.add(value);
        material.dispose();
      }
    });
    textures.forEach((texture) => texture.dispose());
  }
}
