// All game rules live here, with no graphics and no real randomness.
// The same seed + the same action log always gives the same result, so a server
// can replay a run and check it before signing a $ORE claim.

export const W = 40;
export const H = 150;
export const START_X = 20;

export const T = { Empty: 0, Dirt: 1, Stone: 2, Bronze: 3, Silver: 4, Gold: 5, Bedrock: 6 } as const;
export type Tile = (typeof T)[keyof typeof T];

export const ORE_VALUE: Record<number, number> = { [T.Bronze]: 3, [T.Silver]: 8, [T.Gold]: 20 };
/** Cost of Bronze, Silver and Gold tier. Keep in step with GearNFT.sol. */
export const TIER_COST = [50, 250, 1000];
/** Full repair price for a Starter, Bronze, Silver or Gold tool. Bronze and up match GearNFT.sol. */
export const REPAIR_COST = [10, 15, 30, 60];
/** Energy bought per $ORE with a Starter, Bronze, Silver or Gold suit. */
export const ENERGY_PER_ORE = [40, 30, 20, 15];
export const TIER_NAME = ["Starter", "Bronze", "Silver", "Gold"];
/** Energy a broke or rescued miner always gets, so nobody can get stuck. */
export const FREE_ENERGY = 60;

export type Gear = "tool" | "suit" | "drone";
/** U/D/L/R move or dig. $ sell, E energy, F fix, 1/2/3 upgrade tool/suit/drone. */
export type Action = "U" | "D" | "L" | "R" | "$" | "E" | "F" | "1" | "2" | "3";

/** A bag left behind when a miner collapsed. */
export interface Drop { x: number; y: number; value: number }
/** Something the server gave us. L<bag> = loot from a bag we found, O<bag> = our share of a bag
 * someone else found, W<run> = $ORE that left the game for our wallet,
 * N<kind><tier> = gear we own as an NFT (kind 0 tool, 1 suit, 2 drone). */
export interface Grant { id: string; value: number }

/** loot is the $ORE value of recovered bags. It must be carried up and sold like ore. */
const emptyBag = () => ({ bronze: 0, silver: 0, gold: 0, loot: 0 });

export type Result =
  | { type: "move" }
  | { type: "hit"; x: number; y: number; tile: Tile }
  | { type: "break"; x: number; y: number; tile: Tile; collected: { x: number; y: number; tile: Tile }[] }
  | { type: "rescue"; lost: number }
  | { type: "shop"; text: string }
  | { type: "none" };

const DIR: Record<string, [number, number]> = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const UPGRADE: Record<string, Gear> = { "1": "tool", "2": "suit", "3": "drone" };

function rand(seed: number, x: number, y: number): number {
  let h = (seed ^ Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export class Sim {
  readonly seed: number;
  readonly tiles: Uint8Array;
  log = "";
  x = START_X;
  y = 0;
  ore = 0;
  maxDepth = 0;
  energy: number;
  durability: number;
  bag = emptyBag();
  /** Every bag this player has dropped, in order. */
  drops: Drop[] = [];
  /** Server rewards already used, by id. */
  received = new Map<string, number>();
  gear: Record<Gear, number> = { tool: 0, suit: 0, drone: 0 };
  private damage = new Map<number, number>();

  constructor(seed: number) {
    this.seed = seed;
    this.tiles = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) this.tiles[y * W + x] = this.generate(x, y);
    this.energy = this.maxEnergy;
    this.durability = this.maxDurability;
  }

  static replay(seed: number, log: string): Sim {
    const s = new Sim(seed);
    for (const [token, id, value] of log.matchAll(/<([LOWN]\d+):(\d+)>|[^]/g)) {
      if (id) s.receive({ id, value: Number(value) });
      else s.act(token as Action);
    }
    return s;
  }

  get maxEnergy() { return 140 + 80 * this.gear.suit; }
  get maxDurability() { return 150 + 150 * this.gear.tool; }
  get bagValue() {
    return this.bag.bronze * ORE_VALUE[T.Bronze] + this.bag.silver * ORE_VALUE[T.Silver] + this.bag.gold * ORE_VALUE[T.Gold] + this.bag.loot;
  }
  get atSurface() { return this.y === 0; }
  get energyCost() { return Math.ceil((this.maxEnergy - this.energy) / ENERGY_PER_ORE[this.gear.suit]); }
  get repairCost() { return REPAIR_COST[this.gear.tool]; }
  upgradeCost(g: Gear): number | null { return TIER_COST[this.gear[g]] ?? null; }

  tile(x: number, y: number): Tile {
    if (x < 0 || x >= W || y < 0 || y >= H) return T.Bedrock;
    return this.tiles[y * W + x] as Tile;
  }

  /** How much of a tile has been dug away, 0 to 1. */
  progress(x: number, y: number): number {
    return (this.damage.get(y * W + x) ?? 0) / this.hardness(x, y);
  }

  /** Hits left to dig out a tile with a working tool (0 if already empty). */
  hitsToBreak(x: number, y: number): number {
    if (this.tile(x, y) === T.Empty) return 0;
    return Math.ceil((this.hardness(x, y) - (this.damage.get(y * W + x) ?? 0)) / (1 + this.gear.tool));
  }

  act(a: Action): Result {
    const r = a in DIR ? this.step(...DIR[a]) : this.shop(a);
    if (r.type !== "none") this.log += a;
    return r;
  }

  /** Uses a server reward once. It goes in the log, so replays include it. */
  receive(g: Grant): boolean {
    if (this.received.has(g.id)) return false;
    this.received.set(g.id, g.value);
    if (g.id[0] === "L") this.bag.loot += g.value;
    else if (g.id[0] === "W") this.ore -= g.value;
    else if (g.id[0] === "N") this.equip((["tool", "suit", "drone"] as const)[Number(g.id[1])], g.value);
    else this.ore += g.value;
    this.log += `<${g.id}:${g.value}>`;
    return true;
  }

  /** NFT gear lifts us to its tier. It adds the extra capacity, not a free refill. */
  private equip(g: Gear, tier: number) {
    if (tier <= this.gear[g]) return;
    const energy = this.maxEnergy, durability = this.maxDurability;
    this.gear[g] = tier;
    this.energy += this.maxEnergy - energy;
    this.durability += this.maxDurability - durability;
  }

  private step(dx: number, dy: number): Result {
    const x = this.x + dx, y = this.y + dy;
    const tile = this.tile(x, y);
    if (tile === T.Bedrock) return { type: "none" };

    if (tile === T.Empty) {
      this.x = x;
      this.y = y;
      this.maxDepth = Math.max(this.maxDepth, y);
      // Walking around on the surface is free.
      return y === 0 && dy === 0 ? { type: "move" } : this.spend(1, { type: "move" });
    }

    const broken = this.durability <= 0;
    const i = y * W + x;
    const dmg = (this.damage.get(i) ?? 0) + (broken ? 1 : 1 + this.gear.tool);
    if (!broken) this.durability--;
    const cost = broken ? 2 : 1;
    if (dmg < this.hardness(x, y)) {
      this.damage.set(i, dmg);
      return this.spend(cost, { type: "hit", x, y, tile });
    }
    const collected = [{ x, y, tile }, ...this.droneReach(x, y)].filter((c) => c.tile in ORE_VALUE);
    this.clear(x, y);
    for (const c of collected) {
      this.clear(c.x, c.y);
      if (c.tile === T.Bronze) this.bag.bronze++;
      else if (c.tile === T.Silver) this.bag.silver++;
      else this.bag.gold++;
    }
    return this.spend(cost, { type: "break", x, y, tile, collected });
  }

  /** Drones pull in ore up to one tile further away per tier, in straight lines. */
  private droneReach(x: number, y: number) {
    const found: { x: number; y: number; tile: Tile }[] = [];
    for (const [dx, dy] of Object.values(DIR))
      for (let n = 1; n <= this.gear.drone; n++) found.push({ x: x + dx * n, y: y + dy * n, tile: this.tile(x + dx * n, y + dy * n) });
    return found;
  }

  private spend(n: number, r: Result): Result {
    this.energy -= n;
    if (this.energy > 0 || this.atSurface) {
      this.energy = Math.max(0, this.energy);
      return r;
    }
    const lost = this.bagValue;
    if (lost) this.drops.push({ x: this.x, y: this.y, value: lost });
    this.bag = emptyBag();
    this.x = START_X;
    this.y = 0;
    this.energy = FREE_ENERGY;
    return { type: "rescue", lost };
  }

  private shop(a: Action): Result {
    if (!this.atSurface) return { type: "none" };
    if (a === "$") {
      const v = this.bagValue;
      if (!v) return { type: "none" };
      this.ore += v;
      this.bag = emptyBag();
      return { type: "shop", text: `Sold your ore for ${v} $ORE` };
    }
    if (a === "E") {
      if (this.energy >= this.maxEnergy) return { type: "none" };
      if (this.pay(this.energyCost)) {
        this.energy = this.maxEnergy;
        return { type: "shop", text: "Battery full" };
      }
      if (this.energy >= FREE_ENERGY) return { type: "none" };
      this.energy = FREE_ENERGY;
      return { type: "shop", text: "Free emergency charge" };
    }
    if (a === "F") {
      if (this.durability >= this.maxDurability || !this.pay(this.repairCost)) return { type: "none" };
      this.durability = this.maxDurability;
      return { type: "shop", text: "Tool repaired" };
    }
    const g = UPGRADE[a];
    const cost = g && this.upgradeCost(g);
    if (!g || cost == null || !this.pay(cost)) return { type: "none" };
    this.gear[g]++;
    if (g === "tool") this.durability = this.maxDurability;
    if (g === "suit") this.energy = this.maxEnergy;
    return { type: "shop", text: `${TIER_NAME[this.gear[g]]} ${g} unlocked` };
  }

  private pay(n: number): boolean {
    if (this.ore < n) return false;
    this.ore -= n;
    return true;
  }

  private clear(x: number, y: number) {
    this.tiles[y * W + x] = T.Empty;
    this.damage.delete(y * W + x);
  }

  private hardness(x: number, y: number): number {
    const t = this.tile(x, y);
    return (t === T.Dirt ? 1 : t === T.Stone ? 3 : 2) + Math.floor(y / 30);
  }

  private generate(x: number, y: number): Tile {
    if (y === 0) return T.Empty;
    if (y === H - 1) return T.Bedrock;
    const r = rand(this.seed, x, y);
    const d = y / H;
    const gold = y > 35 ? 0.05 * d : 0;
    const silver = y > 10 ? 0.02 + 0.06 * d : 0;
    const bronze = y > 1 ? 0.1 : 0;
    if (r < gold) return T.Gold;
    if (r < gold + silver) return T.Silver;
    if (r < gold + silver + bronze) return T.Bronze;
    if (r > 0.92 - 0.35 * d && y > 3) return T.Stone;
    return T.Dirt;
  }
}
