// The board powers: what a green peg does. Each board names one. Icons are
// 16 x 16 sprites under public/game/peggle/powers/ (a missing file falls
// back to the green peg, so a power can be listed before its art lands).

export type PowerKey = "split" | "pop" | "owl" | "fire" | "bounce";

export type PowerDef = {
  key: PowerKey;
  name: string;
  /** One short line for the board-start banner and the trail map. */
  blurb: string;
  icon: string;
};

const DIR = "/game/peggle/powers";

export const POWERS: Record<PowerKey, PowerDef> = {
  split: { key: "split", name: "Coconut Split", blurb: "The toss splits in two", icon: `${DIR}/split.png` },
  pop: { key: "pop", name: "Pepper Pop", blurb: "Lights every peg nearby", icon: `${DIR}/pop.png` },
  owl: { key: "owl", name: "Owl Eye", blurb: "A long aim guide for 3 tosses", icon: `${DIR}/owl.png` },
  fire: { key: "fire", name: "Fire Shot", blurb: "Burns straight through pegs", icon: `${DIR}/fire.png` },
  bounce: { key: "bounce", name: "Bounce Back", blurb: "A missed toss comes back once", icon: `${DIR}/bounce.png` },
};

/** Pepper Pop: pegs whose centre is within this many board units light up. */
export const POP_RADIUS = 66;
/** Owl Eye: tosses that get the long guide (the one in flight's next ones). */
export const OWL_SHOTS = 3;
/** Owl Eye: how many seconds of flight the long guide shows. */
export const OWL_GUIDE_T = 2.4;
/** Fire Shot: seconds the toss burns through pegs. */
export const FIRE_TIME = 2.6;
