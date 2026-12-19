// Rendering for Zephyr Courier: Aurora Run.
// A small software 3D pipeline on canvas 2D: build a camera basis from
// the plane, project world points, and paint far-to-near. All artwork
// is drawn in code; there are no image assets.

import {
  GRID_STEP, GRID_N, WORLD_RADIUS, heightGrid, gridHeight,
  ISLANDS, RUNWAY, LIGHTHOUSE, lighthouseBaseY, STORM_CELLS,
  sunDirection, makeRng,
} from './world.js';

const TAU = Math.PI * 2;

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }

function mixRgb(a, b, t) {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];
}
function rgb(c, alpha) {
  return alpha === undefined
    ? `rgb(${c[0]},${c[1]},${c[2]})`
    : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

// Dusk palette.
const PAL = {
  skyTop: [16, 22, 54],
  skyMid: [58, 52, 110],
  skyLow: [196, 110, 92],
  horizon: [232, 150, 104],
  fog: [150, 118, 128],
  seaDeep: [18, 44, 78],
  seaNear: [34, 74, 110],
  sand: [196, 164, 116],
  grass: [96, 142, 76],
  forest: [46, 104, 64],
  pineDark: [32, 80, 54],
  rock: [116, 98, 94],
  rockHigh: [146, 130, 126],
  snow: [238, 240, 248],
};

const SUN = sunDirection();

// ---------------------------------------------------------------- camera

export class Camera {
  constructor() {
    this.x = 0; this.y = 0; this.z = 0;
    this.r = { x: 1, y: 0, z: 0 };
    this.u = { x: 0, y: 1, z: 0 };
    this.f = { x: 0, y: 0, z: -1 };
    this.focal = 800;
    this.W = 1280; this.H = 800;
    this.roll = 0;
    this.pitch = 0;
    this.heading = 0;
  }

  // Chase camera: behind and above the plane, rolling less than the
  // plane so the world tilts gently instead of spinning.
  follow(plane, W, H, time) {
    this.W = W; this.H = H;
    this.focal = H * 1.02;
    const heading = plane.heading;
    const pitch = plane.pitch * 0.72;
    const roll = plane.roll * 0.55;
    this.heading = heading;
    this.pitch = pitch;
    this.roll = roll;
    const cp = Math.cos(pitch);
    const f = {
      x: Math.sin(heading) * cp,
      y: Math.sin(pitch),
      z: -Math.cos(heading) * cp,
    };
    const r0 = { x: Math.cos(heading), y: 0, z: Math.sin(heading) };
    const u0 = {
      x: r0.y * f.z - r0.z * f.y,
      y: r0.z * f.x - r0.x * f.z,
      z: r0.x * f.y - r0.y * f.x,
    };
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    this.f = f;
    this.r = {
      x: r0.x * cr + u0.x * sr,
      y: r0.y * cr + u0.y * sr,
      z: r0.z * cr + u0.z * sr,
    };
    this.u = {
      x: u0.x * cr - r0.x * sr,
      y: u0.y * cr - r0.y * sr,
      z: u0.z * cr - r0.z * sr,
    };
    const dist = 40;
    const lift = 9.5 + Math.sin(time * 0.7) * 0.6;
    this.x = plane.x - f.x * dist + u0.x * lift;
    this.y = plane.y - f.y * dist + lift;
    this.z = plane.z - f.z * dist + u0.z * lift;
    // Never let the camera sink into a hillside.
    const ground = gridHeight(this.x, this.z);
    if (this.y < ground + 7) this.y = ground + 7;
    if (this.y < 9) this.y = 9;
  }

  // Project a world point. Returns null when behind the near plane.
  project(x, y, z) {
    const dx = x - this.x;
    const dy = y - this.y;
    const dz = z - this.z;
    const cz = dx * this.f.x + dy * this.f.y + dz * this.f.z;
    if (cz < 2.5) return null;
    const cx = dx * this.r.x + dy * this.r.y + dz * this.r.z;
    const cy = dx * this.u.x + dy * this.u.y + dz * this.u.z;
    return {
      x: this.W / 2 + (cx / cz) * this.focal,
      y: this.H / 2 - (cy / cz) * this.focal,
      depth: cz,
      scale: this.focal / cz,
    };
  }

  // Direction-only projection for sky objects (sun, moon).
  projectDir(dx, dy, dz) {
    const cz = dx * this.f.x + dy * this.f.y + dz * this.f.z;
    if (cz < 0.02) return null;
    const cx = dx * this.r.x + dy * this.r.y + dz * this.r.z;
    const cy = dx * this.u.x + dy * this.u.y + dz * this.u.z;
    return {
      x: this.W / 2 + (cx / cz) * this.focal,
      y: this.H / 2 - (cy / cz) * this.focal,
    };
  }
}

// ------------------------------------------------------------------- sky

const skyStars = (() => {
  const rng = makeRng(1357);
  const stars = [];
  for (let i = 0; i < 340; i++) {
    stars.push({
      az: rng() * TAU,
      el: 0.06 + Math.pow(rng(), 1.6) * 1.25,
      size: 0.6 + rng() * 1.7,
      tw: rng() * TAU,
    });
  }
  return stars;
})();

function drawSky(ctx, cam, time, stormDark) {
  const { W, H } = cam;
  const horizonY = H / 2 + Math.tan(cam.pitch) * cam.focal;
  const grad = ctx.createLinearGradient(0, 0, 0, Math.max(horizonY, H * 0.4));
  const dim = 1 - stormDark * 0.45;
  grad.addColorStop(0, rgb(mixRgb(PAL.skyTop, [8, 10, 26], stormDark)));
  grad.addColorStop(0.45, rgb(mixRgb(PAL.skyMid, [30, 32, 58], stormDark)));
  grad.addColorStop(0.78, rgb(mixRgb(PAL.skyLow, [92, 66, 76], stormDark)));
  grad.addColorStop(1, rgb(mixRgb(PAL.horizon, [120, 88, 84], stormDark)));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Stars, projected by azimuth/elevation so they swing with the turn.
  for (const s of skyStars) {
    const ce = Math.cos(s.el);
    const p = cam.projectDir(Math.sin(s.az) * ce, Math.sin(s.el), -Math.cos(s.az) * ce);
    if (!p || p.x < -4 || p.x > W + 4 || p.y < -4 || p.y > horizonY) continue;
    const fade = clamp((horizonY - p.y) / (H * 0.55), 0, 1);
    const tw = 0.65 + 0.35 * Math.sin(time * 2.2 + s.tw);
    ctx.fillStyle = `rgba(235,240,255,${(fade * tw * dim).toFixed(3)})`;
    ctx.fillRect(p.x, p.y, s.size, s.size);
  }

  drawAurora(ctx, cam, time, dim);
  drawSunAndMoon(ctx, cam, dim);
  return horizonY;
}

function drawAurora(ctx, cam, time, dim) {
  const { W, H } = cam;
  // Ribbons live in the northern sky; parallax shifts them as you turn.
  let rel = ((0 - cam.heading) % TAU + TAU) % TAU;
  if (rel > Math.PI) rel -= TAU;
  const centreX = W / 2 + Math.tan(clamp(rel, -1.2, 1.2)) * cam.focal * 0.8;
  if (centreX < -W * 0.9 || centreX > W * 1.9) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const ribbons = [
    { base: 0.10, amp: 26, thick: 120, hue: '80,255,190', phase: 0 },
    { base: 0.16, amp: 34, thick: 86, hue: '90,220,255', phase: 2.1 },
    { base: 0.07, amp: 20, thick: 64, hue: '190,130,255', phase: 4.4 },
  ];
  for (const rib of ribbons) {
    const steps = 46;
    const top = [];
    const bottom = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = centreX + (t - 0.5) * W * 1.7;
      const wave = Math.sin(t * 5.2 + time * 0.16 + rib.phase) * rib.amp
        + Math.sin(t * 11.7 - time * 0.11 + rib.phase) * rib.amp * 0.4;
      const y = H * rib.base + wave + Math.pow(Math.abs(t - 0.5) * 2, 2) * H * 0.10;
      const flicker = 0.75 + 0.25 * Math.sin(t * 22 + time * 0.9 + rib.phase);
      top.push({ x, y });
      bottom.push({ x, y: y + rib.thick * flicker });
    }
    const grad = ctx.createLinearGradient(0, H * rib.base - 10, 0, H * rib.base + rib.thick + 60);
    grad.addColorStop(0, `rgba(${rib.hue},0)`);
    grad.addColorStop(0.25, `rgba(${rib.hue},${0.34 * dim})`);
    grad.addColorStop(0.75, `rgba(${rib.hue},${0.17 * dim})`);
    grad.addColorStop(1, `rgba(${rib.hue},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(top[0].x, top[0].y);
    for (const p of top) ctx.lineTo(p.x, p.y);
    for (let i = bottom.length - 1; i >= 0; i--) ctx.lineTo(bottom[i].x, bottom[i].y);
    ctx.closePath();
    ctx.fill();
    // Vertical rays shimmering inside the curtain.
    ctx.strokeStyle = `rgba(${rib.hue},${0.10 * dim})`;
    ctx.lineWidth = 2;
    for (let i = 2; i < steps; i += 2) {
      ctx.beginPath();
      ctx.moveTo(top[i].x, top[i].y + 6);
      ctx.lineTo(bottom[i].x, bottom[i].y - 8);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSunAndMoon(ctx, cam, dim) {
  const sunP = cam.projectDir(SUN.x, SUN.y, SUN.z);
  if (sunP) {
    const glow = ctx.createRadialGradient(sunP.x, sunP.y, 4, sunP.x, sunP.y, cam.H * 0.55);
    glow.addColorStop(0, `rgba(255,196,130,${0.85 * dim})`);
    glow.addColorStop(0.12, `rgba(255,160,105,${0.42 * dim})`);
    glow.addColorStop(0.45, `rgba(230,120,95,${0.14 * dim})`);
    glow.addColorStop(1, 'rgba(230,120,95,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, cam.W, cam.H);
    ctx.fillStyle = `rgba(255,226,180,${0.95 * dim})`;
    ctx.beginPath();
    ctx.arc(sunP.x, sunP.y, cam.H * 0.026, 0, TAU);
    ctx.fill();
  }
  // A pale moon opposite the sunset.
  const moonP = cam.projectDir(0.62, 0.52, 0.58);
  if (moonP) {
    ctx.fillStyle = `rgba(232,238,250,${0.9 * dim})`;
    ctx.beginPath();
    ctx.arc(moonP.x, moonP.y, cam.H * 0.020, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(190,200,220,0.5)';
    ctx.beginPath();
    ctx.arc(moonP.x - cam.H * 0.006, moonP.y - cam.H * 0.004, cam.H * 0.004, 0, TAU);
    ctx.arc(moonP.x + cam.H * 0.007, moonP.y + cam.H * 0.006, cam.H * 0.003, 0, TAU);
    ctx.fill();
  }
}

// ------------------------------------------------------------------- sea

function drawSea(ctx, cam, horizonY, time, stormDark) {
  const { W, H } = cam;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-cam.roll);
  const top = horizonY - H / 2 - 4;
  const grad = ctx.createLinearGradient(0, top, 0, H * 0.75);
  grad.addColorStop(0, rgb(mixRgb(PAL.horizon, PAL.seaDeep, 0.52 + stormDark * 0.3)));
  grad.addColorStop(0.07, rgb(mixRgb(PAL.seaNear, [16, 34, 58], stormDark)));
  grad.addColorStop(1, rgb(mixRgb(PAL.seaDeep, [8, 20, 38], stormDark)));
  ctx.fillStyle = grad;
  ctx.fillRect(-W, top, W * 2, H * 1.6);
  ctx.restore();

  // Sun glitter: sparkle points scattered on the water around the camera,
  // brighter inside the reflection path under the sun.
  const rng = makeRng(2468);
  const cell = 130;
  const baseI = Math.floor(cam.x / cell);
  const baseJ = Math.floor(cam.z / cell);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let j = -16; j <= 16; j++) {
    for (let i = -16; i <= 16; i++) {
      const seed = (baseI + i) * 73856093 ^ (baseJ + j) * 19349663;
      const r = makeRng(seed >>> 0);
      const x = (baseI + i) * cell + r() * cell;
      const z = (baseJ + j) * cell + r() * cell;
      if (gridHeight(x, z) > -2) continue;
      const p = cam.project(x, 0, z);
      if (!p || p.x < 0 || p.x > W || p.y < horizonY - 6 || p.y > H) continue;
      const dx = x - cam.x;
      const dz = z - cam.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 120 || dist > 2600) continue;
      // Alignment with the sun azimuth makes the glitter path.
      const toSun = (dx * SUN.x + dz * SUN.z) / (dist || 1);
      const path = Math.pow(Math.max(0, toSun), 6);
      const tw = 0.5 + 0.5 * Math.sin(time * 3.1 + seed % 17);
      const alpha = (0.05 + path * 0.5) * tw * clamp(1 - dist / 2600, 0, 1);
      if (alpha < 0.02) continue;
      const w = clamp(p.scale * 7, 1.5, 26);
      ctx.fillStyle = path > 0.25
        ? `rgba(255,190,130,${alpha.toFixed(3)})`
        : `rgba(170,205,240,${(alpha * 0.8).toFixed(3)})`;
      ctx.fillRect(p.x - w / 2, p.y, w, Math.max(1, w * 0.10));
    }
  }
  ctx.restore();
  void rng;
}

// --------------------------------------------------------------- terrain

function terrainColour(h, slope, i, j) {
  let c;
  if (h < 1.5) c = mixRgb(PAL.sand, [150, 128, 96], clamp((1.5 - h) / 8, 0, 1));
  else if (h < 26) c = mixRgb(PAL.sand, PAL.grass, clamp((h - 1.5) / 20, 0, 1));
  else if (h < 95) c = mixRgb(PAL.grass, PAL.forest, clamp((h - 26) / 60, 0, 1));
  else if (h < 175) c = mixRgb(PAL.forest, PAL.pineDark, clamp((h - 95) / 70, 0, 1));
  else if (h < 255) c = mixRgb(PAL.pineDark, PAL.rock, clamp((h - 175) / 70, 0, 1));
  else c = mixRgb(PAL.rock, PAL.snow, clamp((h - 255) / 90, 0, 1));
  if (slope > 0.85 && h > 30) c = mixRgb(c, PAL.rockHigh, clamp((slope - 0.85) * 0.8, 0, 0.75));
  // Deterministic per-cell variation so slopes do not look airbrushed.
  const hash = ((i * 374761393 + j * 668265263) >>> 0) % 1000 / 1000;
  const v = 0.955 + hash * 0.09;
  return [clamp(c[0] * v, 0, 255), clamp(c[1] * v, 0, 255), clamp(c[2] * v, 0, 255)];
}

function drawTerrain(ctx, cam, stormDark) {
  const { W, H } = cam;
  const viewR = 3400;
  const ci = Math.floor((cam.x + WORLD_RADIUS) / GRID_STEP);
  const cj = Math.floor((cam.z + WORLD_RADIUS) / GRID_STEP);
  const span = Math.ceil(viewR / GRID_STEP);
  const cells = [];
  // Cache projected corners for this frame.
  const cornerCache = new Map();
  const corner = (i, j) => {
    const key = j * 4096 + i;
    let p = cornerCache.get(key);
    if (p === undefined) {
      const x = -WORLD_RADIUS + i * GRID_STEP;
      const z = -WORLD_RADIUS + j * GRID_STEP;
      const h = heightGrid[j * GRID_N + i];
      p = cam.project(x, Math.max(h, -4), z);
      cornerCache.set(key, p);
    }
    return p;
  };
  for (let j = cj - span; j < cj + span; j++) {
    if (j < 0 || j >= GRID_N - 1) continue;
    for (let i = ci - span; i < ci + span; i++) {
      if (i < 0 || i >= GRID_N - 1) continue;
      const x = -WORLD_RADIUS + (i + 0.5) * GRID_STEP;
      const z = -WORLD_RADIUS + (j + 0.5) * GRID_STEP;
      const dx = x - cam.x;
      const dz = z - cam.z;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > viewR * viewR) continue;
      const h00 = heightGrid[j * GRID_N + i];
      const h10 = heightGrid[j * GRID_N + i + 1];
      const h01 = heightGrid[(j + 1) * GRID_N + i];
      const h11 = heightGrid[(j + 1) * GRID_N + i + 1];
      const hAvg = (h00 + h10 + h01 + h11) / 4;
      if (hAvg < -6) continue; // open water already painted
      // Cheap facing test before projecting corners.
      const fwd = dx * cam.f.x + dz * cam.f.z;
      if (fwd < -GRID_STEP * 1.6) continue;
      cells.push({ i, j, dist: Math.sqrt(dist2), hAvg, h00, h10, h01, h11 });
    }
  }
  cells.sort((a, b) => b.dist - a.dist);
  const fogCol = mixRgb(PAL.fog, [70, 72, 96], stormDark);
  for (const cell of cells) {
    const p00 = corner(cell.i, cell.j);
    const p10 = corner(cell.i + 1, cell.j);
    const p11 = corner(cell.i + 1, cell.j + 1);
    const p01 = corner(cell.i, cell.j + 1);
    if (!p00 || !p10 || !p11 || !p01) continue;
    if (p00.x < -220 && p10.x < -220 && p11.x < -220 && p01.x < -220) continue;
    if (p00.x > W + 220 && p10.x > W + 220 && p11.x > W + 220 && p01.x > W + 220) continue;
    if (p00.y < -220 && p10.y < -220 && p11.y < -220 && p01.y < -220) continue;
    if (p00.y > H + 220 && p10.y > H + 220 && p11.y > H + 220 && p01.y > H + 220) continue;
    const slope = (Math.abs(cell.h10 - cell.h00) + Math.abs(cell.h01 - cell.h00)) / GRID_STEP;
    let col = terrainColour(cell.hAvg, slope, cell.i, cell.j);
    // Sun shading from the height gradient.
    const gx = (cell.h10 + cell.h11 - cell.h00 - cell.h01) / (2 * GRID_STEP);
    const gz = (cell.h01 + cell.h11 - cell.h00 - cell.h10) / (2 * GRID_STEP);
    const shade = clamp(0.78 + (-gx * SUN.x - gz * SUN.z) * 1.15, 0.52, 1.22);
    col = [col[0] * shade, col[1] * shade, col[2] * (0.92 + shade * 0.08)];
    const fogT = clamp((cell.dist - 1300) / 2400, 0, 1);
    col = mixRgb(col, fogCol, fogT * 0.70);
    if (stormDark > 0) col = mixRgb(col, [40, 44, 62], stormDark * 0.35);
    ctx.fillStyle = rgb(col);
    ctx.beginPath();
    ctx.moveTo(p00.x, p00.y);
    ctx.lineTo(p10.x, p10.y);
    ctx.lineTo(p11.x, p11.y);
    ctx.lineTo(p01.x, p01.y);
    ctx.closePath();
    ctx.fill();
    // Foam edge where land meets water.
    if (cell.hAvg > -3 && cell.hAvg < 3.5 && cell.dist < 1500) {
      ctx.strokeStyle = 'rgba(235,244,250,0.35)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- objects

function drawRivers(ctx, cam, rivers, time) {
  ctx.save();
  ctx.lineCap = 'round';
  for (const river of rivers) {
    let prev = null;
    for (const pt of river) {
      const p = cam.project(pt.x, pt.y, pt.z);
      if (p && prev) {
        const w = clamp(p.scale * 9, 1, 15);
        ctx.strokeStyle = 'rgba(150,200,235,0.55)';
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.strokeStyle = `rgba(220,240,255,${0.20 + 0.12 * Math.sin(time * 2 + pt.x * 0.01)})`;
        ctx.lineWidth = Math.max(1, w * 0.4);
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      prev = p;
    }
  }
  ctx.restore();
}

function drawRunway(ctx, cam, G, time) {
  const hw = RUNWAY.width / 2;
  const hl = RUNWAY.length / 2;
  const y = RUNWAY.elevation + 0.6;
  const corners = [
    cam.project(RUNWAY.x - hw, y, RUNWAY.z - hl),
    cam.project(RUNWAY.x + hw, y, RUNWAY.z - hl),
    cam.project(RUNWAY.x + hw, y, RUNWAY.z + hl),
    cam.project(RUNWAY.x - hw, y, RUNWAY.z + hl),
  ];
  if (corners.some((p) => !p)) return;
  // Apron of pale gravel, then the asphalt strip.
  const apron = [
    cam.project(RUNWAY.x - hw - 26, y - 0.3, RUNWAY.z - hl - 40),
    cam.project(RUNWAY.x + hw + 26, y - 0.3, RUNWAY.z - hl - 40),
    cam.project(RUNWAY.x + hw + 26, y - 0.3, RUNWAY.z + hl + 40),
    cam.project(RUNWAY.x - hw - 26, y - 0.3, RUNWAY.z + hl + 40),
  ];
  if (apron.every(Boolean)) {
    ctx.fillStyle = 'rgba(150,140,128,0.85)';
    ctx.beginPath();
    apron.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#2c2f38';
  ctx.beginPath();
  corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
  const line = (x1, z1, x2, z2, style, widthM) => {
    const a = cam.project(x1, y + 0.25, z1);
    const b = cam.project(x2, y + 0.25, z2);
    if (!a || !b) return;
    ctx.strokeStyle = style;
    ctx.lineWidth = clamp(((a.scale + b.scale) / 2) * widthM, 1, 14);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  // Edge lines and centreline dashes.
  line(RUNWAY.x - hw + 2, RUNWAY.z - hl, RUNWAY.x - hw + 2, RUNWAY.z + hl, 'rgba(240,240,235,0.8)', 0.7);
  line(RUNWAY.x + hw - 2, RUNWAY.z - hl, RUNWAY.x + hw - 2, RUNWAY.z + hl, 'rgba(240,240,235,0.8)', 0.7);
  for (let z = -hl + 30; z < hl - 20; z += 46) {
    line(RUNWAY.x, RUNWAY.z + z, RUNWAY.x, RUNWAY.z + z + 24, 'rgba(250,250,245,0.92)', 1.1);
  }
  // Threshold piano keys at the north (approach) end.
  for (let k = -3; k <= 3; k++) {
    if (k === 0) continue;
    line(RUNWAY.x + k * 5.6, RUNWAY.z - hl + 8, RUNWAY.x + k * 5.6, RUNWAY.z - hl + 44, 'rgba(250,250,245,0.95)', 2.2);
  }
  // Touchdown zone bars.
  for (const dz of [90, 150]) {
    line(RUNWAY.x - 9, RUNWAY.z - hl + dz, RUNWAY.x - 9, RUNWAY.z - hl + dz + 26, 'rgba(250,250,245,0.85)', 2.4);
    line(RUNWAY.x + 9, RUNWAY.z - hl + dz, RUNWAY.x + 9, RUNWAY.z - hl + dz + 26, 'rgba(250,250,245,0.85)', 2.4);
  }
  // Edge lights, approach light bar running north over the grass,
  // and a sequenced flasher racing toward the threshold.
  const light = (x, yy, z, colour, size) => {
    const p = cam.project(x, yy, z);
    if (!p) return;
    const r = clamp(p.scale * size, 1.2, 7);
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
    glow.addColorStop(0, colour);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 3.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fffbe8';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 0.55, 0, TAU);
    ctx.fill();
  };
  for (let z = -hl; z <= hl; z += 52) {
    light(RUNWAY.x - hw - 3, y + 1.2, RUNWAY.z + z, 'rgba(255,214,140,0.8)', 1.5);
    light(RUNWAY.x + hw + 3, y + 1.2, RUNWAY.z + z, 'rgba(255,214,140,0.8)', 1.5);
  }
  const flashStep = Math.floor(time * 2.4) % 9;
  for (let k = 1; k <= 8; k++) {
    const z = RUNWAY.z - hl - k * 58;
    const gy = Math.max(gridHeight(RUNWAY.x, z), 0) + 3.2;
    const isFlash = k === 8 - flashStep;
    light(RUNWAY.x, gy, z, isFlash ? 'rgba(255,255,255,1)' : 'rgba(255,240,200,0.75)', isFlash ? 2.6 : 1.7);
    if (k % 2 === 0) {
      light(RUNWAY.x - 14, gy, z, 'rgba(255,240,200,0.6)', 1.3);
      light(RUNWAY.x + 14, gy, z, 'rgba(255,240,200,0.6)', 1.3);
    }
  }
  // PAPI glidepath lights beside the touchdown zone: white when on or
  // above the slope, red when below. G.papi counts the white boxes.
  for (let k = 0; k < 4; k++) {
    const white = k < (G.papi ?? 2);
    light(RUNWAY.x - hw - 16, y + 2.2, RUNWAY.z - hl + 118 + k * 13,
      white ? 'rgba(255,255,255,0.95)' : 'rgba(255,70,60,0.95)', 2.0);
  }
  // Small terminal hut and windsock at the apron edge.
  const hut = cam.project(RUNWAY.x + hw + 44, y, RUNWAY.z + 60);
  if (hut) {
    const s = hut.scale;
    ctx.fillStyle = '#5a4636';
    ctx.fillRect(hut.x - 13 * s, hut.y - 9 * s, 26 * s, 9 * s);
    ctx.fillStyle = '#7a3428';
    ctx.beginPath();
    ctx.moveTo(hut.x - 15 * s, hut.y - 9 * s);
    ctx.lineTo(hut.x, hut.y - 16 * s);
    ctx.lineTo(hut.x + 15 * s, hut.y - 9 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,205,120,0.95)';
    ctx.fillRect(hut.x - 8 * s, hut.y - 6.5 * s, 4.5 * s, 4 * s);
    ctx.fillRect(hut.x + 3 * s, hut.y - 6.5 * s, 4.5 * s, 4 * s);
  }
  const sockBase = cam.project(RUNWAY.x - hw - 34, y, RUNWAY.z - 40);
  if (sockBase) {
    const s = sockBase.scale;
    ctx.strokeStyle = 'rgba(230,230,230,0.9)';
    ctx.lineWidth = Math.max(1, 0.5 * s);
    ctx.beginPath();
    ctx.moveTo(sockBase.x, sockBase.y);
    ctx.lineTo(sockBase.x, sockBase.y - 17 * s);
    ctx.stroke();
    const wa = Math.atan2(G.wind.x, -G.wind.z);
    const wob = Math.sin(time * 3.2) * 0.14;
    const dirx = Math.sin(wa + wob);
    const len = (7 + G.wind.strength * 0.55) * s;
    ctx.fillStyle = '#e86a2a';
    ctx.beginPath();
    ctx.moveTo(sockBase.x, sockBase.y - 17 * s);
    ctx.lineTo(sockBase.x + dirx * len, sockBase.y - 15.4 * s);
    ctx.lineTo(sockBase.x + dirx * len * 0.92, sockBase.y - 13.6 * s);
    ctx.lineTo(sockBase.x, sockBase.y - 14.6 * s);
    ctx.closePath();
    ctx.fill();
  }
}

function drawTree(ctx, cam, tree) {
  const p = cam.project(tree.x, tree.y, tree.z);
  if (!p) return;
  const hgt = 17 * tree.s * p.scale;
  if (hgt < 2.2) return;
  const w = hgt * 0.34;
  ctx.fillStyle = 'rgba(46,32,24,0.9)';
  ctx.fillRect(p.x - w * 0.07, p.y - hgt * 0.22, w * 0.14, hgt * 0.22);
  const tone = tree.tone;
  const layers = [
    { y0: 0.16, y1: 0.52, w: 1.0 },
    { y0: 0.42, y1: 0.76, w: 0.74 },
    { y0: 0.66, y1: 1.0, w: 0.46 },
  ];
  for (let i = 0; i < layers.length; i++) {
    const L = layers[i];
    const shade = 0.75 + i * 0.16 + tone * 0.14;
    ctx.fillStyle = rgb([34 * shade + 8, 84 * shade, 56 * shade]);
    ctx.beginPath();
    ctx.moveTo(p.x - w * L.w, p.y - hgt * L.y0);
    ctx.lineTo(p.x, p.y - hgt * L.y1);
    ctx.lineTo(p.x + w * L.w, p.y - hgt * L.y0);
    ctx.closePath();
    ctx.fill();
  }
  // Warm rim light on the sun side.
  ctx.strokeStyle = 'rgba(255,170,110,0.35)';
  ctx.lineWidth = Math.max(1, w * 0.05);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - hgt);
  ctx.lineTo(p.x - w * 0.46, p.y - hgt * 0.66);
  ctx.stroke();
}

function drawHouse(ctx, cam, house, time) {
  const p = cam.project(house.x, house.y, house.z);
  if (!p) return;
  const s = p.scale;
  const w = house.w * s;
  if (w < 3) return;
  const hgt = house.hgt * s;
  const wallShade = 0.8 + house.seed * 0.35;
  ctx.fillStyle = rgb([148 * wallShade, 118 * wallShade, 96 * wallShade]);
  ctx.fillRect(p.x - w / 2, p.y - hgt, w, hgt);
  // Gabled roof.
  ctx.fillStyle = rgb([96 * wallShade, 52 * wallShade, 44 * wallShade]);
  ctx.beginPath();
  ctx.moveTo(p.x - w * 0.62, p.y - hgt);
  ctx.lineTo(p.x, p.y - hgt - w * 0.34);
  ctx.lineTo(p.x + w * 0.62, p.y - hgt);
  ctx.closePath();
  ctx.fill();
  // Lit windows: the village glows at dusk.
  const cols = Math.max(1, Math.floor(house.w / 7));
  const rows = Math.max(1, Math.floor(house.hgt / 6));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const litSeed = (house.seed * 91 + r * 7 + c * 13) % 1;
      if (litSeed > 0.72) continue;
      const flicker = 0.85 + 0.15 * Math.sin(time * 1.7 + house.seed * 40 + c);
      ctx.fillStyle = `rgba(255,${Math.round(196 * house.warm)},110,${(0.92 * flicker).toFixed(3)})`;
      const wx = p.x - w / 2 + (c + 0.5) * (w / cols) - w * 0.07;
      const wy = p.y - hgt + (r + 0.45) * (hgt / rows) - hgt * 0.09;
      ctx.fillRect(wx, wy, Math.max(1.4, w * 0.14), Math.max(1.6, hgt * 0.18));
    }
  }
}

function drawLighthouse(ctx, cam, time) {
  const baseY = lighthouseBaseY();
  const p = cam.project(LIGHTHOUSE.x, baseY, LIGHTHOUSE.z);
  if (!p) return;
  const s = p.scale;
  const towerH = 64 * s;
  const wBase = 13 * s;
  const wTop = 8.5 * s;
  // Striped tapered tower.
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const t0 = i / bands;
    const t1 = (i + 1) / bands;
    const y0 = p.y - towerH * t0;
    const y1 = p.y - towerH * t1;
    const wa = lerp(wBase, wTop, t0) / 2;
    const wb = lerp(wBase, wTop, t1) / 2;
    ctx.fillStyle = i % 2 === 0 ? '#e8e2d6' : '#b33a30';
    ctx.beginPath();
    ctx.moveTo(p.x - wa, y0);
    ctx.lineTo(p.x - wb, y1);
    ctx.lineTo(p.x + wb, y1);
    ctx.lineTo(p.x + wa, y0);
    ctx.closePath();
    ctx.fill();
  }
  // Gallery and lamp room.
  ctx.fillStyle = '#2e3440';
  ctx.fillRect(p.x - wTop * 0.72, p.y - towerH - 3.4 * s, wTop * 1.44, 3.4 * s);
  ctx.fillRect(p.x - wTop * 0.42, p.y - towerH - 10 * s, wTop * 0.84, 7 * s);
  ctx.beginPath();
  ctx.moveTo(p.x - wTop * 0.55, p.y - towerH - 10 * s);
  ctx.lineTo(p.x, p.y - towerH - 15 * s);
  ctx.lineTo(p.x + wTop * 0.55, p.y - towerH - 10 * s);
  ctx.closePath();
  ctx.fill();
  const lampY = p.y - towerH - 6.5 * s;
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.arc(p.x, lampY, Math.max(1.6, 2.6 * s), 0, TAU);
  ctx.fill();
  // Twin rotating beams sweeping the strait.
  const ang = time * 0.55;
  for (const flip of [0, Math.PI]) {
    const a = ang + flip;
    const reach = 900;
    const ex = LIGHTHOUSE.x + Math.sin(a) * reach;
    const ez = LIGHTHOUSE.z - Math.cos(a) * reach;
    const end = cam.project(ex, baseY + 30, ez);
    if (!end) continue;
    const grad = ctx.createLinearGradient(p.x, lampY, end.x, end.y);
    grad.addColorStop(0, 'rgba(255,240,190,0.34)');
    grad.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = grad;
    const spread = Math.max(6, 42 * s);
    ctx.beginPath();
    ctx.moveTo(p.x, lampY);
    ctx.lineTo(end.x, end.y - spread);
    ctx.lineTo(end.x, end.y + spread);
    ctx.closePath();
    ctx.fill();
  }
}

function drawRing(ctx, cam, ring, state, time) {
  const right = { x: Math.cos(ring.heading), z: Math.sin(ring.heading) };
  const segs = 40;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const ca = Math.cos(a) * ring.radius;
    const sa = Math.sin(a) * ring.radius;
    const p = cam.project(ring.x + right.x * ca, ring.y + sa, ring.z + right.z * ca);
    if (!p) return;
    pts.push(p);
  }
  const centre = cam.project(ring.x, ring.y, ring.z);
  if (!centre) return;
  let glow;
  let core;
  let widthM = 2.6;
  if (state === 'next') {
    const pulse = 0.75 + 0.25 * Math.sin(time * 4.2);
    glow = `rgba(255,176,64,${0.34 * pulse})`;
    core = '#ffd27a';
    widthM = 3.4;
  } else if (state === 'passed') {
    glow = 'rgba(90,230,150,0.16)';
    core = 'rgba(120,240,170,0.75)';
  } else {
    glow = 'rgba(90,200,255,0.14)';
    core = 'rgba(140,220,255,0.8)';
  }
  const trace = () => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  };
  ctx.lineJoin = 'round';
  ctx.strokeStyle = glow;
  ctx.lineWidth = clamp(centre.scale * widthM * 3.2, 3, 46);
  trace();
  ctx.stroke();
  ctx.strokeStyle = core;
  ctx.lineWidth = clamp(centre.scale * widthM, 1.6, 15);
  trace();
  ctx.stroke();
  // Segment lights around the rim.
  for (let i = 0; i < segs; i += 4) {
    const p = pts[i];
    const r = clamp(centre.scale * 1.7, 1.2, 6);
    ctx.fillStyle = state === 'next' ? '#fff3cf' : core;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fill();
  }
  if (state === 'next') {
    // Beacon column so the target reads from kilometres away.
    const groundY = Math.max(gridHeight(ring.x, ring.z), 0);
    const top = cam.project(ring.x, ring.y + 620, ring.z);
    const bottom = cam.project(ring.x, groundY, ring.z);
    if (top && bottom) {
      const wTop = clamp(top.scale * 3.6, 1.5, 16);
      const wBot = clamp(bottom.scale * 3.6, 1.5, 22);
      const grad = ctx.createLinearGradient(0, top.y, 0, bottom.y);
      grad.addColorStop(0, 'rgba(255,190,90,0)');
      grad.addColorStop(0.45, 'rgba(255,190,90,0.11)');
      grad.addColorStop(1, 'rgba(255,170,70,0.03)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(top.x - wTop, top.y);
      ctx.lineTo(top.x + wTop, top.y);
      ctx.lineTo(bottom.x + wBot, bottom.y);
      ctx.lineTo(bottom.x - wBot, bottom.y);
      ctx.closePath();
      ctx.fill();
    }
    // Rotating chevrons inside the hoop pointing at the centre.
    ctx.fillStyle = 'rgba(255,220,150,0.9)';
    for (let k = 0; k < 4; k++) {
      const a = time * 1.4 + k * Math.PI / 2;
      const idx = Math.floor(((a % TAU) / TAU) * segs) % segs;
      const p = pts[idx];
      const dx = centre.x - p.x;
      const dy = centre.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const size = clamp(centre.scale * 6, 4, 26);
      ctx.beginPath();
      ctx.moveTo(p.x + ux * size, p.y + uy * size);
      ctx.lineTo(p.x - uy * size * 0.55 - ux * size * 0.4, p.y + ux * size * 0.55 - uy * size * 0.4);
      ctx.lineTo(p.x + uy * size * 0.55 - ux * size * 0.4, p.y - ux * size * 0.55 - uy * size * 0.4);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawStar(ctx, cam, star, time) {
  const bob = Math.sin(time * 2 + star.phase) * 3;
  const p = cam.project(star.x, star.y + bob, star.z);
  if (!p) return;
  const r = clamp(p.scale * 6.5, 3, 21);
  const spin = time * 2.4 + star.phase;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(spin);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.1);
  glow.addColorStop(0, 'rgba(255,230,150,0.55)');
  glow.addColorStop(1, 'rgba(255,230,150,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.1, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffe98a';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.46;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,170,60,0.9)';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.stroke();
  ctx.restore();
}

function drawBirds(ctx, cam, flocks, time) {
  ctx.strokeStyle = 'rgba(30,34,52,0.85)';
  ctx.lineCap = 'round';
  for (const flock of flocks) {
    for (let i = 0; i < flock.count; i++) {
      const a = flock.phase + time * flock.speed + i * 0.16;
      const rr = flock.radius * (1 - i * 0.045);
      const x = flock.cx + Math.cos(a) * rr;
      const z = flock.cz + Math.sin(a) * rr;
      const y = flock.cy + Math.sin(time * 0.9 + i) * 6 - i * 2.5;
      const p = cam.project(x, y, z);
      if (!p) continue;
      const s = clamp(p.scale * 3.4, 1.5, 15);
      const flap = Math.sin(time * 9 + i * 1.7) * 0.55;
      ctx.lineWidth = Math.max(1, s * 0.16);
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y + flap * s * 0.7);
      ctx.quadraticCurveTo(p.x - s * 0.4, p.y - s * 0.35, p.x, p.y);
      ctx.quadraticCurveTo(p.x + s * 0.4, p.y - s * 0.35, p.x + s, p.y + flap * s * 0.7);
      ctx.stroke();
    }
  }
}

function drawCloud(ctx, cam, cloud, time) {
  const driftX = ((cloud.x + time * cloud.drift + 6200) % 12400) - 6200;
  const p = cam.project(driftX, cloud.y, cloud.z);
  if (!p) return;
  const baseR = Math.min(cloud.scale * p.scale, 540);
  if (baseR < 4) return;
  const rng = makeRng(Math.floor(cloud.seed * 1000) + 17);
  const dark = cloud.dark;
  // Far clouds fade into the dusk; near ones stay solid enough to fly
  // through with a white-out feel handled by the overlay in main.
  const distFade = clamp(1.15 - p.depth / 5200, 0.25, 1) * clamp(p.depth / 190, 0, 1);
  for (let i = 0; i < cloud.puffs; i++) {
    const ox = (rng() - 0.5) * baseR * 1.7;
    const oy = (rng() - 0.5) * baseR * 0.42;
    const r = baseR * (0.34 + rng() * 0.4);
    const cx = p.x + ox;
    const cy = p.y + oy;
    const topCol = mixRgb([246, 226, 222], [52, 56, 76], dark);
    const botCol = mixRgb([150, 138, 168], [30, 32, 48], dark);
    const grad = ctx.createRadialGradient(cx, cy - r * 0.45, r * 0.1, cx, cy, r);
    grad.addColorStop(0, rgb(topCol, 0.58 * distFade));
    grad.addColorStop(0.65, rgb(mixRgb(topCol, botCol, 0.55), 0.44 * distFade));
    grad.addColorStop(1, rgb(botCol, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 1.25, r * 0.72, 0, 0, TAU);
    ctx.fill();
  }
  if (dark > 0.6) {
    // Rain shaft under the storm cell.
    const ground = cam.project(driftX, Math.max(gridHeight(driftX, cloud.z), 0), cloud.z);
    if (ground) {
      const wTop = baseR * 0.85;
      const wBot = clamp(ground.scale * cloud.scale * 0.8, 4, baseR * 1.3);
      const grad = ctx.createLinearGradient(0, p.y, 0, ground.y);
      grad.addColorStop(0, 'rgba(120,140,180,0.10)');
      grad.addColorStop(1, 'rgba(120,140,180,0.015)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p.x - wTop, p.y + baseR * 0.2);
      ctx.lineTo(p.x + wTop, p.y + baseR * 0.2);
      ctx.lineTo(ground.x + wBot, ground.y);
      ctx.lineTo(ground.x - wBot, ground.y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------------ plane

// The courier plane seen from behind and slightly above: high wing,
// cream and crimson paint, glass canopy, blurred prop, fixed gear,
// navigation lights and a blinking strobe.
export function drawPlane(ctx, sx, sy, size, plane, time) {
  const roll = plane.roll;
  const pitch = plane.pitch;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(roll * 0.88);
  ctx.scale(size, size * (1 - Math.abs(pitch) * 0.16));
  // Pitch shifts the nose up or down the screen a touch.
  ctx.translate(0, -pitch * 0.14);
  ctx.lineJoin = 'round';

  const cream = '#f3e7cf';
  const crimson = '#b3352c';
  const crimsonDark = '#8c2721';
  const ink = '#2c2f3a';

  // Soft shadow blob is skipped in the air; the ground shadow is drawn
  // separately by the scene pass.

  // Horizontal tailplane.
  ctx.fillStyle = crimson;
  ctx.beginPath();
  ctx.moveTo(-0.30, 0.40);
  ctx.quadraticCurveTo(-0.31, 0.34, -0.24, 0.33);
  ctx.lineTo(-0.05, 0.36);
  ctx.lineTo(0.05, 0.36);
  ctx.lineTo(0.24, 0.33);
  ctx.quadraticCurveTo(0.31, 0.34, 0.30, 0.40);
  ctx.quadraticCurveTo(0.28, 0.46, 0.20, 0.46);
  ctx.lineTo(-0.20, 0.46);
  ctx.quadraticCurveTo(-0.28, 0.46, -0.30, 0.40);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = cream;
  ctx.fillRect(-0.30, 0.395, 0.60, 0.022);

  // Main wing: broad, slight taper, rounded tips, cream with crimson
  // tip bands and aileron hinge lines.
  const wingY = -0.06;
  const wingShape = (inset) => {
    ctx.beginPath();
    ctx.moveTo(-0.52 + inset, wingY + 0.055);
    ctx.quadraticCurveTo(-0.545 + inset, wingY - 0.01, -0.50 + inset, wingY - 0.055);
    ctx.lineTo(-0.10, wingY - 0.085 + inset * 0.4);
    ctx.lineTo(0.10, wingY - 0.085 + inset * 0.4);
    ctx.lineTo(0.50 - inset, wingY - 0.055);
    ctx.quadraticCurveTo(0.545 - inset, wingY - 0.01, 0.52 - inset, wingY + 0.055);
    ctx.lineTo(0.10, wingY + 0.075 - inset * 0.4);
    ctx.lineTo(-0.10, wingY + 0.075 - inset * 0.4);
    ctx.closePath();
  };
  wingShape(0);
  const wingGrad = ctx.createLinearGradient(0, wingY - 0.09, 0, wingY + 0.08);
  wingGrad.addColorStop(0, '#fbf2dc');
  wingGrad.addColorStop(0.55, cream);
  wingGrad.addColorStop(1, '#d9c8a4');
  ctx.fillStyle = wingGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,70,50,0.55)';
  ctx.lineWidth = 0.006;
  ctx.stroke();
  // Crimson tip bands.
  for (const side of [-1, 1]) {
    ctx.save();
    wingShape(0);
    ctx.clip();
    ctx.fillStyle = crimson;
    ctx.fillRect(side > 0 ? 0.40 : -0.545, wingY - 0.10, 0.145, 0.20);
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(side > 0 ? 0.40 : -0.545, wingY - 0.10, 0.145, 0.045);
    ctx.restore();
  }
  // Aileron lines and flap separation.
  ctx.strokeStyle = 'rgba(100,80,55,0.6)';
  ctx.lineWidth = 0.005;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 0.20, wingY + 0.062);
    ctx.lineTo(side * 0.47, wingY + 0.038);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(side * 0.20, wingY - 0.075);
    ctx.lineTo(side * 0.20, wingY + 0.062);
    ctx.stroke();
  }
  // Roundels on the wings.
  for (const side of [-1, 1]) {
    const cx = side * 0.30;
    const cy = wingY - 0.005;
    ctx.fillStyle = crimson;
    ctx.beginPath(); ctx.ellipse(cx, cy, 0.052, 0.036, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = cream;
    ctx.beginPath(); ctx.ellipse(cx, cy, 0.037, 0.025, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#31517d';
    ctx.beginPath(); ctx.ellipse(cx, cy, 0.021, 0.015, 0, 0, TAU); ctx.fill();
  }

  // Wing struts down to the fuselage.
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.012;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 0.30, wingY + 0.05);
    ctx.lineTo(side * 0.065, 0.13);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(side * 0.17, wingY + 0.065);
    ctx.lineTo(side * 0.06, 0.14);
    ctx.stroke();
  }

  // Fuselage: teardrop from spinner to tail, crimson cheatline.
  ctx.fillStyle = cream;
  ctx.beginPath();
  ctx.moveTo(0, -0.50);
  ctx.bezierCurveTo(0.075, -0.48, 0.105, -0.36, 0.108, -0.22);
  ctx.bezierCurveTo(0.110, -0.05, 0.085, 0.16, 0.052, 0.34);
  ctx.bezierCurveTo(0.036, 0.43, 0.020, 0.50, 0, 0.53);
  ctx.bezierCurveTo(-0.020, 0.50, -0.036, 0.43, -0.052, 0.34);
  ctx.bezierCurveTo(-0.085, 0.16, -0.110, -0.05, -0.108, -0.22);
  ctx.bezierCurveTo(-0.105, -0.36, -0.075, -0.48, 0, -0.50);
  ctx.closePath();
  const bodyGrad = ctx.createLinearGradient(-0.11, 0, 0.11, 0);
  bodyGrad.addColorStop(0, '#c9b48c');
  bodyGrad.addColorStop(0.32, '#f7ecd2');
  bodyGrad.addColorStop(0.58, cream);
  bodyGrad.addColorStop(1, '#bfa87e');
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,70,50,0.5)';
  ctx.lineWidth = 0.005;
  ctx.stroke();
  // Cheatlines sweeping back from the cowl.
  for (const side of [-1, 1]) {
    ctx.fillStyle = crimson;
    ctx.beginPath();
    ctx.moveTo(side * 0.098, -0.30);
    ctx.quadraticCurveTo(side * 0.108, -0.02, side * 0.062, 0.30);
    ctx.quadraticCurveTo(side * 0.040, 0.44, side * 0.012, 0.52);
    ctx.lineTo(side * 0.004, 0.44);
    ctx.quadraticCurveTo(side * 0.038, 0.28, side * 0.082, -0.02);
    ctx.quadraticCurveTo(side * 0.088, -0.20, side * 0.080, -0.31);
    ctx.closePath();
    ctx.fill();
  }
  // Engine cowl ring.
  ctx.fillStyle = crimsonDark;
  ctx.beginPath();
  ctx.ellipse(0, -0.455, 0.082, 0.045, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = crimson;
  ctx.beginPath();
  ctx.ellipse(0, -0.468, 0.082, 0.042, 0, 0, TAU);
  ctx.fill();

  // Canopy glass with sky reflection and frame mullions.
  const canopyGrad = ctx.createLinearGradient(-0.07, -0.30, 0.07, -0.05);
  canopyGrad.addColorStop(0, '#9fd4e8');
  canopyGrad.addColorStop(0.45, '#3d6a8c');
  canopyGrad.addColorStop(1, '#22364e');
  ctx.fillStyle = canopyGrad;
  ctx.beginPath();
  ctx.moveTo(0, -0.315);
  ctx.bezierCurveTo(0.062, -0.30, 0.078, -0.20, 0.072, -0.10);
  ctx.bezierCurveTo(0.066, -0.015, 0.038, 0.035, 0, 0.045);
  ctx.bezierCurveTo(-0.038, 0.035, -0.066, -0.015, -0.072, -0.10);
  ctx.bezierCurveTo(-0.078, -0.20, -0.062, -0.30, 0, -0.315);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.008;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -0.315);
  ctx.lineTo(0, 0.045);
  ctx.moveTo(-0.074, -0.16);
  ctx.quadraticCurveTo(0, -0.125, 0.074, -0.16);
  ctx.stroke();
  // Pilot silhouette.
  ctx.fillStyle = 'rgba(24,28,40,0.85)';
  ctx.beginPath();
  ctx.ellipse(0, -0.115, 0.030, 0.040, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#8a5a34';
  ctx.beginPath();
  ctx.ellipse(0, -0.148, 0.031, 0.026, 0, Math.PI, TAU);
  ctx.fill();
  // Glass highlight streak.
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 0.010;
  ctx.beginPath();
  ctx.moveTo(-0.045, -0.27);
  ctx.quadraticCurveTo(-0.058, -0.16, -0.042, -0.05);
  ctx.stroke();

  // Vertical fin rising toward the viewer, with rudder hinge and flash.
  ctx.fillStyle = crimson;
  ctx.beginPath();
  ctx.moveTo(-0.016, 0.53);
  ctx.quadraticCurveTo(-0.020, 0.34, -0.012, 0.20);
  ctx.quadraticCurveTo(0, 0.145, 0.014, 0.20);
  ctx.quadraticCurveTo(0.022, 0.34, 0.016, 0.53);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = cream;
  ctx.beginPath();
  ctx.moveTo(-0.013, 0.30);
  ctx.quadraticCurveTo(0, 0.27, 0.015, 0.30);
  ctx.lineTo(0.017, 0.40);
  ctx.quadraticCurveTo(0, 0.375, -0.015, 0.40);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,20,16,0.7)';
  ctx.lineWidth = 0.004;
  ctx.beginPath();
  ctx.moveTo(0.004, 0.20);
  ctx.lineTo(0.008, 0.52);
  ctx.stroke();

  // Fixed landing gear: legs, spats and wheels.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.016;
    ctx.beginPath();
    ctx.moveTo(side * 0.055, 0.02);
    ctx.lineTo(side * 0.115, 0.17);
    ctx.stroke();
    ctx.fillStyle = crimson;
    ctx.beginPath();
    ctx.ellipse(side * 0.122, 0.205, 0.030, 0.062, side * 0.10, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#1d1f26';
    ctx.beginPath();
    ctx.ellipse(side * 0.122, 0.252, 0.027, 0.034, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#cfd4dc';
    ctx.beginPath();
    ctx.ellipse(side * 0.122, 0.252, 0.010, 0.013, 0, 0, TAU);
    ctx.fill();
  }
  // Tail wheel.
  ctx.fillStyle = '#1d1f26';
  ctx.beginPath();
  ctx.ellipse(0, 0.545, 0.014, 0.020, 0, 0, TAU);
  ctx.fill();

  // Propeller: blurred disc, two ghost blades, spinner cone.
  const propSpin = time * (26 + plane.throttle * 46);
  ctx.save();
  ctx.translate(0, -0.50);
  ctx.fillStyle = 'rgba(210,220,235,0.13)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.30, 0.085, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(225,235,248,0.28)';
  ctx.lineWidth = 0.008;
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.30, 0.085, 0, 0, TAU);
  ctx.stroke();
  for (const offset of [0, Math.PI]) {
    const a = propSpin + offset;
    const bx = Math.cos(a) * 0.285;
    const by = Math.sin(a) * 0.080;
    ctx.strokeStyle = 'rgba(40,36,34,0.55)';
    ctx.lineWidth = 0.026;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(243,231,207,0.8)';
    ctx.lineWidth = 0.026;
    ctx.beginPath();
    ctx.moveTo(bx * 0.82, by * 0.82);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  ctx.fillStyle = crimson;
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.034, 0.046, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(-0.010, -0.016, 0.010, 0.016, -0.4, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Navigation lights and strobe.
  const lightDot = (x, y, colour, r) => {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
    glow.addColorStop(0, colour);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.55, 0, TAU);
    ctx.fill();
  };
  lightDot(-0.535, wingY - 0.01, 'rgba(255,60,50,0.9)', 0.016);
  lightDot(0.535, wingY - 0.01, 'rgba(60,255,130,0.9)', 0.016);
  lightDot(0, 0.535, 'rgba(255,255,240,0.8)', 0.012);
  const strobe = (time % 1.15) < 0.07 || ((time + 0.16) % 1.15) < 0.07;
  if (strobe) {
    lightDot(-0.535, wingY - 0.01, 'rgba(255,255,255,1)', 0.030);
    lightDot(0.535, wingY - 0.01, 'rgba(255,255,255,1)', 0.030);
  }
  // Anti-collision beacon on the fin, pulsing red.
  const beacon = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(time * 4.4), 2);
  lightDot(0, 0.20, `rgba(255,50,40,${beacon.toFixed(3)})`, 0.014);

  ctx.restore();
}

function drawTrails(ctx, cam, trails) {
  // Wingtip vapour ribbons stored as world points by the simulation.
  for (const trail of trails) {
    if (trail.length < 2) continue;
    for (let i = 1; i < trail.length; i++) {
      const a = cam.project(trail[i - 1].x, trail[i - 1].y, trail[i - 1].z);
      const b = cam.project(trail[i].x, trail[i].y, trail[i].z);
      if (!a || !b) continue;
      const fade = i / trail.length;
      ctx.strokeStyle = `rgba(240,246,255,${(fade * 0.34).toFixed(3)})`;
      ctx.lineWidth = clamp(b.scale * (0.7 + (1 - fade) * 1.6), 1, 9);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
}

function drawPlaneShadow(ctx, cam, plane) {
  const ground = Math.max(gridHeight(plane.x, plane.z), 0);
  const agl = plane.y - ground;
  if (agl > 420) return;
  const p = cam.project(plane.x, ground + 0.8, plane.z);
  if (!p) return;
  const r = clamp(p.scale * 15, 2, 90) * (1 + agl / 500);
  ctx.fillStyle = `rgba(10,16,30,${(0.34 * clamp(1 - agl / 420, 0, 1)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, r, r * 0.30, 0, 0, TAU);
  ctx.fill();
}

function drawRain(ctx, cam, intensity, time) {
  if (intensity <= 0.02) return;
  const { W, H } = cam;
  const rng = makeRng(Math.floor(time * 24) * 7919 + 13);
  ctx.strokeStyle = `rgba(190,215,245,${(0.34 * intensity).toFixed(3)})`;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  const count = Math.floor(150 * intensity);
  for (let i = 0; i < count; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const len = 14 + rng() * 26;
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.22, y + len);
  }
  ctx.stroke();
}

// -------------------------------------------------------------------- HUD

const FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';
const MONO = '"Consolas", "SF Mono", ui-monospace, monospace';

function panel(ctx, x, y, w, h, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius || 10);
  ctx.fillStyle = 'rgba(10,16,32,0.55)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,240,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function headingDeg(heading) {
  return ((heading * 180 / Math.PI) % 360 + 360) % 360;
}

function drawCompass(ctx, cam, plane) {
  const { W } = cam;
  const w = Math.min(460, W * 0.44);
  const x = W / 2 - w / 2;
  const y = 14;
  panel(ctx, x, y, w, 40, 10);
  const deg = headingDeg(plane.heading);
  const pxPerDeg = w / 110;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, w - 6, 34, 8);
  ctx.clip();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let d = -60; d <= 60; d += 5) {
    const hd = ((Math.round(deg / 5) * 5 + d) % 360 + 360) % 360;
    const offset = ((hd - deg + 540) % 360) - 180;
    const tx = W / 2 + offset * pxPerDeg;
    if (tx < x + 6 || tx > x + w - 6) continue;
    const major = hd % 30 === 0;
    ctx.strokeStyle = major ? 'rgba(220,240,255,0.95)' : 'rgba(160,195,230,0.55)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(tx, y + 30);
    ctx.lineTo(tx, y + (major ? 20 : 25));
    ctx.stroke();
    if (major) {
      const label = hd === 0 ? 'N' : hd === 90 ? 'E' : hd === 180 ? 'S' : hd === 270 ? 'W' : String(hd / 10);
      ctx.fillStyle = hd === 0 ? '#ffd27a' : '#dceeff';
      ctx.font = `700 14px ${FONT}`;
      ctx.fillText(label, tx, y + 12);
    }
  }
  ctx.restore();
  // Centre caret and digital heading.
  ctx.fillStyle = '#ffd27a';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 7, y + 38);
  ctx.lineTo(W / 2 + 7, y + 38);
  ctx.lineTo(W / 2, y + 29);
  ctx.closePath();
  ctx.fill();
  ctx.font = `700 15px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(`${String(Math.round(deg)).padStart(3, '0')}°`, W / 2, y + 56);
}

function drawMinimap(ctx, cam, G) {
  const size = 168;
  const x = cam.W - size - 16;
  const y = 16;
  panel(ctx, x, y, size, size, 12);
  const scale = (size - 18) / 7800;
  const mx = (wx) => x + size / 2 + wx * scale;
  const mz = (wz) => y + size / 2 + wz * scale;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, size - 6, size - 6, 10);
  ctx.clip();
  ctx.fillStyle = 'rgba(22,48,84,0.85)';
  ctx.fillRect(x, y, size, size);
  for (const isl of ISLANDS) {
    ctx.fillStyle = 'rgba(74,116,80,0.95)';
    ctx.beginPath();
    ctx.ellipse(mx(isl.x), mz(isl.z), isl.r * scale, isl.r * scale, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,140,96,0.8)';
    ctx.beginPath();
    ctx.ellipse(mx(isl.x), mz(isl.z), isl.r * scale * 0.55, isl.r * scale * 0.55, 0, 0, TAU);
    ctx.fill();
  }
  // Storm cells as bruised blobs.
  for (const cell of STORM_CELLS) {
    ctx.fillStyle = 'rgba(70,60,110,0.55)';
    ctx.beginPath();
    ctx.ellipse(mx(cell.x), mz(cell.z), cell.r * scale, cell.r * scale, 0, 0, TAU);
    ctx.fill();
  }
  // Course line and rings.
  ctx.strokeStyle = 'rgba(140,220,255,0.55)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  G.rings.forEach((ring, i) => {
    if (i === 0) ctx.moveTo(mx(ring.x), mz(ring.z));
    else ctx.lineTo(mx(ring.x), mz(ring.z));
  });
  ctx.lineTo(mx(RUNWAY.x), mz(RUNWAY.z));
  ctx.stroke();
  ctx.setLineDash([]);
  G.rings.forEach((ring, i) => {
    ctx.fillStyle = ring.passed ? '#5ee39a' : i === G.nextRing ? '#ffd27a' : 'rgba(160,220,255,0.9)';
    ctx.beginPath();
    ctx.arc(mx(ring.x), mz(ring.z), i === G.nextRing ? 4.2 : 3, 0, TAU);
    ctx.fill();
  });
  // Runway strip.
  ctx.strokeStyle = '#f2f2ea';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(mx(RUNWAY.x), mz(RUNWAY.z - RUNWAY.length / 2));
  ctx.lineTo(mx(RUNWAY.x), mz(RUNWAY.z + RUNWAY.length / 2));
  ctx.stroke();
  // Lighthouse tick.
  ctx.fillStyle = '#ff8a7a';
  ctx.fillRect(mx(LIGHTHOUSE.x) - 2, mz(LIGHTHOUSE.z) - 2, 4, 4);
  // Plane arrow.
  const px = mx(G.plane.x);
  const py = mz(G.plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(G.plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(20,30,50,0.8)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = '#ffd27a';
  ctx.font = `700 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('N', x + size / 2, y + 14);
}

function drawFlightData(ctx, cam, G) {
  const plane = G.plane;
  const x = 16;
  const y = cam.H - 150;
  panel(ctx, x, y, 196, 134, 12);
  const knots = plane.speed * 1.94384;
  const feet = plane.y * 3.28084;
  const fpm = plane.vy * 196.85;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#8fd0f5';
  ctx.font = `700 11px ${FONT}`;
  ctx.fillText('AIRSPEED', x + 14, y + 24);
  ctx.fillText('ALTITUDE', x + 108, y + 24);
  ctx.fillStyle = knots < 46 ? '#ff7a6a' : '#ffffff';
  ctx.font = `800 30px ${MONO}`;
  ctx.fillText(String(Math.round(knots)), x + 12, y + 56);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(Math.round(feet)), x + 106, y + 56);
  ctx.fillStyle = '#a9c8e2';
  ctx.font = `600 11px ${FONT}`;
  ctx.fillText('knots', x + 14, y + 72);
  ctx.fillText('feet', x + 108, y + 72);
  // Vertical speed and height above ground.
  const aglFt = Math.max(0, (plane.y - Math.max(gridHeight(plane.x, plane.z), 0)) * 3.28084);
  ctx.fillStyle = '#8fd0f5';
  ctx.font = `700 11px ${FONT}`;
  ctx.fillText('VERT SPEED', x + 14, y + 96);
  ctx.fillText('ABOVE GROUND', x + 108, y + 96);
  ctx.fillStyle = fpm < -900 ? '#ffb27a' : '#e8f4ff';
  ctx.font = `700 17px ${MONO}`;
  const arrow = fpm > 60 ? '▲' : fpm < -60 ? '▼' : '■';
  ctx.fillText(`${arrow} ${Math.abs(Math.round(fpm))}`, x + 14, y + 118);
  ctx.fillStyle = aglFt < 220 ? '#ffb27a' : '#e8f4ff';
  ctx.fillText(`${Math.round(aglFt)} ft`, x + 108, y + 118);
}

function drawGauges(ctx, cam, G) {
  const plane = G.plane;
  const w = 212;
  const x = cam.W - w - 16;
  const y = cam.H - 150;
  panel(ctx, x, y, w, 134, 12);
  // Artificial horizon.
  const hx = x + 52;
  const hy = y + 58;
  const hr = 40;
  ctx.save();
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, TAU);
  ctx.clip();
  ctx.translate(hx, hy);
  ctx.rotate(-plane.roll);
  const pitchPx = plane.pitch * 46;
  ctx.fillStyle = '#3d7ab8';
  ctx.fillRect(-hr * 1.6, -hr * 1.6 + pitchPx, hr * 3.2, hr * 1.6);
  ctx.fillStyle = '#7a5a38';
  ctx.fillRect(-hr * 1.6, pitchPx, hr * 3.2, hr * 1.6);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-hr * 1.6, pitchPx);
  ctx.lineTo(hr * 1.6, pitchPx);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1.2;
  for (const d of [-20, -10, 10, 20]) {
    const yy = pitchPx - d * 0.8;
    ctx.beginPath();
    ctx.moveTo(-13, yy);
    ctx.lineTo(13, yy);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(180,220,250,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, TAU);
  ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffd27a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(hx - 24, hy);
  ctx.lineTo(hx - 8, hy);
  ctx.lineTo(hx, hy + 6);
  ctx.lineTo(hx + 8, hy);
  ctx.lineTo(hx + 24, hy);
  ctx.stroke();
  ctx.fillStyle = '#ffd27a';
  ctx.beginPath();
  ctx.arc(hx, hy, 2.6, 0, TAU);
  ctx.fill();

  // Throttle and hull bars.
  const bx = x + 108;
  const bw = w - 124;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8fd0f5';
  ctx.font = `700 11px ${FONT}`;
  ctx.fillText('THROTTLE', bx, y + 28);
  ctx.fillText('HULL', bx, y + 76);
  const bar = (yy, frac, colour) => {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.roundRect(bx, yy, bw, 13, 6);
    ctx.fill();
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(bx, yy, Math.max(4, bw * clamp(frac, 0, 1)), 13, 6);
    ctx.fill();
  };
  bar(y + 34, plane.throttle, plane.boost ? '#ffb04a' : '#57c8f5');
  const hullFrac = G.hull / 100;
  bar(y + 82, hullFrac, hullFrac > 0.55 ? '#5ee39a' : hullFrac > 0.28 ? '#ffd27a' : '#ff6a5a');
  ctx.fillStyle = '#e8f4ff';
  ctx.font = `700 12px ${MONO}`;
  ctx.fillText(`${Math.round(plane.throttle * 100)}%${plane.boost ? ' BOOST' : ''}`, bx, y + 62);
  ctx.fillText(`${Math.max(0, Math.round(G.hull))}%`, bx, y + 110);
  // Wind readout.
  ctx.fillStyle = '#a9c8e2';
  ctx.font = `600 11px ${FONT}`;
  const windKt = Math.round(G.wind.strength * 1.94);
  ctx.fillText(`Wind ${windKt} kt ${G.wind.label}`, x + 14, y + 122);
}

function drawScorePanel(ctx, cam, G) {
  const x = 16;
  const y = 16;
  panel(ctx, x, y, 218, 104, 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8fd0f5';
  ctx.font = `700 11px ${FONT}`;
  ctx.fillText(G.nextRing < G.rings.length ? 'NEXT RING' : 'FINAL APPROACH', x + 14, y + 24);
  ctx.fillText('TIME', x + 124, y + 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 27px ${MONO}`;
  const ringLabel = G.nextRing < G.rings.length ? `${G.nextRing + 1} / ${G.rings.length}` : 'LAND';
  ctx.fillText(ringLabel, x + 14, y + 54);
  const t = Math.max(0, G.timer);
  const mm = Math.floor(t / 60);
  const ss = Math.floor(t % 60);
  ctx.fillText(`${mm}:${String(ss).padStart(2, '0')}`, x + 124, y + 54);
  ctx.fillStyle = '#ffd27a';
  ctx.font = `800 19px ${MONO}`;
  ctx.fillText(`★ ${G.starsCollected}`, x + 14, y + 86);
  ctx.fillStyle = '#e8f4ff';
  ctx.fillText(`${G.score.toLocaleString('en-US')} pts`, x + 86, y + 86);
  void cam;
}

function drawTargetGuide(ctx, cam, G, time) {
  const target = G.nextRing < G.rings.length
    ? G.rings[G.nextRing]
    : { x: RUNWAY.x, y: RUNWAY.elevation + 30, z: RUNWAY.z - RUNWAY.length / 2 };
  const plane = G.plane;
  const dist = Math.hypot(target.x - plane.x, target.y - plane.y, target.z - plane.z);
  const p = cam.project(target.x, target.y, target.z);
  const { W, H } = cam;
  const onScreen = p && p.x > 70 && p.x < W - 70 && p.y > 90 && p.y < H - 90;
  ctx.textAlign = 'center';
  if (onScreen) {
    // Diamond marker + distance under the ring itself.
    const pulse = 1 + 0.12 * Math.sin(time * 4.2);
    ctx.strokeStyle = 'rgba(255,210,122,0.95)';
    ctx.lineWidth = 2.2;
    const r = 13 * pulse;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - r);
    ctx.lineTo(p.x + r, p.y);
    ctx.lineTo(p.x, p.y + r);
    ctx.lineTo(p.x - r, p.y);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = 'rgba(10,16,32,0.62)';
    const label = G.nextRing < G.rings.length
      ? `RING ${G.nextRing + 1} · ${Math.round(dist)} m`
      : `RUNWAY · ${Math.round(dist)} m`;
    ctx.font = `700 14px ${FONT}`;
    const tw = ctx.measureText(label).width + 20;
    ctx.beginPath();
    ctx.roundRect(p.x - tw / 2, p.y + r + 9, tw, 24, 8);
    ctx.fill();
    ctx.fillStyle = '#ffd27a';
    ctx.fillText(label, p.x, p.y + r + 26);
  } else {
    // Edge arrow pointing toward the target.
    const bearing = Math.atan2(target.x - plane.x, -(target.z - plane.z));
    let rel = bearing - plane.heading;
    while (rel > Math.PI) rel -= TAU;
    while (rel < -Math.PI) rel += TAU;
    const cx = W / 2;
    const cy = H / 2;
    const rx = W / 2 - 86;
    const ry = H / 2 - 96;
    const ang = rel - Math.PI / 2;
    const ex = cx + Math.cos(ang) * rx;
    const ey = cy + Math.sin(ang) * ry;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(ang + Math.PI / 2);
    ctx.fillStyle = 'rgba(255,190,90,0.95)';
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.lineTo(13, 12);
    ctx.lineTo(0, 5);
    ctx.lineTo(-13, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.font = `700 14px ${FONT}`;
    ctx.fillStyle = '#ffd27a';
    ctx.fillText(`${Math.round(dist)} m`, ex, ey + 34);
  }
}

function drawWarnings(ctx, cam, G, time) {
  const warnings = G.warnings;
  if (!warnings.length) return;
  const blink = Math.sin(time * 7) > -0.25;
  ctx.textAlign = 'center';
  warnings.forEach((w, i) => {
    const y = 108 + i * 40;
    ctx.font = `800 21px ${FONT}`;
    const tw = ctx.measureText(w).width + 36;
    ctx.fillStyle = blink ? 'rgba(120,26,20,0.78)' : 'rgba(70,18,16,0.78)';
    ctx.beginPath();
    ctx.roundRect(cam.W / 2 - tw / 2, y - 24, tw, 34, 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,150,130,0.8)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#ffe2da';
    ctx.fillText(w, cam.W / 2, y);
  });
}

function drawToast(ctx, cam, G) {
  if (!G.toast || G.time > G.toast.until) return;
  const remain = G.toast.until - G.time;
  const alpha = clamp(remain / 0.5, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.font = `800 30px ${FONT}`;
  let tw = ctx.measureText(G.toast.text).width + 48;
  if (G.toast.sub) {
    ctx.font = `600 16px ${FONT}`;
    tw = Math.max(tw, ctx.measureText(G.toast.sub).width + 48);
    ctx.font = `800 30px ${FONT}`;
  }
  ctx.fillStyle = 'rgba(10,20,38,0.66)';
  const boxH = G.toast.sub ? 78 : 58;
  ctx.beginPath();
  ctx.roundRect(cam.W / 2 - tw / 2, cam.H * 0.24 - 44, tw, boxH, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,122,0.65)';
  ctx.stroke();
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(G.toast.text, cam.W / 2, cam.H * 0.24 - (G.toast.sub ? 6 : 0));
  if (G.toast.sub) {
    ctx.font = `600 16px ${FONT}`;
    ctx.fillStyle = '#cfe8ff';
    ctx.fillText(G.toast.sub, cam.W / 2, cam.H * 0.24 + 20);
  }
  ctx.restore();
}

export function drawHud(ctx, cam, G, time) {
  drawCompass(ctx, cam, G.plane);
  drawScorePanel(ctx, cam, G);
  drawMinimap(ctx, cam, G);
  drawFlightData(ctx, cam, G);
  drawGauges(ctx, cam, G);
  drawTargetGuide(ctx, cam, G, time);
  drawWarnings(ctx, cam, G, time);
  drawToast(ctx, cam, G);
  if (G.showHint) {
    ctx.textAlign = 'center';
    ctx.font = `600 14px ${FONT}`;
    const label = 'Arrows / A D steer · W S throttle · Space boost · Esc pause · M mute';
    const tw = ctx.measureText(label).width + 32;
    ctx.fillStyle = 'rgba(10,16,32,0.55)';
    ctx.beginPath();
    ctx.roundRect(cam.W / 2 - tw / 2, cam.H - 44, tw, 30, 9);
    ctx.fill();
    ctx.fillStyle = '#cfe8ff';
    ctx.fillText(label, cam.W / 2, cam.H - 24);
  }
  // Ring-pass flash ring expanding from screen centre.
  if (G.ringFlash > 0) {
    const t = 1 - G.ringFlash;
    ctx.strokeStyle = `rgba(255,220,150,${(G.ringFlash * 0.7).toFixed(3)})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cam.W / 2, cam.H / 2, 60 + t * 340, 0, TAU);
    ctx.stroke();
  }
  // Damage vignette.
  if (G.damageFlash > 0) {
    const grad = ctx.createRadialGradient(
      cam.W / 2, cam.H / 2, cam.H * 0.32, cam.W / 2, cam.H / 2, cam.H * 0.78);
    grad.addColorStop(0, 'rgba(200,40,30,0)');
    grad.addColorStop(1, `rgba(200,40,30,${(G.damageFlash * 0.42).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cam.W, cam.H);
  }
}

// ------------------------------------------------------------------ scene

export function drawScene(ctx, cam, G, world, time) {
  const stormDark = G.stormDark;
  const horizonY = drawSky(ctx, cam, time, stormDark);
  drawSea(ctx, cam, horizonY, time, stormDark);
  drawTerrain(ctx, cam, stormDark);
  drawRivers(ctx, cam, world.rivers, time);
  drawRunway(ctx, cam, G, time);

  // Sorted world objects.
  const drawables = [];
  const camX = cam.x;
  const camZ = cam.z;
  for (const tree of world.trees) {
    const dx = tree.x - camX;
    const dz = tree.z - camZ;
    const d2 = dx * dx + dz * dz;
    if (d2 > 2400 * 2400) continue;
    drawables.push({ d: d2, fn: () => drawTree(ctx, cam, tree) });
  }
  for (const house of world.houses) {
    const dx = house.x - camX;
    const dz = house.z - camZ;
    const d2 = dx * dx + dz * dz;
    if (d2 > 3200 * 3200) continue;
    drawables.push({ d: d2, fn: () => drawHouse(ctx, cam, house, time) });
  }
  {
    const dx = LIGHTHOUSE.x - camX;
    const dz = LIGHTHOUSE.z - camZ;
    drawables.push({ d: dx * dx + dz * dz, fn: () => drawLighthouse(ctx, cam, time) });
  }
  G.rings.forEach((ring, i) => {
    if (i === G.nextRing) return; // drawn after clouds, below
    const dx = ring.x - camX;
    const dz = ring.z - camZ;
    const state = ring.passed ? 'passed' : 'todo';
    drawables.push({ d: dx * dx + dz * dz, fn: () => drawRing(ctx, cam, ring, state, time) });
  });
  drawables.sort((a, b) => b.d - a.d);
  for (const item of drawables) item.fn();

  drawBirds(ctx, cam, world.flocks, time);

  // Clouds far-to-near, storm cells included.
  const clouds = world.clouds
    .map((cloud) => {
      const dx = cloud.x - camX;
      const dz = cloud.z - camZ;
      return { cloud, d: dx * dx + dz * dz };
    })
    .filter((entry) => entry.d < 5600 * 5600)
    .sort((a, b) => b.d - a.d);
  for (const entry of clouds) drawCloud(ctx, cam, entry.cloud, time);

  // The target ring and collectible stars render over the cloud layer:
  // the beacon is meant to be findable even inside murk.
  for (const star of G.stars) {
    if (star.taken) continue;
    const dx = star.x - camX;
    const dz = star.z - camZ;
    if (dx * dx + dz * dz > 2600 * 2600) continue;
    drawStar(ctx, cam, star, time);
  }
  if (G.nextRing < G.rings.length) {
    drawRing(ctx, cam, G.rings[G.nextRing], 'next', time);
  }

  drawPlaneShadow(ctx, cam, G.plane);
  drawTrails(ctx, cam, G.trails);

  // The plane itself, projected so it sits naturally in the chase view.
  const pp = cam.project(G.plane.x, G.plane.y, G.plane.z);
  if (pp && G.mode !== 'crashed') {
    const size = clamp(pp.scale * 15, 130, 460);
    // Exhaust shimmer puffs behind the cowl.
    if (G.plane.throttle > 0.25) {
      for (let i = 0; i < 3; i++) {
        const t = (time * 2.6 + i / 3) % 1;
        ctx.fillStyle = `rgba(230,235,245,${(0.16 * (1 - t)).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(
          pp.x + Math.sin(time * 7 + i * 2.4) * size * 0.02,
          pp.y + size * (0.10 + t * 0.30),
          size * (0.035 + t * 0.075),
          size * (0.025 + t * 0.05),
          0, 0, TAU);
        ctx.fill();
      }
    }
    drawPlane(ctx, pp.x, pp.y, size, G.plane, time);
  }

  drawRain(ctx, cam, G.rain, time);

  // Lightning flash overlay.
  if (G.lightning > 0) {
    ctx.fillStyle = `rgba(225,235,255,${(G.lightning * 0.5).toFixed(3)})`;
    ctx.fillRect(0, 0, cam.W, cam.H);
  }
  // Cloud white-out when threading a puff.
  if (G.cloudWhite > 0) {
    ctx.fillStyle = `rgba(238,242,250,${(G.cloudWhite * 0.72).toFixed(3)})`;
    ctx.fillRect(0, 0, cam.W, cam.H);
  }
}
