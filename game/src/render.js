// Rendering: a hand-rolled 3D projection on Canvas 2D. The archipelago is a real
// heightfield mesh (flat-shaded quads, golden-hour sun from the west, distance fog),
// the sea is a gradient plane with a sun-glitter path, and the courier plane, rings,
// balloons, boats, lighthouse and runway are projected polygons sorted back to
// front. The HUD is drawn like a lit instrument panel: compass ribbon, airspeed and
// altitude tapes, attitude indicator, throttle, minimap and warnings — altitude,
// speed and heading are always on screen, as a flight game owes its pilot.

import { CFG } from './config.js';
import { clamp, lerp, wrapAngle, mulberry32 } from './random.js';
import { groundAt, courseX } from './world.js';

const SUN = { az: -0.82, el: 0.24 }; // northwest, low: late afternoon over the strait
const BALLOON_COLOURS = [
  ['#e2483d', '#f6e3c5'], ['#2e7fc2', '#eaf3fb'], ['#e8a13a', '#7a3b2e'],
  ['#3fa66a', '#f2f7e8'], ['#8e5bb5', '#f3e9fb'], ['#d94f70', '#fdeef2'],
];

export function createView() {
  return { camHeading: 0, camPitch: -0.16, shake: 0, flash: 0, popups: [] };
}

// Camera basis from heading/pitch; project() returns screen x/y and depth, or null
// behind the camera. Roll is applied as a screen-space rotation of the horizon by
// tilting the camera's up vector opposite the plane's bank (partially, so the world
// rolls but the HUD stays readable).
function makeCamera(world, view, w, h) {
  const p = world.plane;
  const ch = view.camHeading, cp = view.camPitch;
  const back = CFG.camBack, up = CFG.camUp;
  const cam = {
    x: p.x - Math.sin(ch) * back * Math.cos(cp),
    y: p.y + up - Math.sin(cp) * back,
    z: p.z - Math.cos(ch) * back * Math.cos(cp),
  };
  const fwd = { x: Math.sin(ch) * Math.cos(cp), y: Math.sin(cp), z: Math.cos(ch) * Math.cos(cp) };
  const right = { x: Math.cos(ch), y: 0, z: -Math.sin(ch) };
  const trueUp = { // fwd × right, so +y stays up when looking along +z
    x: fwd.y * right.z - fwd.z * right.y,
    y: fwd.z * right.x - fwd.x * right.z,
    z: fwd.x * right.y - fwd.y * right.x,
  };
  const focal = (h / 2) / Math.tan(CFG.fov / 2);
  const rollTilt = -p.roll * 0.55;
  const cosR = Math.cos(rollTilt), sinR = Math.sin(rollTilt);
  return {
    cam, fwd, focal,
    project(x, y, z) {
      const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
      const depth = dx * fwd.x + dy * fwd.y + dz * fwd.z;
      if (depth < 4) return null;
      const sx = dx * right.x + dy * right.y + dz * right.z;
      const sy = dx * trueUp.x + dy * trueUp.y + dz * trueUp.z;
      const px = (sx / depth) * focal, py = (sy / depth) * focal;
      return {
        x: w / 2 + px * cosR - py * sinR,
        y: h / 2 - (px * sinR + py * cosR),
        depth, scale: focal / depth,
      };
    },
  };
}

function fogMix(colour, depth) {
  const t = clamp((depth - CFG.fogNear) / (CFG.fogFar - CFG.fogNear), 0, 1);
  if (t <= 0) return colour;
  const fog = [246, 205, 168]; // warm haze
  return `rgb(${Math.round(lerp(colour[0], fog[0], t))},${Math.round(lerp(colour[1], fog[1], t))},${Math.round(lerp(colour[2], fog[2], t))})`;
}

// Land colour by height and steepness: wet sand, grass, jungle, rock, ash, peak.
// Bands blend into each other so slopes read as vegetation zones, not stripes.
const LAND_BANDS = [
  [-4, [226, 198, 142]], [3, [238, 214, 158]], [16, [168, 196, 104]],
  [55, [106, 172, 84]], [130, [66, 140, 72]], [240, [48, 112, 64]],
  [360, [96, 104, 78]], [480, [140, 126, 106]], [700, [205, 196, 182]],
];
function landColour(height, slope) {
  let a = LAND_BANDS[0], b = LAND_BANDS[LAND_BANDS.length - 1];
  for (let i = 1; i < LAND_BANDS.length; i++) {
    if (height <= LAND_BANDS[i][0]) { a = LAND_BANDS[i - 1]; b = LAND_BANDS[i]; break; }
  }
  const t = clamp((height - a[0]) / Math.max(1, b[0] - a[0]), 0, 1);
  const base = [lerp(a[1][0], b[1][0], t), lerp(a[1][1], b[1][1], t), lerp(a[1][2], b[1][2], t)];
  if (slope > 0.75 && height > 8) { // bare rock on steep faces
    const k = clamp((slope - 0.75) * 1.6, 0, 0.75);
    base[0] = lerp(base[0], 128, k); base[1] = lerp(base[1], 114, k); base[2] = lerp(base[2], 94, k);
  }
  return base;
}

function drawSky(ctx, world, view, w, h) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#3d5a8f');
  grad.addColorStop(0.42, '#7fa8c9');
  grad.addColorStop(0.62, '#f2c184');
  grad.addColorStop(0.72, '#f7d9a8');
  grad.addColorStop(1, '#e8b07e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Sun disc + glow, positioned from its azimuth relative to the camera.
  const rel = wrapAngle(SUN.az - view.camHeading);
  if (Math.abs(rel) < 1.5) {
    const sx = w / 2 + Math.tan(rel) * (h / 2) / Math.tan(CFG.fov / 2);
    const sy = h * 0.52 - Math.tan(SUN.el - view.camPitch) * (h / 2) / Math.tan(CFG.fov / 2);
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 260);
    glow.addColorStop(0, 'rgba(255,244,200,0.95)');
    glow.addColorStop(0.18, 'rgba(255,214,140,0.55)');
    glow.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 260, sy - 260, 520, 520);
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath(); ctx.arc(sx, sy, 30, 0, Math.PI * 2); ctx.fill();
  }
}

function drawSea(ctx, cam3, world, w, h) {
  // A vast quad at sea level; gradient fakes depth, glitter sparkles near the sun.
  const p = world.plane, R = 14000;
  const corners = [
    cam3.project(p.x - R, 0, p.z - R), cam3.project(p.x + R, 0, p.z - R),
    cam3.project(p.x + R, 0, p.z + R), cam3.project(p.x - R, 0, p.z + R),
  ];
  const grad = ctx.createLinearGradient(0, h * 0.45, 0, h);
  grad.addColorStop(0, '#7fb2c4');
  grad.addColorStop(0.35, '#3f7f9e');
  grad.addColorStop(1, '#1d4e6e');
  ctx.fillStyle = grad;
  if (corners.every(Boolean)) {
    ctx.beginPath();
    corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
    ctx.closePath(); ctx.fill();
  } else {
    ctx.fillRect(0, h * 0.5, w, h * 0.5);
  }
  // Sun glitter: deterministic sparkles in a band toward the sun azimuth.
  const rng = mulberry32(777);
  ctx.fillStyle = 'rgba(255,226,160,0.5)';
  for (let i = 0; i < 130; i++) {
    const dist = 260 + rng() * 3600;
    const spread = (rng() - 0.5) * dist * 0.55;
    const az = SUN.az + spread / Math.max(dist, 1);
    const pt = cam3.project(p.x + Math.sin(az) * dist, 0.6, p.z + Math.cos(az) * dist);
    if (!pt || pt.x < 0 || pt.x > w || pt.y < 0 || pt.y > h) continue;
    const tw = 0.5 + 0.5 * Math.sin(world.time * 2.4 + i * 1.7);
    ctx.globalAlpha = 0.16 + 0.4 * tw;
    ctx.fillRect(pt.x, pt.y, Math.max(1.5, pt.scale * 7), Math.max(1, pt.scale * 1.6));
  }
  ctx.globalAlpha = 1;
}

// Heightfield cache: terrain is deterministic, so sampled vertices are kept in a
// world-grid cache and only the newly exposed fringe is computed each frame. That
// is what makes a fine 58 m mesh affordable at 60 fps.
const heightCache = new Map();
function cachedHeight(world, gx, gz, step) {
  const key = gx * 100000 + gz;
  let h = heightCache.get(key);
  if (h === undefined) {
    if (heightCache.size > 60000) heightCache.clear();
    h = groundAt(world, gx * step, gz * step);
    heightCache.set(key, h);
  }
  return h;
}

function drawTerrain(ctx, cam3, world) {
  const p = world.plane;
  const step = CFG.terrainStep, ext = CFG.terrainExtent;
  const gx0 = Math.round((p.x - ext) / step);
  const gz0 = Math.round((p.z - ext) / step);
  const x0 = gx0 * step, z0 = gz0 * step;
  const n = Math.floor((ext * 2) / step);
  const heights = [];
  for (let j = 0; j <= n; j++) {
    heights.push([]);
    for (let i = 0; i <= n; i++) {
      heights[j].push(cachedHeight(world, gx0 + i, gz0 + j, step));
    }
  }
  const quads = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const h00 = heights[j][i], h10 = heights[j][i + 1];
      const h01 = heights[j + 1][i], h11 = heights[j + 1][i + 1];
      const hMax = Math.max(h00, h10, h01, h11);
      if (hMax < -2) continue; // under the sea plane
      const cx = x0 + (i + 0.5) * step, cz = z0 + (j + 0.5) * step;
      const depth = Math.hypot(cx - cam3.cam.x, cz - cam3.cam.z);
      if (depth > CFG.fogFar) continue;
      quads.push({ i, j, depth, h: (h00 + h10 + h01 + h11) / 4,
        slope: Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / step });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);
  const sunX = Math.sin(SUN.az), sunZ = Math.cos(SUN.az);
  for (const q of quads) {
    const x = x0 + q.i * step, z = z0 + q.j * step;
    const pts = [
      cam3.project(x, Math.max(heights[q.j][q.i], -1.5), z),
      cam3.project(x + step, Math.max(heights[q.j][q.i + 1], -1.5), z),
      cam3.project(x + step, Math.max(heights[q.j + 1][q.i + 1], -1.5), z + step),
      cam3.project(x, Math.max(heights[q.j + 1][q.i], -1.5), z + step),
    ];
    if (pts.some((pt) => !pt)) continue;
    // Cheap hillshade from the height gradient toward the sun.
    const gx = (heights[q.j][q.i + 1] - heights[q.j][q.i]) / step;
    const gz = (heights[q.j + 1][q.i] - heights[q.j][q.i]) / step;
    const shade = clamp(0.8 + (gx * sunX + gz * sunZ) * 0.6, 0.5, 1.24);
    const base = landColour(q.h, q.slope);
    // Per-quad tint variation breaks up the facets into scrub and clearings.
    const tint = 0.92 + (((q.i * 73856093) ^ (q.j * 19349663)) % 100) / 100 * 0.16;
    base[0] *= tint; base[1] *= tint; base[2] *= tint;
    const colour = [base[0] * shade, base[1] * shade, base[2] * shade];
    ctx.fillStyle = fogMix(colour, q.depth);
    ctx.beginPath();
    pts.forEach((pt, k) => (k ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
    ctx.closePath(); ctx.fill();
    // Jungle canopy: little dark cones on vegetated slopes near the camera, placed
    // by a deterministic hash of the grid cell so they never swim between frames.
    if (q.h > 10 && q.h < 230 && q.slope < 0.9 && q.depth < 1600) {
      const hash = ((q.i + Math.round(x0 / step)) * 73856093) ^ ((q.j + Math.round(z0 / step)) * 19349663);
      const trees = hash % 3;
      for (let tIdx = 0; tIdx < trees; tIdx++) {
        const ox = ((hash >> (tIdx * 5)) % 40) - 20;
        const oz = ((hash >> (tIdx * 5 + 2)) % 40) - 20;
        const tp = cam3.project(x + step / 2 + ox, q.h + 2, z + step / 2 + oz);
        if (!tp) continue;
        const th = clamp(tp.scale * 13, 2, 26), tw = th * 0.42;
        ctx.fillStyle = fogMix([34, 92, 48], q.depth);
        ctx.beginPath();
        ctx.moveTo(tp.x, tp.y - th);
        ctx.lineTo(tp.x + tw, tp.y);
        ctx.lineTo(tp.x - tw, tp.y);
        ctx.closePath(); ctx.fill();
      }
    }
  }
}

function poly(ctx, pts, fill, stroke) {
  if (pts.some((pt) => !pt)) return false;
  ctx.beginPath();
  pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  return true;
}

function drawRunway(ctx, cam3, world) {
  const r = world.runway;
  const fx = Math.sin(r.heading), fz = Math.cos(r.heading);
  const rx = Math.cos(r.heading), rz = -Math.sin(r.heading);
  const corner = (along, across, lift = 0.6) => cam3.project(
    r.x + fx * along + rx * across, r.elev + lift, r.z + fz * along + rz * across);
  const L = r.length / 2, W = r.width / 2;
  poly(ctx, [corner(-L, -W), corner(L, -W), corner(L, W), corner(-L, W)], '#3c4148');
  // Threshold piano keys + centreline dashes.
  ctx.fillStyle = '#f4f6f8';
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    poly(ctx, [corner(-L + 8, i * 5.4 - 1.6), corner(-L + 52, i * 5.4 - 1.6),
               corner(-L + 52, i * 5.4 + 1.6), corner(-L + 8, i * 5.4 + 1.6)], '#f4f6f8');
  }
  for (let a = -L + 90; a < L - 40; a += 64) {
    poly(ctx, [corner(a, -1.4), corner(a + 34, -1.4), corner(a + 34, 1.4), corner(a, 1.4)], '#e8ecf0');
  }
  // Edge lights, lit amber for the evening arrival.
  for (let a = -L; a <= L; a += 56) {
    for (const side of [-W - 3, W + 3]) {
      const pt = corner(a, side, 1.6);
      if (!pt) continue;
      ctx.fillStyle = 'rgba(255,190,90,0.9)';
      ctx.beginPath(); ctx.arc(pt.x, pt.y, Math.max(1.4, pt.scale * 1.1), 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawLighthouse(ctx, cam3, world) {
  const lh = world.lighthouse;
  const base = cam3.project(lh.x, Math.max(lh.h, 0), lh.z);
  if (!base || base.depth > 5200) return;
  const s = base.scale;
  const towerH = 44 * s, towerW = Math.max(2, 5.2 * s);
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 ? '#f2ede2' : '#c8402f';
    const yTop = base.y - towerH * ((i + 1) / 5), yBot = base.y - towerH * (i / 5);
    const wTop = towerW * (1 - i * 0.09), wBot = towerW * (1 - (i - 1) * 0.09);
    ctx.beginPath();
    ctx.moveTo(base.x - wBot, yBot); ctx.lineTo(base.x + wBot, yBot);
    ctx.lineTo(base.x + wTop, yTop); ctx.lineTo(base.x - wTop, yTop);
    ctx.closePath(); ctx.fill();
  }
  // Lamp room + rotating beam.
  const lampY = base.y - towerH - 3 * s;
  ctx.fillStyle = '#2c2f36';
  ctx.fillRect(base.x - towerW * 0.8, lampY - 4 * s, towerW * 1.6, 5 * s);
  const beam = Math.sin(world.time * 0.7);
  const grad = ctx.createLinearGradient(base.x, lampY, base.x + beam * 320 * s, lampY + 26 * s);
  grad.addColorStop(0, 'rgba(255,240,190,0.55)');
  grad.addColorStop(1, 'rgba(255,240,190,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(base.x, lampY);
  ctx.lineTo(base.x + beam * 340 * s, lampY - 16 * s);
  ctx.lineTo(base.x + beam * 340 * s, lampY + 34 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(base.x, lampY, Math.max(1.6, 2.2 * s), 0, Math.PI * 2); ctx.fill();
}

function drawRing(ctx, cam3, world, ring, isNext) {
  const nx = Math.sin(ring.heading), nz = Math.cos(ring.heading);
  const rx = Math.cos(ring.heading), rz = -Math.sin(ring.heading);
  const centre = cam3.project(ring.x, ring.y, ring.z);
  if (!centre || centre.depth > 5600) return;
  // Beacon pillar so the next gate reads from far away.
  if (isNext) {
    const foot = cam3.project(ring.x, Math.max(0, groundAt(world, ring.x, ring.z)), ring.z);
    if (foot) {
      const grad = ctx.createLinearGradient(0, centre.y, 0, foot.y);
      grad.addColorStop(0, 'rgba(255,196,64,0.30)');
      grad.addColorStop(1, 'rgba(255,196,64,0)');
      ctx.fillStyle = grad;
      const bw = Math.max(3, centre.scale * 7);
      ctx.fillRect(centre.x - bw / 2, centre.y, bw, foot.y - centre.y);
    }
  }
  const pulse = isNext ? 1 + Math.sin(world.time * 4.2) * 0.035 : 1;
  const R = CFG.ringRadius * pulse;
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    pts.push(cam3.project(
      ring.x + rx * Math.cos(a) * R,
      ring.y + Math.sin(a) * R,
      ring.z + rz * Math.cos(a) * R));
  }
  if (pts.some((pt) => !pt)) return;
  const width = clamp(centre.scale * 2.6, 1.6, 15);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = isNext ? 'rgba(255,170,40,0.35)' : 'rgba(90,200,230,0.20)';
  ctx.lineWidth = width * 2.6;
  ctx.beginPath(); pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y))); ctx.stroke();
  ctx.strokeStyle = ring.taken ? 'rgba(120,230,150,0.5)' : isNext ? '#ffc440' : 'rgba(110,215,245,0.85)';
  ctx.lineWidth = width;
  ctx.beginPath(); pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y))); ctx.stroke();
  // Four chevron lamps around the rim.
  for (let i = 0; i < 4; i++) {
    const pt = pts[i * 10];
    ctx.fillStyle = isNext ? '#fff3c4' : '#dff6ff';
    ctx.beginPath(); ctx.arc(pt.x, pt.y, Math.max(1.6, width * 0.62), 0, Math.PI * 2); ctx.fill();
  }
  void nx; void nz;
}

function drawBalloon(ctx, cam3, world, b) {
  const pt = cam3.project(b.x, b.y, b.z);
  if (!pt || pt.depth > 4800) return;
  const s = pt.scale, [c1, c2] = BALLOON_COLOURS[b.hue];
  const R = 17 * s;
  // Striped envelope: vertical gores clipped to the balloon silhouette.
  ctx.save();
  ctx.beginPath(); ctx.ellipse(pt.x, pt.y, R, R * 1.12, 0, 0, Math.PI * 2); ctx.clip();
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? c2 : c1;
    ctx.fillRect(pt.x - R + (i * 2 * R) / 8, pt.y - R * 1.12, (2 * R) / 8 + 1, R * 2.24);
  }
  const shadeGrad = ctx.createLinearGradient(pt.x - R, 0, pt.x + R, 0);
  shadeGrad.addColorStop(0, 'rgba(255,240,210,0.35)');
  shadeGrad.addColorStop(0.55, 'rgba(0,0,0,0)');
  shadeGrad.addColorStop(1, 'rgba(30,20,40,0.32)');
  ctx.fillStyle = shadeGrad;
  ctx.fillRect(pt.x - R, pt.y - R * 1.12, R * 2, R * 2.24);
  ctx.restore();
  ctx.strokeStyle = 'rgba(60,44,30,0.8)';
  ctx.lineWidth = Math.max(1, s * 0.5);
  ctx.beginPath();
  ctx.moveTo(pt.x - R * 0.4, pt.y + R * 0.95); ctx.lineTo(pt.x - R * 0.22, pt.y + R * 1.55);
  ctx.moveTo(pt.x + R * 0.4, pt.y + R * 0.95); ctx.lineTo(pt.x + R * 0.22, pt.y + R * 1.55);
  ctx.stroke();
  ctx.fillStyle = '#7a5230';
  ctx.fillRect(pt.x - R * 0.26, pt.y + R * 1.5, R * 0.52, R * 0.42);
}

function drawBoat(ctx, cam3, boat) {
  const pt = cam3.project(boat.x, 0, boat.z);
  if (!pt || pt.depth > 4200) return;
  const s = pt.scale;
  // Wake: a fading V behind the hull.
  ctx.strokeStyle = 'rgba(240,250,255,0.5)';
  ctx.lineWidth = Math.max(1, s * 1.4);
  const back = cam3.project(boat.x - Math.sin(boat.heading) * 90, 0.4, boat.z - Math.cos(boat.heading) * 90);
  if (back) { ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(back.x, back.y); ctx.stroke(); }
  ctx.fillStyle = ['#b8433a', '#2e6da4', '#e0e4e8', '#3a7d5c'][boat.hue];
  ctx.beginPath();
  ctx.ellipse(pt.x, pt.y - 1.5 * s, Math.max(2, 9 * s), Math.max(1.2, 2.6 * s), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4f1e8';
  ctx.fillRect(pt.x - 2.4 * s, pt.y - 5.4 * s, 4.8 * s, 3.4 * s);
}

function drawCloud(ctx, cam3, cloud, time) {
  const pt = cam3.project(cloud.x, cloud.y, cloud.z);
  if (!pt || pt.depth > 7000) return;
  const rng = mulberry32(cloud.seed);
  const s = pt.scale;
  for (let i = 0; i < 7; i++) {
    const ox = (rng() - 0.5) * cloud.r * 1.5 * s;
    const oy = (rng() - 0.5) * cloud.r * 0.34 * s;
    const r = cloud.r * (0.32 + rng() * 0.3) * s;
    const grad = ctx.createRadialGradient(pt.x + ox, pt.y + oy - r * 0.3, r * 0.1, pt.x + ox, pt.y + oy, r);
    grad.addColorStop(0, 'rgba(255,246,235,0.62)');
    grad.addColorStop(0.7, 'rgba(250,226,205,0.30)');
    grad.addColorStop(1, 'rgba(250,226,205,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(pt.x + ox, pt.y + oy, r, 0, Math.PI * 2); ctx.fill();
  }
  void time;
}

// The courier plane, seen from behind-above: cream fuselage, teal cheatline, twin
// props as spinning discs, glass canopy, tail fin with a sun disc, blinking nav
// lights. Drawn in screen space around the projected position, banked by roll.
function drawPlane(ctx, cam3, world, w, h) {
  const p = world.plane;
  const pt = cam3.project(p.x, p.y, p.z);
  if (!pt) return;
  // Ground shadow: the pilot's height cue over water and beach.
  const ground = Math.max(0, groundAt(world, p.x, p.z));
  const shadow = cam3.project(p.x + 14, ground + 0.8, p.z + 6);
  if (shadow && p.y - ground < 420) {
    ctx.fillStyle = `rgba(10,30,40,${clamp(0.34 - (p.y - ground) / 1400, 0.05, 0.34)})`;
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, Math.max(4, shadow.scale * 15), Math.max(2, shadow.scale * 4.4), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const s = clamp(pt.scale * 0.2, 0.5, 3.4);
  ctx.save();
  ctx.translate(pt.x, pt.y);
  ctx.rotate(p.roll * 0.82);
  const wingSpan = 118 * s, wingY = 6 * s;
  // Tailplane + fin first (behind the fuselage from this angle).
  ctx.fillStyle = '#1f6f78';
  ctx.beginPath();
  ctx.moveTo(-34 * s, 30 * s); ctx.lineTo(34 * s, 30 * s);
  ctx.lineTo(26 * s, 38 * s); ctx.lineTo(-26 * s, 38 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e4572e';
  ctx.beginPath();
  ctx.moveTo(-3.4 * s, 34 * s); ctx.lineTo(0, 2 * s); ctx.lineTo(3.4 * s, 34 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(0, 22 * s, 4.6 * s, 0, Math.PI * 2); ctx.fill();
  // Main wing with slight dihedral, teal tips.
  const dihedral = 9 * s;
  ctx.fillStyle = '#f3ead8';
  ctx.beginPath();
  ctx.moveTo(-wingSpan / 2, wingY - dihedral); ctx.lineTo(-10 * s, wingY - 3 * s);
  ctx.lineTo(10 * s, wingY - 3 * s); ctx.lineTo(wingSpan / 2, wingY - dihedral);
  ctx.lineTo(wingSpan / 2 - 4 * s, wingY - dihedral + 9 * s); ctx.lineTo(10 * s, wingY + 7 * s);
  ctx.lineTo(-10 * s, wingY + 7 * s); ctx.lineTo(-wingSpan / 2 + 4 * s, wingY - dihedral + 9 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1f6f78';
  ctx.fillRect(-wingSpan / 2, wingY - dihedral, 13 * s, 8 * s);
  ctx.fillRect(wingSpan / 2 - 13 * s, wingY - dihedral, 13 * s, 8 * s);
  // Engine nacelles + prop discs.
  for (const side of [-1, 1]) {
    const ex = side * 30 * s;
    ctx.fillStyle = '#e8dcc4';
    ctx.beginPath(); ctx.ellipse(ex, wingY + 3 * s, 7.5 * s, 10 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(40,44,52,0.16)';
    ctx.beginPath(); ctx.ellipse(ex, wingY - 6 * s, 15 * s, 15 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(30,34,40,0.55)';
    ctx.lineWidth = Math.max(1, 1.6 * s);
    for (let b = 0; b < 3; b++) {
      const a = p.propAngle + (b * Math.PI * 2) / 3 + (side > 0 ? 0.7 : 0);
      ctx.beginPath();
      ctx.moveTo(ex, wingY - 6 * s);
      ctx.lineTo(ex + Math.cos(a) * 16 * s, wingY - 6 * s + Math.sin(a) * 16 * s);
      ctx.stroke();
    }
    ctx.fillStyle = '#c8402f';
    ctx.beginPath(); ctx.arc(ex, wingY - 6 * s, 2.6 * s, 0, Math.PI * 2); ctx.fill();
  }
  // Fuselage: tapered body, cheatline, canopy glass with sun glint.
  const body = ctx.createLinearGradient(0, -26 * s, 0, 40 * s);
  body.addColorStop(0, '#fbf4e2'); body.addColorStop(0.55, '#f0e2c8'); body.addColorStop(1, '#d9c49c');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -30 * s);
  ctx.bezierCurveTo(11 * s, -22 * s, 12 * s, 6 * s, 7 * s, 30 * s);
  ctx.lineTo(-7 * s, 30 * s);
  ctx.bezierCurveTo(-12 * s, 6 * s, -11 * s, -22 * s, 0, -30 * s);
  ctx.fill();
  ctx.fillStyle = '#1f6f78';
  ctx.fillRect(-11.4 * s, 8 * s, 22.8 * s, 4.4 * s);
  ctx.fillStyle = '#e4572e';
  ctx.fillRect(-11.4 * s, 13.4 * s, 22.8 * s, 2 * s);
  const glass = ctx.createLinearGradient(-8 * s, -24 * s, 8 * s, -4 * s);
  glass.addColorStop(0, '#bfe6f2'); glass.addColorStop(0.5, '#3d7ea6'); glass.addColorStop(1, '#1d4e6e');
  ctx.fillStyle = glass;
  ctx.beginPath(); ctx.ellipse(0, -14 * s, 8.4 * s, 11 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-3 * s, -19 * s, 2.6 * s, 4.4 * s, -0.4, 0, Math.PI * 2); ctx.fill();
  // Nav lights: red left, green right, white strobe.
  const blink = (world.time * 1.4) % 1 < 0.12;
  ctx.fillStyle = '#ff4d4d';
  ctx.beginPath(); ctx.arc(-wingSpan / 2 + 2 * s, wingY - dihedral + 4 * s, 2.4 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3dff7a';
  ctx.beginPath(); ctx.arc(wingSpan / 2 - 2 * s, wingY - dihedral + 4 * s, 2.4 * s, 0, Math.PI * 2); ctx.fill();
  if (blink) {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(0, 36 * s, 3 * s, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  void w; void h;
}

function panel(ctx, x, y, w, h, r = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(13,22,34,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,210,235,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawHUD(ctx, world, view, w, h) {
  const p = world.plane;
  const knots = Math.round(p.speed * 1.944);
  const feet = Math.round(p.y * 3.281);
  const agl = Math.max(0, Math.round((p.y - Math.max(0, groundAt(world, p.x, p.z))) * 3.281));
  const headingDeg = ((p.heading * 180) / Math.PI % 360 + 360) % 360;
  ctx.textBaseline = 'middle';

  // Compass ribbon across the top.
  panel(ctx, w / 2 - 230, 14, 460, 44);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(w / 2 - 230, 14, 460, 44, 10); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((Math.round(headingDeg / 5) * 5 + d) % 360 + 360) % 360;
    const x = w / 2 + (deg - headingDeg > 180 ? deg - headingDeg - 360 : deg - headingDeg < -180 ? deg - headingDeg + 360 : deg - headingDeg) * 5.6;
    if (x < w / 2 - 225 || x > w / 2 + 225) continue;
    const major = deg % 45 === 0;
    ctx.strokeStyle = major ? '#ffd166' : 'rgba(200,225,245,0.55)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(x, 44); ctx.lineTo(x, major ? 32 : 38); ctx.stroke();
    if (major) {
      ctx.fillStyle = '#ffe9b0';
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(names[deg], x, 27);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffc440';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 7, 14); ctx.lineTo(w / 2 + 7, 14); ctx.lineTo(w / 2, 24);
  ctx.closePath(); ctx.fill();
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#eaf4ff';
  ctx.fillText(`${String(Math.round(headingDeg)).padStart(3, '0')}°`, w / 2, 52);

  // Score / rings / timer, top corners.
  panel(ctx, 16, 14, 218, 74);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fc6de'; ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText('SCORE', 30, 32);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(String(world.score).padStart(5, '0'), 30, 58);
  ctx.fillStyle = '#ffd166'; ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`RINGS ${world.ringsTaken}/${CFG.rings}`, 220, 34);
  if (world.combo > 1) {
    ctx.fillStyle = '#ff9d45';
    ctx.fillText(`COMBO ×${world.combo}`, 220, 56);
  }
  panel(ctx, w - 234, 14, 218, 74);
  const t = Math.max(0, world.timeLeft);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#9fc6de'; ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText('LIGHT LEFT', w - 30, 32);
  ctx.fillStyle = t < 30 ? '#ff7a6b' : '#ffffff';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, w - 30, 58);
  ctx.fillStyle = '#9fc6de'; ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`WIND ${world.wind >= 0 ? '→' : '←'} ${Math.abs(Math.round(world.wind * 1.944))} kt`, w - 220, 78);

  // Airspeed tape (left) and altitude tape (right).
  drawTape(ctx, 16, h / 2 - 150, 92, 300, knots, 10, 20, 'KT', '#7ee2a8');
  drawTape(ctx, w - 108, h / 2 - 150, 92, 300, feet, 200, 500, 'FT', '#8ecdf0');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd166'; ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText(`AGL ${agl} ft`, w - 62, h / 2 + 172);

  // Attitude indicator, bottom-left of centre.
  const ax = 150, ay = h - 104, ar = 62;
  ctx.save();
  ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.clip();
  ctx.translate(ax, ay);
  ctx.rotate(-p.roll);
  const pitchPx = p.pitch * 90;
  ctx.fillStyle = '#4a86b8'; ctx.fillRect(-ar, -ar + pitchPx, ar * 2, ar - pitchPx);
  ctx.fillStyle = '#8a6a48'; ctx.fillRect(-ar, pitchPx, ar * 2, ar - pitchPx);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-ar, pitchPx); ctx.lineTo(ar, pitchPx); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 1;
  for (const off of [-30, -15, 15, 30]) {
    ctx.beginPath(); ctx.moveTo(-16, pitchPx + off); ctx.lineTo(16, pitchPx + off); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(160,210,235,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(ax - 34, ay); ctx.lineTo(ax - 10, ay); ctx.lineTo(ax, ay + 7);
  ctx.lineTo(ax + 10, ay); ctx.lineTo(ax + 34, ay);
  ctx.stroke();
  ctx.fillStyle = '#9fc6de'; ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', ax, ay + ar + 14);

  // Throttle bar beside the attitude ball.
  const tx = 232, ty = h - 166;
  panel(ctx, tx - 8, ty - 22, 52, 158, 8);
  ctx.fillStyle = '#9fc6de'; ctx.font = '600 10px system-ui, sans-serif';
  ctx.fillText('THR', tx + 18, ty - 12);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(tx + 8, ty, 20, 118);
  const thrH = p.throttle * 118;
  const thrGrad = ctx.createLinearGradient(0, ty + 118, 0, ty);
  thrGrad.addColorStop(0, '#3fa66a'); thrGrad.addColorStop(0.75, '#ffd166'); thrGrad.addColorStop(1, '#e4572e');
  ctx.fillStyle = thrGrad;
  ctx.fillRect(tx + 8, ty + 118 - thrH, 20, thrH);
  ctx.fillStyle = '#eaf4ff'; ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillText(`${Math.round(p.throttle * 100)}%`, tx + 18, ty + 130);

  drawMinimap(ctx, world, w, h);

  // Next-ring guidance arrow at screen centre-top of the plane.
  const ring = world.rings.find((r) => !r.taken);
  if (ring && world.state === 'flying') {
    const bearing = Math.atan2(ring.x - p.x, ring.z - p.z);
    const rel = wrapAngle(bearing - p.heading);
    const dist = Math.round(Math.hypot(ring.x - p.x, ring.z - p.z));
    ctx.save();
    ctx.translate(w / 2, 104);
    ctx.rotate(rel);
    ctx.fillStyle = '#ffc440';
    ctx.beginPath();
    ctx.moveTo(0, -15); ctx.lineTo(9, 9); ctx.lineTo(0, 3); ctx.lineTo(-9, 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffe9b0'; ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`RING ${ring.index + 1} · ${dist} m`, w / 2, 132);
  } else if (world.state === 'flying') {
    ctx.fillStyle = '#ffe9b0'; ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('LAND ON THE RUNWAY', w / 2, 118);
  }

  // Warnings + centre message.
  if (p.stalled && world.state === 'flying') {
    ctx.fillStyle = (world.time * 3) % 1 < 0.6 ? '#ff5147' : '#ffb3ab';
    ctx.font = '800 26px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('STALL — NOSE DOWN, ADD POWER', w / 2, h * 0.3);
  } else if (agl < 260 && p.vy < -7 && world.state === 'flying') {
    ctx.fillStyle = '#ffb84d';
    ctx.font = '800 22px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('TERRAIN — PULL UP', w / 2, h * 0.3);
  }
  if (world.messageTimer > 0 && world.state === 'flying') {
    ctx.globalAlpha = clamp(world.messageTimer, 0, 1);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 21px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 6;
    ctx.fillText(world.message, w / 2, h * 0.2);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
  // Score popups float up from the plane.
  for (const pop of view.popups) {
    ctx.globalAlpha = clamp(pop.life, 0, 1);
    ctx.fillStyle = pop.centre ? '#ffd166' : '#ffffff';
    ctx.font = '800 24px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`+${pop.gained}`, w / 2 + pop.x, h / 2 - 90 - pop.rise);
  }
  ctx.globalAlpha = 1;
  if (view.flash > 0) {
    ctx.fillStyle = `rgba(255,214,120,${view.flash * 0.35})`;
    ctx.fillRect(0, 0, w, h);
  }
}

function drawTape(ctx, x, y, w, h, value, minor, major, unit, colour) {
  panel(ctx, x, y, w, h);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.clip();
  const pxPer = h / (major * 4);
  const start = Math.floor((value - major * 2) / minor) * minor;
  ctx.textAlign = 'left';
  for (let v = start; v < value + major * 2; v += minor) {
    if (v < 0) continue;
    const yy = y + h / 2 - (v - value) * pxPer;
    const isMajor = v % major === 0;
    ctx.strokeStyle = isMajor ? colour : 'rgba(200,225,245,0.4)';
    ctx.lineWidth = isMajor ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(x + w - (isMajor ? 26 : 15), yy); ctx.lineTo(x + w - 6, yy); ctx.stroke();
    if (isMajor) {
      ctx.fillStyle = '#d9ecfa'; ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(String(v), x + 9, yy);
    }
  }
  ctx.restore();
  // Current-value window.
  ctx.fillStyle = '#0d1622';
  ctx.beginPath(); ctx.roundRect(x + 6, y + h / 2 - 19, w - 12, 38, 7); ctx.fill();
  ctx.strokeStyle = colour; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '800 21px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(value), x + w / 2 - 6, y + h / 2 + 1);
  ctx.fillStyle = colour; ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillText(unit, x + w - 17, y + h / 2 + 1);
}

function drawMinimap(ctx, world, w, h) {
  const mw = 196, mh = 196, x = w - mw - 16, y = h - mh - 16;
  panel(ctx, x, y, mw, mh, 12);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, mw, mh, 12); ctx.clip();
  ctx.fillStyle = '#173d57'; ctx.fillRect(x, y, mw, mh);
  const p = world.plane;
  const range = 5200; // metres across the map
  const toMap = (wx, wz) => [
    x + mw / 2 + ((wx - p.x) / range) * mw,
    y + mh / 2 - ((wz - p.z) / range) * mh,
  ];
  // Course line.
  ctx.strokeStyle = 'rgba(255,196,64,0.5)'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let z = p.z - 2600; z < p.z + 2600; z += 200) {
    const [mx, my] = toMap(courseX(z), z);
    if (z === p.z - 2600) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  }
  ctx.stroke();
  for (const isl of world.islands) {
    const [mx, my] = toMap(isl.x, isl.z);
    if (mx < x - 30 || mx > x + mw + 30 || my < y - 30 || my > y + mh + 30) continue;
    ctx.fillStyle = isl.volcano ? 'rgba(125,155,106,0.85)' : 'rgba(93,156,102,0.8)';
    ctx.beginPath();
    ctx.arc(mx, my, Math.max(2, (isl.r * 0.52 / range) * mw), 0, Math.PI * 2);
    ctx.fill();
  }
  for (const ring of world.rings) {
    if (ring.taken) continue;
    const [mx, my] = toMap(ring.x, ring.z);
    if (mx < x || mx > x + mw || my < y || my > y + mh) continue;
    ctx.strokeStyle = ring === world.rings.find((r) => !r.taken) ? '#ffc440' : 'rgba(110,215,245,0.8)';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(mx, my, 4.4, 0, Math.PI * 2); ctx.stroke();
  }
  const [rx, ry] = toMap(world.runway.x, world.runway.z);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(rx - 2, ry - 7, 4, 14);
  // Plane wedge.
  ctx.save();
  ctx.translate(x + mw / 2, y + mh / 2);
  ctx.rotate(p.heading);
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = '#9fc6de'; ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('CHART · N ↑', x + 10, y + 14);
}

function drawMenu(ctx, world, w, h) {
  ctx.fillStyle = 'rgba(10,16,28,0.34)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd166';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText('✈  GOLDEN HOUR OVER THE ARCHIPELAGO  ✈', w / 2, 104);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 76px system-ui, sans-serif';
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 14;
  ctx.fillText('SUNDA STRAIT', w / 2, 168);
  ctx.fillText('COURIER', w / 2, 240);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#eaf4ff';
  ctx.font = '500 19px system-ui, sans-serif';
  ctx.fillText('Thread 24 gold rings between the volcano islands, dodge the balloons,', w / 2, 292);
  ctx.fillText('and put her down on the island runway before the light goes.', w / 2, 320);
  panel(ctx, w / 2 - 330, 356, 660, 196, 14);
  ctx.font = '600 16.5px system-ui, sans-serif';
  ctx.fillStyle = '#d9ecfa';
  const lines = [
    '← →  or  A / D     bank and turn          Mouse     steer toward cursor',
    '↓ / S pull up  ·  ↑ / W push down          Shift / Ctrl     throttle',
    'Wheel     throttle trim          P pause   ·   M mute   ·   C camera',
    'Centre a ring for bonus points — chain rings to build a ×4 combo.',
    'Land slow and straight on the strip for the courier bonus.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, w / 2, 392 + i * 32));
  const pulse = 0.72 + 0.28 * Math.sin(world.time * 3.4);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#ffc440';
  ctx.font = '800 27px system-ui, sans-serif';
  ctx.fillText('PRESS SPACE OR CLICK TO FLY', w / 2, 618);
  ctx.globalAlpha = 1;
}

function drawEnd(ctx, world, w, h) {
  ctx.fillStyle = 'rgba(10,16,28,0.45)';
  ctx.fillRect(0, 0, w, h);
  panel(ctx, w / 2 - 320, 128, 640, 430, 16);
  ctx.textAlign = 'center';
  const title = world.state === 'landed' ? 'DELIVERY COMPLETE'
    : world.state === 'crashed' ? 'RUN OVER' : 'DUSK FALLS';
  ctx.fillStyle = world.state === 'landed' ? '#7ee2a8' : '#ffd166';
  ctx.font = '900 48px system-ui, sans-serif';
  ctx.fillText(title, w / 2, 196);
  ctx.fillStyle = '#eaf4ff';
  ctx.font = '500 19px system-ui, sans-serif';
  ctx.fillText(world.finishReason, w / 2, 238);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 74px system-ui, sans-serif';
  ctx.fillText(String(world.score), w / 2, 322);
  ctx.fillStyle = '#9fc6de'; ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('POINTS', w / 2, 362);
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillStyle = '#d9ecfa';
  ctx.fillText(`Rings ${world.ringsTaken} / ${CFG.rings}      Best combo ×${world.bestCombo}      Light left ${Math.max(0, Math.floor(world.timeLeft))}s`, w / 2, 410);
  ctx.fillStyle = '#ffd166';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(`★ ${world.medal} ★`, w / 2, 462);
  ctx.fillStyle = '#ffc440';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText('PRESS SPACE TO FLY AGAIN', w / 2, 522);
}

function drawPause(ctx, w, h) {
  ctx.fillStyle = 'rgba(10,16,28,0.45)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.fillText('PAUSED', w / 2, h / 2 - 30);
  ctx.fillStyle = '#d9ecfa';
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText('P or Esc to resume · R to restart the run', w / 2, h / 2 + 22);
}

export function draw(ctx, world, view) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const cam3 = makeCamera(world, view, w, h);
  ctx.save();
  if (view.shake > 0) {
    ctx.translate((Math.random() - 0.5) * view.shake * 14, (Math.random() - 0.5) * view.shake * 10);
  }
  drawSky(ctx, world, view, w, h);
  drawSea(ctx, cam3, world, w, h);
  drawTerrain(ctx, cam3, world);
  drawRunway(ctx, cam3, world);
  drawLighthouse(ctx, cam3, world);
  for (const boat of world.boats) drawBoat(ctx, cam3, boat);
  const next = world.rings.find((r) => !r.taken);
  for (const ring of world.rings) if (!ring.taken) drawRing(ctx, cam3, world, ring, ring === next);
  for (const b of world.balloons) drawBalloon(ctx, cam3, world, b);
  // Clouds behind the plane, then a few in front for depth (cheap: by depth).
  const p = world.plane;
  const sorted = [...world.clouds].sort((a, b) =>
    Math.hypot(b.x - p.x, b.z - p.z) - Math.hypot(a.x - p.x, a.z - p.z));
  for (const cloud of sorted) {
    const d = Math.hypot(cloud.x - p.x, cloud.y - p.y, cloud.z - p.z);
    if (d > 130) drawCloud(ctx, cam3, cloud, world.time);
  }
  drawPlane(ctx, cam3, world, w, h);
  ctx.restore();
  if (world.state === 'menu') drawMenu(ctx, world, w, h);
  else {
    drawHUD(ctx, world, view, w, h);
    if (world.state === 'paused') drawPause(ctx, w, h);
    if (['crashed', 'landed', 'finished'].includes(world.state)) drawEnd(ctx, world, w, h);
  }
}

