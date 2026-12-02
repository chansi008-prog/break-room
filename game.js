import * as THREE from 'three';

// ---------- 기본 설정 ----------
const BALL_R = 0.12;      // 공 반지름 (m)
const BODY_R = 0.45;      // 내 몸 판정 반지름
const PAD_D = 0.9;        // 눈에서 라켓까지 거리
let BW = 1.1, BH = 0.55, BD = 0.3; // 벽돌 크기 (방이 크면 buildRoom 에서 키움)
const HOLE_R = 0.75;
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
let padHalfW = 0.3, padHalfH = 0.2, basePadW = 0.3, basePadH = 0.2, padFlash = 0;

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
  basePadW = Math.min(visW * 0.32, 0.42);
  basePadH = Math.min(visH * 0.2, basePadW * 0.72);
  padHalfW = basePadW; padHalfH = basePadH;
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
// 방 모양: size = 가운데서 벽까지 거리(m)
const SHAPES = [
  { name: '정육면체 방', make: s => ({ poly: rect(s, s), h: s * 1.7 }) },
  { name: '육각 방', make: s => ({ poly: regular(6, s * 1.12, Math.PI / 6), h: s * 1.6 }) },
  { name: '긴 복도', make: s => ({ poly: rect(s * 0.75, s * 1.6), h: s * 1.4 }) },
  { name: '팔각 방', make: s => ({ poly: regular(8, s * 1.06, Math.PI / 8), h: s * 1.3 }) },
  { name: '오각 탑', make: s => ({ poly: regular(5, s * 1.2, -Math.PI / 2), h: s * 2.2 }) },
];
// 3분 도전: 방을 깰수록 조금씩 좁아지고, 벽돌이 늘고, 공이 빨라짐
function timedDef(i) {
  const shape = SHAPES[i % SHAPES.length];
  const size = Math.max(3.4, 4.6 - i * 0.15);
  return {
    name: shape.name, ...shape.make(size),
    bricks: Math.min(12 + i * 3, 36), holes: i >= 4 ? 2 : (i >= 2 ? 1 : 0),
    speed: Math.min(4.2 + i * 0.2, 6), hard: i >= 3 ? i - 1 : 0,
  };
}
// 연습 모드: 고른 설정 그대로 (모양만 바뀜)
const PRACTICE = {
  size: { '작게': 3, '보통': 4.5, '크게': 6 },
  bricks: { '10': 10, '20': 20, '30': 30, '40': 40 },
  speed: { '느리게': 3.2, '보통': 4.2, '빠르게': 5.5 },
  items: { '켜기': true, '끄기': false },
};
let cfg = { size: '보통', bricks: '20', speed: '보통', items: '켜기' };
try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem('breakroom-practice') || '{}') }; } catch (e) {}
function practiceDef(i) {
  const shape = SHAPES[i % SHAPES.length];
  return {
    name: shape.name, ...shape.make(PRACTICE.size[cfg.size]),
    bricks: PRACTICE.bricks[cfg.bricks], holes: 0, speed: PRACTICE.speed[cfg.speed], hard: 0,
  };
}
let mode = 'timed'; // 'timed' | 'practice'
const levelDef = i => mode === 'practice' ? practiceDef(i) : timedDef(i);
const itemsOn = () => mode === 'timed' || PRACTICE.items[cfg.items];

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
const GAME_TIME = 180;           // 3분 도전 시간(초)
const MISS_PENALTY = 5;          // 놓치면 줄어드는 시간(초)
const CLEAR_BONUS = 300;         // 방 하나 다 깨면 보너스
let state = 'menu', levelIdx = 0, score = 0, levelStartScore = 0;
let timeLeft = GAME_TIME, roomsCleared = 0, missCount = 0;
let cooldown = 0, fallT = 0, bounces = 0, hintTimer = 0, serveT = 0, clearT = 0, lastTick = 0;
const fwd = V(), right = V(), upv = V(), prev = V(), prevFwd = V(0, 0, -1), swing = V();
const playing = () => ['serve', 'play', 'fall'].includes(state);

let ctrlPref = 'sensor';
try { ctrlPref = localStorage.getItem('breakroom-ctrl') || 'sensor'; } catch (e) {}

// 기록: 3분 도전만, 이 기기에 상위 5개 {score, rooms, date}
let records = [];
try { records = JSON.parse(localStorage.getItem('breakroom-rec3') || '[]'); } catch (e) {}
const bestRec = () => records[0] || null;
function recordRun() {
  if (mode !== 'timed' || score <= 0) return -1;
  const d = new Date();
  const rec = { score, rooms: roomsCleared, date: `${d.getMonth() + 1}/${d.getDate()}` };
  records.push(rec);
  records.sort((a, b) => b.score - a.score);
  records = records.slice(0, 5);
  try { localStorage.setItem('breakroom-rec3', JSON.stringify(records)); } catch (e) {}
  return records.indexOf(rec);
}

const fmtTime = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function hud() {
  $('hLevel').textContent = mode === 'practice' ? '연습' : `방 ${levelIdx + 1}`;
  $('hBricks').textContent = `벽돌 ${room ? room.bricks.filter(b => b.alive).length : 0}`;
  $('hTime').style.display = mode === 'timed' ? '' : 'none';
  $('hTime').textContent = fmtTime(timeLeft);
  $('hTime').classList.toggle('warn', timeLeft <= 30);
  $('hScore').textContent = `${score.toLocaleString()}점`;
}
function hint(text, sec = 0) {
  $('hint').textContent = text; $('hint').classList.toggle('show', !!text); hintTimer = sec;
}

function startLevel(i) {
  levelIdx = i; levelStartScore = score;
  const def = levelDef(i);
  buildRoom(def);
  speed = def.speed;
  clearBalloons(); fx.bomb = false; balloonT = rnd(4, 7);
  serve();
  hud();
  hint(i === 0 && mode === 'timed' ? '3분 동안 최대한 많이! · 탭해서 발사' : `${def.name} · 탭해서 발사`, 0);
}
function serve() {
  state = 'serve'; cooldown = 0; bounces = 0; serveT = 0;
  ball.visible = true;
}
function tap() {
  if (state !== 'serve') return;
  camera.getWorldDirection(fwd);
  ball.position.copy(fwd).multiplyScalar(PAD_D + 1.1);
  vel.copy(fwd).multiplyScalar(curSpeed());
  state = 'play'; cooldown = 0.3;
  hint('');
  tone(330, 0.1, 'triangle', 0.25);
}
function miss() {
  missCount++;
  tone(400, 0.5, 'sawtooth', 0.15, 0, 90); buzz([60, 40, 60]);
  fx.bomb = false;
  if (mode === 'timed') {
    timeLeft = Math.max(0, timeLeft - MISS_PENALTY);
    popCenter(`-${MISS_PENALTY}초`, '#ff6b81');
    if (timeLeft <= 0) { hud(); return timeUp(); }
  }
  serve(); hud();
  hint('놓쳤어요 · 탭해서 발사', 2);
}
function levelClear() {
  state = 'clear'; clearT = 1.6; roomsCleared++;
  const bonus = mode === 'timed' ? CLEAR_BONUS : 0;
  score += bonus; hud();
  ball.visible = false; clearBalloons();
  [523, 659, 784, 1046].forEach((f, k) => setTimeout(() => tone(f, 0.18, 'triangle', 0.2), k * 110));
  popCenter(bonus ? `방 클리어! +${bonus}` : '방 클리어!', '#ffd43b');
}
function timeUp() {
  state = 'over'; ball.visible = false; clearBalloons();
  [784, 659, 523, 392].forEach((f, k) => setTimeout(() => tone(f, 0.2, 'triangle', 0.2), k * 130));
  const rank = recordRun();
  const top = rank === 0 ? '<div class="new">새 최고 기록!</div>' : (rank > 0 ? `<p>내 기록 ${rank + 1}위</p>` : '');
  const run = { score, rooms: roomsCleared };
  overlay(`<h2>시간 끝!</h2><p>방 ${roomsCleared}개 클리어</p><div class="big">${score.toLocaleString()}점</div>${top}<div id="rankBox"></div>`, [
    { label: '다시 도전', primary: true, fn: () => begin('timed') },
    { label: '🏆 랭킹 보기', fn: () => showRanking('d') },
    { label: '나가기', fn: () => home() },
  ], bestRec() ? `최고 기록 ${bestRec().score.toLocaleString()}점` : '');
  if (run.score > 0) rankResult(run);
}

// ---------- 온라인 랭킹 ----------
let myName = '';
try { myName = localStorage.getItem('breakroom-name') || ''; } catch (e) {}
const rankMod = () => import('./rank.js');
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cleanName = t => t.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 12);
const PERIOD = { d: '오늘', w: '이번 주', all: '전체' };
const nameForm = (btn) => `<div class="nameRow"><input id="nameIn" maxlength="12" placeholder="랭킹에 쓸 이름" value="${esc(myName)}" autocomplete="off"><button type="button" id="nameOk">${btn}</button></div>`;
function bindName(after) {
  const inp = $('nameIn'), ok = $('nameOk');
  if (!inp) return;
  const go = () => {
    const n = cleanName(inp.value);
    if (!n) { inp.focus(); return; }
    myName = n; try { localStorage.setItem('breakroom-name', n); } catch (e) {}
    inp.blur(); after(n);
  };
  ok.onclick = go;
  inp.onkeydown = e => { if (e.key === 'Enter') go(); };
}
function rankResult(run) {
  const box = $('rankBox');
  if (!box) return;
  if (!myName) {
    box.innerHTML = `<p class="rk-note">이름을 정하면 전체 랭킹에 올라가요</p>` + nameForm('올리기');
    bindName(() => rankResult(run));
    return;
  }
  box.innerHTML = `<p class="rk-note">랭킹에 올리는 중…</p>`;
  rankMod().then(m => m.submit(myName, run.score, run.rooms)).then(r => {
    if (!$('rankBox')) return;
    const cell = k => `<div><span>${PERIOD[k]}</span><b>${r[k] ? r[k] + '위' : '100위 밖'}</b></div>`;
    $('rankBox').innerHTML = `<div class="rk-mine">${cell('d')}${cell('w')}${cell('all')}</div>`;
  }).catch(() => {
    if ($('rankBox')) $('rankBox').innerHTML = `<p class="rk-note">인터넷 연결이 없어 랭킹에 못 올렸어요</p>`;
  });
}
let rankPeriod = 'd';
function showRanking(period = rankPeriod) {
  rankPeriod = period;
  toMenu();
  overlay(`<h2>🏆 랭킹</h2><p>3분 도전 · 게임하는 모든 사람</p>`
    + segRow('', 'rk', [['d', '오늘'], ['w', '이번 주'], ['all', '전체']], period)
    + `<div id="rkList" class="rk-list"><p class="rk-note">불러오는 중…</p></div>`
    + `<div id="rankBox" class="rk-name">${myName ? `<span>내 이름 <b>${esc(myName)}</b></span><button type="button" id="nameEdit">바꾸기</button>` : ''}</div>`, [
    { label: '돌아가기', primary: true, fn: () => home() },
    ...(records.length ? [{ label: '내 기록 (이 기기)', fn: showRecords }] : []),
  ], '하루는 밤 12시, 주는 월요일에 새로 시작해요');
  const edit = $('nameEdit');
  if (edit) edit.onclick = () => {
    $('rankBox').innerHTML = nameForm('저장');
    $('nameIn').focus();
    bindName(n => rankMod().then(m => m.rename(n)).catch(() => {}).then(() => { if (rankPeriod === period) showRanking(period); }));
  };
  rankMod().then(m => m.board(period)).then(({ list, me }) => {
    const box = $('rkList');
    if (!box || rankPeriod !== period) return;
    if (!list.length) { box.innerHTML = `<p class="rk-note">아직 아무도 없어요. 첫 번째 주인공이 되어 보세요!</p>`; return; }
    let prev = null, rk = 0;
    box.innerHTML = '<ol class="recs">' + list.map((e, i) => {
      if (e.s !== prev) { rk = i + 1; prev = e.s; }
      return `<li class="${e.uid === me ? 'me' : ''}"><span class="rk">${rk}</span><span class="nm">${esc(e.n)}</span><span class="sc">${e.s.toLocaleString()}</span><span class="lv">방 ${e.r}</span></li>`;
    }).join('') + '</ol>';
    const mine = box.querySelector('.me');
    if (mine) mine.scrollIntoView({ block: 'nearest' });
  }).catch(() => {
    if ($('rkList') && rankPeriod === period) $('rkList').innerHTML = `<p class="rk-note">인터넷에 연결되면 볼 수 있어요</p>`;
  });
}

// 일시정지 / 나가기
let pausedFrom = null;
function pause() {
  if (!playing() && state !== 'clear') return;
  pausedFrom = state; state = 'paused';
  const btns = [{ label: '계속하기', primary: true, fn: resume }];
  if (mode === 'practice') btns.push({ label: '설정 바꾸기', fn: practiceMenu });
  btns.push({ label: '처음부터 다시', fn: () => begin(mode) });
  btns.push({ label: '나가기', fn: () => home() });
  overlay(`<h2>잠깐 멈춤</h2><p>${mode === 'timed' ? `남은 시간 ${fmtTime(timeLeft)} · ` : '연습 · '}${score.toLocaleString()}점</p>`,
    btns, mode === 'timed' ? '중간에 나가면 기록은 남지 않아요' : '');
}
function resume() {
  if (state !== 'paused') return;
  state = pausedFrom; last = performance.now();
  if (state === 'serve') hint('탭해서 발사', 2);
}
$('pauseBtn').onclick = e => { e.stopPropagation(); pause(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function showRecords() {
  toMenu();
  const rows = records.length ? records.map((r, i) =>
    `<li><span class="rk">${i + 1}</span><span class="sc">${r.score.toLocaleString()}점</span><span class="lv">방 ${r.rooms}개 · ${r.date}</span></li>`).join('')
    : '<p>아직 기록이 없어요</p>';
  overlay(`<h2>내 기록</h2><p>3분 도전</p><ol class="recs">${rows}</ol>`, [{ label: '🏆 랭킹', primary: true, fn: () => showRanking() }, { label: '처음 화면', fn: () => home() }], '이 기기에만 저장돼요');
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
  // 선택 버튼 줄 (.seg): 누르면 바로 저장
  card.querySelectorAll('.seg').forEach(seg => seg.querySelectorAll('button').forEach(btn => {
    btn.onclick = () => {
      seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === btn));
      const k = seg.dataset.key, v = btn.dataset.v;
      if (k === 'rk') return showRanking(v);
      if (k === 'ctrl') { ctrlPref = v; try { localStorage.setItem('breakroom-ctrl', v); } catch (e) {} }
      else { cfg[k] = v; try { localStorage.setItem('breakroom-practice', JSON.stringify(cfg)); } catch (e) {} }
    };
  }));
  $('overlay').classList.add('show');
}
const segRow = (label, key, opts, cur) =>
  `<div class="row">${label ? `<span>${label}</span>` : ''}<div class="seg" data-key="${key}">${opts.map(([v, t]) =>
    `<button type="button" data-v="${v}" class="${v === cur ? 'on' : ''}">${t}</button>`).join('')}</div></div>`;

async function begin(m) {
  mode = m;
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {}
  startMusic();
  try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {}
  let c = ctrlPref;
  if (c === 'sensor') {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') c = 'drag';
      }
    } catch (e) { c = 'drag'; }
  }
  control = c; needRecenter = true;
  for (const id of ['recenter', 'pauseBtn', 'musicBtn']) $(id).style.display = 'block';
  $('hud').style.display = 'flex';
  $('turnFix').style.display = c === 'sensor' ? 'block' : 'none';
  score = 0; timeLeft = GAME_TIME; roomsCleared = 0; missCount = 0;
  fx.x2 = fx.big = fx.slow = 0; fx.bomb = false;
  startLevel(0);
  if (c === 'sensor') setTimeout(() => {
    if (!lastOri) { control = 'drag'; $('turnFix').style.display = 'none'; hint('센서가 없어 손가락으로 돌리는 방식으로 바꿨어요', 3); }
  }, 1200);
}

function toMenu() {
  state = 'menu'; ball.visible = false; hint(''); clearBalloons();
  for (const id of ['pauseBtn', 'recenter', 'turnFix', 'hud', 'musicBtn']) $(id).style.display = 'none';
  $('fx').innerHTML = '';
}
function home(msg = '') {
  toMenu();
  if (!room) buildRoom(levelDef(0));
  const b = bestRec();
  const bestLine = b ? `<div class="bestline">최고 기록 <b>${b.score.toLocaleString()}점</b> · 방 ${b.rooms}개</div>` : '';
  overlay(`<h1>깨방</h1><div class="en">BREAK ROOM</div>${msg ? `<div class="new">${msg}</div>` : ''}${bestLine}`
    + `<p>3분 동안 사방의 벽돌을 최대한 많이 깨세요.<br>폰을 공 쪽으로 겨누면 화면 가운데 라켓으로 받아쳐요.</p>`
    + segRow('조작', 'ctrl', [['sensor', '폰 돌리기'], ['drag', '손가락']], ctrlPref), [
    { label: '3분 도전', primary: true, fn: () => begin('timed') },
    { label: '연습 모드', fn: practiceMenu },
    { label: '🏆 랭킹', fn: () => showRanking() },
  ], '서서, 주변이 넓은 곳에서 하세요 · v5');
}
function practiceMenu() {
  state = state === 'paused' ? 'menu' : state;
  overlay(`<h2>연습 모드</h2><p>시간 제한 없이 마음대로 맞춰 보세요</p>`
    + segRow('방 크기', 'size', Object.keys(PRACTICE.size).map(k => [k, k]), cfg.size)
    + segRow('벽돌 수', 'bricks', Object.keys(PRACTICE.bricks).map(k => [k, k]), cfg.bricks)
    + segRow('공 속도', 'speed', Object.keys(PRACTICE.speed).map(k => [k, k]), cfg.speed)
    + segRow('아이템', 'items', Object.keys(PRACTICE.items).map(k => [k, k]), cfg.items), [
    { label: '연습 시작', primary: true, fn: () => begin('practice') },
    { label: '돌아가기', fn: () => home() },
  ]);
}

// ---------- 배경음악 (파일 없이 직접 합성) ----------
let musicOn = true;
try { musicOn = localStorage.getItem('breakroom-music') !== 'off'; } catch (e) {}
const music = { gain: null, next: 0, step: 0, timer: null, noise: null };
const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
const PROG = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
const musicTempo = () => (mode === 'timed' && timeLeft <= 30) ? 150 : 118; // 마지막 30초는 빠르게
function startMusic() {
  if (!actx || music.timer) return;
  music.gain = actx.createGain(); music.gain.gain.value = 0; music.gain.connect(actx.destination);
  const len = Math.floor(actx.sampleRate * 0.1), buf = actx.createBuffer(1, len, actx.sampleRate);
  const d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  music.noise = buf; music.next = actx.currentTime + 0.1; music.step = 0;
  music.timer = setInterval(scheduleMusic, 25);
}
function voice(type, freq, t, dur, vol) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(music.gain); o.start(t); o.stop(t + dur + 0.02);
  return o;
}
function scheduleMusic() {
  const on = musicOn && (playing() || state === 'clear');
  music.gain.gain.setTargetAtTime(on ? 0.32 : 0, actx.currentTime, 0.15);
  const spb = 60 / musicTempo() / 4; // 16분음표
  while (music.next < actx.currentTime + 0.12) {
    const t = music.next, s = music.step % 16, ch = PROG[Math.floor(music.step / 16) % 4];
    if (on) {
      if (s % 4 === 0) voice('sine', 120, t, 0.18, 0.9).frequency.exponentialRampToValueAtTime(40, t + 0.15); // 쿵
      if (s % 4 === 2) { // 칙
        const n = actx.createBufferSource(), g = actx.createGain(), f = actx.createBiquadFilter();
        n.buffer = music.noise; f.type = 'highpass'; f.frequency.value = 7000;
        g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        n.connect(f); f.connect(g); g.connect(music.gain); n.start(t); n.stop(t + 0.06);
      }
      if (s % 2 === 0) voice('triangle', NOTE(ch[0] - 12), t, spb * 1.8, 0.4);      // 베이스
      if (s % 2 === 1) voice('square', NOTE(ch[[0, 1, 2, 1][(s >> 1) % 4]] + 12), t, spb * 0.9, 0.05); // 반짝이는 분산화음
    }
    music.next += spb; music.step++;
  }
}
const musicIcon = () => { $('musicBtn').textContent = musicOn ? '♪' : '♪̸'; $('musicBtn').classList.toggle('off', !musicOn); };
$('musicBtn').onclick = e => {
  e.stopPropagation(); musicOn = !musicOn; musicIcon();
  try { localStorage.setItem('breakroom-music', musicOn ? 'on' : 'off'); } catch (err) {}
};
musicIcon();

// ---------- 아이템 풍선 ----------
const ITEMS = [
  { id: 'x2', label: '×2', desc: '점수 2배!', color: '#f06595', dur: 10 },
  { id: 'time', label: '+10초', desc: '+10초!', color: '#40c057', timedOnly: true },
  { id: 'big', label: '큰 라켓', desc: '라켓 크게!', color: '#15aabf', dur: 10 },
  { id: 'bomb', label: '폭탄', desc: '다음 벽돌 펑!', color: '#fd7e14' },
  { id: 'slow', label: '느린 공', desc: '공 느리게!', color: '#7950f2', dur: 8 },
];
const fx = { x2: 0, big: 0, slow: 0, bomb: false };
const balloons = [];
let balloonT = 6;
const BALLOON_R = 0.5;
const balloonGeo = new THREE.SphereGeometry(BALLOON_R, 24, 18);
const curSpeed = () => speed * (fx.slow > 0 ? 0.65 : 1);
function labelSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 112;
  const g = c.getContext('2d');
  g.fillStyle = color; g.beginPath();
  if (g.roundRect) g.roundRect(8, 8, 240, 96, 40); else g.rect(8, 8, 240, 96);
  g.fill();
  g.font = '800 58px Pretendard, -apple-system, "Apple SD Gothic Neo", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(text, 128, 60);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
  s.scale.set(1.1, 0.48, 1);
  return s;
}
function spawnBalloon() {
  const list = ITEMS.filter(it => !(it.timedOnly && mode !== 'timed'));
  const it = list[Math.floor(Math.random() * list.length)];
  for (let tries = 0; tries < 60; tries++) {
    const p = V(rnd(-8, 8), rnd(-room.hh + 1.3, room.hh - 1.3), rnd(-8, 8));
    if (p.length() < 3.2 || !insidePoly(room.planes, p.x, p.z, 1.3)) continue;
    const g = new THREE.Group();
    const body = new THREE.Mesh(balloonGeo, new THREE.MeshStandardMaterial({ color: it.color, emissive: it.color, emissiveIntensity: 0.3, transparent: true, opacity: 0.9, roughness: 0.25 }));
    const spr = labelSprite(it.label, it.color); spr.position.y = 0.88;
    const str = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0, -BALLOON_R, 0), V(0.05, -BALLOON_R - 0.5, 0)]),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
    g.add(body, spr, str); g.position.copy(p); scene.add(g);
    balloons.push({ g, body, spr, str, it, base: p, vel: V(rnd(-.35, .35), 0, rnd(-.35, .35)), life: 15, t: rnd(0, 6) });
    tone(660, 0.12, 'sine', 0.12, panOf(p)); tone(990, 0.12, 'sine', 0.08, panOf(p));
    return;
  }
}
function removeBalloon(i) {
  const b = balloons[i];
  scene.remove(b.g);
  b.body.material.dispose(); b.spr.material.map.dispose(); b.spr.material.dispose();
  b.str.geometry.dispose(); b.str.material.dispose();
  balloons.splice(i, 1);
}
function clearBalloons() { while (balloons.length) removeBalloon(0); }
function updateBalloons(dt) {
  if (state === 'play' && itemsOn()) {
    balloonT -= dt;
    if (balloonT <= 0) { if (balloons.length < 2) spawnBalloon(); balloonT = rnd(9, 13); }
  }
  for (let i = balloons.length - 1; i >= 0; i--) {
    const b = balloons[i];
    b.t += dt;
    if (playing()) {
      b.life -= dt;
      b.base.addScaledVector(b.vel, dt);
      if (!insidePoly(room.planes, b.base.x, b.base.z, 1.2)) { b.vel.negate(); b.base.addScaledVector(b.vel, dt * 2); }
      if (Math.hypot(b.base.x, b.base.z) < 2.8) { b.vel.set(b.base.x, 0, b.base.z).setLength(0.35); }
    }
    b.g.position.set(b.base.x, b.base.y + Math.sin(b.t * 1.8) * 0.25, b.base.z);
    b.body.material.opacity = b.life < 3 ? (Math.sin(b.t * 14) > 0 ? 0.9 : 0.25) : 0.9;
    if (b.life <= 0) removeBalloon(i);
  }
}
function hitBalloons(p) {
  for (let i = balloons.length - 1; i >= 0; i--) {
    if (balloons[i].g.position.distanceTo(p) < BALLOON_R + BALL_R + 0.08) popBalloon(i);
  }
}
function popBalloon(i) {
  const b = balloons[i], it = b.it, pos = b.g.position.clone();
  burst(pos, new THREE.MeshBasicMaterial({ color: it.color }));
  popScore(pos, it.desc, it.color);
  tone(880, 0.15, 'triangle', 0.25, panOf(pos)); setTimeout(() => tone(1320, 0.2, 'triangle', 0.2), 90);
  buzz(30);
  if (it.id === 'time') { timeLeft += 10; hud(); }
  else if (it.id === 'bomb') fx.bomb = true;
  else { fx[it.id] = it.dur; if (it.id === 'slow' && state === 'play') vel.setLength(curSpeed()); }
  removeBalloon(i);
}
const FX_LABEL = { x2: ['×2', '#f06595'], big: ['큰 라켓', '#15aabf'], slow: ['느린 공', '#7950f2'] };
let fxHtml = '';
function updateFx(dt) {
  if (playing()) for (const k of ['x2', 'big', 'slow']) if (fx[k] > 0) {
    fx[k] -= dt;
    if (fx[k] <= 0) { fx[k] = 0; if (k === 'slow' && state === 'play') vel.setLength(curSpeed()); }
  }
  const big = fx.big > 0 ? 1.6 : 1;
  padHalfW = basePadW * big; padHalfH = basePadH * big;
  paddle.scale.set(padHalfW * 2, padHalfH * 2, 1);
  ball.material.emissive.setHex(fx.bomb ? 0xff2200 : 0xffa400);
  ball.material.emissiveIntensity = fx.bomb ? 0.9 : 0.35;
  let h = Object.keys(FX_LABEL).filter(k => fx[k] > 0)
    .map(k => `<span style="background:${FX_LABEL[k][1]}">${FX_LABEL[k][0]} ${Math.ceil(fx[k])}</span>`).join('');
  if (fx.bomb) h += '<span style="background:#fd7e14">폭탄 준비</span>';
  if (h !== fxHtml) { fxHtml = h; $('fx').innerHTML = h; }
}
function breakBrick(b) {
  b.alive = false; b.mesh.visible = false;
  burst(b.c, b.mesh.material[0]);
  const pts = b.kind.pts * (fx.x2 > 0 ? 2 : 1);
  score += pts;
  popScore(b.c, '+' + pts, fx.x2 > 0 ? '#f06595' : b.kind.css);
}
function explode(center) {
  fx.bomb = false;
  tone(90, 0.5, 'sawtooth', 0.3, 0, 40); buzz([40, 30, 80]);
  for (const o of room.bricks) if (o.alive && o.c.distanceTo(center) < 3) breakBrick(o);
}
function popCenter(text, color) {
  const el = document.createElement('div');
  el.className = 'pop big'; el.textContent = text; el.style.color = color;
  el.style.left = '50%'; el.style.top = '38%';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

// 튕긴 뒤 방향을 나 쪽으로 조금 꺾음.
// 라켓에 맞은 뒤 튕긴 횟수가 늘수록 더 강하게 → 몇 번 안에 꼭 돌아옴
const STEER = [0.02, 0.1, 0.25, 0.5, 0.8, 1];
function steer() {
  const k = STEER[Math.min(bounces, STEER.length - 1)];
  bounces++;
  tmp.set(rnd(-.25, .25), rnd(-.2, .2), rnd(-.25, .25)).sub(ball.position).normalize();
  vel.normalize().lerp(tmp, k).setLength(curSpeed());
}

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
  vel.normalize().lerp(tmp, few ? 0.9 : 0.55).setLength(curSpeed());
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
        speed = Math.min(speed * 1.02, room.def.speed * 1.4);
        vel.copy(fwd).addScaledVector(right, ox * 0.6).addScaledVector(upv, oy * 0.6).addScaledVector(swing, 0.3).setLength(curSpeed());
        p.copy(fwd).multiplyScalar(PAD_D + BALL_R + 0.02).addScaledVector(right, x).addScaledVector(upv, y);
        assist();
        cooldown = 0.3; padFlash = 1; bounces = 0;
        tone(220, 0.09, 'triangle', 0.35); buzz(25);
        return;
      }
    }
  }

  // 놓침 (내 몸에 닿음)
  if (p.length() < BODY_R) { state = 'dead'; ball.visible = false; miss(); return; }

  // 아이템 풍선 (공은 그대로 지나감)
  if (balloons.length) hitBalloons(p);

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
    if (fx.bomb) {
      explode(b.c);
    } else if (b.hp > 0) {
      b.mesh.material = brickMaterials(b.kind, true);
      tone(900, 0.08, 'square', 0.08, panOf(p));
    } else {
      breakBrick(b);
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

  // 3분 타이머 (마지막 10초는 똑딱)
  if (mode === 'timed' && playing()) {
    const before = Math.ceil(timeLeft);
    timeLeft -= dt;
    const now = Math.ceil(timeLeft);
    if (now !== before) { hud(); if (now <= 10 && now > 0) tone(1000, 0.05, 'square', 0.08); }
    if (timeLeft <= 0) { timeLeft = 0; hud(); timeUp(); return; }
  }

  if (state === 'serve') {
    ball.position.copy(fwd).multiplyScalar(PAD_D + 1.1);
    serveT += dt;
    if (mode === 'timed' && serveT > 4) tap();   // 4초 지나면 자동 발사
  } else if (state === 'play') {
    cooldown -= dt;
    const n = 6;
    for (let i = 0; i < n && state === 'play'; i++) step(dt / n);
  } else if (state === 'fall') {
    vel.y -= 9.8 * dt; ball.position.addScaledVector(vel, dt);
    fallT -= dt; if (fallT <= 0) { state = 'dead'; ball.visible = false; miss(); }
  } else if (state === 'clear') {
    clearT -= dt; if (clearT <= 0) startLevel(levelIdx + 1);
  }

  updateFx(dt);
  if (room) updateBalloons(dt);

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
home();
requestAnimationFrame(frame);

// 디버그·시험용
window.__game = { get state() { return state; }, get room() { return room; }, get score() { return score; },
  get timeLeft() { return timeLeft; }, get rooms() { return roomsCleared; }, get balloons() { return balloons; }, fx,
  ball, vel, camera, startLevel, tap, begin, setMode(m) { mode = m; }, cfg,
  setLook(y, p) { yaw = y; pitch = p; },
  // 렌더링 없이 sec초 진행 (aim(공 위치) → 매 프레임 시선 설정)
  sim(sec, aim) { const ev = { hits: 0 }; const m0 = missCount;
    for (let t = 0; t < sec && state !== 'over' && state !== 'paused'; t += 1 / 60) {
      if (aim) aim(ball.position); if (state === 'serve') tap();
      const c = cooldown; update(1 / 60); if (cooldown > c + 0.1) ev.hits++; }
    ev.miss = missCount - m0; ev.alive = room.bricks.filter(b => b.alive).length; ev.state = state; return ev; } };
