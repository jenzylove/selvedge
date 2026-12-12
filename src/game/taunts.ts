import type { GeneralId } from '../sim/panels';

export type TauntEvent = 'start' | 'cutYou' | 'cutThem' | 'holding' | 'winning' | 'losing';

/** What each rival general says. The same lines feed the optional ElevenLabs voice script. */
export const TAUNTS: Record<GeneralId, Record<TauntEvent, string[]>> = {
  weaver: {
    start: ['Every army I weave is tied to my spool. Yours too, little stitcher.', 'Come. Let us see whose cloth holds.'],
    cutYou: ['Snip. There goes your column.', 'A whole line, pulled out like a loose hem.'],
    cutThem: ['You cut my thread. I have more.', 'Clever hands. It will not last.'],
    holding: ['This tower is mine now. I will sew it shut.', 'A holding, knotted twice.'],
    winning: ['Hold still while I finish the border.'],
    losing: ['My frame creaks. No matter.'],
  },
  cutter: {
    start: ['I do not weave. I cut.', 'Bring your longest thread. I like long threads.'],
    cutYou: ['Ha! Count the stitches on the floor.', 'Silk is fast, and so are my shears.'],
    cutThem: ['A lucky snip.', 'You will pay for that thread.'],
    holding: ['Mine. Try to cut me loose.'],
    winning: ['Nothing left of you but loose ends.'],
    losing: ['Sharpen, sharpen...'],
  },
  queen: {
    start: ['Gold goes over everything, child. Kneel.', 'My threads cross yours, not the other way round.'],
    cutYou: ['A queen does not ask the cloth to move.', 'Your soldiers fray so prettily.'],
    cutThem: ['You dare cut gold?', 'Insolent needle.'],
    holding: ['The tower bows to the crown.'],
    winning: ['Unroll the tapestry. Let it show my name.'],
    losing: ['Fetch more gold. Now.'],
  },
  tailor: {
    start: ['I have watched how you sew. I will sew it better.', 'Show me your stitch, and I will copy it.'],
    cutYou: ['Your own trick, turned back on you.', 'I measured twice. You did not.'],
    cutThem: ['Hm. I had not seen that one.', 'A new stitch. I will learn it.'],
    holding: ['Fitted, pinned and taken.'],
    winning: ['Last fitting. Stand still.'],
    losing: ['Unpick it. Start again.'],
  },
};

export function tauntKey(g: GeneralId, e: TauntEvent, i: number) {
  return `${g}-${e}-${i}`;
}
