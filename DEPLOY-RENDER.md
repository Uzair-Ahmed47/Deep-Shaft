# Free Render + Sepolia deployment

The website and API run together as one Render Web Service. NFTs, ORE and voting live on Sepolia. Neon Postgres stores player logs, lost bags and pending claims across Render restarts. Web3 does not require a particular website host.

## 1. Deploy the contracts locally

Use Node 24. Install Node with npm on your computer if needed.

1. In server: run npm install, then npm run new-signer. If server/.env already exists, keep that signer instead of replacing it. Back up this file privately.
2. In contracts: run npm install, then npm run build.
3. In game: run npm install, then npm run dev.
4. Get Sepolia test ETH for your MetaMask account (https://ethereum.org/developers/docs/networks/). Your server signing account does not need ETH.
5. Open http://localhost:5180/deploy.html. Confirm it says Sepolia and confirm five transactions in MetaMask.
6. Save the resulting JSON as contracts/deployments/sepolia.json. It contains public contract addresses, not secrets.

## 2. Create durable free storage

Create a FREE Postgres project at https://neon.com. Copy the full connection string including sslmode=require. Keep it private. The app creates its table automatically; no SQL setup is needed. Free tiers have usage quotas.

Each request locks one world row and commits its state before responding. Failed requests roll back. This is intended for a small demo, not a high-traffic game. Existing local server/data.json is not automatically migrated into Postgres: the hosted game starts a new world. Keep local backups if needed.

## 3. Upload to GitHub

Upload this entire DeepShaft project, including package.json, render.yaml, game, server, contracts/deployments/sepolia.json and the lockfiles. Do not upload .env, node_modules or server/data.json. Existing .gitignore excludes them. Do not replace your server signer after deploying contracts that trust it.

## 4. Render

On the screen with service types choose Deploy a Web Service, connect GitHub, then select your DeepShaft repository.

- Runtime: Node
- Root Directory: leave blank (if DeepShaft is the repo root)
- Build Command: npm run build
- Start Command: npm start
- Instance Type: Free
- Health Check Path: /healthz

Add these environment variables before deploying:

| Variable | Value |
| --- | --- |
| NODE_VERSION | 24.24.0 |
| NODE_ENV | production |
| NETWORK | sepolia |
| SIGNER_KEY | The SIGNER_KEY from server/.env; keep private |
| DATABASE_URL | The full Neon connection string; keep private |
| DEPLOYMENT_JSON | The complete JSON from deploy.html, including ore, gear, marketplace, treasury, vote and dailyCap |

DEPLOYMENT_JSON can be omitted if contracts/deployments/sepolia.json is committed. Do not set it to an empty placeholder. The signer must match the public claim signer used when deploying OreToken.

Alternatively, choose New > Blueprint and select the repository. render.yaml pre-fills the service settings and prompts for the three private/config values.

Deploy, then open the supplied HTTPS onrender.com URL. Check /healthz returns ok, connect MetaMask on Sepolia, mine and sell ore, claim into the wallet, craft gear, and try voting. Other players need Sepolia test ETH for transactions too. The deployment page stays local and is not included in the production build.

## Limits and troubleshooting

- Render Free sleeps after inactivity; the first visit may take about a minute. Data remains in Neon.
- Do not choose Render Static Site: it cannot run the API.
- Startup intentionally fails in production without a database, Sepolia network and contract deployment.
- Missing dependencies: ensure the repository includes server/package-lock.json and game/package-lock.json and uses the build command above.
- Wrong signer: use the original server SIGNER_KEY; the MetaMask deployer key is a separate key.
- Never use real-value assets for this demo. Contracts and the game economy have not been independently audited.
- Neon connection errors: copy the full connection string with TLS settings and check project quotas/status.
- The deployment has been prepared locally; account creation, GitHub upload, wallet transactions and Render deployment remain yours to complete.

Provider docs: https://render.com/docs/free and https://neon.com/docs/introduction/plans

Treasury fees require newly deployed fee-enabled GearNFT and GearMarketplace contracts. The configured treasury is `0xf40648518231412a5dd0962f806f0d61f58d17e1`. Preserve old addresses and plan asset migration before changing production configuration. The full deployment creates a new token and gear collection.
