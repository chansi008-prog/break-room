// 깨방 온라인 랭킹 (3분 도전 점수)
// 저장 위치: br/all/{uid}, br/w/{주}/{uid}, br/d/{날짜}/{uid}  값 = { n: 이름, s: 점수, r: 방 수, at: 서버 시각 }
// 기기마다 익명 아이디(로그인 없음). 점수는 더 높을 때만 바뀐다 (규칙에서도 막는다).
// 주소에 ?test=1 이 있으면 서버 대신 이 브라우저에만 저장하는 테스트 모드.
import { firebaseConfig } from './config.js';

const TOP = 100;
const KST = 9 * 3600 * 1000;
const ymd = t => new Date(t + KST).toISOString().slice(0, 10);
export const keys = (t = Date.now()) => {
  const d = new Date(t + KST), dow = (d.getUTCDay() + 6) % 7; // 월요일 = 0
  return { d: ymd(t), w: ymd(t - dow * 86400000) };
};
const path = (period, k) => period === 'all' ? 'br/all' : `br/${period}/${k[period]}`;

let dbP = null;
function db() {
  if (!dbP) dbP = (new URLSearchParams(location.search).has('test') ? mockDB() : fireDB()).catch(e => { dbP = null; throw e; });
  return dbP;
}

async function fireDB() {
  const V = '10.12.2', base = `https://www.gstatic.com/firebasejs/${V}`;
  const { initializeApp } = await import(`${base}/firebase-app.js`);
  const A = await import(`${base}/firebase-auth.js`);
  const D = await import(`${base}/firebase-database.js`);
  const app = initializeApp(firebaseConfig, 'breakroom');
  const auth = A.getAuth(app);
  await A.signInAnonymously(auth);
  const d = D.getDatabase(app);
  let offset = 0;
  D.onValue(D.ref(d, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  return {
    uid: auth.currentUser.uid,
    now: () => Date.now() + offset,
    get: async p => (await D.get(D.ref(d, p))).val(),
    put: (p, v) => D.set(D.ref(d, p), { ...v, at: D.serverTimestamp() }),
    top: async p => {
      const s = await D.get(D.query(D.ref(d, p), D.orderByChild('s'), D.limitToLast(TOP)));
      const out = []; s.forEach(c => { out.push({ uid: c.key, ...c.val() }); });
      return out;
    },
  };
}

async function mockDB() {
  const K = 'breakroom-mockrank';
  const read = () => { try { return JSON.parse(localStorage.getItem(K) || '{}'); } catch (e) { return {}; } };
  const at = (o, p) => p.split('/').reduce((x, k) => x && x[k], o);
  let uid = sessionStorage.getItem('breakroom-mockuid');
  if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 9); sessionStorage.setItem('breakroom-mockuid', uid); }
  return {
    uid, now: () => Date.now(),
    get: async p => at(read(), p) ?? null,
    put: async (p, v) => {
      const o = read(), ks = p.split('/'); let x = o;
      for (const k of ks.slice(0, -1)) x = x[k] = x[k] || {};
      x[ks.at(-1)] = { ...v, at: Date.now() };
      localStorage.setItem(K, JSON.stringify(o));
    },
    top: async p => Object.entries(at(read(), p) || {}).map(([u, v]) => ({ uid: u, ...v }))
      .sort((a, b) => a.s - b.s).slice(-TOP),
  };
}

// 높은 점수 먼저, 같으면 먼저 낸 사람이 위
const order = list => list.sort((a, b) => b.s - a.s || a.at - b.at);

export async function myId() { return (await db()).uid; }

// 점수 올리기 → { d, w, all } 각 순위 (100위 밖이면 0)
export async function submit(name, score, rooms) {
  const x = await db(), k = keys(x.now()), res = {};
  for (const period of ['d', 'w', 'all']) {
    const p = `${path(period, k)}/${x.uid}`;
    const old = await x.get(p);
    if (!old || score > old.s) await x.put(p, { n: name, s: score, r: rooms });
    else if (old.n !== name) await x.put(p, { n: name, s: old.s, r: old.r });
    const list = order(await x.top(path(period, k)));
    res[period] = list.findIndex(e => e.uid === x.uid) + 1;
  }
  return res;
}

// 순위표 → { list, me }
export async function board(period) {
  const x = await db();
  const list = order(await x.top(path(period, keys(x.now()))));
  return { list, me: x.uid };
}

// 이름 바꾸기: 이미 올라간 점수의 이름도 함께 바꾼다
export async function rename(name) {
  const x = await db(), k = keys(x.now());
  for (const period of ['d', 'w', 'all']) {
    const p = `${path(period, k)}/${x.uid}`, old = await x.get(p);
    if (old && old.n !== name) await x.put(p, { n: name, s: old.s, r: old.r });
  }
}
