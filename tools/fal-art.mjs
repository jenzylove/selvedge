#!/usr/bin/env node
/**
 * Makes Selvedge's fal art on the creator's machine. Only the finished files ship; the key never does.
 * Dry by default: prints what it would buy and the cost. Add --buy to spend.
 *
 *   node tools/fal-art.mjs <job> [--buy]
 *
 * Every paid call is written to ../selvedge-launch/spend.log before it starts.
 */
import { appendFile, mkdir, writeFile } from 'node:fs/promises';

const KEY = process.env.FAL_KEY;
const BUY = process.argv.includes('--buy');
const JOB = process.argv[2];
const MODEL = 'fal-ai/flux/dev'; // pinned
const PRICE = 0.025; // per megapixel, fal's list price for flux dev
const LOG = new URL('../../selvedge-launch/spend.log', import.meta.url);
const OUT = new URL('../../selvedge-launch/fal/', import.meta.url);

// one art direction for every image: the game's own look, written from its source
const STYLE =
  'medieval Bayeux tapestry embroidery, wool crewel stitches on unbleached linen, flat stylised figure with dark stem stitch outlines, ' +
  'satin stitch fills in madder red, woad blue, weld yellow, sage green and ochre, visible thread texture, no shading, no perspective, plain linen background, close up textile photograph. ' +
  'Faces as on the Bayeux tapestry: the face is bare unbleached linen outlined in one dark stem stitch, a single dot for the eye, a short line for the mouth, no skin colour, no makeup, no lips colour, no eyelashes, no realistic features';

const JOBS = {
  queen: { size: { width: 768, height: 768 }, prompt: `${STYLE}. Bust portrait of a stern medieval queen with a gold crown and veil, a gold cloak clasp, facing right, head and shoulders` },
  weaver: { size: { width: 768, height: 768 }, prompt: `${STYLE}. Bust portrait of an old patient medieval weaver general with a grey beard, a hood, holding a shuttle, facing right, head and shoulders` },
  cutter: { size: { width: 768, height: 768 }, prompt: `${STYLE}. Bust portrait of a lean sly medieval raider with a narrow face, a pointed helmet with nasal guard, iron tailor shears over his shoulder, facing right, head and shoulders` },
  you: { size: { width: 768, height: 768 }, prompt: `${STYLE}. Bust portrait of a young determined medieval commander in a woad blue cloak over chain mail, holding a long silver needle upright like a sword, facing right, head and shoulders` },
  tailor: { size: { width: 768, height: 768 }, prompt: `${STYLE}. Bust portrait of a careful medieval tailor general with a measuring cord around his neck and a pin cushion on his wrist, a soft cap, facing right, head and shoulders` },
};

if (!JOBS[JOB]) {
  console.log(`Jobs: ${Object.keys(JOBS).join(', ')}`);
  process.exit(1);
}
const job = JOBS[JOB];
const mp = (job.size.width * job.size.height) / 1e6;
const cost = Math.max(1, Math.ceil(mp)) * PRICE;
console.log(`${JOB}: ${MODEL} ${job.size.width}x${job.size.height}, about $${cost.toFixed(3)}`);
if (!BUY) {
  console.log('Dry run. Add --buy to spend.');
  process.exit(0);
}
if (!KEY) throw new Error('FAL_KEY is not set');
await appendFile(LOG, `${new Date().toISOString()}\tfal\t${MODEL}\t${JOB}\t${cost.toFixed(3)}\n`);
const r = await fetch(`https://fal.run/${MODEL}`, {
  method: 'POST',
  headers: { Authorization: `Key ${KEY}`, 'content-type': 'application/json' },
  body: JSON.stringify({ prompt: job.prompt, image_size: job.size, num_inference_steps: 28, guidance_scale: 3.5, num_images: 1, enable_safety_checker: true, seed: 1066 }),
});
if (!r.ok) throw new Error(`fal answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
const j = await r.json();
const url = j.images?.[0]?.url;
await mkdir(OUT, { recursive: true });
const img = Buffer.from(await (await fetch(url)).arrayBuffer());
await writeFile(new URL(`${JOB}.jpg`, OUT), img);
await writeFile(new URL(`${JOB}.json`, OUT), JSON.stringify({ model: MODEL, request: { prompt: job.prompt, size: job.size, seed: 1066 }, request_id: j.request_id ?? null, bytes: img.length }, null, 1));
console.log('saved', JOB);
