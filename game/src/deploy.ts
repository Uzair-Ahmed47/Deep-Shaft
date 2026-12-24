// Dev-only page (deploy.html): the captain deploys the contracts with MetaMask,
// so nobody has to export or paste a private key.
// On another laptop, open deploy.html?signer=0x... with the address from "npm run new-signer".

import { ContractFactory, isAddress, parseEther } from "ethers";
import { CHAINS, TREASURY, type Deployment } from "./protocol.ts";
import "./style.css";
import { ChainWallet, explain } from "./wallet.ts";

const DAILY_CAP = 1000;
const artifacts = import.meta.glob<{ abi: []; bytecode: string }>("../../contracts/artifacts/contracts/*/*.json", { import: "default" });
const out = document.getElementById("out")!;
const button = document.querySelector("button")!;
const log = (t: string) => { out.textContent += t + "\n"; };

async function deploy(wallet: ChainWallet, name: string, args: unknown[]): Promise<string> {
  const load = artifacts[`../../contracts/artifacts/contracts/${name}.sol/${name}.json`];
  if (!load) throw new Error('Contracts are not compiled. Run "npm run build" in the contracts folder.');
  const { abi, bytecode } = await load();
  log(`Deploying ${name}. Confirm it in MetaMask...`);
  const contract = await new ContractFactory(abi, bytecode, await wallet.signer()).deploy(...args);
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  log(`${name}: ${address}\n  transaction ${contract.deploymentTransaction()!.hash}`);
  return address;
}

button.addEventListener("click", async () => {
  button.disabled = true;
  out.textContent = "";
  try {
    const trusted = new URLSearchParams(location.search).get("signer");
    if (trusted && !isAddress(trusted)) throw new Error("The signer in the link is not a valid address");
    const wallet = new ChainWallet();
    await wallet.connect(trusted ? { network: "sepolia", ...CHAINS.sepolia, signer: trusted } : {});
    const { network, signer, deployment } = wallet.config;
    if (deployment && !confirm(`Existing ${network} contracts will remain unchanged. A full deployment creates a NEW token and gear collection. Continue with treasury ${TREASURY}?`)) return;
    log(`Network: ${network}\nAdmin (you): ${wallet.address}\nClaim signer (server): ${signer}\n`);
    const save = (d: Deployment) => log(`\nDone. Save this as contracts/deployments/${network}.json:\n\n${JSON.stringify(d, null, 2)}`);
    if (deployment && !deployment.vote && deployment.marketplace) {
      log("The token and gear are already there. Only the weekly vote is missing, so this adds it.\n");
      return save({ ...deployment, vote: await deploy(wallet, "MineVote", [deployment.ore]) });
    }
    const ore = await deploy(wallet, "OreToken", [signer, parseEther(String(DAILY_CAP))]);
    const art = await deploy(wallet, "GearArt", []);
    log(`Treasury: ${TREASURY}. Crafting sends 5 ORE; marketplace sales send 2.5%.`);
    const gear = await deploy(wallet, "GearNFT", [ore, art, TREASURY]);
    const marketplace = await deploy(wallet, "GearMarketplace", [ore, gear, TREASURY]);
    const vote = await deploy(wallet, "MineVote", [ore]);
    save({ ore, gear, marketplace, treasury: TREASURY, vote, dailyCap: DAILY_CAP });
  } catch (e) {
    log(`\nStopped: ${explain(e)}`);
  } finally {
    button.disabled = false;
  }
});
