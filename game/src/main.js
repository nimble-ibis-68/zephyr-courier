// Zephyr Courier: Aurora Run — game logic, input, physics and screens.
// Fly the mail through twelve glowing rings around a dusk archipelago,
// then grease the landing on the island strip before the aurora fades.

import {
  buildHeightGrid, gridHeight, buildCourse, buildVillages, buildTrees,
  buildClouds, buildStormClouds, buildBirdFlocks, buildRivers,
  START, RUNWAY, STORM_CELLS, LIGHTHOUSE,
} from './world.js';
import { Camera, drawScene, drawHud, clamp, lerp } from './render.js';
import { FlightAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const audio = new FlightAudio();
const cam = new Camera();

buildHeightGrid();
const world = {
  houses: buildVillages(),
  trees: buildTrees(),
  clouds: [...buildClouds(), ...buildStormClouds()],
  flocks: buildBirdFlocks(),
  rivers: buildRivers(),
};

const DIFFICULTIES = [
  { name: 'Calm', wind: 2.2, gust: 1.0, stormDamage: 1.1, hull: 120, blurb: 'Gentle airs, sturdy hull' },
  { name: 'Breezy', wind: 5.0, gust: 3.0, stormDamage: 2.2, hull: 100, blurb: 'A working crosswind' },
  { name: 'Tempest', wind: 9.0, gust: 6.5, stormDamage: 3.8, hull: 85, blurb: 'Storms bite hard' },
];

const params = new URLSearchParams(window.location.search);
const shotMode = params.get('shot');

const G = {
  mode: 'title', // title | flying | paused | crashed | landed
  time: 0,
  difficulty: 1,
  plane: freshPlane(),
  rings: [],
  stars: [],
  nextRing: 0,
  score: 0,
  hull: 100,
  timer: 0,
  starsCollected: 0,
  ringsHit: 0,
  accuracySum: 0,
  wind: { x: 0, z: 0, strength: 0, label: '' },
  warnings: [],
  toast: null,
  stormDark: 0,
  rain: 0,
  lightning: 0,
  cloudWhite: 0,
  ringFlash: 0,
  damageFlash: 0,
  trails: [[], []],
  papi: 2,
  showHint: false,
  showHelp: false,
  endReason: '',
  grade: '',
  landingNote: '',
  muted: false,
  mouseSteer: false,
  touchMode: false,
  frozen: false,
};

function freshPlane() {
  return {
    x: START.x, y: START.y, z: START.z,
    heading: START.heading, pitch: 0, roll: 0,
    speed: 52, throttle: 0.72, boost: false, vy: 0,
  };
}

function resetCourse() {
  const course = buildCourse();
  G.rings = course.rings;
  G.stars = course.stars;
  G.nextRing = 0;
  G.score = 0;
  G.timer = 0;
  G.starsCollected = 0;
  G.ringsHit = 0;
  G.accuracySum = 0;
  G.hull = DIFFICULTIES[G.difficulty].hull;
  G.plane = freshPlane();
  G.trails = [[], []];
  G.toast = null;
  G.warnings = [];
  G.ringFlash = 0;
  G.damageFlash = 0;
  G.endReason = '';
  G.grade = '';
}

resetCourse();

// ------------------------------------------------------------------ input

const keys = new Set();
let mouseDown = false;
let mouseX = 0;
let mouseY = 0;
const touchSteer = { active: false, dx: 0, dy: 0, startX: 0, startY: 0 };

window.addEventListener('keydown', (event) => {
  const code = event.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    event.preventDefault();
  }
  if (event.repeat) return;
  keys.add(code);
  audio.ensureStarted();
  handleKeyPress(code);
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

function handleKeyPress(code) {
  if (code === 'KeyM') {
    G.muted = !G.muted;
    audio.setMuted(G.muted);
    showToast(G.muted ? 'Sound off' : 'Sound on', '', 1.2);
    return;
  }
  if (G.mode === 'title') {
    if (code === 'Digit1') G.difficulty = 0;
    if (code === 'Digit2') G.difficulty = 1;
    if (code === 'Digit3') G.difficulty = 2;
    if (code === 'ArrowLeft' || code === 'KeyA') G.difficulty = (G.difficulty + 2) % 3;
    if (code === 'ArrowRight' || code === 'KeyD') G.difficulty = (G.difficulty + 1) % 3;
    if (code === 'KeyH') G.showHelp = !G.showHelp;
    if (code === 'Enter' || code === 'Space') startFlight();
    audio.uiClick();
    return;
  }
  if (G.mode === 'flying') {
    if (code === 'Escape' || code === 'KeyP') {
      G.mode = 'paused';
      audio.idleEngine();
    }
    if (code === 'KeyC') {
      G.mouseSteer = !G.mouseSteer;
      showToast(G.mouseSteer ? 'Mouse steering on' : 'Mouse steering off',
        G.mouseSteer ? 'Move the mouse to bank and climb' : '', 1.6);
    }
    if (code === 'KeyR') startFlight();
    return;
  }
  if (G.mode === 'paused') {
    if (code === 'Escape' || code === 'KeyP' || code === 'Enter') G.mode = 'flying';
    if (code === 'KeyR') startFlight();
    if (code === 'KeyQ') toTitle();
    return;
  }
  if (G.mode === 'crashed' || G.mode === 'landed') {
    if (code === 'Enter' || code === 'Space' || code === 'KeyR') startFlight();
    if (code === 'Escape' || code === 'KeyQ') toTitle();
  }
}

canvas.addEventListener('mousedown', (event) => {
  audio.ensureStarted();
  mouseDown = true;
  mouseX = event.clientX;
  mouseY = event.clientY;
  handleClick(event.clientX, event.clientY);
});
window.addEventListener('mouseup', () => { mouseDown = false; });
window.addEventListener('mousemove', (event) => {
  mouseX = event.clientX;
  mouseY = event.clientY;
});

canvas.addEventListener('touchstart', (event) => {
  audio.ensureStarted();
  G.touchMode = true;
  const t = event.changedTouches[0];
  handleClick(t.clientX, t.clientY);
  touchSteer.active = true;
  touchSteer.startX = t.clientX;
  touchSteer.startY = t.clientY;
  touchSteer.dx = 0;
  touchSteer.dy = 0;
  event.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (event) => {
  const t = event.changedTouches[0];
  touchSteer.dx = clamp((t.clientX - touchSteer.startX) / 90, -1, 1);
  touchSteer.dy = clamp((t.clientY - touchSteer.startY) / 90, -1, 1);
  event.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', () => {
  touchSteer.active = false;
  touchSteer.dx = 0;
  touchSteer.dy = 0;
});

// Clickable regions are rebuilt each frame by the overlay painters.
let clickZones = [];
function handleClick(x, y) {
  for (const zone of clickZones) {
    if (x >= zone.x && x <= zone.x + zone.w && y >= zone.y && y <= zone.y + zone.h) {
      zone.action();
      audio.uiClick();
      return;
    }
  }
}

function startFlight() {
  resetCourse();
  G.mode = 'flying';
  G.showHint = true;
  G.frozen = false;
  showToast('Deliver the mail!', 'Thread all 12 rings, then land southbound', 3.2);
  audio.ensureStarted();
}

function toTitle() {
  resetCourse();
  G.mode = 'title';
  G.showHelp = false;
  audio.idleEngine();
}

function showToast(text, sub, seconds) {
  G.toast = { text, sub: sub || '', until: G.time + (seconds || 2.4) };
}

// ---------------------------------------------------------------- physics

let prevPos = { x: G.plane.x, y: G.plane.y, z: G.plane.z };
let trailTimer = 0;
let beepTimer = 0;
let thunderTimer = 0;

function readControls(dt) {
  const plane = G.plane;
  let pitchIn = 0;
  let rollIn = 0;
  if (keys.has('ArrowUp')) pitchIn += 1;
  if (keys.has('ArrowDown')) pitchIn -= 1;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) rollIn -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) rollIn += 1;
  if ((G.mouseSteer || mouseDown) && G.mode === 'flying') {
    const nx = (mouseX / window.innerWidth - 0.5) * 2;
    const ny = (mouseY / window.innerHeight - 0.5) * 2;
    if (Math.abs(nx) > 0.08) rollIn += clamp(nx * 1.6, -1, 1);
    if (Math.abs(ny) > 0.08) pitchIn += clamp(-ny * 1.4, -1, 1);
  }
  if (touchSteer.active) {
    rollIn += touchSteer.dx;
    pitchIn += -touchSteer.dy;
  }
  pitchIn = clamp(pitchIn, -1, 1);
  rollIn = clamp(rollIn, -1, 1);

  if (keys.has('KeyW') || keys.has('ShiftLeft') || keys.has('ShiftRight')) {
    plane.throttle = clamp(plane.throttle + dt * 0.55, 0, 1);
  }
  if (keys.has('KeyS') || keys.has('ControlLeft') || keys.has('ControlRight')) {
    plane.throttle = clamp(plane.throttle - dt * 0.55, 0, 1);
  }
  plane.boost = keys.has('Space');

  // Pitch: direct but weighty, with a gentle trim back toward level.
  const pitchRate = 0.85;
  plane.pitch += pitchIn * pitchRate * dt;
  if (pitchIn === 0) plane.pitch -= plane.pitch * Math.min(1, dt * 0.55);
  plane.pitch = clamp(plane.pitch, -0.92, 0.82);

  // Roll: bank toward the input, auto-level when released.
  if (rollIn !== 0) {
    plane.roll += rollIn * 2.3 * dt;
  } else {
    plane.roll -= plane.roll * Math.min(1, dt * 2.1);
  }
  plane.roll = clamp(plane.roll, -1.18, 1.18);
  return { pitchIn, rollIn };
}

function updateWind(dt) {
  const diff = DIFFICULTIES[G.difficulty];
  const t = G.time;
  // Prevailing westerly with slow veer plus layered gusts.
  const baseAng = -Math.PI / 2 + Math.sin(t * 0.021) * 0.5;
  const gust = Math.sin(t * 0.7) * 0.5 + Math.sin(t * 1.73 + 1.3) * 0.32 + Math.sin(t * 3.9) * 0.18;
  const strength = Math.max(0, diff.wind + gust * diff.gust);
  G.wind.x = Math.sin(baseAng) * strength;
  G.wind.z = -Math.cos(baseAng) * strength;
  G.wind.strength = strength;
  const deg = ((Math.atan2(G.wind.x, -G.wind.z) * 180 / Math.PI) + 360) % 360;
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  G.wind.label = `from ${points[Math.round(((deg + 180) % 360) / 45) % 8]}`;
  void dt;
}

function stormFactorAt(x, y, z) {
  let factor = 0;
  for (const cell of STORM_CELLS) {
    const dx = x - cell.x;
    const dz = z - cell.z;
    const dist = Math.hypot(dx, dz);
    if (dist > cell.r * 1.35) continue;
    const horiz = clamp(1 - dist / (cell.r * 1.35), 0, 1);
    const vert = y > cell.yBase - 90 && y < cell.yTop + 60
      ? clamp(1 - Math.abs(y - (cell.yBase + cell.yTop) / 2) / ((cell.yTop - cell.yBase) / 2 + 130), 0, 1)
      : 0;
    factor = Math.max(factor, horiz * (0.35 + vert * 0.85));
  }
  return clamp(factor, 0, 1);
}

function updateFlight(dt) {
  const plane = G.plane;
  const diff = DIFFICULTIES[G.difficulty];
  prevPos = { x: plane.x, y: plane.y, z: plane.z };
  readControls(dt);
  updateWind(dt);

  const storm = stormFactorAt(plane.x, plane.y, plane.z);
  G.stormDark = lerp(G.stormDark, storm * 0.85, Math.min(1, dt * 1.6));
  G.rain = lerp(G.rain, storm > 0.32 ? clamp((storm - 0.32) * 1.8, 0, 1) : 0, Math.min(1, dt * 2));

  // Turbulence: sharp little kicks to pitch and roll inside storm cells.
  if (storm > 0.05) {
    const kick = storm * dt;
    plane.pitch += (Math.random() - 0.5) * 0.85 * kick;
    plane.roll += (Math.random() - 0.5) * 1.5 * kick;
    plane.y += (Math.random() - 0.5) * 13 * kick;
    G.hull -= diff.stormDamage * storm * dt;
    if (Math.random() < dt * 0.5) G.damageFlash = Math.max(G.damageFlash, 0.35);
  }

  // Airspeed: thrust against quadratic drag, gravity along the flight path.
  const thrust = plane.throttle * 14.5 + (plane.boost ? 9.5 : 0);
  const drag = 0.0038 * plane.speed * plane.speed + Math.abs(plane.roll) * 1.1;
  const gravity = -9.8 * Math.sin(plane.pitch) * 0.92;
  plane.speed += (thrust - drag + gravity) * dt;
  plane.speed = clamp(plane.speed, 9, 96);

  const stalled = plane.speed < 23;
  if (stalled) {
    // Nose drops and the wing mushes: classic stall behaviour.
    plane.pitch -= dt * 0.55;
    plane.roll += Math.sin(G.time * 6.3) * dt * 0.5;
  }

  // Coordinated turn from bank angle.
  plane.heading += Math.tan(clamp(plane.roll, -1.05, 1.05)) * 15.5 / Math.max(plane.speed, 24) * dt;

  const cp = Math.cos(plane.pitch);
  const vx = Math.sin(plane.heading) * cp * plane.speed;
  const vz = -Math.cos(plane.heading) * cp * plane.speed;
  plane.vy = Math.sin(plane.pitch) * plane.speed - (stalled ? 6.5 : 0);
  plane.x += (vx + G.wind.x * 0.55) * dt;
  plane.z += (vz + G.wind.z * 0.55) * dt;
  plane.y += plane.vy * dt;
  plane.y = Math.min(plane.y, 1250);

  // Soft world edge: a friendly nudge back toward the archipelago.
  const distCentre = Math.hypot(plane.x, plane.z);
  if (distCentre > 5600) {
    const home = Math.atan2(-plane.x, plane.z);
    let rel = home - plane.heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    plane.heading += clamp(rel, -1, 1) * dt * 0.35;
    if (!G.toast || G.time > G.toast.until) {
      showToast('Open ocean ahead', 'Turning back toward the islands', 2.2);
    }
  }

  G.timer += dt;
  if (G.timer > 14) G.showHint = false;

  updateTrails(dt);
  checkRings();
  checkStars();
  updatePapi();
  updateWarnings(storm, stalled);
  checkGroundContact();
  updateCloudWhite(dt);
  updateLightning(dt, storm);

  if (G.hull <= 0 && G.mode === 'flying') {
    crash('The hull gave out under the strain.');
  }

  audio.updateFlight(plane.throttle, plane.speed, plane.boost, storm);
}

function updateTrails(dt) {
  const plane = G.plane;
  trailTimer -= dt;
  const right = { x: Math.cos(plane.heading), z: Math.sin(plane.heading) };
  const emitting = Math.abs(plane.roll) > 0.30 || plane.speed > 64 || plane.boost;
  if (trailTimer <= 0) {
    trailTimer = 0.035;
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      const trail = G.trails[side];
      if (emitting) {
        trail.push({
          x: plane.x + right.x * sign * 13,
          y: plane.y + 1.2,
          z: plane.z + right.z * sign * 13,
        });
      }
      while (trail.length > 26) trail.shift();
      if (!emitting && trail.length) trail.shift();
    }
  }
}

function checkRings() {
  if (G.nextRing >= G.rings.length) return;
  const ring = G.rings[G.nextRing];
  const plane = G.plane;
  // Ring plane normal points along the course direction.
  const nx = Math.sin(ring.heading);
  const nz = -Math.cos(ring.heading);
  const dPrev = (prevPos.x - ring.x) * nx + (prevPos.z - ring.z) * nz;
  const dNow = (plane.x - ring.x) * nx + (plane.z - ring.z) * nz;
  const crossed = (dPrev < 0 && dNow >= 0) || (dPrev > 0 && dNow <= 0);
  if (!crossed) return;
  const t = Math.abs(dPrev) / (Math.abs(dPrev) + Math.abs(dNow) || 1);
  const cx = lerp(prevPos.x, plane.x, t);
  const cy = lerp(prevPos.y, plane.y, t);
  const cz = lerp(prevPos.z, plane.z, t);
  const rightX = Math.cos(ring.heading);
  const rightZ = Math.sin(ring.heading);
  const lateral = (cx - ring.x) * rightX + (cz - ring.z) * rightZ;
  const vertical = cy - ring.y;
  const radial = Math.hypot(lateral, vertical);
  if (radial <= ring.radius) {
    const accuracy = 1 - radial / ring.radius;
    ring.passed = true;
    ring.accuracy = accuracy;
    G.ringsHit++;
    G.accuracySum += accuracy;
    const points = 500 + Math.round(accuracy * 500);
    G.score += points;
    G.nextRing++;
    G.ringFlash = 1;
    audio.ringChime(accuracy);
    const praise = accuracy > 0.85 ? 'Dead centre!' : accuracy > 0.6 ? 'Clean through!' : 'Through!';
    if (G.nextRing >= G.rings.length) {
      showToast('All rings clear!', 'Line up on the runway — land southbound', 3.6);
    } else {
      showToast(`${praise} +${points}`, `Ring ${G.nextRing + 1} of ${G.rings.length} is lit`, 2.2);
    }
  } else if (radial < ring.radius * 2.6) {
    showToast('Missed the hoop', 'Loop back and thread it cleanly', 2.0);
    audio.warningBeep();
  }
}

function checkStars() {
  const plane = G.plane;
  for (const star of G.stars) {
    if (star.taken) continue;
    const dx = star.x - plane.x;
    const dy = star.y - plane.y;
    const dz = star.z - plane.z;
    if (dx * dx + dy * dy + dz * dz < 30 * 30) {
      star.taken = true;
      G.starsCollected++;
      G.score += 150;
      audio.starSparkle();
      showToast('★ +150', `${G.starsCollected} stars gathered`, 1.4);
    }
  }
}

function updatePapi() {
  const plane = G.plane;
  const thresholdZ = RUNWAY.z - RUNWAY.length / 2;
  const dist = thresholdZ - plane.z;
  if (dist < 30 || dist > 2400 || Math.abs(plane.x - RUNWAY.x) > 500) {
    G.papi = 2;
    return;
  }
  const slope = (plane.y - RUNWAY.elevation) / dist;
  G.papi = slope > 0.078 ? 4 : slope > 0.062 ? 3 : slope > 0.044 ? 2 : slope > 0.030 ? 1 : 0;
}

function updateWarnings(storm, stalled) {
  const plane = G.plane;
  const warnings = [];
  const ground = Math.max(gridHeight(plane.x, plane.z), 0);
  const agl = plane.y - ground;
  if (stalled) warnings.push('STALL — NOSE DOWN, POWER UP');
  if (agl < 85 && plane.vy < -3.5 && G.mode === 'flying') warnings.push('TERRAIN — PULL UP');
  if (storm > 0.45) warnings.push('STORM CELL — HULL TAKING DAMAGE');
  if (G.hull < 30 && G.hull > 0) warnings.push('HULL CRITICAL');
  if (plane.speed > 86) warnings.push('OVERSPEED — EASE THE DIVE');
  G.warnings = warnings;
  beepTimer -= 1 / 60;
  if (warnings.length && beepTimer <= 0) {
    beepTimer = 1.15;
    audio.warningBeep();
  }
}

function checkGroundContact() {
  const plane = G.plane;
  const ground = Math.max(gridHeight(plane.x, plane.z), 0);
  if (plane.y > ground + 2.4) return;
  const onRunway = Math.abs(plane.x - RUNWAY.x) < RUNWAY.width / 2 + 7
    && Math.abs(plane.z - RUNWAY.z) < RUNWAY.length / 2 + 12
    && ground > RUNWAY.elevation - 6;
  let headingDiff = Math.abs(((plane.heading - RUNWAY.heading) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
  if (onRunway && G.nextRing >= G.rings.length) {
    if (headingDiff < 0.5 && plane.speed < 42 && plane.vy > -6.0 && Math.abs(plane.roll) < 0.4) {
      landSuccessfully(headingDiff);
      return;
    }
    if (plane.vy <= -6.0 || plane.speed >= 52) {
      crash(plane.speed >= 52
        ? 'Too fast at touchdown — the strip ran out.'
        : 'Slammed into the runway. Flare earlier next time.');
      return;
    }
    // Firm arrival: bounce, damage, and a chance to go around.
    bounce(16, 'Firm arrival! Power up and go around, or settle gently.');
    return;
  }
  if (onRunway && G.nextRing < G.rings.length) {
    bounce(10, 'Rings first, courier — the mail is still aboard!');
    return;
  }
  const overWater = gridHeight(plane.x, plane.z) < 0.5;
  if (plane.vy > -2.6 && plane.speed < 33 && Math.abs(plane.roll) < 0.3 && !overWater) {
    bounce(20, 'Rough field landing — that bent something.');
    return;
  }
  crash(overWater
    ? 'Ditched in the strait. The mail is soggy, the pilot is fine.'
    : 'Flew into the hillside. Watch the terrain warning.');
  void headingDiff;
}

function bounce(damage, message) {
  const plane = G.plane;
  plane.y = Math.max(gridHeight(plane.x, plane.z), 0) + 6;
  plane.pitch = Math.max(plane.pitch, 0.10);
  plane.vy = 4;
  plane.speed = Math.max(plane.speed, 34);
  G.hull -= damage;
  G.damageFlash = 0.8;
  audio.thud(true);
  audio.scrape();
  showToast('Hard contact!', message, 2.8);
}

function landSuccessfully(headingDiff) {
  const plane = G.plane;
  G.mode = 'landed';
  plane.y = RUNWAY.elevation + 2.4;
  plane.pitch = 0;
  plane.roll = 0;
  const centreOffset = Math.abs(plane.x - RUNWAY.x);
  const gentleness = clamp(1 - Math.abs(plane.vy) / 6, 0, 1);
  const alignment = clamp(1 - headingDiff / 0.5, 0, 1);
  const centring = clamp(1 - centreOffset / (RUNWAY.width / 2), 0, 1);
  const landingScore = Math.round(600 + gentleness * 700 + alignment * 400 + centring * 300);
  const timeBonus = Math.max(0, Math.round(3200 - G.timer * 7));
  const hullBonus = Math.round(Math.max(0, G.hull) * 6);
  G.score += landingScore + timeBonus + hullBonus;
  G.landingNote = gentleness > 0.8
    ? 'A greaser — the passengers would applaud.'
    : gentleness > 0.5
      ? 'A tidy arrival on the island strip.'
      : 'Down safely, if not exactly softly.';
  const avgAccuracy = G.ringsHit ? G.accuracySum / G.ringsHit : 0;
  const merit = avgAccuracy * 0.45 + gentleness * 0.3 + clamp(G.hull / 110, 0, 1) * 0.25;
  G.grade = merit > 0.82 ? 'S' : merit > 0.68 ? 'A' : merit > 0.52 ? 'B' : merit > 0.38 ? 'C' : 'D';
  G.endReason = `Landing +${landingScore} · Time bonus +${timeBonus} · Hull bonus +${hullBonus}`;
  audio.thud(false);
  audio.victoryJingle();
  audio.idleEngine();
}

function crash(reason) {
  if (G.mode !== 'flying') return;
  G.mode = 'crashed';
  G.endReason = reason;
  G.damageFlash = 1;
  audio.crashSting();
  audio.silence();
}

function updateCloudWhite(dt) {
  const plane = G.plane;
  let inside = 0;
  for (const cloud of world.clouds) {
    const dx = cloud.x - plane.x;
    const dz = cloud.z - plane.z;
    const dy = cloud.y - plane.y;
    const r = cloud.scale * 0.62;
    if (dx * dx + dz * dz < r * r && Math.abs(dy) < 64) {
      inside = Math.max(inside, clamp(1 - Math.hypot(dx, dz) / r, 0, 1));
    }
  }
  G.cloudWhite = lerp(G.cloudWhite, inside, Math.min(1, dt * 2.4));
}

function updateLightning(dt, storm) {
  G.lightning = Math.max(0, G.lightning - dt * 5.5);
  thunderTimer -= dt;
  if (storm > 0.35 && Math.random() < dt * 0.55) {
    G.lightning = 0.75 + Math.random() * 0.25;
    thunderTimer = 0.4 + Math.random() * 1.1;
  }
  if (thunderTimer > 0 && thunderTimer - dt <= 0) audio.thunder();
}

// ----------------------------------------------------------------- screens

const FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';
const MONO = '"Consolas", "SF Mono", ui-monospace, monospace';

function updateTitleOrbit(dt) {
  // The courier circles the lighthouse while the menu is up.
  const t = G.time * 0.11;
  const radius = 760;
  const plane = G.plane;
  plane.x = LIGHTHOUSE.x + Math.cos(t) * radius;
  plane.z = LIGHTHOUSE.z + Math.sin(t) * radius;
  plane.y = 335 + Math.sin(G.time * 0.4) * 26;
  // Tangent heading for the circuit, banked into the turn.
  plane.heading = Math.atan2(-Math.sin(t), -Math.cos(t));
  plane.roll = lerp(plane.roll, 0.42, Math.min(1, dt * 2));
  plane.pitch = Math.sin(G.time * 0.4 + 0.6) * 0.05;
  plane.speed = 54;
  plane.throttle = 0.66;
  plane.vy = 0;
  updateWind(dt);
  updateTrails(dt);
  G.stormDark = lerp(G.stormDark, 0, dt);
  G.rain = 0;
}

function roundedPanel(x, y, w, h, radius, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.2; ctx.stroke(); }
}

function drawTitle(W, H) {
  clickZones = [];
  // Legibility gradients top and bottom.
  let grad = ctx.createLinearGradient(0, 0, 0, H * 0.42);
  grad.addColorStop(0, 'rgba(8,12,30,0.62)');
  grad.addColorStop(1, 'rgba(8,12,30,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H * 0.42);
  grad = ctx.createLinearGradient(0, H * 0.55, 0, H);
  grad.addColorStop(0, 'rgba(8,12,30,0)');
  grad.addColorStop(1, 'rgba(8,12,30,0.72)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, H * 0.55, W, H * 0.45);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd27a';
  ctx.font = `700 ${Math.round(clamp(W * 0.016, 13, 20))}px ${FONT}`;
  ctx.fillText('T H E   D U S K   M A I L   R U N', W / 2, H * 0.115);
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${Math.round(clamp(W * 0.062, 44, 86))}px ${FONT}`;
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.fillText('Zephyr Courier', W / 2, H * 0.115 + clamp(W * 0.062, 44, 86) * 0.98);
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#aee6c8';
  ctx.font = `italic 700 ${Math.round(clamp(W * 0.024, 18, 32))}px ${FONT}`;
  ctx.fillText('— Aurora Run —', W / 2, H * 0.115 + clamp(W * 0.062, 44, 86) * 1.52);
  ctx.fillStyle = 'rgba(220,238,255,0.92)';
  ctx.font = `500 ${Math.round(clamp(W * 0.0145, 13, 18))}px ${FONT}`;
  ctx.fillText('Thread 12 glowing rings around the archipelago, gather stars, dodge the storms, and land before dark.',
    W / 2, H * 0.115 + clamp(W * 0.062, 44, 86) * 1.52 + 34);

  if (G.showHelp) {
    drawHelpPanel(W, H);
    return;
  }

  // Difficulty selector.
  const cardW = Math.min(210, W * 0.24);
  const cardH = 86;
  const gap = 16;
  const totalW = cardW * 3 + gap * 2;
  const startX = W / 2 - totalW / 2;
  const cardY = H - 252;
  ctx.fillStyle = '#8fd0f5';
  ctx.font = `700 13px ${FONT}`;
  ctx.fillText('WEATHER  ·  keys 1 2 3 or ← →', W / 2, cardY - 16);
  DIFFICULTIES.forEach((diff, i) => {
    const x = startX + i * (cardW + gap);
    const selected = i === G.difficulty;
    roundedPanel(x, cardY, cardW, cardH, 14,
      selected ? 'rgba(38,64,104,0.88)' : 'rgba(12,20,40,0.66)',
      selected ? '#ffd27a' : 'rgba(140,200,240,0.35)');
    if (selected) {
      ctx.strokeStyle = 'rgba(255,210,122,0.45)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(x - 3, cardY - 3, cardW + 6, cardH + 6, 16);
      ctx.stroke();
    }
    ctx.fillStyle = selected ? '#ffd27a' : '#e8f4ff';
    ctx.font = `800 24px ${FONT}`;
    ctx.fillText(diff.name, x + cardW / 2, cardY + 36);
    ctx.fillStyle = 'rgba(205,230,250,0.9)';
    ctx.font = `500 13.5px ${FONT}`;
    ctx.fillText(diff.blurb, x + cardW / 2, cardY + 60);
    clickZones.push({ x, y: cardY, w: cardW, h: cardH, action: () => { G.difficulty = i; } });
  });

  // Start and help buttons.
  const btnY = H - 140;
  const pulse = 0.9 + 0.1 * Math.sin(G.time * 3.4);
  roundedPanel(W / 2 - 150, btnY, 300, 58, 16, `rgba(179,53,44,${pulse})`, '#ffb27a');
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 24px ${FONT}`;
  ctx.fillText('▶  Take Off', W / 2, btnY + 38);
  clickZones.push({ x: W / 2 - 150, y: btnY, w: 300, h: 58, action: startFlight });
  roundedPanel(W / 2 + 166, btnY + 6, 150, 46, 13, 'rgba(12,20,40,0.7)', 'rgba(140,200,240,0.45)');
  ctx.fillStyle = '#cfe8ff';
  ctx.font = `700 17px ${FONT}`;
  ctx.fillText('How to Play', W / 2 + 241, btnY + 35);
  clickZones.push({ x: W / 2 + 166, y: btnY + 6, w: 150, h: 46, action: () => { G.showHelp = true; } });

  ctx.fillStyle = 'rgba(205,230,250,0.85)';
  ctx.font = `500 14px ${FONT}`;
  ctx.fillText('Enter to fly · Arrows / A D steer · W S throttle · Space boost · C mouse steering · M mute',
    W / 2, H - 48);
}

function drawHelpPanel(W, H) {
  const w = Math.min(680, W * 0.88);
  const h = Math.min(470, H * 0.72);
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2 + 30;
  roundedPanel(x, y, w, h, 18, 'rgba(10,17,34,0.92)', 'rgba(255,210,122,0.55)');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd27a';
  ctx.font = `800 27px ${FONT}`;
  ctx.fillText('How to Play', W / 2, y + 46);
  const lines = [
    ['Goal', 'Fly through the 12 golden rings in order, then land'],
    ['', 'southbound on the lit island runway. Stars are bonus points.'],
    ['Steer', 'Arrow keys pitch and roll (↑ climbs). A / D also roll.'],
    ['Throttle', 'W / S (or Shift / Ctrl). Space is a short boost.'],
    ['Mouse', 'Hold the mouse button and move to steer, or press C'],
    ['', 'to toggle mouse steering. Touch: drag to steer.'],
    ['Watch', 'Airspeed, altitude and heading are on the HUD. Too slow'],
    ['', 'and you stall; storm cells buffet and damage the hull.'],
    ['Landing', 'Follow the approach lights. PAPI: 2 white + 2 red is'],
    ['', 'on glidepath. Touch down slow, level and centred.'],
    ['Keys', 'Esc / P pause · R restart · M mute · H this panel'],
  ];
  ctx.font = `500 16.5px ${FONT}`;
  lines.forEach((line, i) => {
    const ly = y + 88 + i * 27;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#8fd0f5';
    ctx.font = `700 16.5px ${FONT}`;
    ctx.fillText(line[0], x + 138, ly);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e8f4ff';
    ctx.font = `500 16.5px ${FONT}`;
    ctx.fillText(line[1], x + 156, ly);
  });
  const btnY = y + h - 62;
  roundedPanel(W / 2 - 110, btnY, 220, 44, 12, 'rgba(179,53,44,0.95)', '#ffb27a');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 18px ${FONT}`;
  ctx.fillText('Back  (H)', W / 2, btnY + 29);
  clickZones.push({ x: W / 2 - 110, y: btnY, w: 220, h: 44, action: () => { G.showHelp = false; } });
}

function drawPause(W, H) {
  clickZones = [];
  ctx.fillStyle = 'rgba(6,10,24,0.58)';
  ctx.fillRect(0, 0, W, H);
  const w = 400;
  const h = 330;
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  roundedPanel(x, y, w, h, 18, 'rgba(10,17,34,0.92)', 'rgba(140,200,240,0.5)');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 34px ${FONT}`;
  ctx.fillText('Paused', W / 2, y + 58);
  ctx.fillStyle = 'rgba(205,230,250,0.9)';
  ctx.font = `500 15px ${FONT}`;
  ctx.fillText('The mail waits for no one — well, briefly.', W / 2, y + 86);
  const buttons = [
    ['Resume  (Esc)', () => { G.mode = 'flying'; }],
    ['Restart Run  (R)', startFlight],
    ['Back to Title  (Q)', toTitle],
  ];
  buttons.forEach((btn, i) => {
    const by = y + 116 + i * 62;
    roundedPanel(W / 2 - 140, by, 280, 48, 12,
      i === 0 ? 'rgba(179,53,44,0.95)' : 'rgba(24,40,70,0.9)',
      'rgba(255,210,122,0.5)');
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 18px ${FONT}`;
    ctx.fillText(btn[0], W / 2, by + 31);
    clickZones.push({ x: W / 2 - 140, y: by, w: 280, h: 48, action: btn[1] });
  });
}

function drawEndScreen(W, H) {
  clickZones = [];
  const won = G.mode === 'landed';
  ctx.fillStyle = won ? 'rgba(8,18,26,0.42)' : 'rgba(24,8,10,0.55)';
  ctx.fillRect(0, 0, W, H);
  const w = Math.min(560, W * 0.9);
  const h = 470;
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  roundedPanel(x, y, w, h, 20, 'rgba(10,17,34,0.93)',
    won ? 'rgba(255,210,122,0.65)' : 'rgba(255,140,120,0.55)');
  ctx.textAlign = 'center';
  ctx.fillStyle = won ? '#ffd27a' : '#ff9a8a';
  ctx.font = `900 42px ${FONT}`;
  ctx.fillText(won ? 'Mail Delivered!' : 'Down in the Drink', W / 2, y + 64);
  ctx.fillStyle = 'rgba(220,238,255,0.94)';
  ctx.font = `500 16.5px ${FONT}`;
  ctx.fillText(won ? G.landingNote : G.endReason, W / 2, y + 96);
  if (won && G.endReason) {
    ctx.fillStyle = 'rgba(169,200,226,0.9)';
    ctx.font = `500 14.5px ${FONT}`;
    ctx.fillText(G.endReason, W / 2, y + 122);
  }
  if (won) {
    // Grade medallion.
    const gy = y + 196;
    const grad = ctx.createRadialGradient(W / 2, gy, 6, W / 2, gy, 52);
    grad.addColorStop(0, '#ffe9a8');
    grad.addColorStop(1, '#c98a2e');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(W / 2, gy, 50, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff3cf';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#5a3a08';
    ctx.font = `900 54px ${FONT}`;
    ctx.fillText(G.grade, W / 2, gy + 19);
    ctx.fillStyle = '#8fd0f5';
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText('COURIER GRADE', W / 2, gy + 74);
  }
  const statsY = won ? y + 302 : y + 168;
  const mm = Math.floor(G.timer / 60);
  const ss = Math.floor(G.timer % 60);
  const avgAcc = G.ringsHit ? Math.round(G.accuracySum / G.ringsHit * 100) : 0;
  const stats = [
    ['Rings', `${G.ringsHit} / ${G.rings.length}`],
    ['Ring accuracy', `${avgAcc}%`],
    ['Stars', `${G.starsCollected} / ${G.stars.length}`],
    ['Time', `${mm}:${String(ss).padStart(2, '0')}`],
    ['Hull', `${Math.max(0, Math.round(G.hull))}%`],
    ['Weather', DIFFICULTIES[G.difficulty].name],
  ];
  stats.forEach((stat, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const sx = x + w * (0.2 + col * 0.3);
    const sy = statsY + row * 58;
    ctx.fillStyle = '#8fd0f5';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.fillText(stat[0].toUpperCase(), sx, sy);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 23px ${MONO}`;
    ctx.fillText(stat[1], sx, sy + 28);
  });
  ctx.fillStyle = '#ffd27a';
  ctx.font = `900 30px ${MONO}`;
  ctx.fillText(`${G.score.toLocaleString('en-US')} pts`, W / 2, statsY + 142);
  const btnY = y + h - 66;
  roundedPanel(W / 2 - 236, btnY, 224, 50, 13, 'rgba(179,53,44,0.95)', '#ffb27a');
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 19px ${FONT}`;
  ctx.fillText('Fly Again  (Enter)', W / 2 - 124, btnY + 32);
  clickZones.push({ x: W / 2 - 236, y: btnY, w: 224, h: 50, action: startFlight });
  roundedPanel(W / 2 + 12, btnY, 224, 50, 13, 'rgba(24,40,70,0.9)', 'rgba(140,200,240,0.5)');
  ctx.fillText('Title  (Esc)', W / 2 + 124, btnY + 32);
  clickZones.push({ x: W / 2 + 12, y: btnY, w: 224, h: 50, action: toTitle });
}

function drawTouchButtons(W, H) {
  if (!G.touchMode || G.mode !== 'flying') return;
  const btn = (x, y, label, action) => {
    roundedPanel(x, y, 64, 64, 16, 'rgba(10,17,34,0.55)', 'rgba(140,200,240,0.5)');
    ctx.fillStyle = '#e8f4ff';
    ctx.font = `800 26px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(label, x + 32, y + 42);
    clickZones.push({ x, y, w: 64, h: 64, action });
  };
  btn(W - 88, H - 316, '+', () => { G.plane.throttle = clamp(G.plane.throttle + 0.18, 0, 1); });
  btn(W - 88, H - 240, '−', () => { G.plane.throttle = clamp(G.plane.throttle - 0.18, 0, 1); });
}

// ------------------------------------------------------------- shot staging
// Deterministic scenes for the store screenshots: the real renderer with
// the plane held on rails so framing is identical on every capture.

function stageShot(name) {
  G.frozen = true;
  G.showHint = false;
  if (name === 'title') {
    G.mode = 'title';
    G.difficulty = 1;
    // Start the orbit so the capture catches the plane banked toward
    // the aurora with islands below.
    G.time = 20.5;
    updateTitleOrbit(0.016);
    return;
  }
  G.mode = 'flying';
  G.difficulty = 1;
  resetCourse();
  G.mode = 'flying';
  const plane = G.plane;
  if (name === 'cover') {
    // Banking toward ring 4 above the western islands, aurora overhead.
    for (let i = 0; i < 3; i++) { G.rings[i].passed = true; G.rings[i].accuracy = 0.8; }
    G.nextRing = 3;
    G.ringsHit = 3;
    G.accuracySum = 2.4;
    const ring = G.rings[3];
    const back = 430;
    plane.x = ring.x - Math.sin(ring.heading) * back + 85;
    plane.z = ring.z + Math.cos(ring.heading) * back;
    plane.y = ring.y + 20;
    plane.heading = ring.heading + 0.06;
    plane.pitch = 0.015;
    plane.roll = -0.34;
    plane.speed = 57;
    plane.throttle = 0.78;
    plane.vy = 1.5;
    G.timer = 96;
    G.score = 6850;
    G.starsCollected = 7;
    G.hull = 92;
    showToast('Clean through! +860', 'Ring 4 of 12 is lit', 99);
  } else if (name === 'storm') {
    for (let i = 0; i < 2; i++) { G.rings[i].passed = true; G.rings[i].accuracy = 0.7; }
    G.nextRing = 2;
    G.ringsHit = 2;
    G.accuracySum = 1.4;
    const ring = G.rings[2];
    const back = 700;
    plane.x = ring.x - Math.sin(ring.heading) * back;
    plane.z = ring.z + Math.cos(ring.heading) * back;
    plane.y = ring.y + 44;
    plane.heading = ring.heading - 0.05;
    plane.pitch = -0.03;
    plane.roll = 0.30;
    plane.speed = 52;
    plane.throttle = 0.86;
    plane.vy = -2.2;
    G.timer = 58;
    G.score = 3420;
    G.starsCollected = 4;
    G.hull = 74;
    G.stormDark = 0.62;
    G.rain = 0.9;
    G.warnings = ['STORM CELL — HULL TAKING DAMAGE'];
    showToast('', '', 0);
    G.toast = null;
  } else if (name === 'landing') {
    G.rings.forEach((ring) => { ring.passed = true; ring.accuracy = 0.78; });
    G.nextRing = G.rings.length;
    G.ringsHit = G.rings.length;
    G.accuracySum = 9.4;
    plane.x = 9;
    plane.z = RUNWAY.z - RUNWAY.length / 2 - 440;
    plane.y = RUNWAY.elevation + 32;
    plane.heading = Math.PI + 0.015;
    plane.pitch = -0.055;
    plane.roll = 0.05;
    plane.speed = 34;
    plane.throttle = 0.34;
    plane.vy = -2.6;
    G.timer = 284;
    G.score = 14250;
    G.starsCollected = 21;
    G.hull = 88;
    updatePapi();
    showToast('All rings clear!', 'Line up on the runway — land southbound', 99);
  }
  updateWind(0);
  // Prefill wingtip trails so the frozen frame still has ribbons.
  const right = { x: Math.cos(plane.heading), z: Math.sin(plane.heading) };
  for (let side = 0; side < 2; side++) {
    const sign = side === 0 ? -1 : 1;
    G.trails[side] = [];
    for (let i = 0; i < 22; i++) {
      const backDist = (22 - i) * 7.5;
      G.trails[side].push({
        x: plane.x + right.x * sign * 13 - Math.sin(plane.heading) * backDist,
        y: plane.y + 1.2 + Math.sin(i * 0.6) * 0.8,
        z: plane.z + right.z * sign * 13 + Math.cos(plane.heading) * backDist,
      });
    }
  }
}

if (shotMode) stageShot(shotMode);

// -------------------------------------------------------------------- loop

let viewW = window.innerWidth;
let viewH = window.innerHeight;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
  canvas.style.width = `${viewW}px`;
  canvas.style.height = `${viewH}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

let lastStamp = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastStamp) / 1000;
  lastStamp = now;
  dt = clamp(dt, 0, 0.05);
  G.time += dt;
  G.ringFlash = Math.max(0, G.ringFlash - dt * 1.5);
  G.damageFlash = Math.max(0, G.damageFlash - dt * 1.8);

  if (G.mode === 'title') {
    updateTitleOrbit(dt);
  } else if (G.mode === 'flying' && !G.frozen) {
    // Two physics substeps keep ring crossing and collisions honest
    // even when the frame rate dips.
    updateFlight(dt / 2);
    if (G.mode === 'flying') updateFlight(dt / 2);
  } else if (G.mode === 'landed') {
    // Roll out down the strip, slowing to a stop.
    const plane = G.plane;
    plane.speed = Math.max(0, plane.speed - dt * 7);
    plane.z += plane.speed * dt;
    plane.throttle = Math.max(0, plane.throttle - dt * 0.8);
    audio.updateFlight(plane.throttle, plane.speed, false, 0);
  }

  cam.follow(G.plane, viewW, viewH, G.time);
  if (G.mode === 'title') {
    // Slide the camera sideways and up so the plane sits left of the
    // menu cards instead of behind them.
    cam.x += cam.r.x * 25;
    cam.y += 9;
    cam.z += cam.r.z * 25;
  }
  drawScene(ctx, cam, G, world, G.time);

  if (G.mode === 'title') {
    drawTitle(viewW, viewH);
  } else {
    clickZones = [];
    drawHud(ctx, cam, G, G.time);
    drawTouchButtons(viewW, viewH);
    if (G.mode === 'paused') drawPause(viewW, viewH);
    if (G.mode === 'crashed' || G.mode === 'landed') drawEndScreen(viewW, viewH);
    if (G.muted) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(205,230,250,0.85)';
      ctx.font = `600 13px ${FONT}`;
      ctx.fillText('Muted (M)', viewW - 18, viewH - 164);
    }
  }
}

requestAnimationFrame(frame);
