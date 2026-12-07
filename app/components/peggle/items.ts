// The things the panda tosses, one theme per shot. Swap or add entries here;
// each is a 16 x 16 sprite under public/game/peggle/items/. A file that is
// missing falls back to the coconut, so a new item can be listed before its
// art lands.

export type ShotItem = {
  key: string;
  file: string;
  name: string;
};

const DIR = "/game/peggle/items";

export const FALLBACK_ITEM: ShotItem = { key: "coconut", file: `${DIR}/coconut.png`, name: "Coconut" };

/** The regular shots, used in turn. */
export const ITEMS: ShotItem[] = [
  FALLBACK_ITEM,
  { key: "apple", file: `${DIR}/apple.png`, name: "Apple" },
  { key: "bamboo-shoot", file: `${DIR}/bamboo-shoot.png`, name: "Bamboo shoot" },
  { key: "peach", file: `${DIR}/peach.png`, name: "Peach" },
];

/** Free balls (boat catches and big shots). */
export const FREE_ITEM: ShotItem = { key: "golden-coconut", file: `${DIR}/golden-coconut.png`, name: "Golden coconut" };

export const ALL_ITEMS: ShotItem[] = [...ITEMS, FREE_ITEM];

/** The item for the n-th regular shot of a board (0-based). */
export function itemForShot(n: number): ShotItem {
  return ITEMS[((n % ITEMS.length) + ITEMS.length) % ITEMS.length];
}
