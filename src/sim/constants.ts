// Starting numbers from the Selvedge design card. One "span" is one world unit.

export const GRID_W = 64;
export const GRID_H = 36;

export type Side = 0 | 1; // 0 = you (blue), 1 = rival (red)
export type Kind = 'wool' | 'silk' | 'gold';
export const KINDS: Kind[] = ['wool', 'silk', 'gold'];

export interface KindStats {
  cost: number; // thread per span
  speed: number; // spans per second
  strength: number;
  cutTime: number; // seconds to snip
}

export const KIND_STATS: Record<Kind, KindStats> = {
  wool: { cost: 1, speed: 3, strength: 3, cutTime: 0.5 },
  silk: { cost: 2, speed: 6, strength: 1, cutTime: 0.25 },
  gold: { cost: 4, speed: 4, strength: 5, cutTime: 0.5 },
};

export const BASE_INCOME = 2; // thread per second
export const HOLDING_INCOME = 1; // per holding per second
export const SPOOL_CAP = 120;
export const START_THREAD = 70;

export const MARCH_SPACING = 4; // one soldier per 4 spans of line
export const COLUMN_SPACING = 0.55; // how tight a halted column packs at the tip
export const SOLDIER_CAP_PER_SIDE = 150;

export const FIGHT_RANGE = 1;
export const FIGHT_TIME = 0.8;
export const DEFEND_RANGE = 1.5; // an enemy soldier this close to a cut point stops the snip
export const CUT_REACH = 0.6; // a route tip this close to an enemy line is a cut order
export const CAPTURE_SHARE = 0.3;

export const KNOT_COST = 8;
export const OVER_COST = 3;
export const UNDER_GAP = 0.4; // soldiers pinned under a crossing stop this far before it

export const HOLDING_RADIUS = 1.6;
export const HOLD_TO_WIN = 45;
export const ROOT_CUT_RANGE = 3;
/** For this long the selvedges are still being bound: no battle can be won yet (root cuts only hurt, and the hold count waits). */
export const ROOT_WARD = 75;
/** After this long, holding two of the three (and more than the rival) is enough to start the 45 second count. */
export const LATE_HOLD = 240;
/** The last stitch: after this long, whoever leads (more holdings, then the bigger army) for LAST_STITCH_HOLD seconds wins, so no battle stalls. */
export const LAST_STITCH = 480;
export const LAST_STITCH_HOLD = 30;
/** A root thread is bound tight at the selvedge: cutting it there takes this many times longer. */
export const ROOT_CUT_SLOW = 4;
/** Share of an unravelled thread that winds back onto its own spool. */
export const UNRAVEL_REFUND = 0.4;

export const GUARDS_PER_SPOOL = 3;
export const GUARD_RESPAWN = 15;
export const GUARD_STRENGTH = 3;

export const TICK = 1 / 30;

// Terrain codes on the cloth grid.
export const T_PLAIN = 0;
export const T_LOOSE = 1; // loose weave: half speed
export const T_DENSE = 2; // dense weave: lines inside are hidden from the rival
export const T_BLOCK = 3; // embroidered woods / stone: impassable

/** Spool guards leave their posts for any enemy soldier this close to the spool. */
export const GUARD_SALLY = 5;
