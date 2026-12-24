// What the game, the server and the contracts must agree on.

export const CHAINS: Record<string, { chainId: number; explorer: string }> = {
  localhost: { chainId: 31337, explorer: "" },
  sepolia: { chainId: 11155111, explorer: "https://sepolia.etherscan.io" },
};

/** Saved in contracts/deployments/<network>.json after deploying. */
export interface Deployment {
  ore: string;
  gear: string;
  marketplace?: string;
  treasury?: string;
  /** Weekly vote. Missing when it isn't deployed yet: then the finder always keeps DEFAULT_SHARE. */
  vote?: string;
  dailyCap: number;
}

/** What the finder of a lost bag keeps, in percent. Must match MineVote.sol. */
export const DEFAULT_SHARE = 70;
export const SHARES = [60, 70, 80];

export interface ChainConfig {
  network: string;
  chainId: number;
  explorer: string;
  /** Address of the server key that OreToken must trust. */
  signer: string;
  deployment: Deployment | null;
}

/** A signed permission to mint $ORE. Each runId works once. */
export interface Voucher { runId: string; amount: number; deadline: number; signature: string }

/** Must match CLAIM_TYPEHASH in OreToken.sol. */
export const CLAIM_TYPES = {
  Claim: [
    { name: "player", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "runId", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
};

export const ORE_ABI = [
  "function claim(uint256 amount, bytes32 runId, uint256 deadline, bytes signature)",
  "function balanceOf(address) view returns (uint256)",
  "function runClaimed(bytes32) view returns (bool)",
  "function claimedOnDay(address, uint256) view returns (uint256)",
  "function dailyCap() view returns (uint256)",
  "error ClaimExpired()",
  "error RunAlreadyClaimed()",
  "error BadSignature()",
  "error DailyCapReached()",
];

export const TOKEN_ABI = [
  "function allowance(address, address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
];

export const GEAR_ABI = [
  "function nextTokenId() view returns (uint256)",
  "function gearOf(uint256) view returns (tuple(uint8 kind, uint8 tier, uint32 repairs))",
  "function approve(address,uint256)",
  "function getApproved(uint256) view returns (address)",
  "function isApprovedForAll(address,address) view returns (bool)",
  "function craftCost() view returns (uint256)",
  "function silverCost() view returns (uint256)",
  "function goldCost() view returns (uint256)",
  "function CRAFT_FEE() view returns (uint256)",
  "function treasury() view returns (address)",
  "function ownedGear(address) view returns (uint256[] ids, tuple(uint8 kind, uint8 tier, uint32 repairs)[] gear)",
  "function tokenURI(uint256) view returns (string)",
  "function craft(uint8 kind) returns (uint256)",
  "function upgrade(uint256 tokenId)",
  "error NotGearOwner()",
  "error AlreadyMaxTier()",
];

export const TREASURY = "0xf40648518231412a5dd0962f806f0d61f58d17e1";
export const MARKET_ABI = [
  "function listings(uint256) view returns (address seller,uint256 price)",
  "function active(uint256) view returns (bool)",
  "function list(uint256,uint256)",
  "function cancel(uint256)",
  "function buy(uint256,uint256,address)",
  "error NotSeller()", "error InvalidPrice()", "error NotApproved()",
  "error InvalidListing()", "error PriceChanged()",
];

export const VOTE_ABI = [
  "function vote(uint8 option, uint128 amount)",
  "function withdraw()",
  "function finderShare(uint256 mine) view returns (uint256)",
  "function overview(address player) view returns (uint256 mine, uint256[3] votes, uint256 shareNow, uint256 locked, bool canTakeBack)",
  "error BadOption()",
  "error NothingLocked()",
  "error StillLocked()",
  "error VoteStillOpen()",
];

/** Signing this proves you own the wallet. It costs nothing and can't move any funds. */
export const linkMessage = (saveId: string, seed: number) =>
  `DeepShaft: link this wallet to my save.\n\nMine: ${seed}\nSave: ${saveId}\n\nThis is free and does not send a transaction.`;
