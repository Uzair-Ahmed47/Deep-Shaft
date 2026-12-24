import { expect } from "chai";
import { network } from "hardhat";
const { ethers } = await network.create();
const ore = (n: string | number) => ethers.parseEther(String(n));

async function setup() {
  const [admin, server, seller, buyer, treasury] = await ethers.getSigners();
  const token = await ethers.deployContract("OreToken", [server.address, ore(1000)]);
  const art = await ethers.deployContract("GearArt");
  const gear = await ethers.deployContract("GearNFT", [token.target, art.target, treasury.address]);
  const market = await ethers.deployContract("GearMarketplace", [token.target, gear.target, treasury.address]);
  const { chainId } = await ethers.provider.getNetwork();
  const deadline = (await ethers.provider.getBlock("latest"))!.timestamp + 3600;
  for (const player of [seller, buyer]) {
    const runId = ethers.id(player.address);
    const signature = await server.signTypedData(
      { name: "DeepShaft", version: "1", chainId, verifyingContract: String(token.target) },
      { Claim: [{ name: "player", type: "address" }, { name: "amount", type: "uint256" }, { name: "runId", type: "bytes32" }, { name: "deadline", type: "uint256" }] },
      { player: player.address, amount: ore(1000), runId, deadline },
    );
    await token.connect(player).claim(ore(1000), runId, deadline, signature);
  }
  await token.connect(seller).approve(gear.target, ore(50));
  await gear.connect(seller).craft(0);
  await gear.connect(seller).approve(market.target, 0);
  const list = async (price = ore(100)) => market.connect(seller).list(0, price);
  const buy = async (price = ore(100)) => market.connect(buyer).buy(0, price, seller.address);
  return { admin, seller, buyer, treasury, token, gear, art, market, list, buy };
}

describe("Treasury fees", () => {
  it("keeps crafting at 50 ORE, burns 45, and pays the treasury exactly 5", async () => {
    const { token, seller, treasury, gear } = await setup();
    expect(await token.balanceOf(seller.address)).to.equal(ore(950));
    expect(await token.balanceOf(treasury.address)).to.equal(ore(5));
    expect(await token.totalSupply()).to.equal(ore(1955));
    expect(await gear.ownerOf(0)).to.equal(seller.address);
  });
  it("rejects a zero treasury and a crafting price below the fixed fee", async () => {
    const { gear, token, art } = await setup();
    await expect(ethers.deployContract("GearNFT", [token.target, art.target, ethers.ZeroAddress])).to.be.revertedWithCustomError(gear, "InvalidTreasury");
    await expect(gear.setCosts(ore(4), ore(250), ore(1000), [ore(15), ore(30), ore(60)])).to.be.revertedWithCustomError(gear, "CraftCostBelowFee");
  });
  it("rolls back burning and minting when the crafting fee cannot be paid", async () => {
    const { token, buyer, gear, treasury } = await setup();
    await token.connect(buyer).approve(gear.target, ore(45));
    const supply = await token.totalSupply();
    await expect(gear.connect(buyer).craft(1)).to.be.revertedWithCustomError(token, "ERC20InsufficientAllowance");
    expect(await token.totalSupply()).to.equal(supply);
    expect(await token.balanceOf(buyer.address)).to.equal(ore(1000));
    expect(await token.balanceOf(treasury.address)).to.equal(ore(5));
    expect(await gear.nextTokenId()).to.equal(1);
  });
});

describe("GearMarketplace", () => {
  it("atomically transfers gear, pays 97.5% to the seller and 2.5% to treasury", async () => {
    const { token, gear, market, buyer, seller, treasury, list, buy } = await setup();
    await list(); await token.connect(buyer).approve(market.target, ore(100));
    await expect(buy()).to.emit(market, "Sold").withArgs(0, seller.address, buyer.address, ore(100), ore("2.5"));
    expect(await gear.ownerOf(0)).to.equal(buyer.address);
    expect(await token.balanceOf(buyer.address)).to.equal(ore(900));
    expect(await token.balanceOf(seller.address)).to.equal(ore("1047.5"));
    expect(await token.balanceOf(treasury.address)).to.equal(ore("7.5"));
    expect(await market.active(0)).to.equal(false);
    await expect(buy()).to.be.revertedWithCustomError(market, "InvalidListing");
  });
  it("rejects unauthorized listings, missing approvals and zero prices", async () => {
    const { market, gear, buyer, seller, list } = await setup();
    await expect(market.connect(buyer).list(0, ore(100))).to.be.revertedWithCustomError(market, "NotSeller");
    await expect(list(0n)).to.be.revertedWithCustomError(market, "InvalidPrice");
    await gear.connect(seller).approve(ethers.ZeroAddress, 0);
    await expect(list()).to.be.revertedWithCustomError(market, "NotApproved");
  });
  it("allows only seller cancellation and rejects cancelled purchases", async () => {
    const { market, seller, buyer, list, buy } = await setup();
    await list();
    await expect(market.connect(buyer).cancel(0)).to.be.revertedWithCustomError(market, "NotSeller");
    await market.connect(seller).cancel(0);
    await expect(buy()).to.be.revertedWithCustomError(market, "InvalidListing");
  });
  it("supports repricing and rejects self-purchases and revoked approvals", async () => {
    const { market, gear, seller, list, buy } = await setup();
    await list(); await list(ore(80));
    expect((await market.listings(0)).price).to.equal(ore(80));
    await expect(market.connect(seller).buy(0, ore(80), seller.address)).to.be.revertedWithCustomError(market, "InvalidListing");
    await gear.connect(seller).approve(ethers.ZeroAddress, 0);
    expect(await market.active(0)).to.equal(false);
    await expect(buy(ore(80))).to.be.revertedWithCustomError(market, "InvalidListing");
  });
  it("pins buyer consent to the reviewed seller and price", async () => {
    const { market, buyer, treasury, list, buy } = await setup();
    await list(ore(200));
    await expect(buy()).to.be.revertedWithCustomError(market, "PriceChanged");
    await expect(market.connect(buyer).buy(0, ore(200), treasury.address)).to.be.revertedWithCustomError(market, "PriceChanged");
  });
  it("invalidates transferred listings even if gear returns and approvals are restored", async () => {
    const { market, gear, seller, buyer, list, buy } = await setup();
    await gear.connect(seller).setApprovalForAll(market.target, true);
    await list();
    await gear.connect(seller).transferFrom(seller.address, buyer.address, 0);
    await gear.connect(buyer).transferFrom(buyer.address, seller.address, 0);
    expect(await market.active(0)).to.equal(false);
    await expect(buy()).to.be.revertedWithCustomError(market, "InvalidListing");
    await list(); expect(await market.active(0)).to.equal(true);
  });
  it("rolls back the entire sale if the second payment fails", async () => {
    const { token, market, gear, buyer, seller, treasury, list, buy } = await setup();
    await list(); await token.connect(buyer).approve(market.target, ore("2.5"));
    await expect(buy()).to.be.revertedWithCustomError(token, "ERC20InsufficientAllowance");
    expect(await token.balanceOf(treasury.address)).to.equal(ore(5));
    expect(await token.balanceOf(buyer.address)).to.equal(ore(1000));
    expect(await gear.ownerOf(0)).to.equal(seller.address);
    expect(await market.active(0)).to.equal(true);
  });
  it("rounds fractional fees down by at most one base unit without losing the remainder", async () => {
    const { token, market, buyer, seller, treasury, list, buy } = await setup();
    await list(41n); await token.connect(buyer).approve(market.target, 41n); await buy(41n);
    expect(await token.balanceOf(treasury.address)).to.equal(ore(5) + 1n);
    expect(await token.balanceOf(seller.address)).to.equal(ore(950) + 40n);
  });
});
