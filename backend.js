// 保存先（Cloud Firestore）とのつなぎ役。app.js からは window.claude.use(...) で呼ばれる。
// ボードの鍵は共有リンクの # の後ろだけに入っていて、このリポジトリには書かない。
{
const CONFIG = {
  apiKey: 'AIzaSyA91GjpjYmDw3Jg4M2mWS8EsMR8NeOS0sU', // 公開前提の識別子。アクセス制限は Firestore のルールで行う
  projectId: 'unit-app-98320',
  appId: '1:154707555546:web:803a54a24c416aea8261e3',
};
const SDK = 'https://www.gstatic.com/firebasejs/12.4.0/';
const CHUNK = 900000, MAX_MB = 10;                     // Firestoreは1書類1MBまでなので、PDFは分けて保存する
const params = () => new URLSearchParams(location.hash.slice(1));
const valid = k => /^[A-Za-z0-9]{24,}$/.test(k || '');
let key = params().get('k');
try { if (valid(key)) localStorage.wbKey = key; else key = localStorage.wbKey } catch {}
if (!valid(key)) key = '';

window.BOARD = {
  msg: key ? '' : 'このボードは共有リンクから開いてください。リンクは社内の担当者に確認してください。',
  getView: () => params().get('v') || '',
  setView: v => { const h = `#k=${key}&v=${v}`; if (key && location.hash !== h) location.hash = h },
};

addEventListener('hashchange', () => { const k = params().get('k'); if (valid(k) && k !== key) location.reload() });

let fb;
const connect = () => fb ||= (async () => {
  const [a, f] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-firestore.js')]);
  const fs = f.initializeFirestore(a.initializeApp(CONFIG), { ignoreUndefinedProperties: true });
  return { ...f, fs, at: (...p) => ['boards', key, ...p].join('/') };
})().catch(e => { fb = null; throw e });

async function makeDb() {
  const F = await connect();
  const wrap = r => ({
    id: r.id, set: d => F.setDoc(r, d), update: d => F.updateDoc(r, d), delete: () => F.deleteDoc(r),
    acquire: ({ holder, ttlMs = 30000 }) => F.runTransaction(F.fs, async t => {
      const s = await t.get(r), now = Date.now();
      if (s.exists() && s.data().until > now && s.data().holder !== holder) return { acquired: false };
      t.set(r, { holder, until: now + ttlMs }); return { acquired: true };
    }),
  });
  const pack = s => ({ docs: s.docs.map(d => ({ id: d.id, data: () => d.data() })), metadata: s.metadata });
  return {
    doc: p => wrap(F.doc(F.fs, F.at(p))),
    collection: c => {
      const col = F.collection(F.fs, F.at(c));
      return { doc: () => wrap(F.doc(col)), get: async () => pack(await F.getDocsFromServer(col)),
        onSnapshot: (ok, ng) => F.onSnapshot(col, { includeMetadataChanges: true }, s => ok(pack(s)), ng) };
    },
  };
}

async function makeAssets() {
  const F = await connect(), ref = id => F.doc(F.fs, F.at('blobs', id));
  const each = async (n, fn) => { for (let i = 0; i < n; i += 3) await Promise.all(Array.from({ length: Math.min(3, n - i) }, (_, j) => fn(i + j))) };
  return {
    maxMB: MAX_MB,
    async upload(blob) {
      const id = F.doc(F.collection(F.fs, F.at('blobs'))).id, buf = new Uint8Array(await blob.arrayBuffer()), n = Math.ceil(buf.length / CHUNK);
      if (String.fromCharCode(...buf.slice(0, 1024)).indexOf('%PDF') < 0) throw { code: 'unsupported_type', message: `${blob.name || 'ファイル'} はPDFとして読み取れませんでした` };
      await each(n, i => F.setDoc(ref(`${id}_${i}`), { b: F.Bytes.fromUint8Array(buf.subarray(i * CHUNK, (i + 1) * CHUNK)) }));
      await F.setDoc(ref(id), { n, size: buf.length });
      return { id, sizeBytes: buf.length };
    },
    async read(id, on) {
      const m = (await F.getDoc(ref(id))).data(); if (!m) throw Error('missing');
      const out = new Uint8Array(m.size); let done = 0;
      await each(m.n, async i => { const s = await F.getDoc(ref(`${id}_${i}`)); out.set(s.data().b.toUint8Array(), i * CHUNK); on?.(++done / m.n) });
      return out;
    },
    async delete(id) {
      const m = (await F.getDoc(ref(id))).data(); if (!m) return;
      await each(m.n, i => F.deleteDoc(ref(`${id}_${i}`))); await F.deleteDoc(ref(id));
    },
  };
}

const downloads = { async save({ filename, data }) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
} };
const made = {};
window.claude = { use: async n => {
  if (!key) return null;
  if (n === 'downloads') return downloads;
  if (n === 'user') return { can: async () => true };
  if (n === 'db') return made.db ||= makeDb();
  if (n === 'assets') return made.assets ||= makeAssets();
  return null;
} };
}
