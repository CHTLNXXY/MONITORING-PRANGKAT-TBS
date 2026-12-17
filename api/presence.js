// SiMoST - indikator "siapa yang sedang online" (Vercel Serverless Function)
// Letakkan file ini di folder /api pada repo SiMoST (sejajar dengan api/auth, api/state).
// Penyimpanan: Upstash Redis / Vercel KV bila env tersedia
//   (KV_REST_API_URL + KV_REST_API_TOKEN, atau UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN).
// Tanpa env itu tetap jalan memakai memori, tetapi hasilnya bisa tidak lengkap di Vercel
// karena tiap instance punya memori sendiri.
const TTL_MS = 60 * 1000;           // dianggap offline bila tidak ada heartbeat 60 detik
const KEY = 'simost:presence';
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const mem = globalThis.__simostPresence || (globalThis.__simostPresence = new Map());

async function redis(cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').slice(0, n);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const now = Date.now();
  const sid = clean(body.sid, 40);
  const entry = sid ? { sid, name: clean(body.name, 60) || 'Pengguna', app: clean(body.app, 10), t: now } : null;
  try {
    let list = [];
    if (URL_ && TOK) {
      if (req.method === 'POST' && entry) {
        if (body.leave) await redis(['HDEL', KEY, sid]);
        else await redis(['HSET', KEY, sid, JSON.stringify(entry)]);
      }
      const flat = (await redis(['HGETALL', KEY])) || [];
      const stale = [];
      for (let i = 0; i < flat.length; i += 2) {
        let p = null; try { p = JSON.parse(flat[i + 1]); } catch (e) {}
        if (p && now - p.t < TTL_MS) list.push(p); else stale.push(flat[i]);
      }
      if (stale.length) await redis(['HDEL', KEY, ...stale]);
    } else {
      if (req.method === 'POST' && entry) { if (body.leave) mem.delete(sid); else mem.set(sid, entry); }
      for (const [k, p] of mem) { if (now - p.t < TTL_MS) list.push(p); else mem.delete(k); }
    }
    res.status(200).json({ online: list, storage: URL_ && TOK ? 'redis' : 'memory' });
  } catch (e) {
    res.status(500).json({ error: 'presence: ' + e.message });
  }
};
