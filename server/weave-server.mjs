// Selvedge weave server: turns a battle map into a woven tapestry panel with fal.
// It holds the fal key so the game build never does. No dependencies; Node 18+.
//
//   FAL_KEY=...  node server/weave-server.mjs
//   optional: PORT (8787), FAL_MODEL (fal-ai/flux/dev/image-to-image), ALLOW_ORIGIN (*), STRENGTH (0.55)
//
// Then build the game with VITE_WEAVE_URL=https://your-host/weave
import http from 'node:http';

const KEY = process.env.FAL_KEY;
const MODEL = process.env.FAL_MODEL || 'fal-ai/flux/dev/image-to-image';
const PORT = Number(process.env.PORT || 8787);
const ORIGIN = process.env.ALLOW_ORIGIN || '*';
const STRENGTH = Number(process.env.STRENGTH || 0.55);
if (!KEY) console.warn('FAL_KEY is not set: every request will be answered 503 and the game keeps its own panels.');

const PROMPT = (title, won) =>
  `A medieval wool tapestry panel in the style of the Bayeux Tapestry and the Lady and the Unicorn, ` +
  `showing a battle seen from above: blue and red armies of embroidered soldiers marching along long couched threads, ` +
  `round-leaved woods, a winding river, golden castles flying banners, cut threads curling loose. ` +
  `Woad blue, madder red, weld yellow, walnut brown on undyed wool, visible weave texture, hand-stitched, ` +
  `a decorated border, an inscription band at the top. Titled "${title}". ${won ? 'The blue host is victorious.' : 'The red host is victorious.'}`;

const send = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': ORIGIN, 'access-control-allow-headers': 'content-type' });
  res.end(JSON.stringify(body));
};

http
  .createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return send(res, 204, {});
    if (req.method !== 'POST') return send(res, 405, { error: 'POST a battle map' });
    if (!KEY) return send(res, 503, { error: 'no fal key' });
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
      return send(res, 200, { image: url });
    } catch (e) {
      return send(res, 502, { error: String(e).slice(0, 200) });
    }
  })
  .listen(PORT, () => console.log(`weave server on :${PORT}, model ${MODEL}`));
