import { FILM, film } from './film'; // first: the trailer's capture clock must replace time before anything reads it
import '@fontsource/im-fell-english/latin-400.css';
import '@fontsource/im-fell-english/latin-400-italic.css';
import '@fontsource/cormorant-garamond/latin-400.css';
import '@fontsource/cormorant-garamond/latin-400-italic.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import './ui/style.css';
// the OpenGame handshake starts before the engine and the cloth are built
import { platform } from './platform';
import { Battle, type BattleResult } from './game/battle';
import { Stage, type Quality } from './render/stage';
import { CAMPAIGN, GENERAL_NAMES, dailyPanel, type PanelDef } from './sim/panels';
import { Hud } from './ui/hud';
import { Menu, stitchedTitle } from './ui/menus';
import { modsFrom, offer, rivalMods, upgradeById, type Upgrade } from './game/upgrades';
import { defaultMods } from './sim/world';
import { Rng } from './sim/rng';
import { fieldRect, panelDataUrl, recordOf, weavePanel } from './ui/tapestry';
import { canWeave, falWeave } from './game/weave';
import { giftIcon } from './ui/giftIcons';
import { sfx } from './audio/sfx';
import { narrKey } from './game/narration';
import { faceoff } from './ui/faceoff';
import { tauntKey } from './game/taunts';

/** true while the generals face off: the battle waits */
let introOn = false;
platform.onHostMute((m) => sfx.setHostSilent(m));
platform.onPause((p) => sfx.setHostSilent(p || platform.hostMuted));

const app = document.getElementById('app')!;
const stage = new Stage(app);
const hud = new Hud(document.body);
hud.show(false);
const menu = new Menu(document.body);
const fade = document.createElement('div');
fade.className = 'fade';
fade.innerHTML = '<p>Weaving the cloth</p>';
document.body.append(fade);

const LEVELS = ['Gentle', 'Even', 'Sharp'] as const;
const store = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(`selvedge.${k}`);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(`selvedge.${k}`, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  },
};

const DEBUG = new URLSearchParams(location.search).has('debug');
let quality: Quality = store.get('quality', 'high');
stage.setQuality(quality);
let level: 0 | 1 | 2 = store.get('level', 1);
interface CampaignState {
  index: number;
  upgrades: string[];
  /** how each panel was won, for the tapestry */
  won: { time: number; reason: string }[];
}
const freshCampaign = (): CampaignState => ({ index: 0, upgrades: [], won: [] });
let campaign: CampaignState = { ...freshCampaign(), ...store.get<Partial<CampaignState>>('campaign', {}) };

let battle: Battle | null = null;
let current = { inCampaign: false, daily: 0 };
let demoCount = 0;

function swapTo(make: () => void) {
  fade.classList.add('on');
  setTimeout(() => {
    battle?.dispose();
    battle = null;
    make();
    // the cloth stays behind the fade until its shaders are ready, so the first frames are smooth
    stage.warmUp().then(() => fade.classList.remove('on'));
  }, 350);
}

function startDemo() {
  introOn = false;
  const panel = CAMPAIGN[(demoCount++ * 3 + 2) % CAMPAIGN.length];
  battle = new Battle(stage, hud, {
    panel,
    level: 1,
    demo: true,
    onEnd: () => setTimeout(() => battle?.opts.demo && swapTo(startDemo), 2500),
  });
  stage.resetView();
}

function title() {
  if (DEBUG && new URLSearchParams(location.search).has('nodemo')) return;
  stage.intro = 0;
  sfx.scene('title');
  if (!battle || !battle.opts.demo) swapTo(startDemo);
  const hasRun = campaign.index > 0;
  menu.show({
    transparent: true,
    html: `${stitchedTitle('Selvedge')}<p class="tagline">A war fought with embroidered armies, tied to your spool by thread.</p><p class="credit">Portraits made with fal. Voices and score by ElevenLabs.</p>`,
    buttons: [
      { label: hasRun ? `Continue the campaign (${campaign.index + 1} of 8)` : 'Begin the campaign', onClick: () => startCampaign() },
      ...(hasRun ? [{ label: 'Start the campaign over', onClick: () => ((campaign = freshCampaign()), store.set('campaign', campaign), startCampaign()) }] : []),
      ...(campaign.won.some(Boolean) ? [{ label: 'The tapestry', onClick: () => tapestryView() }] : []),
      { label: 'Quick battle', onClick: () => skirmishMenu() },
      { label: 'The daily panel', onClick: () => startDaily() },
      { label: 'Settings', onClick: () => settings() },
    ],
  });
  (menu.root.querySelector('.btns') as HTMLElement | null)?.classList.add('late');
}

function settings() {
  menu.show({
    heading: 'Settings',
    text: 'Picture quality. Lower it if the cloth stutters.',
    rows: [
      (['high', 'medium', 'low'] as Quality[]).map((q) => ({
        label: q[0].toUpperCase() + q.slice(1),
        small: true,
        on: q === quality,
        onClick: () => {
          quality = q;
          store.set('quality', q);
          stage.setQuality(q);
          settings();
        },
      })),
      LEVELS.map((l, i) => ({
        label: l,
        small: true,
        on: i === level,
        onClick: () => {
          level = i as 0 | 1 | 2;
          store.set('level', level);
          settings();
        },
      })),
    ],
    buttons: [{ label: 'Back', onClick: () => title() }],
  });
}

function skirmishMenu() {
  const grid = CAMPAIGN.map((p, i) => `<button class="btn" data-i="${i}">${p.name}<small>${GENERAL_NAMES[p.general]}</small></button>`).join('');
  menu.show({
    heading: 'Quick battle',
    text: 'Fight any battle once, against any general. Nothing is saved to your tapestry.',
    html: `<div class="panelgrid">${grid}</div>`,
    rows: [LEVELS.map((l, i) => ({ label: l, small: true, on: i === level, onClick: () => ((level = i as 0 | 1 | 2), store.set('level', level), skirmishMenu()) }))],
    buttons: [{ label: 'Back', onClick: () => title() }],
  });
  menu.root.querySelectorAll<HTMLButtonElement>('.panelgrid .btn').forEach((b) =>
    b.addEventListener('click', () => startBattle(CAMPAIGN[Number(b.dataset.i)], false)),
  );
}

const today = () => {
  const d = new Date();
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
};

/** The same cloth for everyone today. Your best win time is kept. */
function startDaily() {
  const day = today();
  startBattle({ ...dailyPanel(day), name: `The Daily Panel, ${String(day).slice(6)}.${String(day).slice(4, 6)}` }, false, day);
}

function startCampaign() {
  const practice = campaign.index === 0 && !localStorage.getItem('selvedge.practiced');
  startBattle(CAMPAIGN[Math.min(campaign.index, CAMPAIGN.length - 1)], true, 0, practice);
}

function startBattle(panel: PanelDef, inCampaign: boolean, daily = 0, practice = false) {
  menu.hide();
  sfx.scene('battle');
  current = { inCampaign, daily };
  introOn = true;
  swapTo(() => {
    stage.intro = 1;
    stage.resetView();
    const lesson = false; // the face off card and the practice round teach the game now
    const mods: [ReturnType<typeof defaultMods>, ReturnType<typeof defaultMods>] = inCampaign
      ? [modsFrom(campaign.upgrades), rivalMods(panel.general, panel.index, campaign.upgrades)]
      : [defaultMods(), rivalMods(panel.general, panel.index, [])];
    const narrate = inCampaign ? panel.id : daily ? 'daily' : undefined;
    battle = new Battle(stage, hud, { panel, level, lesson, practice, mods, narrate: practice ? undefined : narrate, onEnd: (r) => (practice ? practiceResult(r, panel) : result(r, panel, inCampaign, daily)) });
    const b = battle;
    b.skipOpeningTaunt();
    const firstTime = practice || !localStorage.getItem('selvedge.seenHow');
    localStorage.setItem('selvedge.seenHow', '1');
    const where = panel.index >= 0 ? `Panel ${panel.index + 1} of 8` : 'Today’s cloth';
    faceoff({
      panel,
      practice,
      full: firstTime,
      heading: practice ? 'Practice round' : `${panel.name} &middot; ${where}`,
      onVoice: () => sfx.file(tauntKey(panel.general, 'start', 0)),
      onGo: () => {
        introOn = false;
        hud.banner(practice ? 'Practice round' : panel.name, practice ? 'Take the gold holdings' : `${where} &middot; against ${GENERAL_NAMES[panel.general]}`);
        setTimeout(() => hud.banner(null), 2200);
      },
    });
  });
}

/** After the practice round: now for real. */
function practiceResult(r: BattleResult, panel: PanelDef) {
  if (r.reason === 'quit') {
    hud.show(false);
    title();
    return;
  }
  localStorage.setItem('selvedge.practiced', '1');
  hud.show(false);
  menu.show({
    heading: r.won ? 'Practice won' : 'Practice over',
    text: r.won ? 'You have the hang of it. Now the Weaver fights for real.' : 'The Weaver took it this time. Try the practice once more, or go for real.',
    buttons: [
      { label: 'Play for real', onClick: () => startBattle(panel, true) },
      { label: 'Practice again', onClick: () => startBattle(panel, true, 0, true) },
    ],
  });
}

function result(r: BattleResult, panel: PanelDef, inCampaign: boolean, daily = 0) {
  if (r.reason === 'quit') {
    hud.show(false);
    title();
    return;
  }
  const w = r.world;
  const st = w.sides;
  const mins = Math.floor(r.time / 60);
  const secs = Math.floor(r.time % 60).toString().padStart(2, '0');
  const stats = `<div class="result-stats">
    <span></span><span class="h c0">You</span><span class="h c1">${GENERAL_NAMES[panel.general]}</span>
    <span class="h">Lines cut</span><span>${st[0].stats.cuts}</span><span>${st[1].stats.cuts}</span>
    <span class="h">Soldiers lost</span><span>${st[0].stats.soldiersLost}</span><span>${st[1].stats.soldiersLost}</span>
    <span class="h">Thread spent</span><span>${Math.round(st[0].stats.threadSpent)}</span><span>${Math.round(st[1].stats.threadSpent)}</span>
  </div>`;
  let woven = '';
  if (inCampaign && r.won && campaign.index === panel.index) {
    campaign.won[panel.index] = { time: r.time, reason: r.reason };
    const f = fieldRect(768, 480);
    woven = panelDataUrl(panel, recordOf(r.world, r.unravels, true), 768, 480, stage.snapshot(Math.round(f.w), Math.round(f.h)));
    store.set(`panel.${panel.index}`, woven);
    const idx = panel.index;
    if (canWeave()) {
      falWeave(woven, panel.name, true).then((img) => {
        if (!img) return;
        store.set(`panel.${idx}`, img);
        const el = document.querySelector<HTMLImageElement>(`img.woven[data-i="${idx}"]`);
        if (el) el.src = img;
        const k = document.querySelector<HTMLElement>(`p.kept[data-k="${idx}"]`);
        if (k) k.textContent = 'Woven into your tapestry by fal.';
      });
    }
    campaign.index = Math.min(CAMPAIGN.length, campaign.index + 1);
    store.set('campaign', campaign);
    if (campaign.index >= CAMPAIGN.length) {
      platform.unlock('whole_tapestry');
      setTimeout(() => sfx.file(narrKey('ending'), 0.95), 1200);
      const total = CAMPAIGN.reduce((a, _, i) => a + (campaign.won[i]?.time ?? 0), 0);
      if (total > 0) platform.campaignTime(total);
    }
  }
  let dailyLine = '';
  if (daily) {
    const best = store.get<{ day: number; time: number } | null>('daily', null);
    const prev = best && best.day === daily ? best.time : Infinity;
    if (r.won && r.time < prev) store.set('daily', { day: daily, time: r.time });
    if (r.won) platform.unlock('daily_panel');
    const b = Math.min(prev, r.won ? r.time : Infinity);
    dailyLine = Number.isFinite(b) ? `<p class="kept">Your best today: ${Math.floor(b / 60)}:${Math.floor(b % 60).toString().padStart(2, '0')}. A new cloth comes at midnight UTC.</p>` : '';
  }
  hud.show(false);
  const last = inCampaign && r.won && campaign.index >= CAMPAIGN.length;
  menu.show({
    heading: r.won ? (last ? 'The tapestry is finished' : 'Victory') : 'Defeat',
    text: `${panel.name}, ${mins}:${secs}. ${({ root: r.won ? 'You cut their root thread.' : 'They cut your root thread.', hold: r.won ? 'You held the holdings.' : 'They held the holdings.', last: r.won ? 'You led at the last stitch.' : 'They led at the last stitch.' } as Record<string, string>)[r.reason] ?? ''}`,
    html: (!r.won ? `<p class="kept">${({
      root: 'A thread cut right beside its spool ends the battle. Cut their lines before they reach your spool.',
      hold: 'Cut the threads that feed a holding and the soldiers on it unravel.',
      last: 'At the last stitch, more holdings wins. Be one holding ahead before 8 minutes.',
    } as Record<string, string>)[r.reason] ?? ''}</p>` : '') + (woven ? `<div class="woven-wrap"><img class="woven" data-i="${panel.index}" src="${woven}" alt="${panel.name}, woven"><p class="kept" data-k="${panel.index}">Woven into your tapestry.</p></div>` : '') + stats + dailyLine,
    buttons: [
      ...(inCampaign && r.won && !last ? [{ label: 'Next battle', onClick: () => giftMenu() }] : []),
      ...(last ? [{ label: 'Unroll the whole tapestry', onClick: () => tapestryView() }] : []),
      ...(!r.won || daily ? [{ label: 'Fight it again', onClick: () => startBattle(panel, inCampaign, daily) }] : []),
      { label: 'Back to the title', onClick: () => title() },
    ],
  });
}

/** The campaign as one long scroll: every won battle woven in, the rest still bare linen. */
function tapestryView() {
  const panels = CAMPAIGN.map((p, i) => {
    const img = campaign.won[i] ? store.get<string>(`panel.${i}`, '') : '';
    const src = img || weavePanel(p, null, 480, 300).toDataURL('image/jpeg', 0.8);
    const w = campaign.won[i];
    const cap = w ? `${p.name} &middot; ${Math.floor(w.time / 60)}:${Math.floor(w.time % 60).toString().padStart(2, '0')}` : `${p.name} &middot; not yet woven`;
    return `<figure class="tp${w ? '' : ' bare'}"><img src="${src}" alt="${p.name}"><figcaption>${cap}</figcaption></figure>`;
  }).join('');
  const done = campaign.won.filter(Boolean).length;
  menu.show({
    heading: done >= CAMPAIGN.length ? 'The story of your war' : 'Your tapestry',
    text: `${done} of 8 panels woven. Scroll along it.`,
    html: `<div class="scroll">${panels}</div>`,
    buttons: [{ label: 'Back to the title', onClick: () => title() }],
  });
  menu.root.querySelector('.panel')?.classList.add('wide');
}

/** After a won panel: pick one of three upgrades, then march on. */
function giftMenu() {
  const rng = new Rng(campaign.index * 7919 + campaign.upgrades.length * 31 + 5);
  const gifts: Upgrade[] = offer(campaign.upgrades, rng);
  const next = CAMPAIGN[campaign.index];
  const cards = gifts
    .map((g, i) => `<button class="gift" data-i="${i}">${giftIcon(g.id)}<b>${g.name}</b><span>${g.text}</span></button>`)
    .join('');
  const kept = campaign.upgrades.map((id) => upgradeById(id)?.name).filter(Boolean);
  menu.show({
    heading: 'A gift for the war',
    text: `Next: ${next.name}, against ${GENERAL_NAMES[next.general]}.${next.general === 'tailor' ? ' The Tailor will cut from your pattern, gifts and all.' : ''}`,
    html: `<div class="gifts">${cards}</div>${kept.length ? `<p class="kept">Already yours: ${kept.join(', ')}.</p>` : ''}`,
  });
  menu.root.querySelectorAll<HTMLButtonElement>('.gift').forEach((b) =>
    b.addEventListener('click', () => {
      campaign.upgrades.push(gifts[Number(b.dataset.i)].id);
      store.set('campaign', campaign);
      startCampaign();
    }),
  );
}

function pauseMenu() {
  if (!battle || battle.opts.demo) return;
  const b = battle;
  b.togglePause(true);
  menu.show({
    heading: 'The war tent',
    text: 'The battle waits.',
    buttons: [
      { label: 'Back to the battle', onClick: () => (menu.hide(), b.togglePause(false)) },
      { label: 'Start this panel again', onClick: () => startBattle(b.opts.panel, current.inCampaign, current.daily) },
      { label: 'Leave the battle', onClick: () => (menu.hide(), b.quit()) },
    ],
  });
}

// sound wakes on the first touch of a key or the mouse (browsers require a gesture)
const wake = () => {
  sfx.unlock();
  sfx.startScore();
};
window.addEventListener('pointerdown', wake, { capture: true });
window.addEventListener('keydown', wake, { capture: true });
document.addEventListener('click', (e) => {
  if ((e.target as Element | null)?.closest?.('button')) sfx.ui();
});
const muteBtn = document.createElement('button');
muteBtn.className = 'mute';
const showMute = () => {
  muteBtn.textContent = sfx.muted ? '♪̸' : '♪';
  muteBtn.title = sfx.muted ? 'Sound is off (M)' : 'Sound is on (M)';
};
showMute();
muteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  sfx.toggleMute();
  showMute();
});
document.body.append(muteBtn);

window.addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') {
    sfx.toggleMute();
    showMute();
  }
  if (e.key === 'Escape') {
    if (hud.closeHelp()) return;
    if (menu.visible && battle && !battle.opts.demo) {
      menu.hide();
      battle.togglePause(false);
    } else pauseMenu();
  }
});

let last = performance.now();
let t = 0;
// keep the battle smooth on slower laptops: step the detail down if frames run slow
const perf = { time: 0, dts: [] as number[] };
function watchFrames(raw: number) {
  // only real battles count: the title and the face off are not where a player feels the frame rate
  if (document.hidden || raw > 0.25 || !battle || battle.opts.demo || introOn) return;
  perf.time += raw;
  perf.dts.push(raw);
  if (perf.time < 4) return;
  // the median frame, not the average, so one hitch (a load, a tab switch) cannot drop the detail
  const sorted = perf.dts.sort((a, b) => a - b);
  const fps = 1 / sorted[sorted.length >> 1];
  perf.time = 0;
  perf.dts = [];
  if (t < 8 || fps >= 40 || quality === 'low' || DEBUG) return;
  quality = quality === 'high' ? 'medium' : 'low';
  stage.setQuality(quality);
  store.set('quality', quality);
  hud.toast(`Detail set to ${quality} to keep the battle smooth.`);
}
function frame(now: number) {
  if (FILM) {
    // the capture script steps the film; the page's own frames do nothing
    requestAnimationFrame(frame);
    return;
  }
  if (platform.paused) {
    // the page has rested the game: no simulation, no timers, no backlog on resume
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  const raw = (now - last) / 1000;
  const dt = Math.min(0.05, raw);
  last = now;
  t += dt;
  watchFrames(raw);
  if (stage.intro < 1 && battle?.opts.demo) stage.intro = Math.min(1, stage.intro + dt * 0.18);
  if (stage.ready && !introOn) battle?.update(dt); // no battle runs unseen behind the fade or the face off
  stage.render(dt, t);
  if (stage.ready) platform.ready();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
title();

if (FILM) {
  // the trailer lays its own sound in afterwards: log every cue with its frame instead of playing it
  const cues = ['snip', 'unravel', 'route', 'knot', 'cross', 'clash', 'holding', 'creak', 'alarm', 'win', 'lose', 'file', 'ui', 'scene', 'startScore', 'stopScore'] as const;
  for (const k of cues) (sfx as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => (film.log.push({ f: film.frame, k, a }), true);
}

// ?debug: hooks for headless screenshots (step the battle without waiting on frames)
if (DEBUG || FILM) {
  (window as unknown as { __sel: unknown }).__sel = {
    get battle() {
      return battle;
    },
    stage,
    ff(sec: number) {
      for (let i = 0; i < sec * 30; i++) battle?.update(1 / 30);
    },
    async autoplay(gen = 'cutter', level = 2) {
      const { General } = await import('./game/ai');
      if (battle) battle.ally = new General(battle.world, 0, gen as never, level, 4242);
    },
    tapestry: () => tapestryView(),
    start(i: number, campaign = false) {
      if (campaign) startCampaign();
      else startBattle(CAMPAIGN[i], false);
    },
    screen(x: number, y: number) {
      return stage.project({ x, y });
    },
    film,
    /** ?film: advance n frames of dt; draw every frame, or only the last */
    step(n = 1, dt = 1 / 60, drawAll = true) {
      for (let i = 0; i < n; i++) {
        film.advance(dt);
        t += dt;
        if (stage.intro < 1 && battle?.opts.demo) stage.intro = Math.min(1, stage.intro + dt * 0.18);
        if (stage.ready && !introOn) battle?.update(dt);
        if (drawAll || i === n - 1) stage.render(dt, t);
      }
    },
  };
}
