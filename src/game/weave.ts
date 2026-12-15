/**
 * The fal half of the tapestry. When the game is built with VITE_WEAVE_URL pointing at our own small server
 * (server/weave-server.mjs, which holds the fal key), the battle map is sent as a guide image and comes back
 * woven by fal in a medieval style. Without it, or if the server is slow or down, the offline panel stays.
 */
import { fieldRect } from '../ui/tapestry';

const URL_ = (import.meta.env.VITE_WEAVE_URL as string | undefined) ?? '';

export const canWeave = () => !!URL_;

export async function falWeave(guideJpeg: string, panelName: string, won: boolean, timeoutMs = 45000): Promise<string | null> {
  if (!URL_) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(URL_, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image: guideJpeg, title: panelName, won }),
      signal: ctl.signal,
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { image?: string };
    if (!j.image || !/^(data:image\/|https:\/\/)/.test(j.image)) return null;
    return await shrink(j.image, guideJpeg);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keep what we store small, and keep our own lettering: fal cannot spell, so only the woven battle field
 * comes from fal and is laid into our panel, whose Latin inscription and border stay as we drew them.
 */
async function shrink(src: string, guide: string): Promise<string | null> {
  const load = (u: string) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = u;
    });
  const [art, base] = await Promise.all([load(src), load(guide)]);
  if (!art || !base) return null;
  const w = 768;
  const h = Math.round((base.height / base.width) * w);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  g.drawImage(base, 0, 0, w, h);
  const d = fieldRect(w, h);
  const s = fieldRect(art.width, art.height);
  g.drawImage(art, s.x, s.y, s.w, s.h, d.x, d.y, d.w, d.h);
  try {
    return cv.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
}
