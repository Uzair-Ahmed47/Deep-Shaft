// Makes a fresh signing key for Sepolia and saves it in server/.env.
// The key is never printed. This is NOT anyone's MetaMask wallet and needs no ETH.

import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";

const file = fileURLToPath(new URL(".env", import.meta.url));
if (existsSync(file)) {
  console.error("server/.env already exists, so nothing was changed. Replacing the key would break claims on contracts that trust it.");
  process.exit(1);
}
const wallet = Wallet.createRandom();
writeFileSync(file, `NETWORK=sepolia\nSIGNER_KEY=${wallet.privateKey}\n`);
console.log(`Saved a new signer in server/.env. Never share or commit that file.\nPublic signer address: ${wallet.address}`);
