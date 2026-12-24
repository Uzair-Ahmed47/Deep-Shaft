# DeepShaft

2D browser mining game with player-owned gear (NFTs) and the $ORE token, for Web3 Gaming Lab (CGD-327 L).

## Run the game

    cd server
    npm install
    cd ../game
    npm install
    npm run dev

Open http://localhost:5180. `npm test` checks the game rules and `npm run build` makes the website in `game/dist`.

## Test the contracts

    cd contracts
    npm install
    npm test

The contracts also open in Remix (Solidity 0.8.24 or newer).

## How it fits together

| Part | File | Job |
|---|---|---|
| Game rules | `game/src/sim.ts` | Mine, energy, durability, shop. Same seed + same actions = same result |
| The mine on screen | `game/src/mine.ts` | Phaser scene, keys, camera |
| Art | `game/src/art.ts`, `game/src/icons.ts` | Every picture in the game. Replace these with your own drawings |
| Menus and wallet screens | `game/src/main.ts`, `game/index.html`, `game/src/style.css` | Main menu, shop, gear, HUD |
| Lost-bag server | `server/world.ts`, `server/api.ts` | Replays each run, tracks bags, gives each bag out once |
| $ORE token | `contracts/contracts/OreToken.sol` | Pays runs the server signed, with a daily cap per wallet |
| Gear NFTs | `contracts/contracts/GearNFT.sol` | Craft (45 ORE burned + 5 ORE treasury), upgrade and repair |
| Weekly vote | `contracts/contracts/MineVote.sol` | $ORE holders set the lost-bag split for next week's mine |
| Gear pictures | `contracts/contracts/GearArt.sol` | On-chain art and metadata. Separate so each deployment stays under the 16.78M gas limit per transaction |

## The twist: lost bags

Everyone digs the same mine each week. If you run out of energy, your bag stays where you fell and every player in that mine can see it.

- Someone else's bag: you keep 60, 70 or 80% of its value, as players voted, and the owner gets the rest.
- Your own bag: you get all of it back.
- Found loot still has to reach the surface. Collapse on the way and you drop it too.
- Bags only move $ORE between players. They never create any.

`npm run dev` runs the game and the bag server together, and data is saved in `server/data.json`.

## Economy

**Faucet:** a server replays the player's actions, works out the ore they really sold and signs a claim. The token contract checks that signature.
**Sinks and revenue:** crafting costs 50 ORE: 45 burned and 5 transferred to treasury. Silver 250, Gold 1000, and repairs at 15, 30 or 60 by tier are fully burned. A contract test checks these match the game. Recharging also costs $ORE, but only in the game so far.

## Moving $ORE to a wallet

1. The player connects MetaMask and signs a free message that links the wallet to their save.
2. The server replays the whole run, checks the $ORE is really there, takes it out of the game and signs a claim.
3. The player sends that claim to `OreToken.claim()`. The contract checks the signature, the run id and the daily cap, then mints.

If the player cancels in MetaMask, nothing is lost: the button offers to finish the claim. One wallet can only claim from one save per weekly mine, so digging the same mine again after a reset earns nothing.

## Gear NFTs

There are only three: pickaxe, miner suit and ore drone. Each starts at Bronze (50 $ORE) and upgrades to Silver (250) and Gold (1000), using $ORE from the wallet. Crafting sends 5 ORE to treasury and burns the remaining 45; upgrades burn their full price.

- **Shop upgrades** use in-game $ORE and last for one mine.
- **NFT gear** works in every mine. The server reads what the wallet owns from the chain and equips it.
- The picture and metadata are stored on-chain. A contract test checks they match the game's art.

Known limit: gear stays equipped for the current mine if the NFT is sold afterwards.

## Governance: the weekly vote

$ORE holders decide how much of a lost bag its finder keeps in **next week's** mine: 60, 70 or 80%.

- 1 $ORE is 1 vote. Votes are locked $ORE, and players get all of it back once voting closes.
- Locking stops double voting: nobody can vote, send their $ORE to a friend and vote again.
- The vote closes when the new mine opens (Thursday 00:00 UTC). That week's split is then final.
- A tie or no votes means 70%.
- The contract has no owner, so the team can't change a result. The server reads the split from the chain. If it can't, it hands out nothing until it can.

Known limits: players with more $ORE have more say, and one voter can decide a quiet week. The daily claim cap slows down big holders. The game server still applies the result, so players trust it to follow the contract, which anyone can compare.

## Put it on Sepolia

1. In `server`: `npm install`, then `npm run new-signer`. It makes the server's signing key in `server/.env` and prints its public address. **Never share or commit `.env`.** Back it up.
2. In `contracts`: `npm install`, then `npm run build`.
3. Restart the game. The captain opens http://localhost:5180/deploy.html and confirms five transactions in MetaMask. On a different laptop, open `deploy.html?signer=<address from step 1>`.
   Existing fee-free gear cannot be upgraded in place. The page deploys a new token and collection for the fee version; preserve old deployment records and plan asset migration before switching a live game.
4. Save the text it shows as `contracts/deployments/sepolia.json` on the computer that runs the server.

To try it on a local chain instead (needs no `server/.env`): `npm run node` in `contracts`, then `npm run deploy:local` in a second terminal.

## Not built yet

- `GearNFT.repair()` exists in the contract, but the game does not use it. Repairs are paid with in-game $ORE.
- Sound.
- The Sepolia deployment itself. Lost bags are tracked by the server, not on-chain yet.
- Large-scale storage: the deployment uses one transactional Postgres world snapshot, suitable for a small demo.
- Weekly leaderboard, entry fees and gear leagues.

## Deploy online

See [DEPLOY-RENDER.md](DEPLOY-RENDER.md) for the free Render + Neon + Sepolia setup. No specific website host is required for Web3.
"# Deep-Shaft" 

## Treasury fees and marketplace

Treasury: `0xf40648518231412a5dd0962f806f0d61f58d17e1` (the team's supplied public wallet).

- Each paid `GearNFT.craft()` sends exactly 5 ORE to the immutable treasury and burns the rest of the crafting price (45 of the default 50 ORE). Owner giveaway mints are not paid crafts.
- Upgrades and repairs keep their existing full burn behavior. The owner cannot set crafting below 5 ORE.
- `GearMarketplace` sells this gear collection for ORE. The buyer pays only the listed price. The seller gets 97.5%; treasury receives 2.5%. Fees round down to the nearest ORE base unit (18 decimals); the seller receives the remainder. Gas is separate.
- Open **My gear**, connect a wallet, enter a price beside any owned NFT, approve that specific NFT, and list it. Owners can update or cancel. Buyers approve the exact ORE amount then confirm purchase. Refresh and previous/next browse 24 token IDs per page, including pages without listings.
- Gear remains in the seller's wallet until purchase. Transfers invalidate listings, including transfers back to the same seller. Revoked approvals prevent purchases. Buyer transactions pin the displayed seller and price; payment and NFT transfer either all succeed or all revert.
- Fees apply only to sales through this marketplace. Direct transfers and other marketplaces do not pay this fee.
- These are ORE receipts, not automatic fiat or ETH revenue. No exchange or cash-out service has been added.
- The game still retains equipped gear for the current mine after a sale; the existing server limitation is unchanged.

Both contracts take treasury as a constructor argument and have no treasury/fee-rate setter. The browser deployer and local deployment script use the address above. A complete deployment now deploys five contracts: ORE, art, gear, marketplace, vote. Save `marketplace` and `treasury` alongside `ore`, `gear`, `vote`, and `dailyCap` in the deployment JSON. Existing deployment files are deliberately unchanged until wallet deployment is performed.

Contracts already on-chain do not change when source code changes. Before replacing production addresses, preserve their records and decide how existing ORE and NFTs will be migrated. No deployment, migration, or wallet transaction is performed by this source update.
