import type { GeneralId, PanelDef } from '../sim/panels';
import { GENERAL_NAMES } from '../sim/panels';
import { TAUNTS } from '../game/taunts';

const IMG = (id: string) => `${import.meta.env.BASE_URL}generals/${id}.webp`;

const YOUR_LINE = 'This cloth is mine. Every thread I lay, I will hold.';

/** What each rival does, so the player knows what is coming. */
const STYLE: Record<GeneralId, string> = {
  weaver: 'The Weaver marches steady footmen and ties knots to protect them.',
  cutter: 'The Cutter sends fast raiders to cut your threads. Knot yours.',
  queen: 'The Queen’s gold knights ride over your threads and cut through knots.',
  tailor: 'The Tailor fights with every gift you have taken.',
};

const HOW = `
  <ol class="how">
    <li><b>Drag</b> from a glowing ring to lay a thread. Your soldiers march along it.</li>
    <li><b>End</b> your thread on an enemy thread to cut it. Everything past the cut unravels.</li>
    <li><b>Crossing</b> their thread puts yours underneath and your soldiers stop there. Click the crossing to go over it, or send gold knights, who ride over.</li>
    <li><b>Win</b> by holding all 3 gold holdings for 45 seconds, or by cutting their thread right beside their spool. After 4 minutes, 2 of 3 holdings is enough. After 8 minutes, whoever leads wins.</li>
  </ol>
  <p class="keys"><span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> soldiers</span><span><kbd>K</kbd> knot</span><span><kbd>Space</kbd> pause</span><span><kbd>Right drag</kbd> look around</span></p>`;

/**
 * Before a battle: your general on the left, theirs on the right, each says a line,
 * and between them a small card with the whole game. Start, or it starts by itself.
 */
export function faceoff(opts: { panel: PanelDef; practice: boolean; full: boolean; heading: string; onVoice: () => void; onGo: () => void }) {
  const g = opts.panel.general;
  const root = document.createElement('div');
  root.className = 'faceoff';
  const wait = opts.full ? 30 : 9;
  root.innerHTML = `
    <div class="fo-side fo-me"><img src="${IMG('you')}" alt="You"><b>You</b><p>“${YOUR_LINE}”</p></div>
    <div class="fo-mid">
      <h2>${opts.heading}</h2>
      ${opts.full ? HOW : `<p class="goal">Hold all 3 gold holdings, or cut their thread beside their spool.</p>`}
      <p class="fo-style">${STYLE[g]}</p>
      <button class="btn fo-go">${opts.practice ? 'Play the practice round' : 'Start the battle'}</button>
      <i class="fo-bar" style="animation-duration:${wait}s"></i>
    </div>
    <div class="fo-side fo-foe"><img src="${IMG(g)}" alt="${GENERAL_NAMES[g]}"><b>${GENERAL_NAMES[g]}</b><p>“${TAUNTS[g].start[0]}”</p></div>`;
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add('on'));
  const voice = setTimeout(opts.onVoice, 1400);
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    clearTimeout(voice);
    clearTimeout(auto);
    window.removeEventListener('keydown', key);
    root.classList.remove('on');
    setTimeout(() => root.remove(), 450);
    opts.onGo();
  };
  const auto = setTimeout(go, wait * 1000);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      go();
    }
  };
  window.addEventListener('keydown', key);
  root.querySelector('.fo-go')!.addEventListener('click', go);
}
