// Selvedge weave server: turns a battle map into a woven tapestry panel with fal.
// It holds the fal key so the game build never does. No dependencies; Node 18+.
//
//   FAL_KEY=...  node server/weave-server.mjs
//   optional: PORT (8787), FAL_MODEL (fal-ai/flux/dev/image-to-image), STRENGTH (0.72),
//   ALLOW_ORIGINS (a regex; the game's OpenGame pages and localhost by default),
//   PER_HOUR (6 weaves per visitor an hour), PER_DAY (200 weaves in all a day: the most this can spend)
//
// Then build the game with VITE_WEAVE_URL=https://your-host/weave
import http from 'node:http';

const KEY = process.env.FAL_KEY;
const MODEL = process.env.FAL_MODEL || 'fal-ai/flux/dev/image-to-image';
const PORT = Number(process.env.PORT || 8787);
const ORIGINS = new RegExp(process.env.ALLOW_ORIGINS || '^(https://[a-z0-9-]+\\.opengame\\.(gg|io)|http://localhost(:\\d+)?)$');
const PER_HOUR = Number(process.env.PER_HOUR || 6);
const PER_DAY = Number(process.env.PER_DAY || 200);
// spend guards: the key is ours, so the endpoint must never be an open tap
const seen = new Map(); // ip -> timestamps in the last hour
let day = new Date().toISOString().slice(0, 10);
let today = 0;
function allowed(ip) {
  const d = new Date().toISOString().slice(0, 10);
  if (d !== day) {
    day = d;
    today = 0;
  }
  if (today >= PER_DAY) return 'The loom is resting for today.';
  const now = Date.now();
  const list = (seen.get(ip) || []).filter((t) => now - t < 3600_000);
  if (list.length >= PER_HOUR) return 'Too many panels this hour.';
  list.push(now);
  seen.set(ip, list);
  today++;
  return null;
}
const STRENGTH = Number(process.env.STRENGTH || 0.72);
if (!KEY) console.warn('FAL_KEY is not set: every request will be answered 503 and the game keeps its own panels.');

const PROMPT = (title, won) =>
  `A medieval wool tapestry panel in the style of the Bayeux Tapestry and the Lady and the Unicorn, ` +
  `showing a battle seen from above: blue and red armies of embroidered soldiers marching along long couched threads, ` +
  `round-leaved woods, a winding river, golden castles flying banners, cut threads curling loose. ` +
  `Woad blue, madder red, weld yellow, walnut brown on undyed wool, visible weave texture, hand-stitched, ` +
  `raised wool stitches you could touch, every line couched in thick yarn, soldiers as tiny stitched figures. ` +
  `${won ? 'The blue host is victorious.' : 'The red host is victorious.'} The battle "${title}". ` +
  `No text, no letters, no words, no writing anywhere.`;

const send = (res, code, body) => {
  const origin = res.origin;
  const h = { 'content-type': 'application/json', 'access-control-allow-headers': 'content-type', vary: 'origin' };
  if (origin) h['access-control-allow-origin'] = origin;
  res.writeHead(code, h);
  res.end(JSON.stringify(body));
};

http
  .createServer(async (req, res) => {
    const o = String(req.headers.origin || '');
    const origin = ORIGINS.test(o) ? o : '';
    res.origin = origin; // per request: requests overlap while fal works
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, today, cap: PER_DAY });
    if (req.method === 'OPTIONS') return send(res, origin ? 204 : 403, {});
    if (req.method !== 'POST') return send(res, 405, { error: 'POST a battle map' });
    if (!origin) return send(res, 403, { error: 'not from the game' });
    if (!KEY) return send(res, 503, { error: 'no fal key' });
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const no = allowed(ip);
    if (no) return send(res, 429, { error: no });
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 3_000_000) return send(res, 413, { error: 'too large' });
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(res, 400, { error: 'bad json' });
    }
    if (typeof body.image !== 'string' || !body.image.startsWith('data:image/jpeg;base64,')) return send(res, 400, { error: 'image must be a JPEG data URL' });
    const title = String(body.title || 'A battle').slice(0, 60).replace(/[^\w ,.'-]/g, '');
    try {
      const r = await fetch(`https://fal.run/${MODEL}`, {
        method: 'POST',
        headers: { authorization: `Key ${KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ image_url: body.image, prompt: PROMPT(title, !!body.won), strength: STRENGTH, num_inference_steps: 28, image_size: { width: 960, height: 600 } }),
      });
      if (!r.ok) return send(res, 502, { error: `fal answered ${r.status}` });
      const j = await r.json();
      const url = j?.images?.[0]?.url;
      if (!url) return send(res, 502, { error: 'fal sent no image' });
      console.log(`woven ${new Date().toISOString()} today ${today} of ${PER_DAY} (about $0.03 each)`);
      return send(res, 200, { image: url });
    } catch (e) {
      return send(res, 502, { error: String(e).slice(0, 200) });
    }
  })
  .listen(PORT, () => console.log(`weave server on :${PORT}, model ${MODEL}`));
