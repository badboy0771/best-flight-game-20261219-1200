// The simulated strait: a seeded archipelago of volcanic islands in a warm sea, a
// 24-ring courier course weaving between them, hot-air balloons drifting across the
// racing line, fishing boats below, and a short island runway at the far end.
// Coordinates: x east, z north, y up, all metres. Heading 0 flies north (+z);
// forward = (sin h, cos h) in (x, z). Everything here is deterministic per seed and
// free of rendering, so the same code drives the game, the screenshot autopilot and
// the headless soak tests.

import { CFG, medalFor } from './config.js';
import { mulberry32, fbm, clamp, lerp, wrapAngle } from './random.js';

// The course centreline: a lazy S-curve north through the strait.
export function courseX(z) {
  return Math.sin(z * 0.00042) * 1500 + Math.sin(z * 0.00113 + 1.7) * 520;
}

export function createWorld(seed) {
  const rng = mulberry32(seed);
  const courseLength = CFG.rings * CFG.ringSpacing + 1400;

  // Islands: a spine of big volcanic cones flanking the course (so the racing line
  // always has terrain in frame), plus scattered islets out in the strait.
  const islands = [];
  for (let z = -600; z < courseLength + 1600; z += 520 + rng() * 420) {
    const side = rng() < 0.5 ? -1 : 1;
    islands.push({
      x: courseX(z) + side * (980 + rng() * 900),
      z: z + (rng() - 0.5) * 300,
      r: 460 + rng() * 540,
      h: 150 + rng() * 320,
      seed: Math.floor(rng() * 1e9),
      volcano: rng() < 0.34,
    });
    if (rng() < 0.55) {
      islands.push({
        x: courseX(z) - side * (900 + rng() * 1400),
        z: z + (rng() - 0.5) * 700,
        r: 380 + rng() * 560,
        h: 90 + rng() * 240,
        seed: Math.floor(rng() * 1e9),
        volcano: rng() < 0.2,
      });
    }
  }
  for (let i = 0; i < 16; i++) {
    islands.push({
      x: (rng() - 0.5) * 15000,
      z: rng() * (courseLength + 3000) - 1200,
      r: 300 + rng() * 800,
      h: 70 + rng() * 260,
      seed: Math.floor(rng() * 1e9),
      volcano: rng() < 0.18,
    });
  }

  // The destination: a low, flat-topped island carrying the runway, just past the
  // last ring, aligned with the course so a straight-in approach works.
  const runwayZ = CFG.rings * CFG.ringSpacing + 950;
  const runway = {
    x: courseX(runwayZ), z: runwayZ, heading: Math.atan2(courseX(runwayZ + 400) - courseX(runwayZ - 400), 800),
    length: 560, width: 46, elev: 26,
  };
  islands.push({ x: runway.x, z: runway.z, r: 780, h: 34, seed: 424242, volcano: false, flat: true });

  // Rings along the centreline, altitude breathing between sea-skimming and ridge-top.
  const rings = [];
  for (let i = 0; i < CFG.rings; i++) {
    const z = 700 + i * CFG.ringSpacing;
    const x = courseX(z) + Math.sin(i * 1.37) * 240;
    const y = 175 + Math.sin(i * 0.83 + 0.6) * 105 + (i % 5 === 4 ? 70 : 0);
    const ahead = courseX(z + 300) - courseX(z - 300);
    rings.push({ x, y, z, heading: Math.atan2(ahead, 600), taken: false, index: i });
  }

  // Balloons: slow hazards near (never on) the racing line.
  const balloons = [];
  for (let i = 0; i < CFG.balloonCount; i++) {
    const z = 1200 + rng() * (courseLength - 1600);
    balloons.push({
      x: courseX(z) + (rng() < 0.5 ? -1 : 1) * (390 + rng() * 340),
      y: 150 + rng() * 230, z,
      hue: Math.floor(rng() * 6), phase: rng() * Math.PI * 2, drift: 2 + rng() * 3,
    });
  }

  // Clouds: flat-bottomed puffs the renderer billboards; a few sit on the course.
  const clouds = [];
  for (let i = 0; i < CFG.cloudCount; i++) {
    const z = rng() * (courseLength + 2400) - 900;
    clouds.push({
      x: courseX(z) + (rng() - 0.5) * 5200, y: 430 + rng() * 420, z,
      r: 130 + rng() * 260, seed: Math.floor(rng() * 1e9),
    });
  }

  // Boats with wakes, for scale on the water.
  const boats = [];
  for (let i = 0; i < CFG.boatCount; i++) {
    const z = rng() * courseLength;
    boats.push({
      x: courseX(z) + (rng() - 0.5) * 3600, z,
      heading: rng() * Math.PI * 2, speed: 4 + rng() * 5, hue: Math.floor(rng() * 4),
    });
  }

  // A lighthouse on the headland before the runway: the landmark you steer by.
  const lighthouse = { x: runway.x - 620, z: runway.z - 720, h: 0 };
  lighthouse.h = terrainHeight(islands, runway, lighthouse.x, lighthouse.z);

  const world = {
    seed, islands, rings, balloons, clouds, boats, runway, lighthouse, courseLength,
    time: 0, state: 'menu', // menu | flying | paused | crashed | landed | finished
    score: 0, ringsTaken: 0, combo: 1, comboTimer: 0, bestCombo: 1,
    timeLeft: CFG.timeLimit, events: [], message: '', messageTimer: 0,
    plane: null, wind: 0, medal: '', finishReason: '',
  };
  resetPlane(world);
  return world;
}

export function resetPlane(world) {
  world.plane = {
    x: courseX(-350), y: 240, z: -350,
    heading: Math.atan2(courseX(200) - courseX(-350), 550),
    pitch: 0, roll: 0, speed: CFG.cruiseSpeed, throttle: 0.62,
    vy: 0, stalled: false, propAngle: 0,
  };
}

// Height of land (or sea floor, negative) at a point. Island cones are gaussians
// roughened by fractal noise; the runway island is flattened to strip elevation.
export function terrainHeight(islands, runway, x, z) {
  let h = -14;
  for (const isl of islands) {
    const dx = x - isl.x, dz = z - isl.z;
    const d2 = dx * dx + dz * dz;
    const reach = isl.r * 2.4;
    if (d2 > reach * reach) continue;
    const d = Math.sqrt(d2);
    let cone = Math.exp(-(d * d) / (isl.r * isl.r)) * isl.h;
    if (isl.flat) cone = Math.min(cone, runway.elev + 6);
    else cone *= 0.58 + 0.82 * fbm(x * 0.0026 + isl.seed % 97, z * 0.0026, isl.seed);
    if (isl.volcano) cone -= Math.exp(-(d * d) / (isl.r * isl.r * 0.03)) * isl.h * 0.24; // crater dip
    if (cone - 14 > h) h = cone - 14;
  }
  // Carve the flying channel: land falls away near the course centreline, so the
  // racing line threads a strait between headlands instead of through them. The
  // runway pad below re-raises its own island afterwards.
  const channelDist = Math.abs(x - courseX(z));
  if (h > -8 && channelDist < 760) {
    const t = clamp((channelDist - 240) / 520, 0, 1);
    h = lerp(-8, h, t * t * (3 - 2 * t)); // open water in the strait itself
  }
  // Flatten a pad under the runway strip itself.
  const rx = x - runway.x, rz = z - runway.z;
  const along = rx * Math.sin(runway.heading) + rz * Math.cos(runway.heading);
  const across = rx * Math.cos(runway.heading) - rz * Math.sin(runway.heading);
  if (Math.abs(along) < runway.length * 0.72 && Math.abs(across) < 150) {
    const t = clamp(1 - Math.max(Math.abs(along) / (runway.length * 0.72), Math.abs(across) / 150), 0, 1);
    h = lerp(h, runway.elev, Math.min(1, t * 1.6));
  }
  return h;
}

export function groundAt(world, x, z) {
  return terrainHeight(world.islands, world.runway, x, z);
}

function say(world, text) {
  world.message = text;
  world.messageTimer = 3.2;
}

// One simulation step. input: { pitch:-1..1, roll:-1..1, throttle:-1..1 } where
// pitch +1 = stick pulled (climb), roll +1 = bank right.
export function stepWorld(world, input, dt) {
  const p = world.plane;
  world.events.length = 0;
  if (world.state !== 'flying') return;
  world.time += dt;
  world.timeLeft -= dt;
  if (world.messageTimer > 0) world.messageTimer -= dt;
  if (world.comboTimer > 0) {
    world.comboTimer -= dt;
    if (world.comboTimer <= 0) world.combo = 1;
  }

  // Crosswind gusts, stronger between the headlands.
  world.wind = Math.sin(world.time * 0.23) * CFG.windMax * 0.6
             + Math.sin(world.time * 0.71 + 2.1) * CFG.windMax * 0.4;

  // Controls: stick moves pitch/roll toward its demand; roll self-levels a little.
  const authority = clamp(p.speed / CFG.cruiseSpeed, 0.35, 1.15);
  p.pitch = clamp(p.pitch + input.pitch * CFG.pitchRate * authority * dt, -CFG.maxPitch, CFG.maxPitch);
  if (Math.abs(input.pitch) < 0.05) p.pitch = lerp(p.pitch, 0, dt * 0.7);
  const rollTarget = input.roll * CFG.maxRoll;
  p.roll = lerp(p.roll, rollTarget, Math.min(1, dt * CFG.rollRate));

  p.throttle = clamp(p.throttle + input.throttle * CFG.throttleRate * dt, 0, 1);
  const targetSpeed = lerp(CFG.minSpeed * 0.82, CFG.maxSpeed, p.throttle)
                    - Math.sin(p.pitch) * 26; // climbing bleeds speed, diving gains it
  p.speed = lerp(p.speed, targetSpeed, Math.min(1, dt * 0.55));
  p.stalled = p.speed < CFG.minSpeed;
  if (p.stalled) p.pitch = lerp(p.pitch, -0.34, dt * 1.6); // nose drops

  p.heading += Math.sin(p.roll) * CFG.turnFromRoll * (CFG.cruiseSpeed / Math.max(p.speed, 20)) * dt;
  const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
  const prev = { x: p.x, y: p.y, z: p.z };
  p.x += (fx * p.speed + world.wind) * dt;
  p.z += fz * p.speed * dt;
  const sink = CFG.gravitySink * clamp(CFG.cruiseSpeed / Math.max(p.speed, 18), 0.55, 2.1)
             + (p.stalled ? 9 : 0);
  p.vy = Math.sin(p.pitch) * p.speed * CFG.climbFromPitch - sink;
  p.y += p.vy * dt;
  p.y = Math.min(p.y, 1250);
  p.propAngle += dt * (14 + p.throttle * 46);

  // Soft boundary: a firm nudge of wind pushes a wandering courier home.
  const distHome = Math.hypot(p.x - courseX(p.z), 0);
  if (distHome > CFG.worldRadius || p.z < -1600 || p.z > world.courseLength + 2600) {
    p.heading += wrapAngle(Math.atan2(courseX(p.z + 800) - p.x, 800) - p.heading) * dt * 0.5;
    say(world, 'Turn back — the strait ends here');
  }

  // Rings: crossing the ring's plane inside its radius scores.
  const ring = world.rings.find((r) => !r.taken);
  if (ring) {
    const nx = Math.sin(ring.heading), nz = Math.cos(ring.heading);
    const before = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
    const after = (p.x - ring.x) * nx + (p.z - ring.z) * nz;
    if (before < 0 && after >= 0) {
      const t = before / (before - after);
      const cx = lerp(prev.x, p.x, t), cy = lerp(prev.y, p.y, t), cz = lerp(prev.z, p.z, t);
      const off = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
      if (off < CFG.ringRadius) {
        ring.taken = true;
        world.ringsTaken++;
        world.combo = Math.min(CFG.comboMax, world.combo + (world.comboTimer > 0 ? 1 : 0));
        world.bestCombo = Math.max(world.bestCombo, world.combo);
        world.comboTimer = CFG.comboWindow;
        const centre = off < CFG.ringRadius * 0.38 ? CFG.scoreCentre : 0;
        const gained = (CFG.scoreRing + centre) * world.combo;
        world.score += gained;
        world.events.push({ type: 'ring', gained, centre: centre > 0, combo: world.combo });
        say(world, centre > 0 ? `Dead centre! +${gained}` : `Ring ${world.ringsTaken}/${CFG.rings}  +${gained}`);
        if (world.ringsTaken === CFG.rings) say(world, 'All rings! Land on the island runway');
      } else if (off < CFG.ringRadius * 2.1) {
        world.events.push({ type: 'miss' });
        say(world, 'So close — circle back for the ring');
      }
    }
  }

  // Balloons drift and bob; touching one ends the run in a tangle of rigging.
  for (const b of world.balloons) {
    b.x += Math.sin(world.time * 0.11 + b.phase) * b.drift * dt;
    b.y += Math.sin(world.time * 0.4 + b.phase) * 1.6 * dt;
    if (Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < 26) {
      return crash(world, 'Tangled in a balloon over the strait');
    }
  }
  for (const boat of world.boats) {
    boat.x += Math.sin(boat.heading) * boat.speed * dt;
    boat.z += Math.cos(boat.heading) * boat.speed * dt;
  }

  // Ground contact: a gentle, aligned arrival on the strip is a landing; anything
  // else is a crash. Water is never a runway.
  const ground = groundAt(world, p.x, p.z);
  if (p.y <= ground + 3.2) {
    const r = world.runway;
    const rx = p.x - r.x, rz = p.z - r.z;
    const along = rx * Math.sin(r.heading) + rz * Math.cos(r.heading);
    const across = rx * Math.cos(r.heading) - rz * Math.sin(r.heading);
    const aligned = Math.abs(wrapAngle(p.heading - r.heading)) < 0.42;
    if (Math.abs(along) < r.length / 2 && Math.abs(across) < r.width / 2 + 8
        && aligned && p.vy > -9 && p.speed < 58 && ground > 4) {
      world.state = 'landed';
      const bonus = CFG.scoreLanding + Math.max(0, Math.round(world.timeLeft)) * 2;
      world.score += bonus;
      world.finishReason = `Touchdown on the island strip (+${bonus})`;
      world.medal = medalFor(world.ringsTaken);
      world.events.push({ type: 'landed', gained: bonus });
      return;
    }
    return crash(world, ground <= 1 ? 'Ditched in the strait' : 'Flew into the island');
  }

  if (world.timeLeft <= 0) {
    world.state = 'finished';
    world.finishReason = 'The light faded over the strait';
    world.medal = medalFor(world.ringsTaken);
    world.events.push({ type: 'finished' });
  }
}

function crash(world, reason) {
  world.state = 'crashed';
  world.finishReason = reason;
  world.medal = medalFor(world.ringsTaken);
  world.events.push({ type: 'crash' });
}

export function startRun(world) {
  const fresh = createWorld(world.seed);
  Object.assign(world, fresh);
  world.state = 'flying';
  say(world, 'Thread the gold rings — land before dark');
}

