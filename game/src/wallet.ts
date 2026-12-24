// MetaMask connection and the on-chain half of a claim.

import { BrowserProvider, Contract, formatEther, parseEther, id, isError, type Eip1193Provider } from "ethers";
import { TIER_COST } from "./sim.ts";
import { GEAR_ABI, MARKET_ABI, linkMessage, ORE_ABI, TOKEN_ABI, VOTE_ABI, type ChainConfig, type Voucher } from "./protocol.ts";

type Injected = Eip1193Provider & { on?(event: string, f: () => void): void };
const injected = () => (window as { ethereum?: Injected }).ethereum;

export async function post<T>(path: string, body: object = {}): Promise<T> {
  const res = await fetch(`/api/${path}`, { method: "POST", body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

/** One NFT. tier: 1 Bronze, 2 Silver, 3 Gold. */
export interface OwnedGear { id: bigint; tier: number; image: string }
export interface MarketOffer { id: bigint; seller: string; price: bigint; kind: number; tier: number }

/** The vote on next week's mine. votes: $ORE behind 60, 70 and 80%. */
export interface Ballot { mine: number; votes: number[]; locked: number; canTakeBack: boolean }

const wei = (ore: number) => parseEther(String(ore));

export class ChainWallet {
  inventory: { id: bigint; kind: number; tier: number }[] = [];
  offers: MarketOffer[] = [];
  marketPage = 0;
  marketPages = 0;
  gearCosts = [...TIER_COST];
  craftFee = 0;
  treasury = "";

  private market(runner: ConstructorParameters<typeof Contract>[2] = this.provider) {
    if (!this.config.deployment?.marketplace) throw new Error("Marketplace is not deployed. The new fee contracts must be deployed first.");
    return new Contract(this.config.deployment.marketplace, MARKET_ABI, runner);
  }

  async refreshMarket(page = this.marketPage): Promise<void> {
    this.offers = [];
    if (!this.config.deployment?.marketplace) return;
    const count = Number(await this.nft().nextTokenId());
    this.marketPages = Math.ceil(count / 24);
    this.marketPage = Math.max(0, Math.min(page, this.marketPages - 1));
    const start = this.marketPage * 24;
    const rows = await Promise.all(Array.from({ length: Math.min(24, count - start) }, async (_, i) => {
      const tokenId = BigInt(start + i), market = this.market();
      if (!await market.active(tokenId)) return null;
      const [l, g] = await Promise.all([market.listings(tokenId), this.nft().gearOf(tokenId)]);
      return { id: tokenId, seller: String(l.seller), price: BigInt(l.price), kind: Number(g.kind), tier: Number(g.tier) + 1 };
    }));
    this.offers = rows.filter((r): r is MarketOffer => r !== null);
  }

  async listGear(tokenId: bigint, price: string, progress: (text: string) => void): Promise<string> {
    if (!/^\d+(\.\d{1,18})?$/.test(price.trim())) throw new Error("Enter an ORE price with up to 18 decimal places.");
    const amount = parseEther(price.trim());
    if (amount <= 0n) throw new Error("Price must be greater than zero.");
    const market = this.market(await this.signer()), nft = this.nft(await this.signer());
    if (!await nft.isApprovedForAll(this.address, market.target) && String(await nft.getApproved(tokenId)).toLowerCase() !== String(market.target).toLowerCase()) {
      progress("Approve this NFT for marketplace sales, then confirm the listing.");
      await (await nft.approve(market.target, tokenId)).wait();
    }
    const tx = await market.list(tokenId, amount);
    await tx.wait(); return tx.hash;
  }

  async cancelListing(tokenId: bigint): Promise<string> {
    const tx = await this.market(await this.signer()).cancel(tokenId);
    await tx.wait(); return tx.hash;
  }

  async buyGear(offer: MarketOffer, progress: (text: string) => void): Promise<string> {
    const market = this.market(await this.signer()), ore = this.ore(await this.signer());
    if (await ore.balanceOf(this.address) < offer.price) throw new Error("Not enough ORE in your wallet.");
    if (await ore.allowance(this.address, market.target) < offer.price) {
      progress(`Approve ${formatEther(offer.price)} ORE, then confirm the purchase. The price includes the 2.5% treasury fee.`);
      await (await ore.approve(market.target, offer.price)).wait();
    }
    const tx = await market.buy(offer.id, offer.price, offer.seller);
    await tx.wait(); return tx.hash;
  }
  /** null when the vote contract isn't deployed. */
  ballot: Ballot | null = null;
  /** Best NFT per kind: tool, suit, drone. */
  gear: (OwnedGear | null)[] = [null, null, null];
  address = "";
  balance = 0;
  /** How much more this wallet can claim today. */
  capLeft = 0;
  /** Claims the server signed that are not on-chain yet. */
  waiting: Voucher[] = [];
  config!: ChainConfig;
  private provider!: BrowserProvider;

  async connect(override: Partial<ChainConfig> = {}): Promise<void> {
    const eth = injected();
    if (!eth) throw new Error("No wallet found. Install MetaMask, then reload this page.");
    this.config = { ...(await post<ChainConfig>("config")), ...override };
    await eth.request({ method: "eth_requestAccounts" });
    await this.useRightChain(eth);
    this.provider = new BrowserProvider(eth);
    this.address = await (await this.provider.getSigner()).getAddress();
    // Another account or network means different balances, so start over.
    eth.on?.("accountsChanged", () => location.reload());
    eth.on?.("chainChanged", () => location.reload());
  }

  private async useRightChain(eth: Injected) {
    const chainId = "0x" + this.config.chainId.toString(16);
    if ((await eth.request({ method: "eth_chainId" })) === chainId) return;
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
    } catch (e) {
      if (this.config.network !== "localhost" || (e as { code?: number }).code !== 4902) throw e;
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId, chainName: "DeepShaft local", rpcUrls: ["http://127.0.0.1:8545"], nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 } }],
      });
    }
  }

  /** Ask MetaMask to display the configured token; this does not mint or transfer it. */
  async addOreToWallet(): Promise<boolean> {
    const eth = injected();
    if (!eth) throw new Error("No wallet found. Install MetaMask, then reload this page.");
    if (!this.config?.deployment) throw new Error("Connect your wallet after the contracts are deployed.");
    await this.useRightChain(eth);
    try {
      return await eth.request({
        method: "wallet_watchAsset",
        params: {
          type: "ERC20",
          options: { address: this.config.deployment.ore, symbol: "ORE", decimals: 18 },
        },
      }) === true;
    } catch (e) {
      const code = (e as { code?: number }).code;
      if (code === -32601 || code === 4200)
        throw new Error("This wallet cannot add tokens automatically. Import $ORE manually using its contract address.");
      throw e;
    }
  }

  async signer() { return this.provider.getSigner(); }

  private ore(runner: ConstructorParameters<typeof Contract>[2] = this.provider) {
    if (!this.config.deployment) throw new Error("The contracts are not deployed yet");
    return new Contract(this.config.deployment.ore, [...ORE_ABI, ...TOKEN_ABI], runner);
  }

  private nft(runner: ConstructorParameters<typeof Contract>[2] = this.provider) {
    return new Contract(this.config.deployment!.gear, GEAR_ABI, runner);
  }

  private poll(runner: ConstructorParameters<typeof Contract>[2] = this.provider) {
    if (!this.config.deployment?.vote) throw new Error("The vote contract is not deployed yet");
    return new Contract(this.config.deployment.vote, VOTE_ABI, runner);
  }

  /** Lets a contract use exactly this much $ORE, never more. */
  private async allow(spender: string, amount: number, progress: (text: string) => void, who: string, then: string) {
    const ore = this.ore(await this.signer());
    if ((await ore.allowance(this.address, spender)) >= wei(amount)) return;
    progress(`Step 1 of 2: allow the ${who} contract to use ${amount} $ORE.`);
    await (await ore.approve(spender, wei(amount))).wait();
    progress(`Step 2 of 2: ${then}`);
  }

  /** Locks $ORE behind an option (0 = 60%, 1 = 70%, 2 = 80%) for next week's mine. */
  async castVote(option: number, amount: number, progress: (text: string) => void): Promise<string> {
    const poll = this.poll(await this.signer());
    if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("Enter a whole number of $ORE.");
    if (this.balance < amount) throw new Error(`You only have ${this.balance} $ORE in your wallet.`);
    await this.allow(String(poll.target), amount, progress, "vote", "confirm your vote.");
    const tx = await poll.vote(option, wei(amount));
    await tx.wait();
    return tx.hash;
  }

  async takeBack(): Promise<string> {
    const tx = await this.poll(await this.signer()).withdraw();
    await tx.wait();
    return tx.hash;
  }

  async signLink(playerKey: string, seed: number): Promise<string> {
    return (await this.signer()).signMessage(linkMessage(id(playerKey), seed));
  }

  async refresh(playerKey: string): Promise<void> {
    const { deployment, network } = this.config;
    if (!deployment) return;
    if ((await this.provider.getCode(deployment.ore)) === "0x")
      throw new Error(`No $ORE contract found on ${network}. Deploy the contracts again.`);
    const ore = this.ore();
    const block = await this.provider.getBlock("latest");
    const day = Math.floor(block!.timestamp / 86400);
    const [balance, cap, used, vouchers] = await Promise.all([
      ore.balanceOf(this.address), ore.dailyCap(), ore.claimedOnDay(this.address, day), post<Voucher[]>("vouchers", { key: playerKey }),
    ]);
    const done = await Promise.all(vouchers.map((v) => ore.runClaimed(v.runId)));
    this.balance = Number(formatEther(balance));
    this.capLeft = Math.max(0, Math.floor(Number(formatEther(cap - used))));
    this.waiting = vouchers.filter((_, i) => !done[i]);

    this.ballot = null;
    if (deployment.vote) {
      const b = await this.poll().overview(this.address);
      this.ballot = { mine: Number(b.mine), votes: b.votes.map((v: bigint) => Number(formatEther(v))), locked: Number(formatEther(b.locked)), canTakeBack: b.canTakeBack };
    }

    const [ids, list] = await this.nft().ownedGear(this.address);
    this.inventory = ids.map((tokenId: bigint, i: number) => ({ id: tokenId, kind: Number(list[i].kind), tier: Number(list[i].tier) + 1 }));
    this.gearCosts = await Promise.all([this.nft().craftCost(), this.nft().silverCost(), this.nft().goldCost()]).then(values => values.map(v => Number(formatEther(v))));
    this.craftFee = 0; this.treasury = "";
    if (deployment.marketplace) {
      this.craftFee = Number(formatEther(await this.nft().CRAFT_FEE()));
      this.treasury = await this.nft().treasury();
    }
    const best: (OwnedGear | null)[] = [null, null, null];
    for (let i = 0; i < ids.length; i++) {
      const kind = Number(list[i].kind), tier = Number(list[i].tier) + 1;
      if (tier > (best[kind]?.tier ?? 0)) best[kind] = { id: ids[i], tier, image: "" };
    }
    for (const g of best) {
      if (!g) continue;
      const uri: string = await this.nft().tokenURI(g.id);
      g.image = JSON.parse(atob(uri.split(",")[1])).image;
    }
    this.gear = best;
    await this.refreshMarket();
  }

  /** Crafting includes the treasury fee; upgrades burn their full ORE cost. */
  async forge(kind: number, progress: (text: string) => void): Promise<string> {
    const have = this.gear[kind], cost = this.gearCosts[have?.tier ?? 0];
    if (cost === undefined) throw new Error("This is already Gold");
    if (this.balance < cost) throw new Error(`You need ${cost} $ORE in your wallet. You have ${this.balance}.`);
    const nft = this.nft(await this.signer());
    await this.allow(String(nft.target), cost, progress, "gear", "confirm the gear.");
    const tx = have ? await nft.upgrade(have.id) : await nft.craft(kind);
    await tx.wait();
    return tx.hash;
  }

  /** Sends one claim and waits for it to be mined. Returns the transaction hash. */
  async claim(v: Voucher): Promise<string> {
    const tx = await this.ore(await this.signer()).claim(wei(v.amount), v.runId, v.deadline, v.signature);
    await tx.wait();
    return tx.hash;
  }
}

/** Turns wallet and contract errors into something a player understands. */
export function explain(e: unknown): string {
  const reasons: Record<string, string> = {
    PriceChanged: "This listing changed. Refresh the marketplace before buying.",
    InvalidListing: "This listing is no longer available. Refresh the marketplace.",
    NotSeller: "Only the seller can change this listing.",
    NotApproved: "Approve this NFT for the marketplace first.",
    DailyCapReached: "You reached today's claim limit. Your $ORE is safe, so claim it tomorrow.",
    ClaimExpired: "That claim got too old. Press the button again for a fresh one.",
    RunAlreadyClaimed: "That $ORE was already claimed.",
    StillLocked: "Your $ORE is locked until voting ends.",
    BadSignature: "The contract doesn't trust this server's signer.",
  };
  if (isError(e, "ACTION_REJECTED") || (e as { code?: number }).code === 4001) return "Cancelled in the wallet. Nothing was sent.";
  if (isError(e, "INSUFFICIENT_FUNDS")) return "Not enough ETH in the wallet for gas.";
  if (isError(e, "CALL_EXCEPTION") && e.revert) return reasons[e.revert.name] ?? e.revert.name;
  return e instanceof Error ? e.message.split(" (")[0] : "Something went wrong with the wallet.";
}
