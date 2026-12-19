// Keyboard and mouse, the way a desktop flight game should feel: arrows or WASD fly
// the stick (Up/W pushes the nose down, like a real yoke; Down/S pulls it up — the
// menu says so, and the mouse offers the intuitive alternative), Shift/Ctrl work the
// throttle, and moving the mouse steers toward the cursor with a dead zone. One-shot
// keys (start, pause, mute, camera) are queued as actions for the main loop.

export function createInput(canvas) {
  const keys = new Set();
  const actions = [];
  const mouse = { x: 0, y: 0, active: false, down: false };

  const ACTION_KEYS = {
    Space: 'start', Enter: 'start', KeyP: 'pause', Escape: 'pause',
    KeyM: 'mute', KeyC: 'camera', KeyR: 'restart', KeyH: 'help',
  };

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat && ACTION_KEYS[e.code]) actions.push(ACTION_KEYS[e.code]);
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    mouse.active = true;
  });
  canvas.addEventListener('mousedown', () => { mouse.down = true; actions.push('start'); });
  window.addEventListener('mouseup', () => { mouse.down = false; });
  canvas.addEventListener('mouseleave', () => { mouse.active = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    actions.push(e.deltaY < 0 ? 'throttleUp' : 'throttleDown');
  }, { passive: false });

  // Current stick demand, -1..1 each axis. Keyboard wins; mouse fills in.
  function read() {
    let pitch = 0, roll = 0, throttle = 0;
    if (keys.has('ArrowDown') || keys.has('KeyS')) pitch += 1;   // pull: climb
    if (keys.has('ArrowUp') || keys.has('KeyW')) pitch -= 1;     // push: dive
    if (keys.has('ArrowRight') || keys.has('KeyD')) roll += 1;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) roll -= 1;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) throttle += 1;
    if (keys.has('ControlLeft') || keys.has('ControlRight')) throttle -= 1;
    if (pitch === 0 && roll === 0 && mouse.active) {
      const dead = 0.08;
      roll = Math.abs(mouse.x) < dead ? 0 : mouse.x * 1.25;
      pitch = Math.abs(mouse.y) < dead ? 0 : -mouse.y * 1.1; // mouse up = climb
    }
    const clamp1 = (v) => Math.max(-1, Math.min(1, v));
    return { pitch: clamp1(pitch), roll: clamp1(roll), throttle };
  }

  return { read, actions, mouse };
}
