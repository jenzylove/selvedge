/**
 * The fal half of the tapestry. When the game is built with VITE_WEAVE_URL pointing at our own small server
 * (server/weave-server.mjs, which holds the fal key), the battle map is sent as a guide image and comes back
 * woven by fal in a medieval style. Without it, or if the server is slow or down, the offline panel stays.
 */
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
    return await shrink(j.image);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Keep what we store small: redraw it as a 768-wide JPEG. */
async function shrink(src: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = 768;
      const h = Math.round((img.height / img.width) * w);
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      cv.getContext('2d')!.drawImage(img, 0, 0, w, h);
      try {
        resolve(cv.toDataURL('image/jpeg', 0.82));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
