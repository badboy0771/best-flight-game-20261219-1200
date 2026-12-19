// Sunda Strait Courier — every tuning knob in one place, so the flight model, the
// course and the camera can be balanced without hunting through the simulation.
// Units are metres, seconds and radians unless a name says otherwise. The plane is a
// small twin-prop courier: forgiving at low speed, brisk at full throttle, and it
// stalls (nose drops, controls go mushy) if you haul it up too slowly.

export const CFG = {
  // Course: 24 rings threaded between the islands, then a runway landing.
  rings: 24,
  ringRadius: 34,          // generous: threading at speed should feel earned, not lucky
  ringSpacing: 550,        // metres between successive ring centres along the course
  timeLimit: 225,          // seconds for one courier run
  scoreRing: 100,
  scoreCentre: 60,         // bonus for passing near the ring's middle
  scoreLanding: 400,
  comboWindow: 14,         // seconds to keep a combo alive between rings
  comboMax: 4,

  // Flight model.
  minSpeed: 26,            // m/s, below this the wing stalls
  cruiseSpeed: 62,
  maxSpeed: 96,
  throttleRate: 0.55,      // throttle units per second with Shift/Ctrl held
  pitchRate: 0.85,         // rad/s at full stick
  rollRate: 2.1,
  maxPitch: 0.62,
  maxRoll: 1.05,
  turnFromRoll: 0.62,      // heading rate = sin(roll) * this * (cruise/speed)
  climbFromPitch: 1.0,     // vertical speed = sin(pitch) * speed * this
  gravitySink: 2.2,        // m/s of sink at cruise, less when fast, more when slow
  windMax: 5.5,            // m/s crosswind gusts over the strait

  // World.
  seaLevel: 0,
  islandCount: 46,
  worldRadius: 9000,       // soft boundary: the compass nudges you back inside
  cloudCount: 90,
  balloonCount: 14,
  boatCount: 26,

  // Camera: chase view behind and above the tail, lagging gently in turns.
  camBack: 48,
  camUp: 10,
  camLookAhead: 260,
  camLag: 3.2,             // 1/s smoothing for heading follow
  fov: 1.05,               // radians, vertical-ish projection factor below

  // Rendering.
  terrainStep: 58,         // metres between heightfield samples in the near mesh
  terrainExtent: 2500,     // metres of mesh drawn around the plane
  fogNear: 900,
  fogFar: 5200,
};

// Medal thresholds on rings threaded in one run.
export const MEDALS = [
  { rings: 22, name: 'Strait Ace' },
  { rings: 17, name: 'Island Courier' },
  { rings: 12, name: 'Harbour Runner' },
  { rings: 6, name: 'Deckhand Pilot' },
  { rings: 0, name: 'First Flight' },
];

export function medalFor(rings) {
  for (const m of MEDALS) if (rings >= m.rings) return m.name;
  return MEDALS[MEDALS.length - 1].name;
}
