import { og } from '@opengamehq/sdk';

/**
 * Selvedge on OpenGame. Nothing here is required: every call answers instead of throwing,
 * and the game never waits on one. Outside OpenGame the same build plays with all of this quiet.
 */

export type AchievementId = 'first_snip' | 'thirty_in_one' | 'root_cut' | 'held_three' | 'whole_tapestry' | 'daily_panel';

let paused = false;
let hostMuted = false;
const pauseFns: ((p: boolean) => void)[] = [];
const muteFns: ((m: boolean) => void)[] = [];
const unlocked = new Set<string>();

// start the handshake first, before the engine and the cloth are built; never block on it
const started = og.init();
og.onPause((p) => {
  paused = p;
  for (const f of pauseFns) f(p);
});
started.then(() => {
  og.audio.onHostMute((m) => {
    hostMuted = m;
    for (const f of muteFns) f(m);
  });
});

let readySent = false;
export const platform = {
  get paused() {
    return paused;
  },
  get hostMuted() {
    return hostMuted;
  },
  onPause(f: (p: boolean) => void) {
    pauseFns.push(f);
  },
  onHostMute(f: (m: boolean) => void) {
    muteFns.push(f);
  },
  /** The first frame the player can act in. */
  ready() {
    if (readySent) return;
    readySent = true;
    started.then(() => og.ready());
  },
  unlock(id: AchievementId) {
    if (unlocked.has(id)) return;
    unlocked.add(id);
    started.then(() => og.achievements.unlock(id)).catch(() => undefined);
  },
  /** The most soldiers one snip unravelled, with the panel it happened on. */
  biggestUnravel(n: number, panel: string) {
    if (n < 1) return;
    started.then(() => og.leaderboard('unravel').submit(n, { label: panel.slice(0, 40) })).catch(() => undefined);
  },
  /** The whole campaign, in seconds of battle. */
  campaignTime(seconds: number) {
    started.then(() => og.leaderboard('campaign').submit(Math.round(seconds), { duration_ms: Math.round(seconds * 1000) })).catch(() => undefined);
  },
  track(name: string, props: Record<string, string | number>) {
    started.then(() => og.track(name, props)).catch(() => undefined);
  },
};
