// The Phaser scene: shows the mine and turns key presses into game actions.

import Phaser from "phaser";
import type { BagView } from "../../server/world.ts";
import { COLORS, drawTextures, FONT, GAP, K, S, tileIndex } from "./art.ts";
import { Sim, T, W, H, type Action, type Result, type Tile } from "./sim.ts";

const STEP_MS = 110;
const SKY = 260; // how far you can see above the ground
const MOVE_KEYS: Record<string, Action> = {
  ArrowUp: "U", KeyW: "U", ArrowDown: "D", KeyS: "D", ArrowLeft: "L", KeyA: "L", ArrowRight: "R", KeyD: "R",
};
/** Direction to a neighbour tile, and where the edge sits on the empty tile. */
const SIDES = [
  { dx: 0, dy: -1, ex: 0.5, ey: 0, turn: 0 },
  { dx: 0, dy: 1, ex: 0.5, ey: 1, turn: 0 },
  { dx: -1, dy: 0, ex: 0, ey: 0.5, turn: 90 },
  { dx: 1, dy: 0, ex: 1, ey: 0.5, turn: 90 },
];

/** What the scene needs from the rest of the game. */
export interface Host {
  sim(): Sim;
  bags(): BagView[];
  /** True while a menu is open. */
  paused(): boolean;
  /** The player wants to do something. Returns what happened. */
  act(a: Action): Result;
}

export class Mine extends Phaser.Scene {
  private host: Host;
  private layer!: Phaser.Tilemaps.TilemapLayer;
  private miner!: Phaser.GameObjects.Image;
  private drone!: Phaser.GameObjects.Image;
  private dark?: Phaser.GameObjects.Image;
  private crack!: Phaser.GameObjects.Image;
  private bits!: Phaser.GameObjects.Particles.ParticleEmitter;
  private edges = new Map<string, Phaser.GameObjects.Image[]>();
  private bagArt: Phaser.GameObjects.GameObject[] = [];
  private held: Action[] = []; // newest key last, so the latest direction wins
  private tap: Action | null = null; // remembers taps shorter than one frame
  private next = 0;

  constructor(host: Host) {
    super("mine");
    this.host = host;
  }

  create() {
    drawTextures(this);
    const pic = (x: number, y: number, key: string, scale = 1 / K) => this.add.image(x, y, key).setScale(scale);

    this.add.rectangle(-2000, -1200, W * S + 4000, 1200 + S, 0x6f8c9c).setOrigin(0);
    pic(W * S / 2 + 250, -120, "sun");
    for (const [x, tint, size] of [[60, 0x5b7688, 1], [520, 0x5b7688, 1.2], [1080, 0x5b7688, 1.1], [300, 0x4a6274, 0.9], [820, 0x4a6274, 1], [1430, 0x4a6274, 1.1]])
      pic(x, S + 6, "hill", size / K).setOrigin(0.5, 1).setTint(tint);
    this.add.rectangle(-2000, S, W * S + 4000, H * S + 2000, 0x33261f).setOrigin(0);
    pic(15 * S, S + 6, "shop").setOrigin(0.5, 1);

    const size = S * K;
    const map = this.make.tilemap({ tileWidth: size, tileHeight: size, width: W, height: H });
    this.layer = map.createBlankLayer("ground", map.addTilesetImage("tiles", "tiles", size, size, GAP, GAP * 2)!)! as Phaser.Tilemaps.TilemapLayer;
    this.layer.setScale(1 / K);

    this.crack = pic(0, 0, "crack").setAlpha(0).setDepth(1);
    this.bits = this.add.particles(0, 0, "bit", { speed: { min: 40, max: 170 }, lifespan: 450, gravityY: 380, rotate: { min: 0, max: 360 }, scale: { start: 0.6, end: 0 }, emitting: false }).setDepth(2);
    this.miner = pic(0, 0, "miner", 1 / 3).setDepth(4);
    this.drone = pic(0, 0, "drone0", 1 / 3).setDepth(4);
    this.dark = pic(0, 0, "dark", 4).setDepth(5);
    this.reset();

    const cam = this.cameras.main;
    cam.setBounds(0, -SKY, W * S, H * S + SKY).startFollow(this.miner, true, 0.15, 0.15).setBackgroundColor(0x33261f);
    const fit = () => cam.setZoom(Phaser.Math.Clamp(this.scale.height / 680, 0.8, 2.2));
    fit();
    this.scale.on("resize", fit);

    window.addEventListener("keydown", (e) => {
      const a = MOVE_KEYS[e.code];
      if (!a || e.ctrlKey || e.metaKey || e.altKey || this.host.paused()) return;
      e.preventDefault();
      if (e.repeat) return;
      this.tap = a;
      this.held = [...this.held.filter((h) => h !== a), a];
    });
    window.addEventListener("keyup", (e) => { this.held = this.held.filter((h) => h !== MOVE_KEYS[e.code]); });
    window.addEventListener("blur", () => { this.held = []; });
  }

  update(time: number) {
    const sim = this.host.sim();
    this.drone.setTexture(`drone${sim.gear.drone}`).setVisible(sim.gear.drone > 0)
      .setPosition(this.miner.x + (this.miner.flipX ? -24 : 24), this.miner.y - 24 + Math.sin(time / 300) * 4);
    this.dark!.setPosition(this.miner.x, this.miner.y).setAlpha(Phaser.Math.Clamp((this.miner.y / S - 2) / 14, 0, 0.96));
    if (this.host.paused()) {
      this.held = [];
      this.tap = null;
      return;
    }
    if (time < this.next) return;
    const a = this.held.at(-1) ?? this.tap;
    this.tap = null;
    if (!a) return;
    this.next = time + STEP_MS;
    this.perform(a);
  }

  perform(a: Action) {
    const r = this.host.act(a), sim = this.host.sim();
    if (a === "L" || a === "R") this.miner.setFlipX(a === "L");
    this.crack.setAlpha(0);
    if (r.type === "move") {
      this.tweens.add({ targets: this.miner, x: (sim.x + 0.5) * S, y: (sim.y + 0.5) * S, duration: STEP_MS - 10 });
    } else if (r.type === "hit") {
      this.crack.setPosition((r.x + 0.5) * S, (r.y + 0.5) * S).setAlpha(0.35 + sim.progress(r.x, r.y) * 0.65);
      this.burst(r.x, r.y, r.tile, 3);
      this.nudge(r.x, r.y);
    } else if (r.type === "break") {
      this.burst(r.x, r.y, r.tile, 10);
      this.dig(r.x, r.y);
      this.nudge(r.x, r.y);
      for (const c of r.collected) {
        this.dig(c.x, c.y);
        this.popup(c.x, c.y, c.tile);
      }
    } else if (r.type === "rescue") {
      this.cameras.main.flash(350, 150, 60, 30);
      this.place();
    }
  }

  /** Redraws everything, for a new or freshly loaded mine. */
  reset() {
    const sim = this.host.sim();
    for (const list of this.edges.values()) list.forEach((e) => e.destroy());
    this.edges.clear();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = sim.tile(x, y);
      if (t === T.Empty) {
        this.layer.removeTileAt(x, y);
        this.drawEdges(x, y);
      } else this.layer.putTileAt(tileIndex(t, x, y), x, y);
    }
    this.place();
    this.drawBags();
  }

  drawBags() {
    if (!this.dark) return; // scene not ready yet
    this.bagArt.forEach((o) => o.destroy());
    this.bagArt = this.host.bags().flatMap((b) => {
      const x = (b.x + 0.5) * S, y = (b.y + 0.5) * S;
      const label = this.label(x, y - 26, String(b.value), b.mine ? "#8fe0d8" : "#f0bd55", 17);
      return [this.add.image(x, y + 2, "bag").setScale(1 / 3).setDepth(3), label.setDepth(3)];
    });
  }

  private place() {
    const sim = this.host.sim();
    this.tweens.killTweensOf(this.miner);
    this.miner.setPosition((sim.x + 0.5) * S, (sim.y + 0.5) * S);
  }

  private dig(x: number, y: number) {
    this.layer.removeTileAt(x, y);
    this.drawEdges(x, y);
    for (const s of SIDES) if (this.host.sim().tile(x + s.dx, y + s.dy) === T.Empty) this.drawEdges(x + s.dx, y + s.dy);
  }

  /** White paper edge wherever this empty tile touches rock. */
  private drawEdges(x: number, y: number) {
    const key = `${x},${y}`, sim = this.host.sim();
    this.edges.get(key)?.forEach((e) => e.destroy());
    const list = SIDES.filter((s) => (y > 0 || s.dy > 0) && sim.tile(x + s.dx, y + s.dy) !== T.Empty).map((s) =>
      this.add.image((x + s.ex) * S, (y + s.ey) * S, `edge${(x * 3 + y + s.dx + 1) % 3}`).setScale(1 / K).setAngle(s.turn).setDepth(1));
    if (list.length) this.edges.set(key, list);
    else this.edges.delete(key);
  }

  private nudge(x: number, y: number) {
    this.place();
    const sim = this.host.sim(), bx = this.miner.x, by = this.miner.y;
    this.tweens.add({ targets: this.miner, x: bx + (x - sim.x) * 7, y: by + (y - sim.y) * 7, duration: 45, yoyo: true });
  }

  private burst(x: number, y: number, t: Tile, n: number) {
    this.bits.setParticleTint(COLORS[t]);
    this.bits.explode(n, (x + 0.5) * S, (y + 0.5) * S);
  }

  private label(x: number, y: number, text: string, color: string, size: number) {
    return this.add.text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: "#33261f", strokeThickness: 5, padding: { x: 4, y: 4 } }).setOrigin(0.5).setResolution(3);
  }

  private popup(x: number, y: number, t: Tile) {
    const name = t === T.Gold ? "GOLD!" : t === T.Silver ? "SILVER" : "BRONZE";
    const txt = this.label((x + 0.5) * S, y * S, name, "#" + COLORS[t].toString(16), t === T.Gold ? 22 : 17).setDepth(6);
    this.tweens.add({ targets: txt, y: txt.y - 36, alpha: 0, duration: 850, onComplete: () => txt.destroy() });
  }
}
