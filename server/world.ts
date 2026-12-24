// The shared world: which bags are lying in the mine, and who gets them.
// It never trusts the browser. It replays the player's whole action log and only
// believes what the replay shows.

import { randomBytes } from "node:crypto";
import { DEFAULT_SHARE } from "../game/src/protocol.ts";
import { Sim, type Grant } from "../game/src/sim.ts";

interface Bag { id: number; seed: number; x: number; y: number; value: number; owner: string; finder?: string }
interface Player {
  name: string; seed: number; log: string; drops: number; grants: Grant[];
  wallet?: string;
  withdrawals?: Withdrawal[];
}
/** $ORE taken out of the game. The contract accepts each runId once. */
export interface Withdrawal { runId: string; address: string; amount: number }

export interface BagView { id: number; x: number; y: number; value: number; owner: string; mine: boolean }
export interface WorldView { name: string; bags: BagView[]; grants: Grant[]; wallet: string | null; finderShare?: number }

export class Rejected extends Error {}

export class World {
  players: Record<string, Player> = {};
  bags: Bag[] = [];
  /** "<mine>:<wallet>" -> player key. Only one save per wallet can claim from a mine, so digging it again earns nothing. */
  wallets: Record<string, string> = {};

  /** Checks a player's log, adds any bag they dropped and tells them what is in the mine. */
  sync(key: string, seed: number, log: string): WorldView {
    this.check(key, seed, log);
    return this.view(key);
  }

  /**
   * Gives a bag to the player if the replay shows them standing on it and nobody took it yet.
   * finderShare: percent of someone else's bag the finder keeps. The rest goes back to its owner.
   */
  claim(key: string, seed: number, log: string, bagId: number, finderShare = DEFAULT_SHARE): WorldView {
    const sim = this.check(key, seed, log);
    const bag = this.bags.find((b) => b.id === bagId && b.seed === seed);
    if (!bag) throw new Rejected("No such bag");
    if (bag.finder) return this.view(key); // somebody was faster
    if (sim.x !== bag.x || sim.y !== bag.y) throw new Rejected("You are not at that bag");

    bag.finder = key;
    const own = bag.owner === key;
    const share = own ? bag.value : Math.ceil((bag.value * finderShare) / 100);
    this.players[key].grants.push({ id: `L${bag.id}`, value: share });
    if (!own && bag.value > share) this.players[bag.owner].grants.push({ id: `O${bag.id}`, value: bag.value - share });
    return this.view(key);
  }

  /** Ties a wallet to this save. The caller must have checked the wallet's signature. */
  link(key: string, seed: number, log: string, address: string): WorldView {
    this.check(key, seed, log);
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Rejected("Bad wallet address");
    const wallet = address.toLowerCase(), p = this.players[key];
    if (p.wallet && p.wallet !== wallet) throw new Rejected("This save belongs to another wallet");
    p.wallet = wallet;
    return this.view(key);
  }

  /** Lets a player use the NFT gear they own. tiers = best tier per kind: tool, suit, drone (0 = none). */
  equip(key: string, seed: number, log: string, tiers: number[]): WorldView {
    this.check(key, seed, log);
    const { grants } = this.players[key];
    tiers.forEach((tier, kind) => {
      const id = `N${kind}${tier}`;
      if (tier && !grants.some((g) => g.id === id)) grants.push({ id, value: tier });
    });
    return this.view(key);
  }

  walletOf(key: string): string | undefined {
    return Object.hasOwn(this.players, key) ? this.players[key].wallet : undefined;
  }

  /** Takes $ORE out of the game so it can be minted to the linked wallet. */
  withdraw(key: string, seed: number, log: string, amount: number, cap: number): WorldView {
    const sim = this.check(key, seed, log);
    const p = this.players[key];
    if (!p.wallet) throw new Rejected("Connect a wallet first");
    const week = this.week();
    if (seed !== week && seed !== week - 1) throw new Rejected("This mine is closed. Start a new one to claim.");
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > cap) throw new Rejected(`Claim between 1 and ${cap} $ORE at a time`);
    if (amount > sim.ore - this.unapplied(p, sim)) throw new Rejected("Not enough $ORE");
    const slot = `${seed}:${p.wallet}`;
    if ((this.wallets[slot] ??= key) !== key) throw new Rejected("This wallet already claimed from another save in this mine. It can claim again in next week's mine.");
    const list = (p.withdrawals ??= []);
    list.push({ runId: "0x" + randomBytes(32).toString("hex"), address: p.wallet, amount });
    p.grants.push({ id: `W${list.length}`, value: amount });
    return this.view(key);
  }

  withdrawals(key: string): Withdrawal[] {
    return (Object.hasOwn(this.players, key) && this.players[key].withdrawals) || [];
  }

  /** The mine number for right now. Must match weekSeed() in the game. */
  private week() { return Math.floor(Date.now() / (7 * 86400_000)); }

  /** $ORE already withdrawn that the player's log doesn't show yet. */
  private unapplied(p: Player, sim: Sim) {
    return p.grants.reduce((sum, g) => sum + (g.id[0] === "W" && !sim.received.has(g.id) ? g.value : 0), 0);
  }

  private check(key: string, seed: number, log: string): Sim {
    if (typeof key !== "string" || !/^[0-9a-f-]{36}$/.test(key)) throw new Rejected("Bad player key");
    if (!Number.isSafeInteger(seed) || typeof log !== "string") throw new Rejected("Bad request");
    const old = Object.hasOwn(this.players, key) ? this.players[key] : undefined;
    if (old && (old.seed !== seed || !log.startsWith(old.log))) throw new Rejected("Save does not continue the last one");

    const sim = Sim.replay(seed, log);
    if (sim.log !== log) throw new Rejected("Log has impossible actions");
    for (const [id, value] of sim.received)
      if (!old?.grants.some((g) => g.id === id && g.value === value)) throw new Rejected("Log has a reward we never gave");

    if (sim.ore - (old ? this.unapplied(old, sim) : 0) < 0) throw new Rejected("That $ORE was already claimed");

    const p = (this.players[key] = old ?? { name: `Miner-${key.slice(0, 4)}`, seed, log, drops: 0, grants: [] });
    p.log = log;
    for (const d of sim.drops.slice(p.drops)) this.bags.push({ id: this.bags.length + 1, seed, ...d, owner: key });
    p.drops = sim.drops.length;
    return sim;
  }

  private view(key: string): WorldView {
    const { name, seed, grants, wallet } = this.players[key];
    const bags = this.bags
      .filter((b) => b.seed === seed && !b.finder)
      .map((b) => ({ id: b.id, x: b.x, y: b.y, value: b.value, owner: this.players[b.owner].name, mine: b.owner === key }));
    return { name, bags, grants, wallet: wallet ?? null }; // keys are secret, so only names go out
  }
}
