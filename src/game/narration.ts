/** The narrator opens each panel of the campaign and reads the ending. The same lines feed tools/make-voices.mjs. */
export const NARRATION: Record<string, string> = {
  'river-ford': 'The first panel. Here the army came to the ford, and the war began.',
  mill: 'The second panel. Here the Weaver held the loom mill, and would not let it go.',
  hedge: 'The third panel. Here the Cutter ran along the long hedge, shears in hand.',
  marsh: 'The fourth panel. In the salt marsh, whole armies came undone.',
  'golden-hill': 'The fifth panel. Here the Queen laid gold over everything.',
  bridges: 'The sixth panel. Two bridges, and one kingdom to win.',
  'broken-hem': 'The seventh panel. The Tailor follows in your footsteps. Do not be easy to follow.',
  'last-selvedge': 'The last panel. The end of the cloth is the end of the war.',
  daily: 'Today the whole world fights on the same cloth.',
  ending: 'And so the war was woven, panel by panel, thread by thread. This tapestry is yours.',
};

export const narrKey = (id: string) => `narr-${id}`;
