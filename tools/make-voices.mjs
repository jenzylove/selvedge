#!/usr/bin/env node
/**
 * Optional: records the rival generals' taunts and three sound effects with ElevenLabs,
 * into public/voice/ with a manifest the game reads. Run it once on your own machine:
 *
 *   ELEVENLABS_API_KEY=... node tools/make-voices.mjs
 *
 * The key is only used here, never shipped in the game. Commit the files it writes
 * (public/voice/*.mp3 and manifest.json) and rebuild. Without them the game uses its
 * own built-in sounds and shows the taunts as text.
 *
 * Voices can be changed with VOICE_WEAVER, VOICE_CUTTER, VOICE_QUEEN, VOICE_TAILOR (voice ids).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { TAUNTS, tauntKey } from '../src/game/taunts.ts';
import { NARRATION, narrKey } from '../src/game/narration.ts';

const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) {
  console.error('Set ELEVENLABS_API_KEY first.');
  process.exit(1);
}
const API = 'https://api.elevenlabs.io/v1';
const OUT = new URL('../public/voice/', import.meta.url);
const VOICES = {
  weaver: process.env.VOICE_WEAVER || 'XB0fDUnXU5powFXDhCwa',
  cutter: process.env.VOICE_CUTTER || 'N2lVS1w4EtoT3dQOGe3n',
  queen: process.env.VOICE_QUEEN || 'Xb7hH8MSUJpSbSDYk0k2',
  tailor: process.env.VOICE_TAILOR || 'onwK4e9ZLuTAKqWW03F9',
};
// a warm, unhurried storyteller for the panel openings and the ending
const NARRATOR = process.env.VOICE_NARRATOR || 'JBFqnCBsd6RMkjVDRZzb';
// ONLY=narration records just the narrator and keeps what is already in the manifest
const ONLY = process.env.ONLY || '';
const SFX = {
  'sfx-creak': ['An old wooden embroidery frame creaking under hands, close up, dry wood', 1.2],
  'sfx-snip': ['A single sharp snip of iron tailor shears cutting a thick thread, close up', 0.8],
  'sfx-unravel': ['A long thread zipping quickly out of woven cloth, fibres popping, close up', 1.6],
};

async function post(path, body) {
  const r = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return Buffer.from(await r.arrayBuffer());
}

let fallbackVoice = null;
async function anyVoice() {
  if (fallbackVoice) return fallbackVoice;
  const r = await fetch(`${API}/voices`, { headers: { 'xi-api-key': KEY } });
  const j = await r.json();
  fallbackVoice = j.voices?.[0]?.voice_id;
  return fallbackVoice;
}

await mkdir(OUT, { recursive: true });
let manifest = {};
try {
  manifest = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('manifest.json', OUT), 'utf8'));
} catch {}
for (const [id, text] of Object.entries(NARRATION)) {
  const key = narrKey(id);
  const audio = await post(`/text-to-speech/${NARRATOR}`, { text, model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.6, similarity_boost: 0.8, style: 0.3 } });
  await writeFile(new URL(`${key}.mp3`, OUT), audio);
  manifest[key] = [`${key}.mp3`];
  console.log('wrote', key);
}
if (!ONLY) {
for (const [general, events] of Object.entries(TAUNTS)) {
  for (const [event, lines] of Object.entries(events)) {
    for (let i = 0; i < lines.length; i++) {
      const key = tauntKey(general, event, i);
      const body = { text: lines[i], model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.55 } };
      let audio;
      try {
        audio = await post(`/text-to-speech/${VOICES[general]}`, body);
      } catch (e) {
        console.warn(`voice for ${general} failed (${e.message.slice(0, 80)}), trying another voice`);
        audio = await post(`/text-to-speech/${await anyVoice()}`, body);
      }
      await writeFile(new URL(`${key}.mp3`, OUT), audio);
      manifest[key] = [`${key}.mp3`];
      console.log('wrote', key);
    }
  }
}
for (const [key, [text, sec]] of Object.entries(SFX)) {
  try {
    const audio = await post('/sound-generation', { text, duration_seconds: sec, prompt_influence: 0.6 });
    await writeFile(new URL(`${key}.mp3`, OUT), audio);
    manifest[key] = [`${key}.mp3`];
    console.log('wrote', key);
  } catch (e) {
    console.warn(`sound ${key} skipped: ${e.message.slice(0, 120)}`);
  }
}
}
await writeFile(new URL('manifest.json', OUT), JSON.stringify(manifest, null, 1));
console.log('Done. Commit public/voice and rebuild.');
