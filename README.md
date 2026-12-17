# Selvedge

A war fought on a tapestry. Your army is stitched onto the cloth and tied to your spool by thread.
Drag a thread from your spool and soldiers march along it. End a thread on the rival's thread and
every soldier beyond the cut unravels. Pause to plan, tie knots so a cut can't run back to your spool,
and go over at crossings so your soldiers can pass. Win by holding all three gold holdings for 45
seconds, or by cutting their thread right beside their spool. After 4 minutes two of three holdings is
enough, and after 8 minutes whoever leads for 30 seconds takes the battle.

Each battle you win is woven into a panel of the tapestry, and the campaign of eight panels unrolls
as one scroll at the end.

## Play

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in dist/, index.html at the root
```

`dist/` is the jam build: everything is bundled and it runs from any static host with no keys.
The only network call is the optional weave server below; without it the game keeps its own drawing.
`npm run build -- --mode artifact` makes a lighter preview build that loads three.js and the fonts from jsDelivr.

### Controls

- Drag from a glowing ring (your spool, a knot, the tip of a finished thread, a holding you own): lay a thread (1 wool, 2 silk, 3 gold)
- End your thread on theirs: your soldiers cut it there
- Cross their thread: yours goes under and your soldiers stop. Click the crossing to go over, or send gold knights, who ride over anything
- Right click your own thread: wind it back in
- K then click your thread: tie a knot
- Space: pause and plan. Esc: war tent. M: sound on or off
- Right drag or WASD: move the view. Wheel: zoom

## Game modes

- **Campaign:** eight panels. Each battle opens with the two generals face to face and the rules on one card; the first time, a practice round against a gentle Weaver comes first. Pick one gift between panels.
- **Quick battle:** any of the eight panels, against that panel's general (Weaver, Cutter, Queen or Tailor), at three levels.
- **The daily panel:** one seeded cloth a day, the same for everyone, with your best time kept.

## Optional keys (the game runs without them)

No key ever goes into the game files. Both services are used from your own machine or server.

### fal (portraits, and optional woven panels)

The five general portraits in `public/generals/` were made with FLUX Pro 1.1 on fal, at build time, so the game ships them as plain images and needs no key.

Optionally, a won panel can also be rewoven by fal into a richer tapestry. This is off in the jam build: each won panel is drawn by the game itself.

1. Run the weave server somewhere that can keep a secret (any Node 18+ host):
   ```
   FAL_KEY=your-fal-key ALLOW_ORIGINS='^https://your-game-host$' node server/weave-server.mjs
   ```
   Optional: `FAL_MODEL` (default `fal-ai/flux/dev/image-to-image`), `STRENGTH` (default 0.72), `PORT` (default 8787).
2. Build the game with the server's address:
   ```
   VITE_WEAVE_URL=https://your-weave-server/weave npm run build
   ```
If the server is down or slow, the game keeps its own drawing.

### ElevenLabs (voices, score and three sounds)

Without ElevenLabs, all sound is made in the browser. With it, the rival generals speak their taunts
aloud, the snip, unravel and frame creak get recorded layers, and the score is two recorded pieces:
a slow lute air for the menus and a war table march for battles, both made with ElevenLabs Music and
cut into seamless loops (`tools/music.md` has the prompts and the loop cut).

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
