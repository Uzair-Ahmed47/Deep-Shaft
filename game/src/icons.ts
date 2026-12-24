// Gear pictures as simple shapes, used by the menus, the game and the NFTs.
// GearArt.sol holds the same shapes; a contract test fails if they differ.

import type { Gear } from "./sim.ts";

export const KINDS: Gear[] = ["tool", "suit", "drone"];
export const GEAR_NAME: Record<Gear, string> = { tool: "Pickaxe", suit: "Miner Suit", drone: "Ore Drone" };
/** Starter, Bronze, Silver, Gold. */
export const TIER_COLOR = ["#a99c90", "#c97b3f", "#cfd8df", "#f0bd55"];

/** Drawn in a 100 x 100 box. No fill means "use the tier colour". */
export const GEAR_ART: Record<Gear, { d: string; fill?: string }[]> = {
  tool: [
    { d: "M24 84L58 38L68 45L34 91Z", fill: "#7a4a2b" },
    { d: "M16 38Q50 4 90 50L80 56Q54 28 24 46Z" },
  ],
  suit: [
    { d: "M20 62Q18 22 50 22Q82 22 80 62Z" },
    { d: "M10 58H90V69Q50 80 10 69Z", fill: "#4b372c" },
    { d: "M38 42A12 12 0 1 0 62 42A12 12 0 1 0 38 42Z", fill: "#fff3b8" },
  ],
  drone: [
    { d: "M10 26H44V34H10ZM56 26H90V34H56ZM24 34H30V44H24ZM70 34H76V44H70Z", fill: "#4b372c" },
    { d: "M26 42H74Q82 42 82 50V68Q82 78 72 78H28Q18 78 18 68V50Q18 42 26 42Z" },
    { d: "M39 60A11 11 0 1 0 61 60A11 11 0 1 0 39 60Z", fill: "#4fc7bd" },
  ],
};

export const gearParts = (kind: Gear, color: string) =>
  GEAR_ART[kind].map((p) => `<path d="${p.d}" fill="${p.fill ?? color}"/>`).join("");

/** A sticker-style picture for an <img> tag. */
export function gearImage(kind: Gear, tier: number): string {
  const parts = gearParts(kind, TIER_COLOR[tier]);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g stroke="#fffdf7" stroke-width="10" stroke-linejoin="round">${parts}</g>${parts}</svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
