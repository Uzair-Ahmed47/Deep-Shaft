// Everything that needs the server's signing key.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Contract, FetchRequest, JsonRpcProvider, Wallet, id, parseEther, verifyMessage } from "ethers";
import { CHAINS, CLAIM_TYPES, DEFAULT_SHARE, GEAR_ABI, linkMessage, VOTE_ABI, type ChainConfig, type Deployment, type Voucher } from "../game/src/protocol.ts";
import { Rejected, type Withdrawal } from "./world.ts";

const VOUCHER_SECONDS = 3600;
const RPC_TIMEOUT_MS = 10_000;
const RPC: Record<string, string> = { localhost: "http://127.0.0.1:8545", sepolia: "https://ethereum-sepolia-rpc.publicnode.com" };
// Hardhat's public test account #1. Everyone knows this key, so it is only allowed on the local chain.
const LOCAL_TEST_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

export class Claims {
  readonly network: string;
  private signer: Wallet;
  /** Vote results we already read. They never change once a mine is open. */
  private shares = new Map<string, number>();

  constructor(network = "localhost", key?: string) {
    if (!Object.hasOwn(CHAINS, network)) throw new Error(`Unknown NETWORK "${network}". Use localhost or sepolia.`);
    if (network !== "localhost" && (!key || key === LOCAL_TEST_KEY))
      throw new Error(`NETWORK=${network} needs its own SIGNER_KEY. Run "npm run new-signer" in the server folder.`);
    this.network = network;
    this.signer = new Wallet(key ?? LOCAL_TEST_KEY);
  }

  static fromEnv(): Claims {
    const file = fileURLToPath(new URL(".env", import.meta.url));
    if (existsSync(file)) process.loadEnvFile(file);
    return new Claims(process.env.NETWORK, process.env.SIGNER_KEY);
  }

  /** Read fresh each time, so deploying doesn't need a server restart. */
  config(): ChainConfig {
    const file = fileURLToPath(new URL(`../contracts/deployments/${this.network}.json`, import.meta.url));
    const deployment: Deployment | null = process.env.DEPLOYMENT_JSON ? JSON.parse(process.env.DEPLOYMENT_JSON) : existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    if (deployment) for (const field of ["marketplace", "treasury"] as const) {
      const address = deployment[field];
      if (address !== undefined && (!/^0x[0-9a-fA-F]{40}$/.test(address) || /^0x0{40}$/.test(address))) throw new Error(`Invalid ${field} address`);
    }
    if (deployment && (![deployment.ore, deployment.gear].every((a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a)) || (deployment.vote !== undefined && !/^0x[0-9a-fA-F]{40}$/.test(deployment.vote)) || !Number.isSafeInteger(deployment.dailyCap) || deployment.dailyCap <= 0)) throw new Error("Invalid contract deployment addresses or dailyCap");
    return { network: this.network, ...CHAINS[this.network], signer: this.signer.address, deployment };
  }

  ownsWallet(address: string, signature: string, playerKey: string, seed: number): boolean {
    try {
      return verifyMessage(linkMessage(id(playerKey), seed), signature).toLowerCase() === address.toLowerCase();
    } catch {
      return false;
    }
  }

  /** Best tier this wallet owns per kind, read from the chain so the browser can't lie about it. */
  async ownedTiers(address: string): Promise<number[]> {
    const { deployment } = this.config();
    if (!deployment) throw new Rejected("The contracts are not deployed yet");
    const provider = this.chain();
    try {
      const [, gear] = await new Contract(deployment.gear, GEAR_ABI, provider).ownedGear(address);
      const best = [0, 0, 0];
      for (const g of gear) best[Number(g.kind)] = Math.max(best[Number(g.kind)], Number(g.tier) + 1);
      return best;
    } catch {
      throw new Rejected("Couldn't read your gear from the blockchain. Try again in a minute.");
    } finally {
      provider.destroy();
    }
  }

  /** Percent of a lost bag its finder keeps in this mine, as $ORE holders voted. */
  async finderShare(mine: number): Promise<number> {
    const vote = this.config().deployment?.vote;
    if (!vote) return DEFAULT_SHARE;
    const known = this.shares.get(`${vote}:${mine}`);
    if (known !== undefined) return known;
    const provider = this.chain();
    try {
      const share = Number(await new Contract(vote, VOTE_ABI, provider).finderShare(mine));
      this.shares.set(`${vote}:${mine}`, share);
      return share;
    } catch {
      // Never guess: the players' vote decides who gets what.
      throw new Rejected("Couldn't read the vote result from the blockchain. Step off the bag and try again.");
    } finally {
      provider.destroy();
    }
  }

  private chain(): JsonRpcProvider {
    const request = new FetchRequest(process.env.RPC_URL ?? RPC[this.network]);
    request.timeout = RPC_TIMEOUT_MS;
    return new JsonRpcProvider(request, CHAINS[this.network].chainId, { staticNetwork: true });
  }

  async sign(w: Withdrawal, config = this.config()): Promise<Voucher> {
    if (!config.deployment) throw new Error("Contracts are not deployed");
    const deadline = Math.floor(Date.now() / 1000) + VOUCHER_SECONDS;
    const signature = await this.signer.signTypedData(
      { name: "DeepShaft", version: "1", chainId: config.chainId, verifyingContract: config.deployment.ore },
      CLAIM_TYPES,
      { player: w.address, amount: parseEther(String(w.amount)), runId: w.runId, deadline },
    );
    return { runId: w.runId, amount: w.amount, deadline, signature };
  }
}
