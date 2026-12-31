import files from '../ui/generated/pagePictures';

/**
 * The paper person on the pages the server owns (sign-in, import, unsubscribe): standing behind the first card, beside the title. The real pixel sizes, about
 * twice what is shown. scripts/build-ui.ts builds in the pictures named here. Decoration only: no words, and none on the serious pages (privacy, terms, support, keys).
 */
export const PAGE_PICTURES = {
  door: [139, 370],
  box: [163, 360],
  star: [163, 370],
  trip: [242, 340],
  bench: [427, 270],
  'with-truck': [467, 330],
} as const;
export type PagePicture = keyof typeof PAGE_PICTURES;

/** The title of a page, with a picture beside it. What follows must be a card: it hides the feet. */
export function title(html: string, picture: PagePicture): string {
  const [w, h] = PAGE_PICTURES[picture];
  return `<div class="top${w > h ? ' wide' : ''}"><h1>${html}</h1><img src="/paper/${picture}.webp" alt="" width="${w}" height="${h}"></div>`;
}

/** Answers /paper/<name>.webp, or null for any other address. */
export function pagePicture(path: string): Response | null {
  const name = path.match(/^\/paper\/([\w-]+)\.webp$/)?.[1];
  if (!name || !Object.hasOwn(files, name)) return null;
  return new Response(Uint8Array.from(atob(files[name]!), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=86400' } });
}
