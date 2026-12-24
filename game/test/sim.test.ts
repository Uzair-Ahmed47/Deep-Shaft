import test from "node:test";
import assert from "node:assert/strict";
import { Sim, W, FREE_ENERGY } from "../src/sim.ts";
import { bot } from "./bot.ts";

const snap = (s: Sim) => JSON.stringify([s.x, s.y, s.ore, s.energy, s.durability, s.bag, s.gear, s.maxDepth, [...s.tiles]]);

test("replaying the log gives exactly the same result", () => {
  const s = bot(42, 25);
  assert.ok(s.log.length > 500);
  assert.equal(snap(Sim.replay(42, s.log)), snap(s));
});

test("different seeds make different mines", () => {
  assert.notDeepEqual(new Sim(1).tiles, new Sim(2).tiles);
});

test("running out of energy loses the bag but never strands the player", () => {
  const s = new Sim(7);
  s.bag.gold = 3;
  let r;
  do r = s.act("D"); while (r.type !== "rescue");
  assert.deepEqual([s.y, s.energy, s.bagValue], [0, FREE_ENERGY, 0]);
});

test("a broke player with a flat battery and broken tool can still play", () => {
  const s = new Sim(7);
  s.energy = 0; s.durability = 0; s.ore = 0;
  assert.equal(s.act("E").type, "shop");
  assert.equal(s.energy, FREE_ENERGY);
  while (s.y === 0) s.act("D");
  assert.ok(s.y > 0);
});

test("the shop is closed underground and never gives credit", () => {
  const s = new Sim(7);
  assert.equal(s.act("1").type, "none");
  s.ore = 1000; s.act("D"); s.act("D");
  assert.ok(s.y > 0);
  assert.equal(s.act("1").type, "none");
  assert.equal(s.ore, 1000);
});

test("full gear takes a while but every mine can fund it", (t) => {
  for (const seed of [42, 7, 2952, 99]) {
    let first = 0, full = 0, minutes = 0;
    const s = bot(seed, 60, (s, trip) => {
      const tiers = s.gear.tool + s.gear.suit + s.gear.drone;
      if (tiers && !first) first = trip;
      if (tiers === 9 && !full) (full = trip), (minutes = (s.log.length * 0.11) / 60);
    });
    t.diagnostic(`seed ${seed}: first upgrade trip ${first}, full gear trip ${full} (${minutes.toFixed(0)} min of key time), ${s.ore} ORE left`);
    assert.ok(first >= 1 && first <= 4, "first upgrade should come early");
    assert.ok(full >= 18, "full gear came too fast, or never");
  }
});

test("a careless player who digs straight down still reaches a first upgrade", (t) => {
  for (const seed of [42, 7, 2952]) {
    const s = new Sim(seed);
    let trips = 0;
    while (s.gear.tool < 1 && trips < 25) {
      const col = (++trips * 3) % W;
      while (s.x !== col) s.act(s.x < col ? "R" : "L");
      while (s.energy > s.y * 1.3 + 25) s.act("D");
      while (s.y > 0) s.act("U");
      s.act("$");
      if (s.durability < 30) s.act("F");
      s.act("1");
      s.act("E");
    }
    t.diagnostic(`seed ${seed}: first upgrade after ${trips} trips`);
    assert.equal(s.gear.tool, 1);
  }
});
