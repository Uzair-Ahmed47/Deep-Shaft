// Deploys the contracts to the local test chain ("npm run node" must be running).
// For Sepolia use http://localhost:5180/deploy.html, which deploys with MetaMask.

import { mkdirSync, writeFileSync } from "node:fs";
import { network } from "hardhat";

const DAILY_CAP = 1000;

const { ethers } = await network.create("localhost");
const [, signer] = await ethers.getSigners(); // same account as LOCAL_TEST_KEY in server/claims.ts
const ore = await ethers.deployContract("OreToken", [signer.address, ethers.parseEther(String(DAILY_CAP))]);
const art = await ethers.deployContract("GearArt");
const gear = await ethers.deployContract("GearNFT", [await ore.getAddress(), await art.getAddress()]);
const vote = await ethers.deployContract("MineVote", [await ore.getAddress()]);
await vote.waitForDeployment();

const deployment = { ore: await ore.getAddress(), gear: await gear.getAddress(), vote: await vote.getAddress(), dailyCap: DAILY_CAP };
mkdirSync("deployments", { recursive: true });
writeFileSync("deployments/localhost.json", JSON.stringify(deployment, null, 2) + "\n");
console.log(deployment);
