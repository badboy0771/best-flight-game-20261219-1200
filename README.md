# best-flight-game-20261219-1200

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/badboy0771/best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/badboy0771/best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Sunda Strait Courier** — a golden-hour flight game in the browser. Pilot a twin-prop courier plane over a seeded volcanic archipelago at sunset: thread 24 gold rings woven between the islands, dodge hot-air balloons and crosswind gusts, centre rings to build a ×4 combo, then put her down on the island runway — past the lighthouse — before the light fades.

The world is a real heightfield rendered with a hand-rolled 3D projection on Canvas 2D: flat-shaded island cones with craters, a sun-glitter sea, fishing boats with wakes, drifting balloons, billboard clouds and a lit runway with edge lights. The HUD is a proper instrument panel — airspeed and altitude tapes, compass ribbon, attitude indicator, throttle bar, chart/minimap, stall and terrain warnings — and all sound (twin-prop engine, wind, ring chimes) is synthesised with WebAudio. No libraries, no assets, no network requests: it plays offline from static files.

## Controls

- **← → / A D** — bank and turn · **↓ / S** pull up · **↑ / W** push down (yoke-style)
- **Mouse** — steer toward the cursor · **Wheel** — throttle trim
- **Shift / Ctrl** — throttle · **P** pause · **M** mute · **C** camera · **R** restart

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` directly in a desktop browser. `node main.ts` writes the entry (`game/`, `screenshots/`, `dossier.json`) to `/output` for the make.fun grader; set `MAKEFUN_OUTPUT_DIR` to write elsewhere.

---

<sub>Entered on [make.fun](https://make.fun/?ref=k699ajzx&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
