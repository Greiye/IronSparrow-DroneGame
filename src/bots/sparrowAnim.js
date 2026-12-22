/* Brings the Iron Sparrow's joints to life: wings beat, bank and tuck, the forked tail steers and
   brakes, the head stays level and glances about, the claws open near the ground.
   Everything is read from how the model itself moves, so the local drone, remote drones and the
   builder preview share it. Purely cosmetic: colliders and the camera mount never move. */
import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const v = new THREE.Vector3(), inv = new THREE.Quaternion(), dq = new THREE.Quaternion(), e = new THREE.Euler();

// s: { dt, level 0..1 (thrust), alive (has power), agl (metres above ground, optional) }
export function animateSparrow(mesh, s) {
  const { rig, group } = mesh, dt = Math.min(s.dt, 0.1);
  if (!(dt > 0)) return;
  const m = rig.m ||= {
    p: group.position.clone(), q: group.quaternion.clone(), t: Math.random() * 10, beat: 0,
    fwd: 0, up: 0, pitch: 0, yaw: 0, roll: 0, on: 1, claw: 0, glance: 0, glanceTo: 0, glanceT: 1,
  };

  // Body-frame velocity and turn rates from the last frame's pose, low-passed because physics steps
  // do not line up with frames. A jump (respawn, first remote packet) counts as standing still.
  v.copy(group.position).sub(m.p);
  inv.copy(group.quaternion).invert();
  const jumped = v.length() > 5 + 120 * dt;
  if (jumped) v.set(0, 0, 0); else v.applyQuaternion(inv).divideScalar(dt);
  dq.copy(m.q).invert().multiply(group.quaternion);
  if (jumped) dq.identity(); else if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
  m.p.copy(group.position); m.q.copy(group.quaternion);
  const lp = 1 - Math.exp(-dt * 9), ease = (key, to, k = lp) => (m[key] += (to - m[key]) * k);
  ease('fwd', clamp(-v.z, -60, 60)); ease('up', clamp(v.y, -40, 40));
  ease('pitch', clamp((2 * dq.x) / dt, -8, 8));
  ease('yaw', clamp((2 * dq.y) / dt, -8, 8));
  ease('roll', clamp((2 * dq.z) / dt, -8, 8));
  ease('on', s.alive ? 1 : 0, 1 - Math.exp(-dt * 5));

  const on = m.on, fast = clamp(m.fwd / 22, 0, 1), brake = clamp(-m.fwd / 8, 0, 1);
  const climb = clamp(m.up / 8, 0, 1), dive = clamp(-m.up / 14, 0, 1);

  // Wings: a slow breath in the hover, hard beats in a climb, swept back at speed or in a dive.
  m.t += dt;
  m.beat += dt * (5 + 13 * climb + 3 * (s.level || 0));
  const beat = Math.sin(m.beat) * (0.08 + 0.2 * climb) * (1 - 0.8 * fast) * on;
  const tuck = Math.max(fast * 0.22, dive * 0.34) * on;
  for (const w of rig.wings) {
    const lift = beat + 0.05 * climb + 0.1 * brake - 0.12 * (1 - on); // a dead bird's wings hang
    const twist = clamp(m.roll * w.side * 0.06, -0.22, 0.22) + 0.12 * brake;
    w.rotation.set(twist, -w.side * tuck, w.side * lift);
  }
  // Primaries trail the beat and splay when it slows down or climbs.
  for (const f of rig.feathers) {
    const splay = (0.1 * brake + 0.07 * climb + 0.03 * (1 - fast)) * on;
    f.rotation.set(0, f.side * splay, f.side * Math.sin(m.beat - 0.9) * (0.05 + 0.1 * climb) * on);
  }
  // Forked tail: fans out to brake, folds at speed, steers with yaw and pitch.
  for (const f of rig.forks) {
    const fan = (0.06 + 0.2 * brake + 0.08 * climb - 0.1 * fast) * on;
    f.rotation.set(
      clamp(-m.pitch * 0.09, -0.3, 0.3) + 0.2 * brake + 0.12 * (1 - on),
      f.side * fan + clamp(m.yaw * 0.08, -0.25, 0.25),
      0,
    );
  }
  // Head: holds level like a real bird's while the body pitches, looks into turns, glances when idle.
  if ((m.glanceT -= dt) <= 0) {
    m.glanceT = 0.5 + Math.random() * 1.8;
    m.glanceTo = Math.random() < 0.35 ? 0 : (Math.random() - 0.5) * 0.6;
  }
  ease('glance', m.glanceTo * (1 - fast), 1 - Math.exp(-dt * 16)); // quick, birdlike snaps
  e.setFromQuaternion(group.quaternion, 'YXZ');
  rig.head.rotation.set(
    clamp(-e.x * 0.6, -0.28, 0.28) * on - 0.25 * (1 - on),
    clamp(m.glance + m.yaw * 0.12, -0.35, 0.35) * on,
    clamp(-e.z * 0.4, -0.25, 0.25) * on,
  );
  // Claws reach open for a landing and curl shut in flight.
  ease('claw', s.agl != null && s.agl < 1.5 && s.alive ? 1 - Math.max(0, s.agl) / 1.5 : 0);
  for (const f of rig.fingers) f.rotation.x = 0.75 - 1.0 * m.claw;
}
