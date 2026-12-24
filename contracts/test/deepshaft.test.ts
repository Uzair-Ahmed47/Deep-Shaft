import { expect } from "chai";
import { network } from "hardhat";
import { gearParts, KINDS, TIER_COLOR } from "../../game/src/icons.ts";
import { Claims } from "../../server/claims.ts";
import { TIER_COST, REPAIR_COST } from "../../game/src/sim.ts";

const { ethers } = await network.create();
const ore = (n: number) => ethers.parseEther(String(n));

async function setup() {
  const [admin, server, player, other] = await ethers.getSigners();
  const token = await ethers.deployContract("OreToken", [server.address, ore(1000)]);
  const art = await ethers.deployContract("GearArt");
  const gear = await ethers.deployContract("GearNFT", [await token.getAddress(), await art.getAddress(), admin.address]);
  const { chainId } = await ethers.provider.getNetwork();
  const now = (await ethers.provider.getBlock("latest"))!.timestamp;

  const sign = async (amount: bigint, run: string, by = server, to = player.address, deadline = now + 3600) => {
    const runId = ethers.id(run);
    const sig = await by.signTypedData(
      { name: "DeepShaft", version: "1", chainId, verifyingContract: await token.getAddress() },
      {
        Claim: [
          { name: "player", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "runId", type: "bytes32" },
          { name: "deadline", type: "uint256" },
        ],
      },
      { player: to, amount, runId, deadline },
    );
    return [amount, runId, deadline, sig] as const;
  };
  const fund = async (n: number) => {
    await token.connect(player).claim(...(await sign(ore(n), `fund-${n}`)));
    await token.connect(player).approve(await gear.getAddress(), ethers.MaxUint256);
  };
  return { admin, server, player, other, token, gear, sign, fund, now };
}

describe("OreToken claims", () => {
  it("pays a run the server signed", async () => {
    const { token, player, sign } = await setup();
    await token.connect(player).claim(...(await sign(ore(100), "run1")));
    expect(await token.balanceOf(player.address)).to.equal(ore(100));
  });

  it("accepts a claim signed by the real game server, once", async () => {
    const { player, other } = await setup();
    const claims = new Claims("localhost");
    const token = await ethers.deployContract("OreToken", [claims.config().signer, ore(1000)]);
    const { chainId } = await ethers.provider.getNetwork();
    const config = { ...claims.config(), chainId: Number(chainId), deployment: { ore: await token.getAddress(), gear: "", dailyCap: 1000 } };
    const v = await claims.sign({ runId: ethers.id("server-run"), address: player.address, amount: 75 }, config);
    const args = [ore(v.amount), v.runId, v.deadline, v.signature] as const;
    await expect(token.connect(other).claim(...args)).to.be.revertedWithCustomError(token, "BadSignature");
    await token.connect(player).claim(...args);
    expect(await token.balanceOf(player.address)).to.equal(ore(75));
    await expect(token.connect(player).claim(...args)).to.be.revertedWithCustomError(token, "RunAlreadyClaimed");
  });

  it("rejects a replayed run", async () => {
    const { token, player, sign } = await setup();
    const c = await sign(ore(100), "run1");
    await token.connect(player).claim(...c);
    await expect(token.connect(player).claim(...c)).to.be.revertedWithCustomError(token, "RunAlreadyClaimed");
  });

  it("rejects self-signed, stolen, edited and expired claims", async () => {
    const { token, player, other, sign, now } = await setup();
    const bad = (p: Promise<unknown>) => expect(p).to.be.revertedWithCustomError(token, "BadSignature");
    await bad(token.connect(player).claim(...(await sign(ore(100), "a", player))));
    const c = await sign(ore(100), "b");
    await bad(token.connect(other).claim(...c));
    await bad(token.connect(player).claim(ore(999), c[1], c[2], c[3]));
    const old = await sign(ore(1), "c", undefined, undefined, now - 1);
    await expect(token.connect(player).claim(...old)).to.be.revertedWithCustomError(token, "ClaimExpired");
  });

  it("enforces the daily cap, which resets the next day", async () => {
    const { token, player, sign, now } = await setup();
    await token.connect(player).claim(...(await sign(ore(1000), "a")));
    const extra = await sign(ore(1), "b", undefined, undefined, now + 3 * 86400);
    await expect(token.connect(player).claim(...extra)).to.be.revertedWithCustomError(token, "DailyCapReached");
    await ethers.provider.send("evm_increaseTime", [86400]);
    await token.connect(player).claim(...extra);
    expect(await token.balanceOf(player.address)).to.equal(ore(1001));
  });

  it("only lets the admin change settings", async () => {
    const { token, player } = await setup();
    await expect(token.connect(player).setDailyCap(1)).to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount");
    await expect(token.connect(player).setSigner(player.address)).to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount");
  });
});

describe("GearNFT", () => {
  it("burns $ORE to craft, upgrade to Gold and repair", async () => {
    const { token, gear, player, fund } = await setup();
    await token.setDailyCap(ore(2000));
    await fund(2000);
    const g = gear.connect(player);
    await g.craft(0);
    await g.upgrade(0);
    await g.upgrade(0);
    await g.repair(0);
    expect(await token.balanceOf(player.address)).to.equal(ore(2000 - 50 - 250 - 1000 - 60));
    expect(await token.totalSupply()).to.equal(ore(645));
    await expect(g.upgrade(0)).to.be.revertedWithCustomError(gear, "AlreadyMaxTier");
  });

  it("charges the same prices as the game", async () => {
    const { gear } = await setup();
    expect([await gear.craftCost(), await gear.silverCost(), await gear.goldCost()]).to.deep.equal(TIER_COST.map(ore));
    for (const tier of [0, 1, 2]) expect(await gear.repairCost(tier)).to.equal(ore(REPAIR_COST[tier + 1]));
  });

  it("draws the same art as the game for every kind and tier", async () => {
    const { gear, admin } = await setup();
    for (const kind of [0, 1, 2]) for (const tier of [0, 1, 2]) {
      await gear.mintTo(admin.address, kind, tier);
      const meta = JSON.parse(Buffer.from((await gear.tokenURI(kind * 3 + tier)).split(",")[1], "base64").toString());
      const svg = Buffer.from(meta.image.split(",")[1], "base64").toString();
      expect(svg.split(gearParts(KINDS[kind], TIER_COLOR[tier + 1]))).to.have.length(3); // outline + picture
    }
  });

  it("lists what a wallet owns, also after a transfer", async () => {
    const { gear, admin, player, other } = await setup();
    await gear.mintTo(player.address, 0, 0);
    await gear.mintTo(admin.address, 1, 1);
    await gear.mintTo(player.address, 2, 2);
    await gear.transferFrom(admin.address, player.address, 1);
    const [ids, list] = await gear.ownedGear(player.address);
    expect(ids.map(Number).sort()).to.deep.equal([0, 1, 2]);
    for (let i = 0; i < 3; i++) expect(Number(list[i].tier)).to.equal(Number(ids[i])); // minted with tier = id
    expect((await gear.ownedGear(other.address))[0]).to.have.length(0);
    expect((await gear.ownedGear(admin.address))[0]).to.have.length(0);
  });

  it("needs an allowance and enough $ORE", async () => {
    const { token, gear, player, sign, other } = await setup();
    await token.connect(player).claim(...(await sign(ore(100), "x")));
    await expect(gear.connect(player).craft(0)).to.be.revertedWithCustomError(token, "ERC20InsufficientAllowance");
    await token.connect(other).approve(await gear.getAddress(), ethers.MaxUint256);
    await expect(gear.connect(other).craft(0)).to.be.revertedWithCustomError(token, "ERC20InsufficientBalance");
  });

  it("only lets the owner of an item upgrade or repair it", async () => {
    const { gear, player, other, fund } = await setup();
    await fund(500);
    await gear.connect(player).craft(1);
    await expect(gear.connect(other).upgrade(0)).to.be.revertedWithCustomError(gear, "NotGearOwner");
    await expect(gear.connect(other).repair(0)).to.be.revertedWithCustomError(gear, "NotGearOwner");
  });

  it("admin-mints from the zero address, transfers, and serves valid metadata", async () => {
    const { gear, admin, player, other } = await setup();
    await expect(gear.mintTo(admin.address, 0, 1)).to.emit(gear, "Transfer").withArgs(ethers.ZeroAddress, admin.address, 0);
    await gear.transferFrom(admin.address, player.address, 0);
    expect(await gear.ownerOf(0)).to.equal(player.address);
    const meta = JSON.parse(Buffer.from((await gear.tokenURI(0)).split(",")[1], "base64").toString());
    expect(meta.name).to.equal("Silver Pickaxe #0");
    expect(meta.attributes).to.have.length(3);
    await expect(gear.connect(other).mintTo(other.address, 0, 2)).to.be.revertedWithCustomError(gear, "OwnableUnauthorizedAccount");
  });
});

describe("MineVote", () => {
  const WEEK = 7 * 86400;
  async function voting() {
    const s = await setup();
    const vote = await ethers.deployContract("MineVote", [await s.token.getAddress()]);
    // Start just after a mine opened, so a test can't cross into the next week by accident.
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    await ethers.provider.send("evm_setNextBlockTimestamp", [(Math.floor(now / WEEK) + 1) * WEEK + 60]);
    await ethers.provider.send("evm_mine", []);
    const later = (await ethers.provider.getBlock("latest"))!.timestamp + 3600;
    for (const p of [s.player, s.other]) {
      await s.token.connect(p).claim(...(await s.sign(ore(200), `vote-${p.address}`, undefined, p.address, later)));
      await s.token.connect(p).approve(await vote.getAddress(), ethers.MaxUint256);
    }
    const nextWeek = async () => { await ethers.provider.send("evm_increaseTime", [WEEK]); await ethers.provider.send("evm_mine", []); };
    return { ...s, vote, nextWeek, mine: Number(await vote.currentMine()) };
  }

  it("uses the same mine number as the game", async () => {
    const { vote } = await voting();
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    expect(await vote.currentMine()).to.equal(Math.floor((now * 1000) / (7 * 86400_000))); // weekSeed() in main.ts
  });

  it("gives next week's mine the share with the most $ORE behind it", async () => {
    const { vote, player, other, nextWeek, mine } = await voting();
    await vote.connect(player).vote(2, ore(100));
    await vote.connect(other).vote(0, ore(60));
    expect((await vote.overview(player.address)).votes).to.deep.equal([ore(60), 0n, ore(100)]);
    expect(await vote.finderShare(mine)).to.equal(70); // this week doesn't change
    await expect(vote.finderShare(mine + 1)).to.be.revertedWithCustomError(vote, "VoteStillOpen");
    await nextWeek();
    expect(await vote.finderShare(mine + 1)).to.equal(80);
    await nextWeek();
    expect(await vote.finderShare(mine + 1)).to.equal(80); // old results never change
    expect(await vote.finderShare(mine + 2)).to.equal(70); // nobody voted
  });

  it("falls back to 70% on a tie", async () => {
    const { vote, player, other, nextWeek, mine } = await voting();
    await vote.connect(player).vote(2, ore(50));
    await vote.connect(other).vote(0, ore(50));
    await nextWeek();
    expect(await vote.finderShare(mine + 1)).to.equal(70);
  });

  it("locks votes until the mine opens, then gives everything back once", async () => {
    const { vote, token, player, other, nextWeek } = await voting();
    await vote.connect(player).vote(0, ore(150));
    await vote.connect(player).vote(1, ore(50));
    await vote.connect(other).vote(2, ore(200));
    await expect(vote.connect(player).vote(0, 1)).to.be.revertedWithCustomError(token, "ERC20InsufficientBalance");
    await expect(vote.connect(player).withdraw()).to.be.revertedWithCustomError(vote, "StillLocked");
    await nextWeek();
    await vote.connect(player).withdraw();
    expect(await token.balanceOf(player.address)).to.equal(ore(200));
    await expect(vote.connect(player).withdraw()).to.be.revertedWithCustomError(vote, "NothingLocked");
    expect(await token.balanceOf(await vote.getAddress())).to.equal(ore(200)); // the other player's is untouched
  });

  it("returns last week's lock when you vote again", async () => {
    const { vote, token, player, nextWeek } = await voting();
    await vote.connect(player).vote(0, ore(150));
    await nextWeek();
    await vote.connect(player).vote(2, ore(20));
    expect(await token.balanceOf(player.address)).to.equal(ore(180));
    const now = await vote.overview(player.address);
    expect([now.votes[0], now.votes[2], now.locked, now.canTakeBack]).to.deep.equal([0n, ore(20), ore(20), false]);
    expect(now.shareNow).to.equal(60);
  });

  it("rejects unknown options and empty votes", async () => {
    const { vote, player } = await voting();
    await expect(vote.connect(player).vote(3, 1)).to.be.revertedWithCustomError(vote, "BadOption");
    await expect(vote.connect(player).vote(0, 0)).to.be.revertedWithCustomError(vote, "NothingLocked");
  });
});
