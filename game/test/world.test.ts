import test from "node:test";
import assert from "node:assert/strict";
import { Sim, T, W } from "../src/sim.ts";
import { Wallet, id } from "ethers";
import { linkMessage } from "../src/protocol.ts";
import { Claims } from "../../server/claims.ts";
import { World, Rejected } from "../../server/world.ts";
import { towards } from "./bot.ts";

const SEED = 42;
const A = "aaaaaaaa-0000-4000-8000-000000000000";
const B = "bbbbbbbb-0000-4000-8000-000000000000";
const C = "cccccccc-0000-4000-8000-000000000000";

function goTo(s: Sim, x: number, y: number) {
  while (s.x !== x || s.y !== y) assert.notEqual(s.act(towards(s, x, y)).type, "rescue", "test player ran out of energy");
}

/** Digs to the nearest ore, then paces up and down until the energy runs out. */
function collapse(): Sim {
  const s = new Sim(SEED);
  let best = [0, 0], d = 1e9;
  for (let y = 1; y < 12; y++) for (let x = 0; x < W; x++)
    if (s.tile(x, y) === T.Bronze && Math.abs(x - s.x) + y < d) (d = Math.abs(x - s.x) + y), (best = [x, y]);
  goTo(s, best[0], best[1]);
  while (!s.drops.length) { s.act("U"); if (!s.drops.length) s.act("D"); }
  return s;
}

function setup() {
  const w = new World(), a = collapse();
  w.sync(A, SEED, a.log);
  const b = new Sim(SEED);
  const [bag] = w.sync(B, SEED, b.log).bags;
  return { w, a, b, bag };
}

test("a collapse leaves the bag where the player fell, for others to see", () => {
  const { w, a, bag } = setup();
  assert.deepEqual([bag.x, bag.y, bag.value, bag.mine], [a.drops[0].x, a.drops[0].y, a.drops[0].value, false]);
  assert.ok(bag.value > 0 && a.bagValue === 0);
  assert.equal(w.sync(A, SEED, a.log).bags.length, 1, "syncing again must not copy the bag");
  assert.ok(!JSON.stringify(w.sync(B, SEED, "")).includes(A), "secret keys must not leak");
  assert.equal(w.sync(C, SEED + 1, "").bags.length, 0, "other mines don't see it");
});

test("finder and owner split the bag, and no $ORE is created", () => {
  const { w, a, b, bag } = setup();
  goTo(b, bag.x, bag.y);
  const before = b.bagValue;
  for (const g of w.claim(B, SEED, b.log, bag.id).grants) b.receive(g);
  const oreBefore = a.ore;
  for (const g of w.sync(A, SEED, a.log).grants) a.receive(g);
  const finder = b.bagValue - before, owner = a.ore - oreBefore;
  assert.equal(finder, Math.ceil(bag.value * 0.7));
  assert.equal(finder + owner, bag.value);
  assert.equal(b.receive({ id: `L${bag.id}`, value: finder }), false, "the same reward can't be used twice");
  assert.equal(w.sync(B, SEED, b.log).bags.length, 0);
  assert.equal(w.sync(A, SEED, a.log).bags.length, 0);
});

test("the owner gets everything back if they reach it first", () => {
  const { w, a, bag } = setup();
  goTo(a, bag.x, bag.y);
  const before = a.bagValue;
  for (const g of w.claim(A, SEED, a.log, bag.id).grants) a.receive(g);
  assert.equal(a.bagValue - before, bag.value);
});

test("only one player can take a bag", () => {
  const { w, b, bag } = setup();
  const c = Sim.replay(SEED, "");
  goTo(b, bag.x, bag.y);
  goTo(c, bag.x, bag.y);
  assert.equal(w.claim(B, SEED, b.log, bag.id).grants.length, 1);
  assert.equal(w.claim(B, SEED, b.log, bag.id).grants.length, 1);
  assert.equal(w.claim(C, SEED, c.log, bag.id).grants.length, 0);
});

test("a finder who collapses drops the found loot too", () => {
  const { w, b, bag } = setup();
  goTo(b, bag.x, bag.y);
  for (const g of w.claim(B, SEED, b.log, bag.id).grants) b.receive(g);
  const carried = b.bagValue;
  while (!b.drops.length) { b.act("U"); if (!b.drops.length) b.act("D"); }
  assert.ok(b.drops[0].value >= carried);
  assert.equal(w.sync(B, SEED, b.log).bags.length, 1);
});

test("cheating is rejected", () => {
  const { w, a, b, bag } = setup();
  const no = (f: () => unknown) => assert.throws(f, Rejected);
  no(() => w.claim(B, SEED, b.log, bag.id)); // not standing on it
  no(() => w.sync(B, SEED, "<L1:9999>")); // made-up loot
  no(() => w.sync(C, SEED, "<O1:9999>")); // made-up income
  no(() => w.sync(C, SEED, "1")); // upgrade without paying
  no(() => w.sync(C, SEED, "xyz")); // junk
  no(() => w.sync(A, SEED, a.log.slice(0, 10))); // rolled-back save
  no(() => w.sync("__proto__", SEED, ""));
  goTo(b, bag.x, bag.y);
  const [g] = w.claim(B, SEED, b.log, bag.id).grants;
  no(() => w.sync(B, SEED, `${b.log}<${g.id}:${g.value + 1}>`)); // edited reward
  no(() => w.sync(B, SEED, `${b.log}<${g.id}:${g.value}><${g.id}:${g.value}>`)); // used twice
});

const WEEK = Math.floor(Date.now() / (7 * 86400_000));
const W1 = "0x" + "1".repeat(40), W2 = "0x" + "2".repeat(40);
const no = (f: () => unknown, why: RegExp) => assert.throws(f, (e: Error) => e instanceof Rejected && why.test(e.message));

/** Digs straight down, sells and recharges, but never buys upgrades. */
function saver(seed: number): Sim {
  const s = new Sim(seed);
  for (let trip = 1; s.ore < 60; trip++) {
    assert.ok(trip < 40, "test player never saved up");
    while (s.x !== (trip * 3) % W) s.act(s.x < (trip * 3) % W ? "R" : "L");
    while (s.energy > s.y * 1.3 + 25) s.act("D");
    while (s.y > 0) s.act("U");
    s.act("$");
    s.act("E");
  }
  return s;
}

/** A player with at least 60 $ORE in this week's mine and a linked wallet. */
function rich() {
  const w = new World(), s = saver(WEEK);
  w.link(A, WEEK, s.log, W1);
  return { w, s };
}

test("moving $ORE to a wallet takes it out of the game", () => {
  const { w, s } = rich();
  const before = s.ore;
  for (const g of w.withdraw(A, WEEK, s.log, 20, 1000).grants) s.receive(g);
  assert.equal(s.ore, before - 20);
  assert.equal(Sim.replay(WEEK, s.log).ore, s.ore);
  w.sync(A, WEEK, s.log);
  assert.deepEqual(w.withdrawals(A).map((x) => [x.address, x.amount]), [[W1, 20]]);
  assert.match(w.withdrawals(A)[0].runId, /^0x[0-9a-f]{64}$/);
});

test("the same $ORE can't be claimed twice or spent after claiming", () => {
  const { w, s } = rich();
  w.withdraw(A, WEEK, s.log, s.ore, 1000);
  no(() => w.withdraw(A, WEEK, s.log, 1, 1000), /Not enough/); // hides the first claim from the log
  const cheat = Sim.replay(WEEK, s.log);
  assert.equal(cheat.act("1").type, "shop"); // buys an upgrade with $ORE that already left
  no(() => w.sync(A, WEEK, cheat.log), /already claimed/);
  no(() => w.withdraw(A, WEEK, cheat.log, 1, 1000), /already claimed/);
});

test("claims need a wallet, a sane amount and an open mine", () => {
  const { w, s } = rich();
  for (const bad of [0, -5, 1.5, NaN, 1001, "20" as unknown as number]) no(() => w.withdraw(A, WEEK, s.log, bad, 1000), /between/);
  no(() => w.withdraw(A, WEEK, s.log, s.ore + 1, 1e9), /Not enough/);
  no(() => w.withdraw(B, WEEK, "", 1, 1000), /Connect a wallet/);
  const old = saver(5); // an old mine picked by the player
  w.link(C, 5, old.log, W2);
  no(() => w.withdraw(C, 5, old.log, 1, 1000), /closed/);
});

test("one wallet claims from one save per mine, but keeps its gear in every save", () => {
  const { w, s } = rich();
  w.link(B, WEEK, s.log, W1.toUpperCase().replace("0X", "0x")); // same wallet, second save
  w.withdraw(B, WEEK, s.log, 5, 1000); // the first save to claim wins
  no(() => w.withdraw(A, WEEK, s.log, 5, 1000), /another save/);
  w.withdraw(B, WEEK, s.log, 5, 1000);
  assert.equal(w.equip(A, WEEK, s.log, [2, 0, 0]).grants.length, 1);
  no(() => w.link(A, WEEK, s.log, W2), /another wallet/);
  const last = saver(WEEK - 1);
  w.link(C, WEEK - 1, last.log, W1);
  w.withdraw(C, WEEK - 1, last.log, 5, 1000); // a different week is fine
});

test("linking needs a signature from that wallet, for that save", async () => {
  const claims = new Claims("localhost"), me = Wallet.createRandom(), thief = Wallet.createRandom();
  const sig = await me.signMessage(linkMessage(id(A), WEEK));
  assert.equal(claims.ownsWallet(me.address, sig, A, WEEK), true);
  assert.equal(claims.ownsWallet(me.address, sig, B, WEEK), false);
  assert.equal(claims.ownsWallet(me.address, await thief.signMessage(linkMessage(id(A), WEEK)), A, WEEK), false);
  assert.equal(claims.ownsWallet(me.address, "junk", A, WEEK), false);
});

test("the public test key can never sign for Sepolia", () => {
  assert.throws(() => new Claims("sepolia"), /SIGNER_KEY/);
  assert.throws(() => new Claims("sepolia", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"), /SIGNER_KEY/);
});

test("NFT gear lifts the tier in a new mine, once, and never lowers it", () => {
  const w = new World(), s = new Sim(WEEK);
  w.link(A, WEEK, "", W1);
  s.act("D"); s.act("D");
  const spent = s.maxEnergy - s.energy;
  for (const g of w.equip(A, WEEK, s.log, [3, 1, 0]).grants) s.receive(g);
  assert.deepEqual(s.gear, { tool: 3, suit: 1, drone: 0 });
  assert.equal(s.maxEnergy - s.energy, spent, "no free refill");
  const grants = w.equip(A, WEEK, s.log, [3, 1, 0]).grants;
  assert.equal(grants.length, 2, "asking again gives nothing new");
  for (const g of w.equip(A, WEEK, s.log, [1, 2, 0]).grants) s.receive(g);
  assert.deepEqual(s.gear, { tool: 3, suit: 2, drone: 0 });
  assert.deepEqual(Sim.replay(WEEK, s.log).gear, s.gear);
  w.sync(A, WEEK, s.log);
  no(() => w.sync(B, WEEK, "<N03:3>"), /never gave/);
});

test("the voted share decides the split, and never creates or loses $ORE", () => {
  for (const share of [60, 70, 80]) {
    const { w, a, b, bag } = setup();
    goTo(b, bag.x, bag.y);
    const [found] = w.claim(B, SEED, b.log, bag.id, share).grants;
    const [back] = w.sync(A, SEED, a.log).grants;
    assert.equal(found.value, Math.ceil((bag.value * share) / 100));
    assert.equal(found.value + (back?.value ?? 0), bag.value);
  }
});
