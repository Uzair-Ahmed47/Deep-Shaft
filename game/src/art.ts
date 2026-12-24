// All in-game pictures, drawn as cut-out stickers: flat colour, thick white edge.
// To use your own drawing, load a PNG under the same texture name and delete its block here.

import type Phaser from "phaser";
import { GEAR_ART, TIER_COLOR } from "./icons.ts";
import { T, type Tile } from "./sim.ts";

export const S = 40; // tile size in the world
export const K = 2; // textures are drawn at twice that size, so they stay sharp
export const FONT = '"Luckiest Guy", sans-serif';
export const PAPER = "#fffdf7";
const INK = "#33261f";

export const COLORS: Record<number, number> = {
  [T.Dirt]: 0x8a6650, [T.Stone]: 0x9a9a9c, [T.Bronze]: 0xc97b3f, [T.Silver]: 0xcfd8df, [T.Gold]: 0xf0bd55, [T.Bedrock]: 0x33261f,
};

/** Rock colour changes as you go deeper. */
const LAYERS = [
  { rock: "#80604c", fleck: "#8d6c57", dark: "#725441" },
  { rock: "#8a5344", fleck: "#985f4f", dark: "#794638" },
  { rock: "#5f5a6b", fleck: "#6c677a", dark: "#524d5e" },
  { rock: "#4b5a6e", fleck: "#57677c", dark: "#404d5f" },
];
const LAYER_ROWS = 38;
const DIRT_KINDS = 3;
const PER_LAYER = DIRT_KINDS + 4; // dirt variants, stone, bronze, silver, gold
export const GAP = 2; // spare pixels around each tile, so zooming never shows seams

/** Which picture in the tile sheet to use for a tile. */
export function tileIndex(t: Tile, x: number, y: number): number {
  if (t === T.Bedrock) return LAYERS.length * PER_LAYER;
  const layer = Math.min(LAYERS.length - 1, Math.floor(y / LAYER_ROWS));
  const kind = t === T.Dirt ? (x * 7 + y * 13 + ((x * y) % 5)) % DIRT_KINDS : DIRT_KINDS + t - T.Stone;
  return layer * PER_LAYER + kind;
}

type Shape = { d: string; fill?: string };

/** White edge first, then the shapes on top. */
function sticker(c: CanvasRenderingContext2D, shapes: Shape[], edge: number, tint = PAPER) {
  c.lineJoin = "round";
  c.strokeStyle = PAPER;
  c.lineWidth = edge;
  for (const s of shapes) c.stroke(new Path2D(s.d));
  for (const s of shapes) {
    c.fillStyle = s.fill ?? tint;
    c.fill(new Path2D(s.d));
  }
}

const NUGGETS = ["M7 11L13 5L20 9L18 17L10 19Z", "M23 17L30 13L35 19L31 26L24 24Z", "M9 27L16 23L23 28L19 35L11 34Z"];
const GLINTS = ["M10 11L13 8L15 10L11 13Z", "M26 18L29 16L31 18L27 20Z", "M12 28L15 26L17 28L13 30Z"];

export function drawTextures(scene: Phaser.Scene) {
  /** w and h are in world pixels. */
  const canvas = (key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, scale = K) => {
    const tex = scene.textures.createCanvas(key, Math.ceil(w * scale), Math.ceil(h * scale))!;
    tex.context.scale(scale, scale);
    draw(tex.context);
    tex.refresh();
  };
  let seed = 7;
  const rnd = (min: number, max: number) => {
    seed = (seed * 16807) % 2147483647;
    return min + (seed / 2147483647) * (max - min);
  };

  // ----- tiles -----
  const count = LAYERS.length * PER_LAYER + 1, size = S * K, cell = size + GAP * 2;
  const sheet = scene.textures.createCanvas("tiles", cell * count, cell)!;
  const c = sheet.context;
  for (let i = 0; i < count; i++) {
    const layer = LAYERS[Math.floor(i / PER_LAYER)] ?? { rock: INK, fleck: "#40312a", dark: "#291e18" };
    const kind = i === count - 1 ? 0 : i % PER_LAYER;
    c.save();
    c.translate(i * cell, 0);
    c.fillStyle = layer.rock;
    c.fillRect(0, 0, cell, cell);
    c.translate(GAP, GAP);
    c.scale(K, K);
    for (let n = 0; n < 3; n++) { // paper scraps
      const x = rnd(5, 32), y = rnd(5, 33), r = rnd(1.5, 3.5);
      c.fillStyle = n % 2 ? layer.dark : layer.fleck;
      c.beginPath();
      c.moveTo(x - r, y); c.lineTo(x, y - r * 0.7); c.lineTo(x + r * 1.3, y + r * 0.2); c.lineTo(x + r * 0.2, y + r);
      c.fill();
    }
    const t = kind - DIRT_KINDS + T.Stone;
    if (kind >= DIRT_KINDS && t === T.Stone) {
      c.lineJoin = "round";
      c.lineWidth = 3;
      c.strokeStyle = layer.dark;
      const rock = new Path2D("M5 13L14 4L28 5L36 15L35 29L26 36L11 35L4 26Z");
      c.fillStyle = "#96959a";
      c.stroke(rock);
      c.fill(rock);
      c.fillStyle = "#aeadb1";
      c.fill(new Path2D("M9 14L15 8L26 9L22 16L12 19Z"));
      c.fillStyle = "#7f7e84";
      c.fill(new Path2D("M30 18L32 28L25 33L14 32L24 27Z"));
    } else if (kind >= DIRT_KINDS) {
      const color = "#" + COLORS[t].toString(16);
      sticker(c, NUGGETS.map((d) => ({ d, fill: color })), 4);
      c.fillStyle = "rgba(255,253,247,.6)";
      for (const g of GLINTS) c.fill(new Path2D(g));
    }
    c.restore();
  }
  sheet.refresh();

  // ----- the cut-paper edge around tunnels -----
  for (let n = 0; n < 3; n++) canvas(`edge${n}`, S + 8, 12, (c) => {
    c.strokeStyle = PAPER;
    c.lineCap = c.lineJoin = "round";
    c.lineWidth = 4.5;
    c.beginPath();
    c.moveTo(4, 6);
    for (let x = 12; x < S; x += 8) c.lineTo(x, 6 + rnd(-1.6, 1.6));
    c.lineTo(S + 4, 6);
    c.stroke();
  });
  canvas("crack", S, S, (c) => {
    c.strokeStyle = INK;
    c.lineWidth = 2.5;
    c.lineCap = c.lineJoin = "round";
    c.stroke(new Path2D("M20 20L13 12L15 5M20 20L30 15L35 17M20 20L22 30L17 36M13 12L6 14M22 30L30 34"));
  });

  // ----- characters and things -----
  canvas("miner", 48, 52, (c) => {
    c.translate(4, 4);
    sticker(c, [
      { d: "M27 34L35 19L38 21L30 36Z", fill: "#7a4a2b" },
      { d: "M27 18Q38 13 41 28L37 27Q35 20 28 21Z", fill: "#cfd8df" },
      { d: "M12 33H19V42H11ZM22 33H29L30 42H22Z", fill: "#33435a" },
      { d: "M11 22Q20 18 30 22L31 35H10Z", fill: "#3f74a6" },
      { d: "M11 12H30V20Q20 27 11 20Z", fill: "#e7b48a" },
      { d: "M8 13Q9 3 20 3Q31 3 32 13Z", fill: "#f0bd55" },
      { d: "M7 11L35 10L36 14L7 15Z", fill: "#d99a35" },
    ], 6);
    c.fillStyle = "#fff3b8";
    c.beginPath(); c.arc(28, 8, 3.4, 0, 7); c.fill();
    c.fillStyle = INK;
    c.beginPath(); c.arc(25, 18, 1.7, 0, 7); c.fill();
    c.fillStyle = "#e7b48a"; // hand on the pickaxe
    c.beginPath(); c.arc(31, 28, 3, 0, 7); c.fill();
  }, 3);
  TIER_COLOR.forEach((color, tier) => canvas(`drone${tier}`, 28, 24, (c) => {
    c.translate(1, -2);
    c.scale(0.26, 0.26);
    sticker(c, GEAR_ART.drone, 12, color);
  }, 3));
  canvas("bag", 36, 38, (c) => {
    c.translate(3, 3);
    sticker(c, [
      { d: "M9 2L21 1L18 9H12Z", fill: "#a9794a" },
      { d: "M8 11Q1 22 4 29Q15 34 26 29Q29 21 22 11Z", fill: "#bf8d58" },
      { d: "M8 8L22 8L23 12L7 12Z", fill: "#c8492f" },
    ], 5);
    c.fillStyle = "#f0bd55";
    c.beginPath(); c.arc(15, 21, 4.5, 0, 7); c.fill();
  }, 3);
  canvas("shop", 160, 120, (c) => {
    c.translate(8, 8);
    sticker(c, [
      { d: "M16 44L128 42L130 108H14Z", fill: "#93705a" },
      { d: "M84 64L112 63V108H85Z", fill: "#4b372c" },
      { d: "M26 62L70 61L71 86H26Z", fill: "#f0bd55" },
      { d: "M10 24L134 22L142 48L4 50Z", fill: "#c8642f" },
      { d: "M36 1L108 0L110 25L35 26Z", fill: "#3f74a6" },
    ], 8);
    c.fillStyle = PAPER;
    for (const x of [30, 66, 102]) c.fill(new Path2D(`M${x} 26L${x + 16} 26L${x + 18} 48L${x - 4} 48Z`));
    c.font = `22px ${FONT}`;
    c.textAlign = "center";
    c.fillText("SHOP", 72, 22);
  });
  canvas("hill", 420, 200, (c) => {
    c.fillStyle = PAPER;
    c.fill(new Path2D("M0 200L70 112L112 128L196 8L262 84L300 70L420 200Z"));
  });
  canvas("sun", 110, 110, (c) => sticker(c, [{ d: "M55 9L82 18L100 44L96 74L74 97L42 99L16 80L10 48L26 20Z", fill: "#f0bd55" }], 8));
  canvas("bit", 8, 8, (c) => { c.fillStyle = "#fff"; c.fill(new Path2D("M1 3L5 0L8 5L3 8Z")); });

  // Soft light around the miner. Small texture, shown four times bigger.
  canvas("dark", 1024, 1024, (c) => {
    const g = c.createRadialGradient(512, 512, 18, 512, 512, 95);
    g.addColorStop(0, "rgba(28,18,13,0)");
    g.addColorStop(0.55, "rgba(28,18,13,.42)");
    g.addColorStop(1, "rgba(28,18,13,.93)");
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 1024);
  }, 1);
}
