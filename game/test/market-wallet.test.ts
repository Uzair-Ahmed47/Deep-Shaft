import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEther } from "ethers";
import { ChainWallet } from "../src/wallet.ts";

const seller = "0x1111111111111111111111111111111111111111";
const buyer = "0x2222222222222222222222222222222222222222";
const target = "0x3333333333333333333333333333333333333333";
const tx = { hash: "0xtest", wait: async () => {} };
function stub(wallet: ChainWallet, name: string, value: unknown) {
  Object.defineProperty(wallet, name, { value, configurable: true });
}

test("market purchase approves the exact amount and pins reviewed seller and price", async () => {
  const wallet = new ChainWallet(), calls: unknown[][] = [];
  wallet.address = buyer;
  stub(wallet, "signer", async () => ({}));
  stub(wallet, "market", () => ({ target, buy: async (...args: unknown[]) => { calls.push(["buy", ...args]); return tx; } }));
  stub(wallet, "ore", () => ({ balanceOf: async () => parseEther("200"), allowance: async () => 0n, approve: async (...args: unknown[]) => { calls.push(["approve", ...args]); return tx; } }));
  const price = parseEther("100.123456789123456789");
  await wallet.buyGear({ id: 4n, seller, price, kind: 0, tier: 1 }, () => {});
  assert.deepEqual(calls, [["approve", target, price], ["buy", 4n, price, seller]]);
});

test("listing approves only the selected NFT and rejects invalid prices before transactions", async () => {
  const wallet = new ChainWallet(), calls: unknown[][] = [];
  wallet.address = seller;
  stub(wallet, "signer", async () => ({}));
  stub(wallet, "market", () => ({ target, list: async (...args: unknown[]) => { calls.push(["list", ...args]); return tx; } }));
  stub(wallet, "nft", () => ({ isApprovedForAll: async () => false, getApproved: async () => seller, approve: async (...args: unknown[]) => { calls.push(["approve", ...args]); return tx; } }));
  for (const price of ["0", "-1", "NaN", "1e3", "0.1234567890123456789"]) await assert.rejects(wallet.listGear(7n, price, () => {}));
  assert.equal(calls.length, 0);
  await wallet.listGear(7n, "12.5", () => {});
  assert.deepEqual(calls, [["approve", target, 7n], ["list", 7n, parseEther("12.5")]]);
});

test("listing pages scan at most 24 IDs and preserve exact prices", async () => {
  const wallet = new ChainWallet(), scanned: bigint[] = [];
  wallet.config = { network: "localhost", chainId: 31337, explorer: "", signer: seller, deployment: { ore: target, gear: target, marketplace: target, dailyCap: 1000 } };
  stub(wallet, "nft", () => ({ nextTokenId: async () => 49n, gearOf: async () => ({ kind: 1n, tier: 2n }) }));
  const price = parseEther("1.123456789012345678");
  stub(wallet, "market", () => ({ active: async (id: bigint) => { scanned.push(id); return true; }, listings: async () => ({ seller, price }) }));
  await wallet.refreshMarket(1);
  assert.equal(scanned.length, 24);
  assert.equal(scanned[0], 24n); assert.equal(scanned[23], 47n);
  assert.equal(wallet.offers[0].price, price);
  await wallet.refreshMarket(999);
  assert.equal(wallet.marketPage, 2); assert.equal(wallet.offers.length, 1);
});
