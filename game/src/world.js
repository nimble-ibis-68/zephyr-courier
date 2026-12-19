// Zephyr Courier: Aurora Run — world definition.
// The archipelago, the courier course, and everything that lives in it.
// Coordinates: x east, y up, z south. Heading 0 faces north (toward -z),
// headings grow clockwise seen from above, like a compass.

export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const WORLD_RADIUS = 6200;
export const SEA_LEVEL = 0;

// Sun sits low in the west-northwest so the dusk light rakes across the
// islands and the sea glitter path points back toward the start.
export const SUN_AZIMUTH = -1.15; // radians, compass-style
export const SUN_ELEVATION = 0.10;

export function sunDirection() {
  const ce = Math.cos(SUN_ELEVATION);
  return {
    x: Math.sin(SUN_AZIMUTH) * ce,
    y: Math.sin(SUN_ELEVATION),
    z: -Math.cos(SUN_AZIMUTH) * ce,
  };
}

// Island cones: centre, radius, peak height, ruggedness seed.
export const ISLANDS = [
  { x: -1500, z: -300, r: 950, h: 265, seed: 11 },
  { x: -2050, z: -1450, r: 820, h: 350, seed: 23 },
  { x: -900, z: -2150, r: 1020, h: 305, seed: 37 },
  { x: 350, z: -2550, r: 920, h: 245, seed: 41 },
  { x: 1450, z: -2150, r: 860, h: 330, seed: 53 },
  { x: 2250, z: -900, r: 960, h: 285, seed: 67 },
  { x: 1950, z: 350, r: 810, h: 225, seed: 71 },
  { x: 950, z: 1050, r: 720, h: 185, seed: 83 },
  { x: -850, z: 950, r: 760, h: 205, seed: 89 },
  { x: -450, z: 2150, r: 660, h: 155, seed: 97 },
  { x: 0, z: 3450, r: 1150, h: 120, seed: 103 }, // runway island
  { x: 680, z: 1800, r: 300, h: 130, seed: 109 }, // lighthouse rock
  { x: -2600, z: 600, r: 700, h: 240, seed: 113 },
  { x: 2900, z: 900, r: 760, h: 260, seed: 127 },
  { x: -300, z: -3600, r: 900, h: 300, seed: 131 },
  { x: 2400, z: -3200, r: 840, h: 280, seed: 137 },
];

// The runway: a flat strip on the southern island. Landing direction is
// southbound (heading 180), threshold at the north end of the strip.
export const RUNWAY = {
  x: 0,
  z: 3450,
  heading: Math.PI, // southbound, direction of travel +z
  length: 620,
  width: 46,
  elevation: 42,
};

function ridgeNoise(x, z, seed) {
  // Layered sine ridges: cheap, deterministic, no texture needed.
  const s = seed * 0.37;
  let n = 0;
  n += Math.sin(x * 0.0041 + s) * Math.cos(z * 0.0037 - s * 1.3) * 0.55;
  n += Math.sin(x * 0.0113 - s * 2.1 + z * 0.0062) * 0.28;
  n += Math.cos(z * 0.0171 + s + x * 0.0089) * 0.17;
  n += Math.sin((x + z) * 0.031 + s * 3.7) * 0.07;
  return n; // roughly -1..1
}

export function terrainHeight(x, z) {
  let h = -34; // sea floor
  for (const isl of ISLANDS) {
    const dx = x - isl.x;
    const dz = z - isl.z;
    const d2 = dx * dx + dz * dz;
    const r = isl.r;
    if (d2 > r * r * 1.44) continue;
    const d = Math.sqrt(d2) / r;
    if (d >= 1.2) continue;
    // Smooth cone with a soft shoreline skirt.
    const cone = Math.pow(Math.max(0, Math.cos(Math.min(d, 1) * Math.PI) * 0.5 + 0.5), 1.25);
    const rugged = 1 + ridgeNoise(x, z, isl.seed) * 0.34 * Math.min(1, d * 2.2);
    const skirt = d > 1 ? Math.max(0, (1.2 - d) / 0.2) * 6 - 6 : 0;
    h = Math.max(h, -6 + isl.h * cone * rugged + skirt);
  }
  // Flatten a plateau for the runway and its apron.
  const rx = Math.abs(x - RUNWAY.x);
  const rz = Math.abs(z - RUNWAY.z);
  const px = 150;
  const pz = RUNWAY.length / 2 + 170;
  if (rx < px + 260 && rz < pz + 260) {
    const ex = Math.max(0, rx - px) / 260;
    const ez = Math.max(0, rz - pz) / 260;
    const edge = Math.min(1, Math.max(ex, ez));
    const blend = edge * edge * (3 - 2 * edge);
    h = RUNWAY.elevation * (1 - blend) + h * blend;
  }
  return h;
}

// Precomputed height grid for fast rendering and collision lookups.
export const GRID_STEP = 80;
export const GRID_N = Math.floor((WORLD_RADIUS * 2) / GRID_STEP) + 1;
export const heightGrid = new Float32Array(GRID_N * GRID_N);

export function buildHeightGrid() {
  for (let j = 0; j < GRID_N; j++) {
    const z = -WORLD_RADIUS + j * GRID_STEP;
    for (let i = 0; i < GRID_N; i++) {
      const x = -WORLD_RADIUS + i * GRID_STEP;
      heightGrid[j * GRID_N + i] = terrainHeight(x, z);
    }
  }
}

export function gridHeight(x, z) {
  const fi = (x + WORLD_RADIUS) / GRID_STEP;
  const fj = (z + WORLD_RADIUS) / GRID_STEP;
  const i = Math.max(0, Math.min(GRID_N - 2, Math.floor(fi)));
  const j = Math.max(0, Math.min(GRID_N - 2, Math.floor(fj)));
  const tx = Math.max(0, Math.min(1, fi - i));
  const tz = Math.max(0, Math.min(1, fj - j));
  const a = heightGrid[j * GRID_N + i];
  const b = heightGrid[j * GRID_N + i + 1];
  const c = heightGrid[(j + 1) * GRID_N + i];
  const d = heightGrid[(j + 1) * GRID_N + i + 1];
  return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * (1 - tx) * tz + d * tx * tz;
}

// The courier course: twelve rings threaded around the archipelago,
// finishing with a southbound approach to the runway.
const COURSE_POINTS = [
  { x: 0, y: 300, z: 1500 },
  { x: -720, y: 345, z: 720 },
  { x: -1520, y: 305, z: -80 },
  { x: -1920, y: 430, z: -1120 },
  { x: -1120, y: 525, z: -1920 },
  { x: 0, y: 465, z: -2320 },
  { x: 1120, y: 385, z: -2020 },
  { x: 1920, y: 325, z: -1220 },
  { x: 2120, y: 435, z: -180 },
  { x: 1520, y: 365, z: 720 },
  { x: 720, y: 305, z: 1320 },
  { x: 160, y: 265, z: 1980 },
];

export const START = { x: 0, y: 285, z: 2450, heading: 0 };

export function buildCourse() {
  const rings = COURSE_POINTS.map((p, i) => {
    const prev = i === 0 ? START : COURSE_POINTS[i - 1];
    const next = i === COURSE_POINTS.length - 1
      ? { x: RUNWAY.x, y: RUNWAY.elevation + 60, z: RUNWAY.z - RUNWAY.length / 2 }
      : COURSE_POINTS[i + 1];
    // Ring faces along the course direction so a clean line threads it.
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const heading = Math.atan2(dx, -dz);
    return { x: p.x, y: p.y, z: p.z, heading, radius: 34, index: i, passed: false, accuracy: 0 };
  });
  // Collectible stars strung between consecutive rings, slightly off the
  // racing line so grabbing them costs a little altitude or bank.
  const rng = makeRng(20261219);
  const stars = [];
  const anchors = [{ x: START.x, y: START.y, z: START.z }, ...COURSE_POINTS];
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    const count = 3;
    for (let k = 1; k <= count; k++) {
      const t = k / (count + 1);
      stars.push({
        x: a.x + (b.x - a.x) * t + (rng() - 0.5) * 130,
        y: a.y + (b.y - a.y) * t + (rng() - 0.5) * 70,
        z: a.z + (b.z - a.z) * t + (rng() - 0.5) * 130,
        taken: false,
        phase: rng() * Math.PI * 2,
      });
    }
  }
  return { rings, stars };
}

export const LIGHTHOUSE = { x: 680, z: 1800 };
export function lighthouseBaseY() {
  return terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z);
}

// Villages: clusters of cottages with lit windows on gentle coastal ground.
const VILLAGE_CENTRES = [
  { x: -1180, z: 260, r: 260 },
  { x: 1560, z: 620, r: 240 },
  { x: 420, z: -2280, r: 230 },
  { x: -240, z: 2920, r: 200 },
  { x: 2050, z: -420, r: 220 },
];

export function buildVillages() {
  const rng = makeRng(777);
  const houses = [];
  for (const v of VILLAGE_CENTRES) {
    let placed = 0;
    for (let tries = 0; tries < 220 && placed < 26; tries++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * v.r;
      const x = v.x + Math.cos(ang) * dist;
      const z = v.z + Math.sin(ang) * dist;
      const h = terrainHeight(x, z);
      if (h < 6 || h > 78) continue;
      const slope = Math.abs(terrainHeight(x + 24, z) - h) + Math.abs(terrainHeight(x, z + 24) - h);
      if (slope > 14) continue;
      houses.push({
        x, z, y: h,
        w: 10 + rng() * 8,
        d: 9 + rng() * 7,
        hgt: 6.5 + rng() * 5.5,
        rot: rng() * Math.PI,
        warm: 0.55 + rng() * 0.45,
        seed: rng(),
      });
      placed++;
    }
  }
  return houses;
}

export function buildTrees() {
  const rng = makeRng(4242);
  const trees = [];
  for (let tries = 0; tries < 9000 && trees.length < 1100; tries++) {
    const isl = ISLANDS[Math.floor(rng() * ISLANDS.length)];
    const ang = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * isl.r * 0.92;
    const x = isl.x + Math.cos(ang) * dist;
    const z = isl.z + Math.sin(ang) * dist;
    const h = terrainHeight(x, z);
    if (h < 12 || h > 185) continue;
    // Keep the runway plateau and its approach clear of pines.
    if (Math.abs(x - RUNWAY.x) < 190 && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + 260) continue;
    trees.push({ x, z, y: h, s: 0.75 + rng() * 0.9, tone: rng() });
  }
  return trees;
}

export function buildClouds() {
  const rng = makeRng(9911);
  const clouds = [];
  for (let i = 0; i < 110; i++) {
    const ang = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * 5200;
    const low = rng() < 0.3;
    clouds.push({
      x: Math.cos(ang) * dist,
      y: low ? 200 + rng() * 130 : 430 + rng() * 340,
      z: Math.sin(ang) * dist,
      scale: 95 + rng() * 185,
      puffs: 5 + Math.floor(rng() * 5),
      seed: rng() * 100,
      drift: 2 + rng() * 4,
      dark: 0,
    });
  }
  return clouds;
}

// Storm cells: dark towering cumulus that buffet and slowly damage the hull.
export const STORM_CELLS = [
  { x: -1620, z: -620, r: 640, yBase: 240, yTop: 720 },
  { x: 1620, z: -1620, r: 700, yBase: 260, yTop: 760 },
  { x: 420, z: 620, r: 560, yBase: 230, yTop: 680 },
];

export function buildStormClouds() {
  const rng = makeRng(31337);
  const clouds = [];
  for (const cell of STORM_CELLS) {
    for (let i = 0; i < 16; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * cell.r * 0.85;
      clouds.push({
        x: cell.x + Math.cos(ang) * dist,
        y: cell.yBase + rng() * (cell.yTop - cell.yBase),
        z: cell.z + Math.sin(ang) * dist,
        scale: 145 + rng() * 200,
        puffs: 6 + Math.floor(rng() * 5),
        seed: rng() * 100,
        drift: 1 + rng() * 2,
        dark: 0.75 + rng() * 0.25,
      });
    }
  }
  return clouds;
}

export function buildBirdFlocks() {
  const rng = makeRng(555);
  const flocks = [];
  for (let i = 0; i < 6; i++) {
    flocks.push({
      cx: (rng() - 0.5) * 4200,
      cy: 240 + rng() * 220,
      cz: (rng() - 0.5) * 4200,
      radius: 260 + rng() * 380,
      speed: 0.05 + rng() * 0.05,
      phase: rng() * Math.PI * 2,
      count: 5 + Math.floor(rng() * 5),
    });
  }
  return flocks;
}

// Rivers: pale ribbons running from high ground to the shore, drawn as
// polylines draped over the terrain.
export function buildRivers() {
  const rng = makeRng(2024);
  const rivers = [];
  const sources = [
    { x: -1500, z: -300 }, { x: 1450, z: -2150 }, { x: 2250, z: -900 },
    { x: -900, z: -2150 }, { x: 1950, z: 350 },
  ];
  for (const s of sources) {
    const points = [];
    let x = s.x + (rng() - 0.5) * 200;
    let z = s.z + (rng() - 0.5) * 200;
    let heading = rng() * Math.PI * 2;
    for (let i = 0; i < 26; i++) {
      const h = terrainHeight(x, z);
      points.push({ x, y: Math.max(h, 0.5) + 1.2, z });
      if (h < 3) break;
      // Flow downhill: probe ahead-left, ahead, ahead-right.
      let best = null;
      for (const turn of [-0.55, -0.25, 0, 0.25, 0.55]) {
        const a = heading + turn;
        const nx = x + Math.sin(a) * 85;
        const nz = z - Math.cos(a) * 85;
        const nh = terrainHeight(nx, nz);
        if (!best || nh < best.h) best = { a, nx, nz, h: nh };
      }
      heading = best.a;
      x = best.nx;
      z = best.nz;
    }
    if (points.length > 5) rivers.push(points);
  }
  return rivers;
}
