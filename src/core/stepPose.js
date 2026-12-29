/* Drawn motion between physics steps. Physics runs on fixed 60 Hz steps, so a frame rarely lands on one:
   drawn at its raw position, a body moves one step on some frames and two (or none) on others, which
   reads as judder at any frame rate but 60. Instead it is drawn between its last two steps, by how far
   the frame is into the next one (k, 0..1). That is at most one step (17 ms) behind.

   Render only: the simulation keeps reading the body itself. */
import * as THREE from 'three';

const SNAP2 = 2 * 2; // moved further than this in one step (respawn, reset): jump there, don't slide
const _q = new THREE.Quaternion();

export class StepPose {
  constructor() {
    this.p = new THREE.Vector3(); this.q = new THREE.Quaternion(); // the pose to draw
    this.p0 = new THREE.Vector3(); this.q0 = new THREE.Quaternion(); // the pose before the last step
    this.live = false;
  }
  /** Just before a physics step, with the body's pose now. */
  before(t, r) { this.p0.set(t.x, t.y, t.z); this.q0.set(r.x, r.y, r.z, r.w); this.live = true; }
  /** Once per drawn frame, with the body's pose now. */
  at(t, r, k = 1) {
    this.p.set(t.x, t.y, t.z); this.q.set(r.x, r.y, r.z, r.w);
    if (!this.live || k >= 1 || this.p0.distanceToSquared(this.p) > SNAP2) return this;
    k = Math.max(0, k);
    this.p.lerpVectors(this.p0, this.p, k);
    this.q.copy(_q.copy(this.q0).slerp(this.q, k));
    return this;
  }
}
