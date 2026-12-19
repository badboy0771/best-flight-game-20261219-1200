// Sunda Strait Courier — main loop and game-state glue. The simulation lives in
// world.js, drawing in render.js; this file owns the clock (fixed-step physics with
// an accumulator, so handling is identical at any refresh rate), the camera follow,
// input actions, sound triggers and the ?shot= screenshot scenes.

import { CFG } from './config.js';
import { seedFromString, clamp, lerp, wrapAngle } from './random.js';
import { createWorld, stepWorld, startRun } from './world.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createView, draw } from './render.js';
import { autopilot, shotScene } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = params.has('seed') ? seedFromString(params.get('seed')) : 20261219;
const shot = params.get('shot');

const world = createWorld(seed);
const view = createView();
const input = createInput(canvas);
const audio = createAudio();
view.camHeading = world.plane.heading;

const CAMERAS = [
  { back: 48, up: 10, pitch: -0.11, name: 'chase' },
  { back: 22, up: 7, pitch: -0.12, name: 'close chase' },
  { back: 86, up: 30, pitch: -0.2, name: 'wide' },
];
let cameraIndex = 0;

function applyCamera() {
  const cam = CAMERAS[cameraIndex];
  CFG.camBack = cam.back;
  CFG.camUp = cam.up;
}

function handleActions() {
  while (input.actions.length) {
    const action = input.actions.shift();
    if (action === 'start') {
      audio.unlock(); audio.click();
      if (world.state === 'menu' || ['crashed', 'landed', 'finished'].includes(world.state)) {
        startRun(world);
        view.camHeading = world.plane.heading;
        view.popups.length = 0;
      }
    } else if (action === 'pause') {
      if (world.state === 'flying') world.state = 'paused';
      else if (world.state === 'paused') world.state = 'flying';
    } else if (action === 'restart') {
      if (world.state !== 'menu') { startRun(world); view.camHeading = world.plane.heading; }
    } else if (action === 'mute') {
      audio.unlock();
      world.message = audio.toggleMute() ? 'Sound off' : 'Sound on';
      world.messageTimer = 1.6;
    } else if (action === 'camera') {
      cameraIndex = (cameraIndex + 1) % CAMERAS.length;
      applyCamera();
      world.message = `Camera: ${CAMERAS[cameraIndex].name}`;
      world.messageTimer = 1.6;
    } else if (action === 'throttleUp') {
      world.plane.throttle = clamp(world.plane.throttle + 0.08, 0, 1);
    } else if (action === 'throttleDown') {
      world.plane.throttle = clamp(world.plane.throttle - 0.08, 0, 1);
    }
  }
}

function handleEvents() {
  for (const ev of world.events) {
    if (ev.type === 'ring') {
      audio.ring(ev.combo, ev.centre);
      view.flash = 0.8;
      view.popups.push({ gained: ev.gained, centre: ev.centre, life: 1.4, rise: 0, x: (Math.random() - 0.5) * 60 });
    } else if (ev.type === 'miss') audio.miss();
    else if (ev.type === 'crash') { audio.crash(); view.shake = 1; }
    else if (ev.type === 'landed') audio.landed();
  }
}

// Menu backdrop: the autopilot flies the strait behind the title; if it ever gets
// into trouble the run quietly resets. The player's own run starts fresh on Space.
let demoTimer = 0;
function stepDemo(dt) {
  demoTimer += dt;
  const wasState = world.state;
  world.state = 'flying';
  world.timeLeft = Math.max(world.timeLeft, 60);
  stepWorld(world, autopilot(world), dt);
  world.events.length = 0;
  if (world.state !== 'flying' || demoTimer > 95) {
    const fresh = createWorld(seed);
    Object.assign(world, fresh);
    demoTimer = 0;
    view.camHeading = world.plane.heading;
  }
  world.state = wasState === 'menu' ? 'menu' : world.state;
}

let last = performance.now();
let accumulator = 0;
const STEP = 1 / 120;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  handleActions();

  if (world.state === 'menu') {
    stepDemo(dt);
  } else if (world.state === 'flying') {
    accumulator += dt;
    const stick = input.read();
    while (accumulator >= STEP) {
      stepWorld(world, stick, STEP);
      handleEvents();
      accumulator -= STEP;
      if (world.state !== 'flying') { accumulator = 0; break; }
    }
  }

  // Camera follows heading with lag; pitch eases with the plane's climb.
  const p = world.plane;
  const rel = wrapAngle(p.heading - view.camHeading);
  view.camHeading += rel * Math.min(1, dt * CFG.camLag);
  const cam = CAMERAS[cameraIndex];
  view.camPitch = lerp(view.camPitch, cam.pitch + p.pitch * 0.34, Math.min(1, dt * 2.6));
  view.shake = Math.max(0, view.shake - dt * 1.8);
  view.flash = Math.max(0, view.flash - dt * 2.2);
  for (const pop of view.popups) { pop.life -= dt; pop.rise += dt * 44; }
  view.popups = view.popups.filter((pop) => pop.life > 0);

  audio.update(p, world.state === 'flying');
  draw(ctx, world, view);
}

if (shot) {
  // Deterministic screenshot scene: build it, draw once, flag readiness.
  shotScene(shot, world, view);
  view.camPitch = -0.11 + world.plane.pitch * 0.3;
  draw(ctx, world, view);
  window.__shotReady = true;
} else {
  applyCamera();
  // Prime the demo so the title opens over islands, not the start line.
  for (let i = 0; i < 60 * 14; i++) stepDemo(1 / 60);
  view.camHeading = world.plane.heading;
  requestAnimationFrame(frame);
}

