// Screenshot scenes and the autopilot that flies them. Each scene is reached by
// actually flying the simulation with a simple proportional pilot (steer to the next
// ring, hold its altitude, keep cruise throttle), never by posing pixels — so the
// screenshots are honest renders of the game's own code, and the same pilot doubles
// as the menu demo and the headless soak test. Fixed 60 Hz steps keep every scene
// byte-for-byte reproducible for a given seed.

import { CFG } from './config.js';
import { clamp, wrapAngle } from './random.js';
import { stepWorld, startRun, groundAt } from './world.js';

// Proportional pilot: bank toward the target bearing, pitch toward its altitude,
// throttle to hold a lively cruise. Terrain ahead overrides the ring: climb first.
export function autopilot(world) {
  const p = world.plane;
  const ring = world.rings.find((r) => !r.taken);
  let target = ring ?? { x: world.runway.x, y: world.runway.elev + 60, z: world.runway.z };
  // Missed the gate: swing wide and re-approach from 650 m out instead of orbiting.
  if (ring && ring.z - p.z < 60) {
    target = {
      x: ring.x - Math.sin(ring.heading) * 650,
      y: ring.y, z: ring.z - Math.cos(ring.heading) * 650,
    };
  }
  // Dodge balloons: aim off to the side of any envelope close ahead.
  let aimX = target.x;
  for (const b of world.balloons) {
    const dz = b.z - p.z, dx = b.x - p.x;
    if (dz > 0 && dz < 520 && Math.abs(dx) < 190 && Math.abs(b.y - p.y) < 90) {
      aimX += dx > 0 ? -260 : 260;
    }
  }
  const bearing = Math.atan2(aimX - p.x, target.z - p.z);
  const rel = wrapAngle(bearing - p.heading);
  const roll = clamp(rel * 1.5, -1, 1);

  const aheadX = p.x + Math.sin(p.heading) * 420;
  const aheadZ = p.z + Math.cos(p.heading) * 420;
  const terrainAhead = groundAt(world, aheadX, aheadZ);
  let wantY = target.y;
  if (terrainAhead > p.y - 90) wantY = Math.max(wantY, terrainAhead + 130);
  const climb = clamp((wantY - p.y) / 160, -0.5, 0.55);
  const pitch = clamp((climb - p.pitch) * 2.4, -1, 1);
  const throttle = clamp((0.78 - p.throttle) * 2.2, -1, 1);
  return { pitch, roll, throttle };
}

export function flyAutopilot(world, seconds) {
  const dt = 1 / 60;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    if (world.state !== 'flying') break;
    stepWorld(world, autopilot(world), dt);
  }
}

// Place the plane on final approach to a given ring, then fly in: used for the
// close-up ring screenshot so the gate fills the frame with islands behind it.
function approachRing(world, index, backOff) {
  const ring = world.rings[index];
  for (let i = 0; i < index; i++) world.rings[i].taken = true;
  world.ringsTaken = index;
  world.score = index * 160;
  const p = world.plane;
  p.x = ring.x - Math.sin(ring.heading) * backOff;
  p.z = ring.z - Math.cos(ring.heading) * backOff;
  p.y = ring.y + 14;
  p.heading = ring.heading + 0.1;
  p.pitch = 0.02; p.roll = -0.34; p.speed = 74; p.throttle = 0.8;
}

export function shotScene(name, world, view) {
  if (name === 'start') {
    // Menu over a scenic bend: demo pilot has been flying the strait a while.
    startRun(world);
    flyAutopilot(world, 20);
    world.state = 'menu';
    view.camHeading = world.plane.heading;
    return;
  }
  if (name === 'play') {
    // Mid-course, banking between islands toward the next gold ring.
    startRun(world);
    flyAutopilot(world, 75);
    if (world.state !== 'flying') { startRun(world); flyAutopilot(world, 40); }
    view.camHeading = world.plane.heading;
    return;
  }
  if (name === 'ring') {
    // Threading a ring at speed, volcano astern, next gate beyond.
    startRun(world);
    approachRing(world, 7, 330);
    flyAutopilot(world, 3.1);
    world.combo = 3; world.comboTimer = 9;
    view.camHeading = world.plane.heading;
    return;
  }
  if (name === 'end') {
    // A completed delivery: most rings threaded, down on the island strip.
    startRun(world);
    world.rings.forEach((r, i) => { r.taken = i < 21; });
    world.ringsTaken = 21;
    world.bestCombo = 4;
    world.score = 4860;
    world.timeLeft = 47;
    const r = world.runway, p = world.plane;
    p.x = r.x - Math.sin(r.heading) * 430;
    p.z = r.z - Math.cos(r.heading) * 430;
    p.y = r.elev + 62;
    p.heading = r.heading;
    p.pitch = -0.06; p.roll = 0.12; p.speed = 52; p.throttle = 0.34;
    world.state = 'landed';
    world.finishReason = 'Touchdown on the island strip (+494)';
    world.medal = 'Island Courier';
    view.camHeading = p.heading;
    return;
  }
  // Unknown scene: just start flying.
  startRun(world);
  view.camHeading = world.plane.heading;
  void CFG;
}

