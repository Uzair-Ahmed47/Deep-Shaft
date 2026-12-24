import Phaser from "phaser";
import "@fontsource/luckiest-guy/400.css";
import "@fontsource/grandstander/700.css";
import "@fontsource/grandstander/800.css";
import "./style.css";
import { GEAR_NAME, gearImage, KINDS } from "./icons.ts";
import { Mine } from "./mine.ts";
import { Net } from "./net.ts";
import { DEFAULT_SHARE, SHARES } from "./protocol.ts";
import { FREE_ENERGY, Sim, TIER_NAME, type Action, type Gear, type Result } from "./sim.ts";
import { ChainWallet, explain } from "./wallet.ts";

const SAVE_KEY = "deepshaft-save-v2";
const weekSeed = () => Math.floor(Date.now() / (7 * 86400_000));
const $ = (id: string) => document.getElementById(id)!;

// ---------- save ----------
function load(): Sim {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "");
    if (typeof s.seed === "number" && typeof s.log === "string") return Sim.replay(s.seed, s.log);
  } catch { /* no save yet */ }
  return new Sim(weekSeed());
}
let sim = load();
const save = () => localStorage.setItem(SAVE_KEY, JSON.stringify({ seed: sim.seed, log: sim.log }));

// ---------- server ----------
let linked: string | null = null; // wallet the server has tied to this save
let withdrawing = false; // shop is paused so the same $ORE can't be spent twice
let finderShare = DEFAULT_SHARE; // percent, set by the players' vote
const asked = new Set<number>(); // bags we already tried to take while standing there

const net = new Net(({ grants, wallet, finderShare: share }) => {
  linked = wallet;
  finderShare = share ?? finderShare;
  withdrawing = false;
  for (const g of grants) {
    if (!sim.receive(g)) continue;
    const kind = g.id[0];
    if (kind === "L") say(`You recovered a bag worth ${g.value} $ORE. Get it to the surface!`);
    if (kind === "O") say(`Someone found your lost bag. Your share: ${g.value} $ORE`);
    if (kind === "N") say(`${TIER_NAME[g.value]} ${GEAR_NAME[KINDS[Number(g.id[1])]]} equipped`);
  }
  save();
  render();
  mine.drawBags();
});
const sync = () => net.sync(sim.seed, sim.log);

// ---------- playing ----------
function act(a: Action): Result {
  if (withdrawing && "EF123".includes(a)) return { type: "none" };
  const r = sim.act(a);
  if (r.type === "shop") say(r.text);
  if (r.type === "rescue") {
    say(r.lost ? `Out of energy! Your bag (${r.lost} $ORE) is still down there. Get it before someone else does.` : "Out of energy! You were rescued.");
    sync();
  }
  if (r.type !== "none") save();
  const here = net.bags.find((b) => b.x === sim.x && b.y === sim.y);
  if (!here) asked.clear();
  else if (!asked.has(here.id)) {
    asked.add(here.id);
    net.claim(sim.seed, sim.log, here.id);
  }
  render();
  return r;
}

let hush = 0;
function say(text: string) {
  $("msg").textContent = $("shop-msg").textContent = text;
  $("msg").hidden = false;
  clearTimeout(hush);
  hush = window.setTimeout(() => { $("msg").hidden = true; }, 6000);
}

// ---------- screens ----------
type Screen = "menu" | "shop" | "gear" | "vote" | "help" | "fresh";
const BACK: Record<Screen, Screen | null> = { menu: null, shop: null, gear: "menu", vote: "menu", help: "menu", fresh: "menu" };
let screen: Screen | null = "menu";

function show(next: Screen | null) {
  if (next === "shop" && !sim.atSurface) return;
  screen = next;
  if (!chainBusy) chainText = lastTx = "";
  document.querySelectorAll<HTMLElement>(".screen").forEach((s) => { s.hidden = s.id !== next; });
  $("hud").hidden = next !== null;
  render();
  (document.activeElement as HTMLElement | null)?.blur();
  if (next) $(next).querySelector<HTMLElement>(".main")?.focus({ preventScroll: true });
}

function render() {
  const values: Record<string, string | number> = {
    ore: sim.ore, depth: `${sim.y} m`, best: `${sim.maxDepth} m`, bag: sim.bagValue,
    energy: `${sim.energy} / ${sim.maxEnergy}`, durability: `${sim.durability} / ${sim.maxDurability}`,
    bronze: sim.bag.bronze, silver: sim.bag.silver, gold: sim.bag.gold, loot: `+${sim.bag.loot}`,
    finder: `${finderShare}%`, owner: `${100 - finderShare}%`,
  };
  document.querySelectorAll<HTMLElement>("[data-show]").forEach((e) => { e.textContent = String(values[e.dataset.show!]); });
  $("energy").style.width = `${(sim.energy / sim.maxEnergy) * 100}%`;
  $("energy").className = sim.energy < sim.y + 15 ? "low" : ""; // barely enough to climb out
  $("durability").style.width = `${(sim.durability / sim.maxDurability) * 100}%`;
  $("loot-row").hidden = !sim.bag.loot;
  $("shop-key").hidden = !sim.atSurface;
  ($("menu-shop") as HTMLButtonElement).disabled = !sim.atSurface;
  $("menu-shop").innerHTML = sim.atSurface ? "Shop" : "<span>Shop<small>Climb to the surface first</small></span>";
  $("dig").textContent = sim.log ? "Keep digging" : "Dig in";
  $("fresh-warn").hidden = !linked;
  renderBags();
  if (screen === "shop") renderShop();
  if (screen === "gear") renderGear();
  if (screen === "vote") renderVote();
}

function renderBags() {
  const rows = [...net.bags].sort((a, b) => b.value - a.value).slice(0, 3).map((b) => {
    const dx = b.x - sim.x;
    const row = document.createElement("div"), where = document.createElement("span"), value = document.createElement("b");
    where.textContent = `${b.mine ? "Your bag" : b.owner}: ${b.y} m, ${dx ? `${Math.abs(dx)} ${dx < 0 ? "left" : "right"}` : "same column"}`;
    value.textContent = String(b.value);
    row.append(where, value);
    return row;
  });
  $("lost").replaceChildren(...(rows.length ? [Object.assign(document.createElement("b"), { textContent: "Lost bags" }), ...rows] : []));
  const total = net.bags.reduce((n, b) => n + b.value, 0);
  $("menu-bags").textContent = net.bags.length ? `${net.bags.length} lost ${net.bags.length === 1 ? "bag" : "bags"} down there, worth ${total} $ORE`
    : net.online ? "No lost bags right now" : net.error || "Lost bags are offline";
}

function renderShop() {
  const perk: Record<Gear, string> = { tool: "digs faster", suit: "more energy", drone: "grabs nearby ore" };
  const set = (a: string, name: string, note: string, price: string, on: boolean, hot = false) => {
    const b = document.querySelector<HTMLButtonElement>(`[data-act="${a}"]`)!;
    b.disabled = !on || (withdrawing && a !== "$");
    b.classList.toggle("yellow", hot && on);
    b.innerHTML = `<span>${name}<small>${note}</small></span><span>${price}</span>`;
  };
  set("$", "Sell ore", sim.bagValue ? "Everything in your bag" : "Your bag is empty", `+${sim.bagValue}`, sim.bagValue > 0, true);
  const free = sim.ore < sim.energyCost && sim.energy < FREE_ENERGY;
  set("E", "Charge", `${sim.energy} / ${sim.maxEnergy} energy`, free ? "Free" : String(sim.energyCost), sim.energy < sim.maxEnergy && (free || sim.ore >= sim.energyCost), sim.energy < sim.maxEnergy / 2);
  set("F", "Repair", `${sim.durability} / ${sim.maxDurability} tool`, String(sim.repairCost), sim.durability < sim.maxDurability && sim.ore >= sim.repairCost, sim.durability < sim.maxDurability / 4);
  KINDS.forEach((g, i) => {
    const cost = sim.upgradeCost(g), tier = sim.gear[g];
    set(String(i + 1), GEAR_NAME[g], cost == null ? "Gold, fully upgraded" : `${TIER_NAME[tier + 1]}: ${perk[g]}`, cost == null ? "Max" : String(cost), cost != null && sim.ore >= cost);
  });
}

// ---------- wallet and NFTs ----------
const chain = new ChainWallet();
let chainBusy = false;
let chainText = "";
let lastTx = "";
const connected = () => !!chain.address && !!chain.config.deployment;

async function chainStep(work: () => Promise<string>) {
  if (chainBusy) return;
  chainBusy = true;
  lastTx = "";
  chainText = "Check your wallet...";
  render();
  try { chainText = await work(); } catch (e) { chainText = explain(e); }
  chainBusy = false;
  render();
}

async function connectWallet() {
  await chain.connect();
  if (!chain.config.deployment) return "Connected, but the contracts are not deployed yet.";
  if (linked !== chain.address.toLowerCase()) await net.link(sim.seed, sim.log, chain.address, await chain.signLink(net.key, sim.seed));
  await chain.refresh(net.key);
  if (chain.gear.some(Boolean)) await net.gear(sim.seed, sim.log);
  return "";
}

async function claimOre() {
  await chain.refresh(net.key);
  // Finish an earlier claim first, for example one that was cancelled in the wallet.
  if (!chain.waiting.length) {
    const amount = Math.min(sim.ore, chain.capLeft);
    if (!amount) return sim.ore ? "You reached today's claim limit. Come back tomorrow." : "Sell some ore first.";
    withdrawing = true;
    try {
      await net.withdraw(sim.seed, sim.log, amount);
    } catch (e) {
      // If the request got lost, the shop stays paused until the next sync tells us what happened.
      if (!(e instanceof TypeError)) withdrawing = false;
      throw e;
    }
    await chain.refresh(net.key);
  }
  const voucher = chain.waiting[0];
  if (!voucher) return "Nothing to claim.";
  const tx = await chain.claim(voucher);
  await chain.refresh(net.key);
  lastTx = tx;
  return `${voucher.amount} $ORE is now in your wallet.`;
}

async function forge(kind: number) {
  await chain.refresh(net.key);
  const tx = await chain.forge(kind, (text) => { chainText = text; render(); });
  await chain.refresh(net.key);
  await net.gear(sim.seed, sim.log);
  lastTx = tx;
  return `${TIER_NAME[chain.gear[kind]!.tier]} ${GEAR_NAME[KINDS[kind]]} is yours.`;
}

function renderGear() {
  const on = connected();
  $("nfts").replaceChildren(...KINDS.map((g, i) => {
    const own = chain.gear[i], tier = own?.tier ?? 0, cost = chain.gearCosts[tier];
    const card = document.createElement("div"), img = document.createElement("img"), name = document.createElement("h3"), note = document.createElement("p"), button = document.createElement("button");
    card.className = own ? "cut nft" : "cut nft none";
    img.src = own?.image ?? gearImage(g, 1); // owned gear shows the picture stored on-chain
    img.alt = "";
    name.textContent = GEAR_NAME[g];
    note.textContent = own ? `${TIER_NAME[tier]}, NFT #${own.id}` : chain.craftFee ? `Crafting includes ${chain.craftFee} ORE to the treasury; the rest is burned.` : "Not owned yet";
    button.className = "cut";
    button.textContent = cost === undefined ? "Gold: max" : `${own ? TIER_NAME[tier + 1] : "Craft"}: ${cost}`;
    button.setAttribute("aria-label", `${own ? "Upgrade" : "Craft"} ${GEAR_NAME[g]}`);
    button.disabled = !on || chainBusy || cost === undefined || chain.balance < cost;
    button.classList.toggle("yellow", !button.disabled);
    button.addEventListener("click", () => chainStep(() => forge(i)));
    card.append(img, name, note, button);
    return card;
  }));

  const amount = Math.min(sim.ore, chain.capLeft), button = $("chain-btn") as HTMLButtonElement;
  if (chain.address) $("chain-who").textContent = `${chain.address.slice(0, 6)}...${chain.address.slice(-4)}`;
  $("add-ore-btn").hidden = !on;
  ($("add-ore-btn") as HTMLButtonElement).disabled = chainBusy;
  $("chain-ore").hidden = !on;
  $("chain-ore").textContent = `${chain.balance} $ORE`;
  button.textContent = !on ? "Connect" : chain.waiting.length ? `Finish: ${chain.waiting[0].amount}` : `Move ${amount} here`;
  button.disabled = chainBusy || (on && !chain.waiting.length && !amount);
  showChainText("chain-msg", on ? `You have ${sim.ore} $ORE in the game. Move it here to craft gear.` : "");
  renderMarket();
}

async function marketStep(work: () => Promise<string>) {
  return chainStep(async () => {
    lastTx = await work();
    await chain.refresh(net.key);
    await net.gear(sim.seed, sim.log);
    return "Marketplace updated.";
  });
}

function renderMarket() {
  const on = connected() && !!chain.config.deployment?.marketplace;
  $("market-status").textContent = !connected() ? "Connect your wallet above to trade." : !on ? "Marketplace needs the new fee-contract deployment." : `Treasury: ${chain.treasury}. Page ${chain.marketPages ? chain.marketPage + 1 : 0} of ${chain.marketPages} (24 gear IDs per page).`;
  const inventory = $("market-inventory"), offers = $("market-offers");
  // Background world sync must not replace the price input while someone types.
  if (!chainBusy && document.activeElement instanceof HTMLInputElement && inventory.contains(document.activeElement)) return;
  inventory.replaceChildren(); offers.replaceChildren();
  if (on) {
    const title = document.createElement("h3"); title.textContent = "Sell your gear"; inventory.append(title);
    for (const g of chain.inventory) {
      const row = document.createElement("div"), label = document.createElement("label"), price = document.createElement("input"), sell = document.createElement("button"), cancel = document.createElement("button");
      label.textContent = `${TIER_NAME[g.tier]} ${GEAR_NAME[KINDS[g.kind]]} #${g.id} — price in ORE `;
      price.type = "text"; price.inputMode = "decimal"; price.placeholder = "100"; label.append(price);
      sell.textContent = "List / update"; cancel.textContent = "Cancel listing";
      sell.disabled = cancel.disabled = price.disabled = chainBusy;
      sell.addEventListener("click", () => marketStep(() => chain.listGear(g.id, price.value, text => { chainText = text; render(); })));
      cancel.addEventListener("click", () => marketStep(() => chain.cancelListing(g.id)));
      row.append(label, sell, cancel); inventory.append(row);
    }
    if (!chain.inventory.length) inventory.append("You have no NFT gear to sell.");
    const heading = document.createElement("h3"); heading.textContent = "Listings"; offers.append(heading);
    for (const offer of chain.offers) {
      const row = document.createElement("div"), text = document.createElement("p"), buy = document.createElement("button");
      // Keep token amounts exact in the purchase path and display.
      const amount = (n: bigint) => { const whole = n / 10n ** 18n, fraction = (n % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, ""); return `${whole}${fraction ? "." + fraction : ""}`; };
      const fee = offer.price * 250n / 10000n;
      text.textContent = `${TIER_NAME[offer.tier]} ${GEAR_NAME[KINDS[offer.kind]]} #${offer.id}: ${amount(offer.price)} ORE (${amount(fee)} treasury fee included). Seller: ${offer.seller}`;
      buy.textContent = "Buy"; buy.disabled = chainBusy || offer.seller.toLowerCase() === chain.address.toLowerCase();
      buy.addEventListener("click", () => marketStep(() => chain.buyGear(offer, t => { chainText = t; render(); })));
      row.append(text, buy); offers.append(row);
    }
    if (!chain.offers.length) offers.append("No active listings on this page.");
  }
  for (const id of ["market-prev", "market-refresh", "market-next"]) ($(id) as HTMLButtonElement).disabled = !on || chainBusy;
  ($("market-prev") as HTMLButtonElement).disabled ||= chain.marketPage === 0;
  ($("market-next") as HTMLButtonElement).disabled ||= chain.marketPage + 1 >= chain.marketPages;
}

for (const [id, delta] of [["market-prev", -1], ["market-refresh", 0], ["market-next", 1]] as const) {
  $(id).addEventListener("click", () => chainStep(async () => {
    const page = chain.marketPage + delta;
    await chain.refresh(net.key);
    if (page !== chain.marketPage) await chain.refreshMarket(page);
    return "Listings refreshed.";
  }));
}

function showChainText(where: string, otherwise: string) {
  $(where).textContent = chainText || otherwise;
  if (lastTx && chain.config.explorer) {
    const a = Object.assign(document.createElement("a"), { href: `${chain.config.explorer}/tx/${lastTx}`, target: "_blank", rel: "noreferrer", textContent: "See it on Etherscan" });
    $(where).append(" ", a);
  }
}

// ---------- weekly vote ----------
const voteAmount = $("vote-amount") as HTMLInputElement;

async function castVote(option: number) {
  await chain.refresh(net.key);
  const amount = Number(voteAmount.value);
  const tx = await chain.castVote(option, amount, (text) => { chainText = text; render(); });
  await chain.refresh(net.key);
  lastTx = tx;
  return `${amount} $ORE voted for ${SHARES[option]}%.`;
}

async function takeBack() {
  const amount = chain.ballot!.locked, tx = await chain.takeBack();
  await chain.refresh(net.key);
  lastTx = tx;
  return `${amount} $ORE is back in your wallet.`;
}

function renderVote() {
  const on = connected(), b = on ? chain.ballot : null, top = b ? Math.max(...b.votes) : 0;
  const leader = b && top > 0 && b.votes.filter((v) => v === top).length === 1 ? b.votes.indexOf(top) : -1;
  $("vote-cards").replaceChildren(...SHARES.map((share, i) => {
    const card = document.createElement("div"), big = document.createElement("div"), note = document.createElement("p"), tally = document.createElement("h3"), button = document.createElement("button");
    card.className = "cut nft";
    big.className = "percent";
    big.textContent = `${share}%`;
    note.textContent = `Finder keeps ${share}, owner gets ${100 - share}`;
    tally.textContent = b ? `${b.votes[i]} $ORE${leader === i ? ", leading" : ""}` : "";
    button.className = "cut";
    button.textContent = "Vote";
    button.setAttribute("aria-label", `Vote for ${share}%`);
    button.disabled = !b || chainBusy || chain.balance < 1;
    button.classList.toggle("yellow", !button.disabled);
    button.addEventListener("click", () => chainStep(() => castVote(i)));
    card.append(big, note, tally, button);
    return card;
  }));

  const left = Math.max(0, (weekSeed() + 1) * 7 * 86400_000 - Date.now()) / 3600_000;
  $("vote-ends").textContent = left >= 24 ? `Voting closes in ${Math.floor(left / 24)} d ${Math.floor(left % 24)} h` : `Voting closes in ${Math.floor(left)} h ${Math.floor((left % 1) * 60)} min`;
  $("vote-form").hidden = !b;
  $("vote-balance").textContent = `${chain.balance} $ORE in your wallet`;
  $("vote-locked").hidden = !b?.locked;
  $("vote-locked").textContent = b ? `${b.locked} $ORE locked${b.canTakeBack ? ". Voting ended, so you can take it back." : " until voting closes"}` : "";
  const button = $("vote-btn") as HTMLButtonElement;
  button.hidden = on && !b?.canTakeBack;
  button.textContent = on ? "Take back" : "Connect";
  button.disabled = chainBusy;
  showChainText("vote-msg", !on ? "Connect MetaMask to see the votes and take part."
    : !b ? "The vote contract is not deployed yet."
    : chain.balance < 1 && !b.locked ? "You need $ORE in your wallet to vote. Move some there in My gear." : "");
}

// ---------- buttons and keys ----------
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-go], [data-act]");
  if (!b) return;
  if (b.dataset.act) mine.perform(b.dataset.act as Action);
  else show(b.dataset.go === "back" ? BACK[screen ?? "menu"] : ((b.dataset.go || null) as Screen | null));
});
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.toUpperCase();
  if (key === "ESCAPE") show(screen ? BACK[screen] : "menu");
  else if (key === "B" && (!screen || screen === "shop")) show(screen ? null : "shop");
  else if (!screen || screen === "shop") {
    if (key === "Q") mine.perform("$");
    else if (["E", "F", "1", "2", "3"].includes(key)) mine.perform(key as Action);
  }
});
$("chain-btn").addEventListener("click", () => chainStep(connected() ? claimOre : connectWallet));
$("add-ore-btn").addEventListener("click", () => chainStep(async () =>
  await chain.addOreToWallet() ? "$ORE was added to your wallet token list." : "Token import cancelled. You can try again anytime."
));
$("vote-btn").addEventListener("click", () => chainStep(connected() ? takeBack : connectWallet));
$("reset").addEventListener("click", () => {
  sim = new Sim(weekSeed());
  net.newKey();
  net.bags = [];
  chain.address = "";
  chain.gear = [null, null, null];
  chain.ballot = null;
  chainText = "";
  linked = null;
  save();
  sync();
  mine.reset();
  show(null);
  say("New mine. Good luck!");
});

// ---------- start ----------
const mine = new Mine({ sim: () => sim, bags: () => net.bags, paused: () => screen !== null, act });
await Promise.all([document.fonts.load('20px "Luckiest Guy"'), document.fonts.load("700 20px Grandstander")]).catch(() => {});
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "stage",
  scale: { mode: Phaser.Scale.RESIZE, width: "100%", height: "100%" },
  scene: mine,
});
if (import.meta.env.DEV) Object.assign(window, { deepshaft: { game, get sim() { return sim; } } }); // for debugging
show("menu");
sync();
setInterval(sync, 10_000);
