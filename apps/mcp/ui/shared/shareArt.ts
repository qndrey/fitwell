// The large pictures for a share card. The server has them (src/tools/shareArt.ts) and sends one when a card needs it; a chat that does not let a view read
// resources, or no network, gives null, and the card is drawn with what the view has.
import type { App } from '@modelcontextprotocol/ext-apps';

export type Art = CanvasImageSource & { width: number; height: number };

const kept = new Map<string, Promise<Art | null>>();

export async function decode(src: string): Promise<Art | null> {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

async function load(app: App, name: string): Promise<Art | null> {
  try {
    const { contents } = await app.readServerResource({ uri: `fitwell://share-art/${name}` }, { timeout: 8000 });
    const c = contents[0];
    return c && 'blob' in c && c.blob ? await decode(`data:${c.mimeType ?? 'image/webp'};base64,${c.blob}`) : null;
  } catch {
    return null;
  }
}

/** Asked for once per view; one that did not come is asked for again the next time a card is made. */
export function largeArt(app: App, name: string): Promise<Art | null> {
  const known = kept.get(name);
  if (known) return known;
  const p = load(app, name).then((art) => {
    if (!art) kept.delete(name);
    return art;
  });
  kept.set(name, p);
  return p;
}
