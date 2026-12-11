import type { Kind, Side } from '../sim/constants';

// Natural-dye palette: woad blues for you, madder reds for the rival, weld golds.
export const SIDE_COLORS: Record<Side, Record<Kind, string>> = {
  0: { wool: '#2e5f93', silk: '#5f9fd0', gold: '#d6a93e' },
  1: { wool: '#9c2b25', silk: '#d2564a', gold: '#d6a93e' },
};
export const SIDE_TRIM: Record<Side, string> = { 0: '#1f3f66', 1: '#6a1a16' };
export const SIDE_LABEL: Record<Side, string> = { 0: 'woad', 1: 'madder' };
export const GOLD = '#d4a53c';
export const LINEN = '#d9c9a4';
export const INK = '#2a2420';
export const SKIN = '#e8d2ad';

/** Thread colour as a number for three.js. Gold lines keep a side tint in their core. */
export function threadHex(side: Side, kind: Kind): number {
  if (kind === 'gold') return side === 0 ? 0xd9b04a : 0xd99a3a;
  return parseInt(SIDE_COLORS[side][kind].slice(1), 16);
}
