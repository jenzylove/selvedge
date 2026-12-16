# The score

Both pieces were made with the ElevenLabs Music API (`POST /v1/music`, `force_instrumental: true`),
then cut into loops from their steady middle with a 3 second equal power crossfade of tail into head,
normalised to -20 LUFS and saved as 96 kbps MP3 in `public/voice/`.

**music-battle.mp3** (75 s asked, loop from 2.6 s to 68.5 s)

> Instrumental medieval war table music for a strategy game. Solo lute and hurdy-gurdy drone over a soft
> frame drum and low bowed fiddle, D dorian, 84 bpm, steady and tense but restrained, like a council of war
> by lamplight. Sparse, warm, acoustic, recorded in a stone hall. No vocals, no choir, no cinematic swells,
> no modern drums, no synths. Even energy from start to end so it loops cleanly.

**music-title.mp3** (60 s asked, loop from 2.4 s to 55.5 s)

> Instrumental medieval music for the title screen of a strategy game about an embroidered war tapestry.
> A slow solo lute melody with a soft recorder answering it over a quiet hurdy-gurdy drone, D dorian, 66 bpm,
> calm, patient and a little melancholy, like embroiderers working by candlelight before a battle. Warm
> acoustic room. No vocals, no choir, no percussion, no cinematic swells, no synths. Even and gentle from
> start to end so it loops cleanly.

Loop cut (ffmpeg), for a track `in.mp3` trimmed to A..B seconds with X = 3:
head = first X s faded in, tail = last X s faded out, mixed together, then followed by the body from X to the
end minus X. The body's end runs into the tail's start and the head's end runs into the body's start.
