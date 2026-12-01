import * as THREE from 'three';

// ---------- 기본 설정 ----------
const BALL_R = 0.12;      // 공 반지름 (m)
const BODY_R = 0.45;      // 내 몸 판정 반지름
const PAD_D = 0.9;        // 눈에서 라켓까지 거리
let BW = 1.1, BH = 0.55, BD = 0.3; // 벽돌 크기 (방이 크면 buildRoom 에서 키움)
const HOLE_R = 0.75;
const MAX_LIVES = 3;
// 벽돌 종류: 색깔마다 점수가 다름. w = 나올 확률 비중 (높은 점수일수록 드묾)
const KINDS = [
  { color: 0xff6b6b, css: '#ff6b6b', pts: 10, w: 30 },
  { color: 0xffa94d, css: '#ffa94d', pts: 20, w: 25 },
  { color: 0xffd43b, css: '#ffd43b', pts: 30, w: 20 },
  { color: 0x69db7c, css: '#69db7c', pts: 50, w: 12 },
  { color: 0x4dabf7, css: '#4dabf7', pts: 70, w: 8 },
  { color: 0x9775fa, css: '#9775fa', pts: 100, w: 5 },
];
const HARD = { color: 0xc9ccd6, css: '#c9ccd6', pts: 150 }; // 두 번 맞혀야 깨지는 은색
function pickKind() {
  let r = Math.random() * KINDS.reduce((s, k) => s + k.w, 0);
  for (const k of KINDS) { if ((r -= k.w) < 0) return k; }
  return KINDS[0];
}

const $ = id => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------- 렌더러/장면 ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14121f);
scene.fog = new THREE.Fog(0x14121f, 10, 42);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 100);
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xd6dcff, 0x40304a, 1.4));
const lamp = new THREE.PointLight(0xffffff, 30, 0, 1.6);
scene.add(lamp);

// ---------- 라켓 (카메라에 붙어 화면 가운데) ----------
const paddle = new THREE.Group();
const padMat = new THREE.MeshBasicMaterial({ color: 0x3fe0c5, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
paddle.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), padMat));
const padEdgeMat = new THREE.LineBasicMaterial({ color: 0x3fe0c5, transparent: true, opacity: 0.9 });
paddle.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([V(-.5, -.5), V(.5, -.5), V(.5, .5), V(-.5, .5)]), padEdgeMat));
const dot = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), new THREE.MeshBasicMaterial({ color: 0x3fe0c5 }));
paddle.add(dot);
paddle.position.set(0, 0, -PAD_D);
paddle.renderOrder = 10;
camera.add(paddle);
let padHalfW = 0.3, padHalfH = 0.2, padFlash = 0;

// ---------- 공 ----------
const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16),
  new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffa400, emissiveIntensity: 0.35, roughness: 0.35 }));
scene.add(ball);
const shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * 1.3, 20),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2;
scene.add(shadow);
const vel = V();
let speed = 4.5;

// ---------- 화면 크기 ----------
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 76 : 64;
  camera.updateProjectionMatrix();
  const visH = 2 * PAD_D * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const visW = visH * camera.aspect;
  padHalfW = Math.min(visW * 0.32, 0.42);
  padHalfH = Math.min(visH * 0.2, padHalfW * 0.72);
  paddle.scale.set(padHalfW * 2, padHalfH * 2, 1);
}
addEventListener('resize', resize);
resize();

// ---------- 격자 텍스처 ----------
function gridTexture(base, line) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = line; g.lineWidth = 3; g.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const TEX = {
  wall: gridTexture('#2c3060', '#4a5296'),
  floor: gridTexture('#232a4c', '#3c4a80'),
  ceil: gridTexture('#2b2448', '#4a3f7c'),
};

// ---------- 판 정의 ----------
const rect = (hx, hz) => [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
const regular = (n, R, rot = 0) => Array.from({ length: n }, (_, i) => {
  const a = rot + i * 2 * Math.PI / n; return [R * Math.cos(a), R * Math.sin(a)];
});
const LEVELS = [
  { name: '정육면체 방', poly: rect(5.5, 5.5), h: 9, bricks: 20, holes: 0, speed: 4.0, hard: 0 },
  { name: '육각 방', poly: regular(6, 6.2, Math.PI / 6), h: 9, bricks: 26, holes: 0, speed: 4.4, hard: 0 },
  { name: '긴 복도', poly: rect(3.6, 9), h: 7, bricks: 30, holes: 1, speed: 4.8, hard: 0 },
  { name: '낮고 넓은 방', poly: regular(8, 7.5, Math.PI / 8), h: 6, bricks: 36, holes: 2, speed: 5.1, hard: 4 },
  { name: '높은 탑', poly: regular(5, 5, -Math.PI / 2), h: 12, bricks: 40, holes: 1, speed: 5.4, hard: 6 },
];
function levelDef(i) {
  if (i < LEVELS.length) return LEVELS[i];
  const sides = [4, 5, 6, 8][Math.floor(Math.random() * 4)];
  const names = { 4: '사각 방', 5: '오각 방', 6: '육각 방', 8: '팔각 방' };
  // 6판부터는 판이 올라갈수록 방이 조금씩 좁아짐 (6.5m → 최소 3.5m)
  const base = Math.max(3.5, 6.5 - (i - 5) * 0.25);
  const R = base * rnd(0.9, 1.15);
  return {
    name: names[sides], poly: sides === 4 ? rect(Math.max(3, R * rnd(.7, 1)), R * rnd(.9, 1.5)) : regular(sides, R, rnd(0, 1)),
    h: rnd(5, 9) * base / 6.5 + 2, bricks: Math.min(34 + 3 * i, 80), holes: 1 + (i % 3),
    speed: Math.min(4.2 + 0.32 * i, 8), hard: Math.min(i * 2, 30),
  };
}

// ---------- 방 만들기 ----------
let room = null; // {group, planes, bricks, holes, hh, poly}
let brickGeo = new THREE.BoxGeometry(BW, BH, BD);
// 앞면(나를 보는 면)에 점수 숫자를 그린 재질. 종류별로 한 번만 만든다.
function numTexture(text, css, cracked) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = css; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 118);
  if (cracked) {
    g.strokeStyle = 'rgba(40,40,60,.8)'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(40, 0); g.lineTo(70, 50); g.lineTo(55, 80); g.lineTo(90, 128); g.stroke();
  }
  g.font = '800 76px Pretendard, -apple-system, "Apple SD Gothic Neo", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 10; g.strokeStyle = 'rgba(30,20,50,.85)'; g.strokeText(text, 128, 68);
  g.fillStyle = '#fff'; g.fillText(text, 128, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const matCache = new Map();
function brickMaterials(kind, cracked = false) {
  const key = kind.pts + (cracked ? 'c' : '');
  if (!matCache.has(key)) {
    const metal = kind === HARD ? { metalness: 0.5, roughness: 0.35 } : { roughness: 0.5 };
    const side = new THREE.MeshStandardMaterial({ color: kind.color, emissive: kind.color, emissiveIntensity: 0.15, ...metal });
    const front = new THREE.MeshStandardMaterial({ map: numTexture(String(kind.pts), kind.css, cracked), emissive: 0xffffff, emissiveIntensity: 0.12, ...metal });
    matCache.set(key, [side, side, side, side, front, side]); // 상자 면 순서: +x -x +y -y +z(앞) -z
  }
  return matCache.get(key);
}

function disposeRoom() {
  if (!room) return;
  scene.remove(room.group);
  room.group.traverse(o => {
    if (o.geometry && o.geometry !== partGeo) o.geometry.dispose();
    if (o.material && o.userData.ownMat) { o.material.map?.dispose(); o.material.dispose(); }
  });
}

function insidePoly(planes, x, z, margin) {
  for (const p of planes) if (p.kind === 'wall' && p.n.x * x + p.n.z * z + p.d < margin) return false;
  return true;
}

function buildRoom(def) {
  disposeRoom();
  const group = new THREE.Group();
  const hh = def.h / 2, poly = def.poly, n = poly.length;
  // 방이 넓을수록 벽돌도 크게 (멀리서도 잘 보이고 잘 맞도록)
  let inr = Infinity;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    inr = Math.min(inr, Math.abs(a[0] * b[1] - a[1] * b[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const bs = Math.min(1.7, Math.max(1, Math.min(inr, hh * 1.4) / 3.3));
  BW = 1.1 * bs; BH = 0.55 * bs; BD = 0.3 * bs;
  brickGeo = new THREE.BoxGeometry(BW, BH, BD);
  const planes = [];
  const faces = []; // 벽돌 후보 위치

  // 벽면
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const ex = b[0] - a[0], ez = b[1] - a[1], len = Math.hypot(ex, ez);
    let nx = -ez / len, nz = ex / len;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (nx * -mx + nz * -mz < 0) { nx = -nx; nz = -nz; }
    const nrm = V(nx, 0, nz);
    planes.push({ kind: 'wall', n: nrm, d: -(nx * a[0] + nz * a[1]) });

    const tex = TEX.wall.clone(); tex.needsUpdate = true; tex.repeat.set(len, def.h);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, def.h),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, side: THREE.DoubleSide }));
    mesh.userData.ownMat = true;
    mesh.position.set(mx, 0, mz);
    mesh.lookAt(mx + nx, 0, mz + nz);
    group.add(mesh);

    const up = V(0, 1, 0), u = up.clone().cross(nrm);
    const cols = Math.floor((len - 0.5) / (BW + 0.12)), rows = Math.floor((def.h - 0.8) / (BH + 0.16));
    const cand = [];
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const pu = (c - (cols - 1) / 2) * (BW + 0.12), pv = (r - (rows - 1) / 2) * (BH + 0.16);
      cand.push(V(mx, 0, mz).addScaledVector(u, pu).addScaledVector(up, pv).addScaledVector(nrm, BD / 2 + 0.01));
    }
    faces.push({ u, v: up, n: nrm, cand });
  }

  // 바닥/천장
  planes.push({ kind: 'floor', n: V(0, 1, 0), d: hh });
  planes.push({ kind: 'ceil', n: V(0, -1, 0), d: hh });

  // 구멍 위치
  const holes = [];
  let xs = poly.map(p => p[0]), zs = poly.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  for (let k = 0, tries = 0; k < def.holes && tries < 400; tries++) {
    const x = rnd(minX, maxX), z = rnd(minZ, maxZ);
    if (!insidePoly(planes, x, z, 1.3)) continue;
    if (Math.hypot(x, z) < 1.2) continue;
    if (holes.some(h => Math.hypot(h.x - x, h.z - z) < 2.2)) continue;
    holes.push({ x, z }); k++;
  }

  for (const [kind, y, tex, rotX] of [['floor', -hh, TEX.floor, -Math.PI / 2], ['ceil', hh, TEX.ceil, Math.PI / 2]]) {
    const shape = new THREE.Shape(poly.map(p => new THREE.Vector2(p[0], kind === 'floor' ? -p[1] : p[1])));
    const t = tex.clone(); t.needsUpdate = true;
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape),
      new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, side: THREE.DoubleSide }));
    mesh.userData.ownMat = true;
    mesh.rotation.x = rotX; mesh.position.y = y;
    group.add(mesh);

    const nrm = V(0, kind === 'floor' ? 1 : -1, 0), v = V(0, 0, 1), u = v.clone().cross(nrm);
    const cand = [];
    for (let x = minX; x <= maxX; x += BW + 0.25) for (let z = minZ; z <= maxZ; z += BH + 0.35) {
      if (!insidePoly(planes, x, z, 0.75)) continue;
      if (kind === 'floor' && holes.some(h => Math.hypot(h.x - x, h.z - z) < HOLE_R + 0.7)) continue;
      cand.push(V(x, y + nrm.y * (BD / 2 + 0.01), z));
    }
    faces.push({ u, v, n: nrm, cand });
  }

  // 구멍 그리기
  for (const h of holes) {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(HOLE_R, 40), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    hole.userData.ownMat = true;
    hole.rotation.x = -Math.PI / 2; hole.position.set(h.x, -hh + 0.015, h.z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(HOLE_R, HOLE_R + 0.08, 40), new THREE.MeshBasicMaterial({ color: 0xff4d6d }));
    ring.userData.ownMat = true;
    ring.rotation.x = -Math.PI / 2; ring.position.set(h.x, -hh + 0.02, h.z);
    group.add(hole, ring);
  }

  // 모서리 선
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    pts.push(V(a[0], -hh, a[1]), V(a[0], hh, a[1]));
    pts.push(V(a[0], -hh, a[1]), V(b[0], -hh, b[1]));
    pts.push(V(a[0], hh, a[1]), V(b[0], hh, b[1]));
  }
  const edges = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: 0x9aa6ff, transparent: true, opacity: 0.55 }));
  edges.userData.ownMat = true;
  group.add(edges);

  // 벽돌 배치: 면마다 조금씩 먼저, 나머지는 무작위
  const pool = [];
  faces.forEach((f, fi) => f.cand.forEach(c => pool.push({ fi, c })));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const chosen = [], perFace = faces.map(() => 0);
  for (const p of pool) if (perFace[p.fi] < 2 && chosen.length < def.bricks) { chosen.push(p); perFace[p.fi]++; p.used = true; }
  for (const p of pool) if (!p.used && chosen.length < def.bricks) chosen.push(p);

  const bricks = [];
  const m4 = new THREE.Matrix4();
  chosen.forEach((p, i) => {
    const f = faces[p.fi];
    const hard = i < def.hard;
    const kind = hard ? HARD : pickKind();
    const mesh = new THREE.Mesh(brickGeo, brickMaterials(kind));
    mesh.position.copy(p.c);
    mesh.quaternion.setFromRotationMatrix(m4.makeBasis(f.u, f.v, f.n));
    group.add(mesh);
    bricks.push({ mesh, c: p.c, u: f.u, v: f.v, n: f.n, hp: hard ? 2 : 1, kind, alive: true });
  });

  scene.add(group);
  room = { group, planes, bricks, holes, hh, def };
}

// ---------- 공-벽돌 충돌 ----------
const tmp = V(), tmp2 = V();
function brickNormal(b, p, r) {
  tmp.subVectors(p, b.c);
  const lx = tmp.dot(b.u), ly = tmp.dot(b.v), lz = tmp.dot(b.n);
  const hx = BW / 2, hy = BH / 2, hz = BD / 2;
  const cx = Math.max(-hx, Math.min(hx, lx)), cy = Math.max(-hy, Math.min(hy, ly)), cz = Math.max(-hz, Math.min(hz, lz));
  let dx = lx - cx, dy = ly - cy, dz = lz - cz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 > r * r) return null;
  if (d2 < 1e-8) { // 중심이 안에 들어옴: 가장 얕은 축으로
    const px = hx - Math.abs(lx), py = hy - Math.abs(ly), pz = hz - Math.abs(lz);
    dx = dy = dz = 0;
    if (pz <= px && pz <= py) dz = Math.sign(lz) || 1; else if (px <= py) dx = Math.sign(lx) || 1; else dy = Math.sign(ly) || 1;
  }
  return tmp2.set(0, 0, 0).addScaledVector(b.u, dx).addScaledVector(b.v, dy).addScaledVector(b.n, dz).normalize();
}

// ---------- 파편 ----------
const parts = [];
const partGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
function burst(pos, mat) {
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(partGeo, mat);
    m.position.copy(pos);
    scene.add(m);
    parts.push({ m, v: V(rnd(-2, 2), rnd(-1, 3), rnd(-2, 2)), life: 0.7 });
  }
}

// ---------- 소리 ----------
let actx = null;
function tone(freq, dur, type = 'sine', vol = 0.2, pan = 0, slideTo = 0) {
  if (!actx) return;
  const t = actx.currentTime;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  let node = o.connect(g);
  if (actx.createStereoPanner) { const p = actx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); node = g.connect(p); }
  node.connect(actx.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
function panOf(pos) {
  tmp.copy(pos).applyMatrix4(camera.matrixWorldInverse);
  return tmp.x / (Math.hypot(tmp.x, tmp.z) + 0.001);
}
const buzz = ms => navigator.vibrate && navigator.vibrate(ms);

// ---------- 조작: 센서 / 드래그 ----------
let control = 'drag';
let yaw = 0, pitch = 0;
let lastOri = null;
const sensorQ = new THREE.Quaternion(), offsetQ = new THREE.Quaternion();
const zee = V(0, 0, 1), q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), euler = new THREE.Euler(), q0 = new THREE.Quaternion();
let needRecenter = true;

addEventListener('deviceorientation', e => { if (e.alpha != null) lastOri = e; });

// 화면이 기기 기준으로 몇 도 돌아가 있는지.
// 아이폰·아이패드는 window.orientation 이 더 정확해서 먼저 쓰고(안드로이드도 같은 값),
// 화면 모양(가로/세로)과 안 맞으면 모양을 믿는다. 그래도 어긋나는 기기는 '방향 ↻' 로 90도씩 직접 보정.
let fixTurn = 0;
try { fixTurn = (+localStorage.getItem('breakroom-turn') || 0) % 4; } catch (e) {}
function screenAngle() {
  let a = typeof window.orientation === 'number' ? window.orientation
    : (screen.orientation ? screen.orientation.angle : 0);
  a = ((Math.round(a / 90) * 90) % 360 + 360) % 360;
  const land = innerWidth > innerHeight;
  if (land && (a === 0 || a === 180)) a = 90;
  if (!land && (a === 90 || a === 270)) a = 0;
  return THREE.MathUtils.degToRad((a + fixTurn * 90) % 360);
}
let lastLand = innerWidth > innerHeight;
addEventListener('resize', () => {
  const land = innerWidth > innerHeight;
  if (land !== lastLand) { lastLand = land; needRecenter = true; }
});
$('turnFix').onclick = e => {
  e.stopPropagation();
  fixTurn = (fixTurn + 1) % 4;
  try { localStorage.setItem('breakroom-turn', fixTurn); } catch (err) {}
  needRecenter = true;
  hint(fixTurn ? `방향 보정 ${fixTurn * 90}°` : '방향 보정 없음', 1.5);
};
function readSensor() {
  const d = THREE.MathUtils.degToRad;
  euler.set(d(lastOri.beta), d(lastOri.alpha), -d(lastOri.gamma), 'YXZ');
  sensorQ.setFromEuler(euler).multiply(q1).multiply(q0.setFromAxisAngle(zee, -screenAngle()));
}
function recenter() {
  if (control === 'sensor' && lastOri) {
    readSensor();
    const f = V(0, 0, -1).applyQuaternion(sensorQ);
    offsetQ.setFromAxisAngle(V(0, 1, 0), -Math.atan2(-f.x, -f.z));
  } else { yaw = 0; pitch = 0; }
}
$('recenter').onclick = e => { e.stopPropagation(); recenter(); };

function updateCamera() {
  if (control === 'sensor' && lastOri) {
    if (needRecenter) { recenter(); needRecenter = false; }
    readSensor();
    camera.quaternion.multiplyQuaternions(offsetQ, sensorQ);
  } else {
    if (state === 'menu') { yaw += 0.0025; pitch = 0.12; }
    camera.quaternion.setFromEuler(euler.set(pitch, yaw, 0, 'YXZ'));
  }
  camera.updateMatrixWorld();
}

let down = null;
canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!down) return;
  const dx = e.clientX - (down.lx ?? down.x), dy = e.clientY - (down.ly ?? down.y);
  down.lx = e.clientX; down.ly = e.clientY; down.moved += Math.abs(dx) + Math.abs(dy);
  if (control === 'drag') {
    const k = 2.2 / Math.min(innerWidth, innerHeight);
    yaw += dx * k; pitch += dy * k;
    pitch = Math.max(-1.45, Math.min(1.45, pitch));
  }
});
canvas.addEventListener('pointerup', () => {
  if (down && down.moved < 12 && performance.now() - down.t < 400) tap();
  down = null;
});
addEventListener('keydown', e => { if (e.code === 'Space') tap(); });

// ---------- 게임 상태 ----------
let state = 'menu', levelIdx = 0, lives = MAX_LIVES, score = 0, levelStartScore = 0;
let cooldown = 0, fallT = 0, bounces = 0, hintTimer = 0;
const fwd = V(), right = V(), upv = V(), prev = V(), prevFwd = V(0, 0, -1), swing = V();
// 기록: 이 기기에 상위 5개 저장 {score, level, date}
let records = [];
try { records = JSON.parse(localStorage.getItem('breakroom-records') || '[]'); } catch (e) {}
const bestRec = () => records[0] || null;
function recordRun() {
  if (score <= 0) return -1;
  const d = new Date();
  const rec = { score, level: levelIdx + 1, date: `${d.getMonth() + 1}/${d.getDate()}` };
  records.push(rec);
  records.sort((a, b) => b.score - a.score);
  records = records.slice(0, 5);
  try { localStorage.setItem('breakroom-records', JSON.stringify(records)); } catch (e) {}
  return records.indexOf(rec);
}

function hud() {
  $('hLevel').textContent = `${levelIdx + 1}판`;
  $('hBricks').textContent = `벽돌 ${room ? room.bricks.filter(b => b.alive).length : 0}`;
  $('hLives').textContent = '♥'.repeat(Math.max(lives, 0)) + '♡'.repeat(Math.max(MAX_LIVES - lives, 0));
  $('hScore').textContent = `${score}점`;
}
function hint(text, sec = 0) {
  $('hint').textContent = text; $('hint').classList.toggle('show', !!text); hintTimer = sec;
}

function startLevel(i) {
  levelIdx = i; levelStartScore = score;
  const def = levelDef(i);
  buildRoom(def);
  speed = def.speed;
  serve();
  hud();
  hint(`${i + 1}판 · ${def.name} · 탭해서 발사`);
}
function serve() {
  state = 'serve'; cooldown = 0; bounces = 0;
  ball.visible = true;
}
function tap() {
  if (state !== 'serve') return;
  camera.getWorldDirection(fwd);
  ball.position.copy(fwd).multiplyScalar(PAD_D + 1.1);
  vel.copy(fwd).multiplyScalar(speed);
  state = 'play'; cooldown = 0.3;
  hint('');
  tone(330, 0.1, 'triangle', 0.25);
}
function loseLife() {
  lives--; hud();
  tone(400, 0.5, 'sawtooth', 0.15, 0, 90); buzz([60, 40, 60]);
  if (lives <= 0) return gameOver();
  serve();
  hint(`목숨 ${lives}개 남음 · 탭해서 발사`);
}
function levelClear() {
  state = 'clear';
  const bonus = lives * 100; score += bonus; hud();
  [523, 659, 784, 1046].forEach((f, k) => setTimeout(() => tone(f, 0.18, 'triangle', 0.2), k * 110));
  overlay(`<h2>${levelIdx + 1}판 클리어!</h2><p>남은 목숨 보너스 +${bonus}</p><div class="big">${score}점</div>`,
    [{ label: '다음 판', primary: true, fn: () => startLevel(levelIdx + 1) }]);
}
function gameOver() {
  state = 'over';
  const rank = recordRun();
  const top = rank === 0 ? '<div class="new">새 최고 기록!</div>' : (rank > 0 ? `<p>내 기록 ${rank + 1}위</p>` : '');
  overlay(`<h2>게임 끝</h2><p>${levelIdx + 1}판까지 왔어요</p><div class="big">${score.toLocaleString()}점</div>${top}`, [
    { label: '이 판 다시', primary: true, fn: () => { lives = MAX_LIVES; score = levelStartScore; startLevel(levelIdx); } },
    { label: '처음부터', fn: () => { lives = MAX_LIVES; score = 0; startLevel(0); } },
    { label: '나가기', fn: home },
  ], bestRec() ? `최고 기록 ${bestRec().score.toLocaleString()}점 · ${bestRec().level}판` : '');
}

// 일시정지 / 나가기
let pausedFrom = null;
function pause() {
  if (!['serve', 'play', 'fall'].includes(state)) return;
  pausedFrom = state; state = 'paused';
  overlay(`<h2>잠깐 멈춤</h2><p>${levelIdx + 1}판 · ${score.toLocaleString()}점</p>`, [
    { label: '계속하기', primary: true, fn: resume },
    { label: '이 판 처음부터', fn: () => { score = levelStartScore; startLevel(levelIdx); } },
    { label: '그만하고 나가기', fn: () => { const r = recordRun(); home(r === 0 ? '새 최고 기록!' : ''); } },
  ]);
}
function resume() {
  if (state !== 'paused') return;
  state = pausedFrom; last = performance.now();
  if (state === 'serve') hint('탭해서 발사', 2);
}
$('pauseBtn').onclick = e => { e.stopPropagation(); pause(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function showRecords() {
  const rows = records.length ? records.map((r, i) =>
    `<li><span class="rk">${i + 1}</span><span class="sc">${r.score.toLocaleString()}점</span><span class="lv">${r.level}판 · ${r.date}</span></li>`).join('')
    : '<p>아직 기록이 없어요</p>';
  overlay(`<h2>내 기록</h2><ol class="recs">${rows}</ol>`, [{ label: '돌아가기', primary: true, fn: () => home() }], '이 기기에만 저장돼요');
}

function overlay(html, buttons, small = '') {
  const card = $('card');
  card.innerHTML = html + '<div class="btns"></div>' + (small ? `<div class="small">${small}</div>` : '');
  const box = card.querySelector('.btns');
  for (const b of buttons) {
    const el = document.createElement('button');
    el.textContent = b.label; if (b.primary) el.className = 'primary';
    el.onclick = () => { $('overlay').classList.remove('show'); b.fn(); };
    box.appendChild(el);
  }
  $('overlay').classList.add('show');
}

async function begin(mode) {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {}
  try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {}
  if (mode === 'sensor') {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') mode = 'drag';
      }
    } catch (e) { mode = 'drag'; }
  }
  control = mode; needRecenter = true;
  $('recenter').style.display = 'block';
  $('pauseBtn').style.display = 'block';
  $('hud').style.display = 'flex';
  $('turnFix').style.display = mode === 'sensor' ? 'block' : 'none';
  lives = MAX_LIVES; score = 0;
  startLevel(0);
  if (mode === 'sensor') setTimeout(() => {
    if (!lastOri) { control = 'drag'; $('turnFix').style.display = 'none'; hint('센서가 없어 손가락으로 돌리는 방식으로 바꿨어요', 3); }
  }, 1200);
}

function home(msg = '') {
  state = 'menu'; ball.visible = false; hint('');
  for (const id of ['pauseBtn', 'recenter', 'turnFix', 'hud']) $(id).style.display = 'none';
  if (!room) buildRoom(levelDef(0));
  const b = bestRec();
  const bestLine = b ? `<div class="bestline">최고 기록 <b>${b.score.toLocaleString()}점</b> · ${b.level}판</div>` : '';
  overlay(`<h1>깨룸</h1><div class="en">BREAK ROOM</div>${msg ? `<div class="new">${msg}</div>` : ''}${bestLine}<p>방 안 사방의 벽돌을 모두 깨세요.</p><p>폰을 공이 오는 쪽으로 겨누면<br>화면 가운데 라켓으로 받아쳐요.</p>`, [
    { label: '폰 돌려서 하기', primary: true, fn: () => begin('sensor') },
    { label: '손가락으로 하기', fn: () => begin('drag') },
    ...(records.length ? [{ label: '내 기록', fn: showRecords }] : []),
  ], '서서, 주변이 넓은 곳에서 하세요 · v3');
}
home();

// 튕긴 뒤 방향을 나 쪽으로 조금 꺾음 (멀리서 오래 돌수록 더 많이)
// 라켓에 맞은 뒤 튕긴 횟수가 늘수록 더 강하게 → 늦어도 4번 안에 돌아옴
const STEER = [0.02, 0.1, 0.25, 0.5, 0.8, 1];
function steer() {
  const k = STEER[Math.min(bounces, STEER.length - 1)];
  bounces++;
  tmp.set(rnd(-.25, .25), rnd(-.2, .2), rnd(-.25, .25)).sub(ball.position).normalize();
  vel.normalize().lerp(tmp, k).setLength(speed);
}

// 벽돌이 조금 남으면: 쳐 낸 방향과 가장 가까운 남은 벽돌 쪽으로 살짝 휨
function assist() {
  // 조준 도움: 쳐 낸 방향 근처(약 50도 안)의 벽돌 쪽으로 공이 휨.
  // 벽돌이 조금 남으면 범위를 넓히고 더 강하게 → 마지막 몇 개 찾느라 지루하지 않게
  const alive = room.bricks.filter(b => b.alive);
  const few = alive.length <= Math.max(4, room.bricks.length * 0.3);
  const dir = tmp2.copy(vel).normalize();
  let bestB = null, bestDot = few ? -0.2 : 0.65;
  for (const b of alive) {
    const d = tmp.subVectors(b.c, ball.position).normalize().dot(dir);
    if (d > bestDot) { bestDot = d; bestB = b; }
  }
  if (!bestB) return;
  tmp.subVectors(bestB.c, ball.position).normalize();
  vel.normalize().lerp(tmp, few ? 0.9 : 0.55).setLength(speed);
}

// ---------- 물리 한 단계 ----------
function step(h) {
  prev.copy(ball.position);
  ball.position.addScaledVector(vel, h);
  const p = ball.position;

  // 라켓
  if (cooldown <= 0 && vel.dot(fwd) < 0) {
    const s0 = prev.dot(fwd), s1 = p.dot(fwd);
    if (s0 >= PAD_D && s1 < PAD_D + BALL_R) {
      const x = p.dot(right), y = p.dot(upv);
      if (Math.abs(x) < padHalfW + BALL_R * 1.5 && Math.abs(y) < padHalfH + BALL_R * 1.5) {
        const ox = Math.max(-1, Math.min(1, x / padHalfW)), oy = Math.max(-1, Math.min(1, y / padHalfH));
        speed = Math.min(speed * 1.02, levelDef(levelIdx).speed * 1.5);
        vel.copy(fwd).addScaledVector(right, ox * 0.6).addScaledVector(upv, oy * 0.6).addScaledVector(swing, 0.3).setLength(speed);
        p.copy(fwd).multiplyScalar(PAD_D + BALL_R + 0.02).addScaledVector(right, x).addScaledVector(upv, y);
        assist();
        cooldown = 0.3; padFlash = 1; bounces = 0;
        tone(220, 0.09, 'triangle', 0.35); buzz(25);
        return;
      }
    }
  }

  // 놓침 (내 몸에 닿음)
  if (p.length() < BODY_R) { state = 'dead'; ball.visible = false; loseLife(); return; }

  // 벽/바닥/천장
  for (const pl of room.planes) {
    const dist = pl.n.dot(p) + pl.d;
    if (dist < BALL_R) {
      if (pl.kind === 'floor' && room.holes.some(hl => Math.hypot(hl.x - p.x, hl.z - p.z) < HOLE_R - BALL_R * 0.3)) {
        state = 'fall'; fallT = 0.8; tone(600, 0.6, 'sine', 0.2, panOf(p), 80); return;
      }
      const vn = vel.dot(pl.n);
      p.addScaledVector(pl.n, BALL_R - dist);
      if (vn < 0) { vel.addScaledVector(pl.n, -2 * vn); steer(); }
      tone(150, 0.05, 'sine', 0.12, panOf(p));
    }
  }

  // 벽돌
  for (const b of room.bricks) {
    if (!b.alive) continue;
    const nrm = brickNormal(b, p, BALL_R + 0.14);
    if (!nrm) continue;
    const vn = vel.dot(nrm);
    p.addScaledVector(nrm, 0.02);
    if (vn < 0) { vel.addScaledVector(nrm, -2 * vn); steer(); }
    b.hp--;
    if (b.hp > 0) {
      b.mesh.material = brickMaterials(b.kind, true);
      tone(900, 0.08, 'square', 0.08, panOf(p));
    } else {
      b.alive = false; b.mesh.visible = false;
      burst(b.c, b.mesh.material[0]);
      score += b.kind.pts;
      popScore(b.c, '+' + b.kind.pts, b.kind.css);
      tone(440 + Math.min(b.kind.pts, 150) * 4, 0.12, 'square', 0.1, panOf(p));
    }
    hud();
    if (!room.bricks.some(x => x.alive)) { levelClear(); }
    break;
  }
}

// 깨진 자리에 '+30' 같은 점수가 떠올랐다 사라짐
function popScore(pos, text, css) {
  const v = tmp.copy(pos).project(camera);
  if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return;   // 화면 밖이면 생략
  const el = document.createElement('div');
  el.className = 'pop'; el.textContent = text; el.style.color = css;
  el.style.left = ((v.x + 1) / 2 * innerWidth) + 'px';
  el.style.top = ((1 - v.y) / 2 * innerHeight) + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

// ---------- 화면 밖 공 화살표 ----------
const arrowEl = $('arrow'), arrowSvg = $('arrowSvg'), arrowTri = $('arrowTri'), arrowTxt = $('arrowTxt');
function updateArrow() {
  if (state !== 'play') { arrowEl.style.display = 'none'; return; }
  const cs = tmp.copy(ball.position).applyMatrix4(camera.matrixWorldInverse);
  const behind = cs.z > 0;
  const ndc = tmp2.copy(ball.position).project(camera);
  if (!behind && Math.abs(ndc.x) < 0.92 && Math.abs(ndc.y) < 0.92) { arrowEl.style.display = 'none'; return; }
  let dx = cs.x, dy = cs.y;
  if (behind && Math.hypot(dx, dy) < 0.3) { dx = dx >= 0 ? 1 : -1; dy = 0; }
  const a = Math.atan2(dy, dx);
  const W = innerWidth, H = innerHeight;
  const rx = W / 2 - 40, ry = H / 2 - 95;
  const k = 1 / Math.max(Math.abs(Math.cos(a)) / rx, Math.abs(Math.sin(a)) / ry);
  arrowEl.style.display = 'block';
  arrowEl.style.transform = `translate(${W / 2 + Math.cos(a) * k}px, ${H / 2 - Math.sin(a) * k}px)`;
  arrowSvg.style.transform = `rotate(${-a}rad)`;
  const dist = ball.position.length();
  arrowTri.setAttribute('fill', dist < 2.5 ? '#ff4d6d' : '#ffd43b');
  arrowTxt.textContent = behind ? '뒤' : '';
}

// ---------- 메인 루프 ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  update(dt);
  updateArrow();
  renderer.render(scene, camera);
}
function update(dt) {
  updateCamera();
  camera.getWorldDirection(fwd);
  // 휘두르는 속도 (부드럽게)
  tmp.subVectors(fwd, prevFwd).divideScalar(Math.max(dt, 0.001));
  if (tmp.length() > 6) tmp.setLength(6);
  swing.lerp(tmp, 0.35); prevFwd.copy(fwd);
  right.set(1, 0, 0).applyQuaternion(camera.quaternion);
  upv.set(0, 1, 0).applyQuaternion(camera.quaternion);

  if (state === 'serve') {
    ball.position.copy(fwd).multiplyScalar(PAD_D + 1.1);
  } else if (state === 'play') {
    cooldown -= dt;
    const n = 6;
    for (let i = 0; i < n && state === 'play'; i++) step(dt / n);
  } else if (state === 'fall') {
    vel.y -= 9.8 * dt; ball.position.addScaledVector(vel, dt);
    fallT -= dt; if (fallT <= 0) { state = 'dead'; ball.visible = false; loseLife(); }
  }

  // 그림자
  if (room && ball.visible && state !== 'fall') {
    shadow.visible = true;
    shadow.position.set(ball.position.x, -room.hh + 0.02, ball.position.z);
    const ht = ball.position.y + room.hh;
    shadow.material.opacity = Math.max(0.1, 0.5 - ht * 0.05);
    shadow.scale.setScalar(1 + ht * 0.08);
  } else shadow.visible = false;

  // 라켓 반짝
  padFlash = Math.max(0, padFlash - dt * 4);
  padMat.opacity = 0.16 + padFlash * 0.4;

  // 파편
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i];
    q.life -= dt; q.v.y -= 6 * dt;
    q.m.position.addScaledVector(q.v, dt);
    q.m.scale.setScalar(Math.max(q.life / 0.7, 0.01));
    if (q.life <= 0) { scene.remove(q.m); parts.splice(i, 1); }
  }

  if (hintTimer > 0) { hintTimer -= dt; if (hintTimer <= 0) hint(''); }
}
requestAnimationFrame(frame);

// 디버그용
window.__game = { get state() { return state; }, get room() { return room; }, ball, vel, camera, startLevel, tap,
  setLook(y, p) { yaw = y; pitch = p; }, resetLives() { lives = MAX_LIVES; },
  // 시험용: 렌더링 없이 sec초 진행 (aim(공 위치) → 매 프레임 시선 설정)
  sim(sec, aim) { const ev = { hits: 0, miss: 0 }; const l0 = lives;
    for (let t = 0; t < sec && state !== 'clear' && state !== 'over'; t += 1 / 60) {
      if (aim) aim(ball.position); if (state === 'serve') tap();
      const c = cooldown; update(1 / 60); if (cooldown > c + 0.1) ev.hits++; }
    ev.miss = l0 - lives; ev.alive = room.bricks.filter(b => b.alive).length; ev.state = state; return ev; } };
