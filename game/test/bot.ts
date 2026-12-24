import { Sim, T, W, H, ORE_VALUE, type Action } from "../src/sim.ts";

/** Next step towards an ore: go sideways underground first, then up or down. */
export function towards(s: Sim, x: number, y: number, cx = s.x, cy = s.y): Action {
  if (cy === 0) return cx < x ? "R" : cx > x ? "L" : "D";
  return cx < x ? "R" : cx > x ? "L" : cy < y ? "D" : "U";
}

/** Energy to reach an ore along that route, counting digging. */
function routeCost(s: Sim, x: number, y: number): number {
  let cx = s.x, cy = s.y, cost = 0;
  while (cx !== x || cy !== y) {
    const a = towards(s, x, y, cx, cy);
    cx += a === "R" ? 1 : a === "L" ? -1 : 0;
    cy += a === "D" ? 1 : a === "U" ? -1 : 0;
    cost += 1 + s.hitsToBreak(cx, cy) * (s.durability > 0 ? 1 : 2);
  }
  return cost;
}

/** A sensible player: takes the best value ore it can return from, sells, then shops. */
export function bot(seed: number, trips: number, onTrip?: (s: Sim, trip: number) => void): Sim {
  const s = new Sim(seed);
  for (let t = 0; t < trips; t++) {
    for (;;) {
      let best: [number, number] | null = null, bestScore = 0;
      for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
        const value = ORE_VALUE[s.tile(x, y)];
        if (!value) continue;
        const cost = routeCost(s, x, y);
        // The way up from (x, y) may need digging too, so keep a margin.
        let back = 10;
        for (let up = y - 1; up > 0; up--) back += 1 + s.hitsToBreak(x, up);
        if (cost + back <= s.energy && value / cost > bestScore) (bestScore = value / cost), (best = [x, y]);
      }
      if (!best) break;
      const [x, y] = best;
      while (s.tile(x, y) !== T.Empty) if (s.act(towards(s, x, y)).type === "rescue") break;
    }
    while (s.y > 0) if (s.act("U").type === "rescue") break;
    s.act("$");
    if (s.durability < s.maxDurability / 3) s.act("F");
    s.act("E");
    for (const a of ["1", "2", "3"] as Action[]) s.act(a);
    onTrip?.(s, t + 1);
  }
  return s;
}
