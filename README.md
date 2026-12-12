# Selvedge

A war fought on a tapestry. Your army is stitched onto the cloth and tied to your spool by thread.
Drag a thread from your spool and soldiers march along it. Snip the rival's thread and every soldier
beyond the cut unravels. Pause to plan, tie knots so a cut can't run back to your spool, and go over
at crossings to pin their line. Cut their root thread, or hold all three gold towers for 45 seconds.

Each battle you win is woven into a panel of the tapestry, and the campaign of eight panels unrolls
as one scroll at the end.

## Play

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in dist/, index.html at the root
```

`dist/` is the jam build: everything is bundled (no network needed, no keys), runs from any static host.
`npm run build -- --mode artifact` makes a lighter preview build that loads three.js and the fonts from jsDelivr.

### Controls

- Drag from your spool, a knot, a thread tip or a holding you own: lay a thread (1 wool, 2 silk, 3 gold)
- Lay your thread across theirs: your soldiers snip it when they reach it
- Right click your own thread: wind it back in
- K then click your thread: tie a knot
- Click a crossing: go over (pins the thread under it)
- Space: pause and plan. Esc: war tent. M: sound on or off
- Right drag or WASD: move the view. Wheel: zoom

## Game modes

- **Campaign:** eight panels, starting with the guided River Ford. Pick one gift between panels.
- **Skirmish:** any of the eight panels, against that panel's general (Weaver, Cutter, Queen or Tailor), at three levels.
- **The daily panel:** one seeded cloth a day, the same for everyone, with your best time kept.

## Optional keys (the game runs without them)

No key ever goes into the game files. Both services are used from your own machine or server.

### fal (woven panels)

Each won panel is drawn by the game itself. With fal, the drawing is rewoven into a richer tapestry.

1. Run the weave server somewhere that can keep a secret (any Node 18+ host):
   ```
   FAL_KEY=your-fal-key ALLOW_ORIGIN=https://your-game-host node server/weave-server.mjs
   ```
   Optional: `FAL_MODEL` (default `fal-ai/flux/dev/image-to-image`), `STRENGTH` (default 0.55), `PORT` (default 8787).
2. Build the game with the server's address:
   ```
   VITE_WEAVE_URL=https://your-weave-server/weave npm run build
   ```
If the server is down or slow, the game keeps its own drawing.

### ElevenLabs (voices and three sounds)

All sound is made in the browser. With ElevenLabs, the rival generals speak their taunts aloud
and the snip, unravel and frame creak get recorded layers.

```
ELEVENLABS_API_KEY=your-key node tools/make-voices.mjs
```

This writes `public/voice/*.mp3` and `public/voice/manifest.json`. Commit them and rebuild.
Voices can be swapped with `VOICE_WEAVER`, `VOICE_CUTTER`, `VOICE_QUEEN`, `VOICE_TAILOR` (ElevenLabs voice ids).

## Tests

```
npm test
```

The tests run AI against AI on every panel and on ten daily panels, and check the rules from the card.
