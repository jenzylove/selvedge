/** Small DOM helpers for the title, pause and result screens. */
export interface MenuButton {
  label: string;
  onClick: () => void;
  small?: boolean;
  on?: boolean;
  disabled?: boolean;
}

export class Menu {
  root = document.createElement('div');
  private panel = document.createElement('div');

  constructor(host: HTMLElement) {
    this.root.className = 'menu';
    this.panel.className = 'panel';
    this.root.append(this.panel);
    this.root.style.display = 'none';
    host.append(this.root);
  }

  show(opts: { title?: string; heading?: string; text?: string; html?: string; buttons?: MenuButton[]; rows?: MenuButton[][]; transparent?: boolean }) {
    const p = this.panel;
    p.innerHTML = '';
    p.style.background = opts.transparent ? 'radial-gradient(ellipse closest-side, rgba(20,13,8,0.58), rgba(20,13,8,0.32) 58%, rgba(20,13,8,0) 100%)' : '';
    p.style.padding = opts.transparent ? '50px 170px 70px' : '';
    p.style.maxWidth = opts.transparent ? '1000px' : '';
    p.style.boxShadow = opts.transparent ? 'none' : '';
    if (opts.title) p.insertAdjacentHTML('beforeend', `<h1>${opts.title}</h1>`);
    if (opts.heading) p.insertAdjacentHTML('beforeend', `<h2>${opts.heading}</h2>`);
    if (opts.text) p.insertAdjacentHTML('beforeend', `<p>${opts.text}</p>`);
    if (opts.html) p.insertAdjacentHTML('beforeend', opts.html);
    const mk = (b: MenuButton) => {
      const e = document.createElement('button');
      e.className = `btn${b.small ? ' small' : ''}${b.on ? ' on' : ''}`;
      e.textContent = b.label;
      e.disabled = !!b.disabled;
      e.addEventListener('click', (ev) => {
        ev.stopPropagation();
        b.onClick();
      });
      return e;
    };
    if (opts.rows) {
      for (const r of opts.rows) {
        const row = document.createElement('div');
        row.className = 'row';
        r.forEach((b) => row.append(mk(b)));
        p.append(row);
      }
    }
    if (opts.buttons?.length) {
      const box = document.createElement('div');
      box.className = 'btns';
      opts.buttons.forEach((b) => box.append(mk(b)));
      p.append(box);
    }
    this.root.style.display = '';
  }

  hide() {
    this.root.style.display = 'none';
  }

  get visible() {
    return this.root.style.display !== 'none';
  }
}

/** The title, stitched in gold: an SVG text whose stroke is drawn in, then filled. */
export function stitchedTitle(text: string) {
  return `<svg class="stitch-title" viewBox="0 0 640 130" width="640" height="130" aria-label="${text}">
    <defs>
      <linearGradient id="gt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset="0.5" stop-color="#e0b453"/><stop offset="1" stop-color="#8a6420"/></linearGradient>
      <pattern id="satin" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(55)"><rect width="5" height="5" fill="url(#gt)"/><rect width="1.4" height="5" fill="rgba(255,255,255,0.28)"/></pattern>
    </defs>
    <text x="320" y="100" text-anchor="middle" class="st-fill">${text}</text>
    <text x="320" y="100" text-anchor="middle" class="st-run">${text}</text>
  </svg>`;
}
