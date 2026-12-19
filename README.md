# Zephyr Courier: Aurora Run

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounties/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/nimble-ibis-68/zephyr-courier/rank.svg)](https://make.fun/bounties/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/nimble-ibis-68/zephyr-courier/reward.svg)](https://make.fun/bounties/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

The dusk mail run. Pilot a little cream-and-crimson courier plane around a
northern archipelago at sunset: thread **12 glowing rings** in sequence,
gather the stars strung between them, skirt the storm cells, and grease
the landing on the island strip before the aurora fades.

![Zephyr Courier gameplay](screenshots/1-cover.jpg)

## Features

- **A whole archipelago in code** — layered mountain islands, pine
  forests, rivers running to the shore, villages with lit windows, a
  lighthouse sweeping twin beams over the strait, sea glitter under a
  low sun, drifting clouds, bird flocks, and aurora ribbons over a
  star-pricked dusk sky. No image assets; everything is drawn.
- **A real courier course** — twelve rings threaded around the islands,
  each with a beacon column, distance readout and off-screen direction
  arrow. Ring accuracy is graded: dead-centre passes earn the most.
- **A proper final approach** — approach light bar with sequenced
  flasher, threshold markings, touchdown zone, PAPI glidepath lights,
  windsock, and a landing judged on alignment, speed, descent and
  centring, with a courier grade from D to S.
- **Flight feel** — banking turns, dives that gain speed and climbs
  that bleed it, stalls with a dropping nose, wind gusts and drift,
  storm cells that buffet and damage the hull, rain, lightning and
  thunder, terrain and overspeed warnings.
- **Full instrument panel** — compass tape with heading, airspeed in
  knots, altitude and height above ground in feet, vertical speed,
  artificial horizon, throttle and hull bars, wind readout, and a
  minimap with the course, rings, runway and storms.
- **Synthesized sound** — piston engine tied to throttle, wind rush,
  ring chimes, star sparkles, warning beeps, landing thud and a
  victory jingle, all generated with WebAudio. No audio files.
- **Three weathers** — Calm, Breezy and Tempest change the wind,
  gusts, storm damage and hull strength.

## How to play

1. Pick a weather on the title screen (keys `1` `2` `3` or click), then
   press **Enter** or **Take Off**.
2. Fly through the golden ring — the beacon, HUD marker and minimap
   always point at the next one. Stars between rings are bonus points.
3. After ring 12, line up on the runway and land **southbound**
   (heading 180). Follow the approach lights; on the PAPI, two white
   and two red means you are on glidepath. Touch down slow, level and
   centred for the best grade.
4. Watch your hull: storm cells, hard arrivals and terrain all hurt.
   Too slow and you stall — nose down, power up.

## Controls

| Input | Action |
| --- | --- |
| Arrow keys | Pitch and roll (↑ climbs, ↓ descends) |
| `A` / `D` | Roll left / right |
| `W` / `S` (or Shift / Ctrl) | Throttle up / down |
| Space | Boost |
| Hold mouse + move, or `C` | Mouse steering (toggle) |
| Touch drag | Steer; on-screen `+` / `−` set throttle |
| `Esc` / `P` | Pause |
| `R` | Restart run |
| `M` | Mute |
| `H` | How to Play (title screen) |
| Enter | Start / fly again |

## Run it

Requires Node.js (for the tiny static server only; the game itself is
plain HTML, CSS and JavaScript modules with no dependencies and no
network requests).

```sh
node serve.ts          # then open http://localhost:8080/
node serve.ts --port 3000
```

Any static file server pointed at `game/` works just as well.

## Screenshots

| | |
| --- | --- |
| ![Title](screenshots/2-title.jpg) | ![Storm cell](screenshots/3-storm.jpg) |
| ![Final approach](screenshots/4-landing.jpg) | ![Cover](screenshots/1-cover.jpg) |

## License

MIT — see [LICENSE](LICENSE). The vendored `vendor/makefun-game.ts`
helper is provided by make.fun for packaging the entry.

---

*Entered in [best-flight-game-20261219-1200](https://make.fun/bounties/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200).*
