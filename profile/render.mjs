import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as si from "simple-icons";
import subsetFont from "subset-font";

/* ------------------------------------------------------------------ */
/* Paths, config, data                                                */
/* ------------------------------------------------------------------ */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROFILE = path.join(ROOT, "profile");
const CARDS = path.join(PROFILE, "cards");

const config = JSON.parse(readFileSync(path.join(PROFILE, "config.json"), "utf8"));
const data = JSON.parse(readFileSync(path.join(PROFILE, "data", "github.json"), "utf8"));
const SAMPLE = data.sample === true;

const NOW = new Date();
const YEAR = NOW.getFullYear();

// Shared 12s choreography: every pipeline-style card uses the same 2.4s step slots.
const LOOP = 12;
const SLOT = 2.4;
function loopDelay(localStart, globalStart) {
  const d = (((localStart - globalStart) % LOOP) + LOOP) % LOOP;
  return `-${(d === 0 ? LOOP : d).toFixed(2)}s`;
}

/* ------------------------------------------------------------------ */
/* Themes                                                             */
/* ------------------------------------------------------------------ */

const THEMES = {
  light: {
    name: "light",
    ...config.colors.light,
    surface: "#F1F5FC",
    surfaceBorder: "#D9E2F1",
    accent: config.colors.light.squares[3],
    bright: config.colors.light.squares[4],
    soft: config.colors.light.squares[2],
    state: config.colors.light.state ?? "#B45309",
  },
  dark: {
    name: "dark",
    ...config.colors.dark,
    surface: "#16233A",
    surfaceBorder: "#2A3B5C",
    accent: config.colors.dark.squares[3],
    bright: config.colors.dark.squares[4],
    soft: config.colors.dark.squares[2],
    state: config.colors.dark.state ?? "#F59E0B",
  },
};

/* ------------------------------------------------------------------ */
/* Escaping and primitives                                            */
/* ------------------------------------------------------------------ */

const esc = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function rect(x, y, width, height, fill, opts = {}) {
  const { rx = 0, stroke = null, sw = 1, cls = "", delay = null, opacity = null, extra = "" } = opts;
  let out = `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"`;
  if (rx) out += ` rx="${rx}"`;
  if (stroke) out += ` stroke="${stroke}" stroke-width="${sw}"`;
  if (opacity !== null) out += ` opacity="${opacity}"`;
  if (cls) out += ` class="${cls}"`;
  if (delay !== null) out += ` style="animation-delay:${delay}ms"`;
  out += `${extra ? " " + extra : ""}/>`;
  return out;
}

function line(x1, y1, x2, y2, stroke, opts = {}) {
  const { sw = 1, cls = "", delay = null, opacity = null } = opts;
  let out = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}"`;
  if (opacity !== null) out += ` opacity="${opacity}"`;
  if (cls) out += ` class="${cls}"`;
  if (delay !== null) out += ` style="animation-delay:${delay}ms"`;
  return out + "/>";
}

function txt(ctx, x, y, content, opts = {}) {
  const {
    size = 12,
    weight = 400,
    fill = ctx.theme.text,
    anchor = "start",
    ls = 0,
    cls = "",
    delay = null,
    opacity = null,
  } = opts;
  ctx.texts.add(String(content));
  let out = `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"`;
  if (ls) out += ` letter-spacing="${ls}"`;
  if (opacity !== null) out += ` opacity="${opacity}"`;
  if (cls) out += ` class="${cls}"`;
  if (delay !== null) out += ` style="animation-delay:${delay}ms"`;
  return out + `>${esc(content)}</text>`;
}

function typedReveal(ctx, opts) {
  const {
    id,
    x,
    y,
    text,
    size = 13,
    weight = 400,
    fill = ctx.theme.text,
    keepCursor = true,
    cursorColor = ctx.theme.accent,
    cover = ctx.theme.card,
    ls = 0,
    cursor = true,
  } = opts;
  const value = String(text ?? "");
  const charW = size * 0.602 + ls;
  const width = Math.ceil(value.length * charW + 3);
  const height = Math.round(size * 1.45);
  const top = Math.round(y - size * 1.04);
  const cursorW = Math.max(5, Math.round(size * 0.48));
  const cursorH = Math.round(size * 1.12);
  const cursorY = Math.round(y - size * 0.92);
  const steps = Math.max(8, Math.min(90, value.length));
  const coverCls = `typeCover_${id}`;

  // Text is fully visible at t=0; the cover re-types it in the final 2.4s slot.
  // Under prefers-reduced-motion the cover is hidden instead.
  ctx.css +=
    `.${coverCls}{transform-box:fill-box;transform-origin:right center;animation:${coverCls} 12s steps(${steps},end) infinite both}` +
    `@keyframes ${coverCls}{0%,68%{transform:scaleX(0)}69%,70%{transform:scaleX(1)}88%,100%{transform:scaleX(0)}}`;

  let out = txt(ctx, x, y, value, { size, weight, fill, ls });
  out += `<rect class="${coverCls}" x="${x - 1}" y="${top}" width="${width + 2}" height="${height}" fill="${cover}"/>`;

  if (cursor) {
    ctx.css +=
      `.typeCursor_${id}{animation:typeCursor_${id} 12s steps(${steps},end) infinite both}` +
      `@keyframes typeCursor_${id}{0%,68%{transform:translateX(0);opacity:0}` +
      `69%,70%{transform:translateX(0);opacity:1}` +
      `88%{transform:translateX(${width}px);opacity:${keepCursor ? 1 : 0}}` +
      `89%,100%{transform:translateX(0);opacity:0}}`;
    out += `<g class="typeCursor_${id}" opacity="0"><rect class="blink" x="${x}" y="${cursorY}" width="${cursorW}" height="${cursorH}" fill="${cursorColor}"/></g>`;
  }
  return out;
}

function iconPath(icon, x, y, size, fill) {
  const scale = size / 24;
  return `<path d="${icon.path}" fill="${fill}" transform="translate(${x} ${y}) scale(${scale})"/>`;
}

function pixelGlyph(rows, x, y, size, fill) {
  const cell = size / rows.length;
  let out = "";
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== "#") continue;
      out += `<rect x="${(x + c * cell).toFixed(2)}" y="${(y + r * cell).toFixed(2)}" width="${cell.toFixed(2)}" height="${cell.toFixed(2)}" fill="${fill}"/>`;
    }
  });
  return out;
}

const PIXEL_ICONS = {
  agents: [
    "...##...",
    "........",
    ".######.",
    "#.#..#.#",
    "#.#..#.#",
    "#.####.#",
    "#......#",
    ".######.",
  ],
  rag: [
    ".####...",
    "#....#..",
    "#....#..",
    "#....#..",
    ".####...",
    "...##...",
    "....##..",
    ".....##.",
  ],
  flow: [
    "###.....",
    "###.....",
    "...#.#..",
    "....###.",
    "....###.",
    "..#.#...",
    "###.....",
    "###.....",
  ],
  cloud: [
    "...###..",
    "..#####.",
    ".######.",
    "##....##",
    "#......#",
    "#......#",
    ".######.",
    "........",
  ],
  trigger: [
    "....##..",
    "...##...",
    "..##....",
    ".#####..",
    "...##...",
    "..##....",
    ".##.....",
    ".#......",
  ],
  context: [
    ".######.",
    ".#....#.",
    ".#....#.",
    ".######.",
    ".#....#.",
    ".#....#.",
    ".######.",
    "........",
  ],
  reason: [
    "...##...",
    "..####..",
    ".######.",
    "########",
    ".######.",
    "..####..",
    "...##...",
    "........",
  ],
  act: [
    ".#.##.#.",
    "..####..",
    ".######.",
    "###..###",
    "###..###",
    ".######.",
    "..####..",
    ".#.##.#.",
  ],
  ship: [
    "......#.",
    ".....##.",
    "....###.",
    "...####.",
    "..###...",
    ".##.....",
    "#.......",
    "........",
  ],
  inbox: [
    "........",
    "########",
    "##....##",
    "#.#..#.#",
    "#..##..#",
    "#......#",
    "########",
    "........",
  ],
  lead: [
    "########",
    ".######.",
    "..####..",
    "...##...",
    "...##...",
    "....#...",
    "....#...",
    "........",
  ],
  report: [
    "#.......",
    "#..#....",
    "#..#..#.",
    "#..#..#.",
    "#.##..#.",
    "#.##.##.",
    "########",
    "........",
  ],
  ragdoc: [
    ".#####..",
    ".#...#..",
    ".#.#.#..",
    ".#...#..",
    ".#.###..",
    ".#...#..",
    ".#####..",
    "........",
  ],
  ingest: [
    "...##...",
    "...##...",
    "...##...",
    ".######.",
    "..####..",
    "...##...",
    "........",
    "########",
  ],
  store: [
    ".######.",
    "##....##",
    ".######.",
    "........",
    ".######.",
    "##....##",
    ".######.",
    "........",
  ],
  process: [
    "..#..#..",
    ".######.",
    "##.##.##",
    "#..##..#",
    "#..##..#",
    "##.##.##",
    ".######.",
    "..#..#..",
  ],
  serve: [
    "########",
    "#......#",
    "#.#..#.#",
    "#....#.#",
    "#.####.#",
    "#......#",
    "########",
    "..####..",
  ],
};

function contrast(hex) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#140A0B" : "#FFFFFF";
}

function clipText(value, max) {
  const s = String(value ?? "");
  return s.length > max ? s.slice(0, max - 3).trimEnd() + "..." : s;
}

function shortHash(value) {
  return createHash("sha1").update(String(value)).digest("hex").slice(0, 7);
}

/* ------------------------------------------------------------------ */
/* Pixel font (5 x 7)                                                 */
/* ------------------------------------------------------------------ */

const PIXEL = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01111", "10000", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  0: ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  5: ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  6: ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  9: ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "<": ["00010", "00100", "01000", "10000", "01000", "00100", "00010"],
  ">": ["01000", "00100", "00010", "00001", "00010", "00100", "01000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

function pixelWord(ctx, x, y, word, cell, opts = {}) {
  const { fill = ctx.theme.bright, delay = 0, step = 7, cls = "pop", letterStep = 90 } = opts;
  let out = "";
  let cursorX = x;
  for (let ci = 0; ci < word.length; ci++) {
    const glyph = PIXEL[word[ci].toUpperCase()] ?? PIXEL[" "];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] !== "1") continue;
        out += rect(cursorX + col * cell, y + row * cell, cell - 1, cell - 1, fill, {
          rx: Math.max(1, Math.round(cell * 0.14)),
          cls,
          delay: delay + ci * letterStep + (row + col) * step,
        });
      }
    }
    cursorX += 6 * cell;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Fonts                                                              */
/* ------------------------------------------------------------------ */

const FONT_FILES = {
  400: path.join(PROFILE, "fonts", "JetBrainsMono-Regular.ttf"),
  700: path.join(PROFILE, "fonts", "JetBrainsMono-Bold.ttf"),
};
const FONT_BUFFERS = {
  400: readFileSync(FONT_FILES[400]),
  700: readFileSync(FONT_FILES[700]),
};
const fontCache = new Map();

async function fontCss(chars) {
  const text = [...new Set([...chars, " "])].sort().join("");
  if (fontCache.has(text)) return fontCache.get(text);

  const [regular, bold] = await Promise.all([
    subsetFont(FONT_BUFFERS[400], text, { targetFormat: "woff2" }),
    subsetFont(FONT_BUFFERS[700], text, { targetFormat: "woff2" }),
  ]);

  const css =
    `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;font-display:block;` +
    `src:url(data:font/woff2;base64,${regular.toString("base64")}) format('woff2');}` +
    `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;font-display:block;` +
    `src:url(data:font/woff2;base64,${bold.toString("base64")}) format('woff2');}`;

  fontCache.set(text, css);
  return css;
}

/* ------------------------------------------------------------------ */
/* Avatar -> 40 x 40 quantised grid                                   */
/* ------------------------------------------------------------------ */

async function loadAvatar() {
  const file = path.join(PROFILE, "assets", "avatar.png");
  if (!existsSync(file)) {
    console.warn("profile/assets/avatar.png not found; using a neutral checker fallback.");
    const pixels = [];
    for (let i = 0; i < 1600; i++) pixels.push((i % 40) % 2 === 0 ? 40 : 215);
    return pixels;
  }

  const { data: raw, info } = await sharp(file)
    .resize(40, 40, { fit: "cover", position: "centre" })
    .grayscale()
    .normalize()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const channels = info.channels;
  const pixels = [];
  for (let i = 0; i < 1600; i++) pixels.push(raw[i * channels]);
  return pixels;
}

const AVATAR = await loadAvatar();

const AVATAR_THRESHOLDS = (() => {
  const sorted = [...AVATAR].sort((a, b) => a - b);
  return [0.2, 0.4, 0.6, 0.8].map((q) => sorted[Math.floor(q * (sorted.length - 1))]);
})();

function avatarLevel(value) {
  let level = 0;
  for (const threshold of AVATAR_THRESHOLDS) if (value > threshold) level++;
  return level;
}

/* ------------------------------------------------------------------ */
/* Card plumbing                                                      */
/* ------------------------------------------------------------------ */

const CARDS_LIST = [];

function card(file, width, height, theme, label, build, defs = "", css = "", opts = {}) {
  const ctx = { width, height, theme, texts: new Set(), file, defs: "", css: "" };
  let body = build(ctx);
  let allDefs = defs + ctx.defs;
  let allCss = css + ctx.css;

  if (opts.enterDelay !== undefined) {
    body = `<g class="cardEnter" style="animation-delay:${opts.enterDelay}ms">${body}</g>`;
  }

  if (opts.ambient !== false) {
    const t = theme;
    const sweepCls = `ambientSweep_${width}`;
    allDefs += `<linearGradient id="ambientGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.accent}" stop-opacity="0"/><stop offset=".5" stop-color="${t.accent}" stop-opacity=".13"/><stop offset="1" stop-color="${t.accent}" stop-opacity="0"/></linearGradient><clipPath id="ambientClip"><rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="4"/></clipPath>`;
    allCss +=
      `.${sweepCls}{animation:${sweepCls} 12s ease-in-out infinite both}` +
      `@keyframes ${sweepCls}{0%,44%{transform:translateX(-240px);opacity:0}48%{opacity:1}72%{transform:translateX(${width + 20}px);opacity:1}76%,100%{transform:translateX(${width + 20}px);opacity:0}}`;
    const phase = [...file].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 4200;
    body += `<g clip-path="url(#ambientClip)" pointer-events="none"><rect class="${sweepCls}" x="0" y="0" width="220" height="${height}" fill="url(#ambientGrad)" opacity="0" style="animation-delay:-${phase}ms"/></g>`;
  }

  CARDS_LIST.push({ file, width, height, theme, label, body, texts: ctx.texts, defs: allDefs, css: allCss });
}

const BASE_CSS = `
text{font-family:'JetBrains Mono',ui-monospace,monospace}
.fade{animation:fade 12s ease-in-out infinite both}
@keyframes fade{0%,42%{opacity:1;transform:none}50%{opacity:.8;transform:none}58%,100%{opacity:1;transform:none}}
.pop{transform-box:fill-box;transform-origin:center;animation:pop 12s ease-in-out infinite both}
@keyframes pop{0%,44%{opacity:1;transform:scale(1)}48%{opacity:.85;transform:scale(.9)}52%{opacity:1;transform:scale(1.06)}56%,100%{opacity:1;transform:scale(1)}}
.wave{animation:wave 12s ease-in-out infinite both}
@keyframes wave{0%,100%{opacity:1}50%{opacity:.78}}
.blink{animation:blink 1.1s steps(1,end) infinite}
@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}
.growX{transform-box:fill-box;transform-origin:left;animation:growX 12s ease-in-out infinite both}
@keyframes growX{0%,88%{transform:scaleX(1)}92%,96%{transform:scaleX(0)}100%{transform:scaleX(1)}}
.growY{transform-box:fill-box;transform-origin:top;animation:growY 12s ease-in-out infinite both}
@keyframes growY{0%,88%{transform:scaleY(1)}92%,96%{transform:scaleY(0)}100%{transform:scaleY(1)}}
.headPulse{animation:headPulse 12s ease-in-out infinite both}
@keyframes headPulse{0%,44%{opacity:1}50%{opacity:.45}56%,100%{opacity:1}}
.pulseSoft{animation:pulseSoft 12s ease-in-out infinite both}
@keyframes pulseSoft{0%,40%{opacity:1}50%{opacity:.55}60%,100%{opacity:1}}
.arrowPulse{transform-box:fill-box;animation:arrowPulse 12s ease-in-out infinite both}
@keyframes arrowPulse{0%,40%{transform:translateX(0)}46%{transform:translateX(4px)}52%{transform:translateX(0)}58%{transform:translateX(3px)}64%,100%{transform:translateX(0)}}
.pxTwinkle{animation:pxTwinkle 12s ease-in-out infinite both}
@keyframes pxTwinkle{0%,88%{opacity:1}91%{opacity:.35}94%,100%{opacity:1}}
.iconPulse{transform-box:fill-box;transform-origin:center;animation:iconPulse 12s ease-in-out infinite both}
@keyframes iconPulse{0%,42%{transform:scale(1)}48%{transform:scale(1.08)}54%{transform:scale(1)}60%{transform:scale(1.04)}66%,100%{transform:scale(1)}}
.cardEnter{animation:cardEnter 12s ease-in-out infinite both}
@keyframes cardEnter{0%,90%{opacity:1;transform:none}94%,96%{opacity:0;transform:translateY(4px)}100%{opacity:1;transform:none}}
.nameGlow{animation:nameGlow 12s ease-in-out infinite both}
@keyframes nameGlow{0%,100%{opacity:1}50%{opacity:.86}}
.scanline{animation:scanline 6s linear infinite both}
@keyframes scanline{0%{transform:translateY(0);opacity:0}10%{opacity:.85}82%{opacity:.85}100%{transform:translateY(328px);opacity:0}}
.statusDot{animation:statusDot 1.7s ease-in-out infinite both}
@keyframes statusDot{0%,100%{opacity:1}50%{opacity:.3}}
.statusPing{transform-box:fill-box;transform-origin:center;animation:statusPing 2.2s ease-out infinite both}
@keyframes statusPing{0%{transform:scale(.7);opacity:.85}70%,100%{transform:scale(2.4);opacity:0}}
.sqPing{transform-box:fill-box;transform-origin:center;animation:sqPing 2.2s ease-out infinite both}
@keyframes sqPing{0%{transform:scale(1);opacity:.8}70%,100%{transform:scale(2.3);opacity:0}}
.statusBar{animation:statusBar 12s ease-in-out infinite both}
@keyframes statusBar{0%,88%{transform:scaleX(1)}92%,96%{transform:scaleX(0)}100%{transform:scaleX(1)}}
.tileHalo{animation:tileHalo 12s ease-in-out infinite both}
@keyframes tileHalo{0%,54%{opacity:0}58%,68%{opacity:.95}74%,100%{opacity:0}}
.towerBlock{transform-box:fill-box;transform-origin:center bottom;animation:towerBlock 12s cubic-bezier(.34,1.56,.64,1) infinite both}
@keyframes towerBlock{0%,86%{opacity:1;transform:scaleY(1)}90%,96%{opacity:0;transform:scaleY(0)}100%{opacity:1;transform:scaleY(1)}}
.towerShine{animation:towerShine 12s ease-in-out infinite both}
@keyframes towerShine{0%,40%{opacity:0}46%{opacity:.3}52%{opacity:0}100%{opacity:0}}
.graphScan{animation:graphScan 12s ease-in-out infinite both}
@keyframes graphScan{0%,36%{transform:translateY(156px);opacity:0}40%{opacity:.85}68%{transform:translateY(0);opacity:.85}76%,100%{transform:translateY(0);opacity:0}}
.langCell{transform-box:fill-box;transform-origin:center;animation:langCell 12s cubic-bezier(.34,1.56,.64,1) infinite both}
@keyframes langCell{0%,86%{opacity:1;transform:scale(1)}90%,96%{opacity:0;transform:scale(.8)}100%{opacity:1;transform:scale(1)}}
.spark{animation:spark 12s ease-in-out infinite both}
@keyframes spark{0%,38%{opacity:0}44%{opacity:.55}50%{opacity:0}100%{opacity:0}}
.calScan{animation:calScan 12s ease-in-out infinite both}
@keyframes calScan{0%,24%{transform:translateX(0);opacity:0}28%{opacity:.65}66%{transform:translateX(528px);opacity:.65}72%,100%{transform:translateX(528px);opacity:0}}
.todayPulse{animation:todayPulse 12s ease-in-out infinite both}
@keyframes todayPulse{0%,28%{opacity:0}32%{opacity:1}38%{opacity:.35}44%{opacity:1}50%{opacity:.35}56%{opacity:1}72%{opacity:.7}78%,100%{opacity:0}}
`;

function svgDoc(entry, font) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${entry.width}" height="${entry.height}" viewBox="0 0 ${entry.width} ${entry.height}" role="img" aria-label="${esc(entry.label)}">
<defs>${entry.defs}</defs>
<style>${font}
${BASE_CSS}
${entry.css}
@media (prefers-reduced-motion: reduce){*{animation:none !important}[class*="typeCover"],.snakeDash,.calScan,.graphScan,.sepComet,.footerCursor,.scanline,.spark,.todayPulse,.tileHalo,.svcPulse,.flowPulse,.flowPacket,.dcPulse,.dcPacket,.bpPulse,.stepPulse,.statusPing,.sqPing,.towerShine{display:none}}
</style>
${entry.body}
</svg>
`;
}

function cardBase(ctx, rx = 4) {
  const t = ctx.theme;
  let out = rect(0.5, 0.5, ctx.width - 1, ctx.height - 1, t.card, {
    rx,
    stroke: t.border,
  });
  const w = ctx.width;
  const h = ctx.height;
  const ticks = [
    [10, 10, 1, 1],
    [w - 10, 10, -1, 1],
    [10, h - 10, 1, -1],
    [w - 10, h - 10, -1, -1],
  ];
  for (const [x, y, dx, dy] of ticks) {
    out += `<path d="M${x + dx * 7} ${y}H${x}V${y + dy * 7}" fill="none" stroke="${t.accent}" stroke-width="1.5" opacity=".5"/>`;
  }
  return out;
}

function head(ctx, title, subtitle) {
  const t = ctx.theme;
  let out = rect(32, 27, 10, 10, t.accent, { rx: 2, cls: "headPulse" });
  const prefix = title.startsWith("~/") ? "~/" : title.startsWith("./") ? "./" : "";
  if (prefix) {
    out += txt(ctx, 52, 39, prefix, { size: 15, weight: 700, ls: 0.2, fill: t.accent });
    out += txt(ctx, 52 + prefix.length * 15 * 0.602, 39, title.slice(prefix.length), {
      size: 15,
      weight: 700,
      ls: 0.2,
    });
  } else {
    out += txt(ctx, 52, 39, title, { size: 15, weight: 700, ls: 0.2 });
  }
  if (subtitle) out += txt(ctx, 52, 57, subtitle, { size: 10.5, fill: t.secondary });
  return out;
}

function sampleBadge(ctx, x = ctx.width - 24 - 100, y = 24) {
  if (!SAMPLE) return "";
  const t = ctx.theme;
  const label = "SAMPLE DATA";
  const w = 100;
  let out = rect(x, y, w, 20, t.surface, { rx: 10, stroke: t.border });
  out += `<circle cx="${x + 12}" cy="${y + 10}" r="2.4" fill="${t.state}"/>`;
  out += txt(ctx, x + 21, y + 13.5, label, { size: 8.5, weight: 700, ls: 0.4, fill: t.secondary });
  return out;
}

function pinIcon(x, y, size, fill) {
  const scale = size / 16;
  return `<path d="M8 1a5 5 0 0 0-5 5c0 3.6 5 9 5 9s5-5.4 5-9a5 5 0 0 0-5-5zm0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4z" fill="${fill}" transform="translate(${x} ${y}) scale(${scale})"/>`;
}

function checkIcon(x, y, size, fill) {
  const scale = size / 16;
  return `<path d="M2 8.5l4 4L14 3.5" fill="none" stroke="${fill}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" transform="translate(${x} ${y}) scale(${scale})"/>`;
}

/* ------------------------------------------------------------------ */
/* 01 - Header                                                        */
/* ------------------------------------------------------------------ */

function buildHeader(theme) {
  card(
    "1-header",
    1280,
    420,
    theme,
    `${config.shortName} - ${config.role} - ${config.location} - Open to work`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      ctx.defs +=
        `<clipPath id="avatarClip"><rect x="40" y="50" width="320" height="320" rx="6"/></clipPath>` +
        `<linearGradient id="avatarScan" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.bright}" stop-opacity="0"/><stop offset=".5" stop-color="${t.bright}" stop-opacity=".9"/><stop offset="1" stop-color="${t.bright}" stop-opacity="0"/></linearGradient>` +
        `<linearGradient id="avatarFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.card}" stop-opacity=".35"/><stop offset=".5" stop-color="${t.card}" stop-opacity="0"/><stop offset="1" stop-color="${t.card}" stop-opacity=".35"/></linearGradient>`;

      out += txt(ctx, 1240, 40, `PROFILE / ${YEAR}`, {
        size: 10.5,
        fill: t.secondary,
        anchor: "end",
        ls: 2,
      });

      out += rect(36, 46, 328, 328, "none", { rx: 4, stroke: t.border });

      const groups = new Map();
      for (let row = 0; row < 40; row++) {
        for (let col = 0; col < 40; col++) {
          const value = AVATAR[row * 40 + col];
          const brightness = avatarLevel(value);
          const index = theme.name === "light" ? 4 - brightness : brightness;
          const diagonal = row + col;
          if (!groups.has(diagonal)) groups.set(diagonal, []);
          const twinkle = (row * 37 + col * 19) % 113 === 0;
          groups.get(diagonal).push(
            rect(40 + col * 8, 50 + row * 8, 7, 7, t.squares[index], {
              rx: 1,
              cls: twinkle ? "pxTwinkle" : "",
              delay: twinkle ? (row * 17 + col * 11) % 900 : null,
            })
          );
        }
      }
      out += `<g clip-path="url(#avatarClip)">`;
      for (const [diagonal, squares] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
        out += `<g class="wave" style="animation-delay:${100 + diagonal * 9}ms">${squares.join("")}</g>`;
      }
      out += `<rect class="scanline" x="40" y="50" width="320" height="4" fill="url(#avatarScan)" opacity="0" pointer-events="none"/>`;
      out += `<rect x="40" y="50" width="320" height="320" fill="url(#avatarFade)" pointer-events="none"/>`;
      out += `</g>`;

      out += txt(ctx, 40, 394, "40 x 40 / CONTRIBUTION PORTRAIT", {
        size: 10,
        fill: t.secondary,
        ls: 1,
      });

      out += txt(ctx, 420, 86, ">", { size: 13.5, weight: 700, fill: t.accent, cls: "fade", delay: 80 });
      out += txt(ctx, 438, 86, "whoami", { size: 13.5, fill: t.secondary, cls: "fade", delay: 120 });

      out += `<g class="nameGlow" style="animation-delay:450ms;filter:drop-shadow(0 0 8px ${t.accent}88)">`;
      out += pixelWord(ctx, 420, 104, config.shortName, 15, {
        fill: t.bright,
        delay: 450,
        step: 8,
        letterStep: 95,
      });
      out += `</g>`;

      out += rect(968, 106, 9, 101, t.accent, { cls: "blink", opacity: 0.9, delay: 1900 });
      out += pixelWord(ctx, 1014, 112, "</>", 12, {
        fill: t.accent,
        delay: 1150,
        step: 6,
        letterStep: 70,
      });

      out += txt(ctx, 420, 254, config.role, {
        size: 17,
        weight: 700,
        cls: "fade",
        delay: 1450,
      });

      out += `<g class="fade" style="animation-delay:1600ms">`;
      out += pinIcon(420, 267, 13, t.accent);
      out += `</g>`;
      out += txt(ctx, 440, 281, config.location, {
        size: 13,
        fill: t.secondary,
        cls: "fade",
        delay: 1600,
      });

      // Status badge aligned right with the role line (amber = availability state).
      out += `<g class="fade" style="animation-delay:1750ms">`;
      out += `<rect x="1028" y="226" width="212" height="44" rx="4" fill="${t.state}" fill-opacity=".12" stroke="${t.state}" stroke-width="1.5"/>`;
      out += `<rect class="sqPing" x="1065" y="242" width="12" height="12" rx="1" fill="none" stroke="${t.state}" stroke-width="1.4"/>`;
      out += `<rect class="statusDot" x="1065" y="242" width="12" height="12" rx="1" fill="${t.state}"/>`;
      out += txt(ctx, 1089, 253, "OPEN TO WORK", {
        size: 13.5,
        weight: 700,
        fill: t.state,
        ls: 1.5,
      });
      out += `</g>`;

      out += line(420, 306, 1240, 306, t.border, { cls: "growX", delay: 1650 });

      const echo = `echo "${clipText(config.about[0], 58)}"`;
      out += txt(ctx, 420, 334, "$", {
        size: 12.5,
        weight: 700,
        fill: t.accent,
        cls: "fade",
        delay: 1750,
      });
      out += typedReveal(ctx, {
        id: "echo",
        x: 438,
        y: 334,
        text: echo,
        size: 12.5,
        fill: t.secondary,
        start: 19,
        end: 41,
        keepCursor: true,
        cursorColor: t.accent,
        cover: t.card,
      });

      return out;
    }
  );
}

/* ------------------------------------------------------------------ */
/* 02 - About (git log)                                               */
/* ------------------------------------------------------------------ */

function buildAbout(theme) {
  card(
    "2-about",
    1280,
    280,
    theme,
    `About ${config.shortName}: git log with ${config.about.length} entries`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/about", "git log --oneline");

      out += rect(32, 72, 1216, 184, t.surface, { rx: 4, stroke: t.surfaceBorder });
      out += line(32, 104, 1248, 104, t.surfaceBorder);

      [t.squares[3], t.squares[2], t.squares[1]].forEach((fill, index) => {
        out += `<circle cx="${52 + index * 18}" cy="88" r="4" fill="${fill}"/>`;
      });
      out += txt(ctx, 104, 92, "haitam@casablanca: ~/about", { size: 10.5, fill: t.secondary });
      out += txt(ctx, 920, 92, "HEAD -> main", {
        size: 9.5,
        weight: 700,
        fill: t.accent,
        anchor: "end",
        ls: 1,
      });

      out += rect(59, 124, 2, 118, t.squares[1], { cls: "growY", delay: 150 });

      const aboutRows = config.about.slice(0, 4);
      const aboutSize = 13.5;
      aboutRows.forEach((message, index) => {
        const y = 132 + index * 34;
        const delay = 250 + index * 130;
        out += `<circle cx="60" cy="${y - 4}" r="4.5" fill="${t.card}" stroke="${t.accent}" stroke-width="2" class="pop" style="animation-delay:${delay}ms"/>`;
        out += txt(ctx, 80, y, shortHash(message), { size: 10.5, fill: t.secondary, cls: "fade", delay: delay + 50 });
        out += txt(ctx, 152, y, clipText(message, 82), { size: aboutSize, cls: "fade", delay: delay + 90 });
        out += txt(ctx, 920, y, String(index + 1).padStart(2, "0"), {
          size: 10,
          fill: t.secondary,
          anchor: "end",
          cls: "fade",
          delay: delay + 110,
        });
        if (index === aboutRows.length - 1) {
          const endX = 152 + clipText(message, 82).length * aboutSize * 0.602 + 8;
          out += rect(endX, y - 12, 7, 13, t.accent, { cls: "blink", delay: delay + 150 });
        }
      });

      out += line(944, 116, 944, 244, t.surfaceBorder);

      out += typedReveal(ctx, {
        id: "gitstatus",
        x: 968,
        y: 132,
        text: "$ git status",
        size: 11.5,
        fill: t.accent,
        start: 8,
        end: 22,
        keepCursor: true,
        cursorColor: t.accent,
        cover: t.surface,
      });
      out += txt(ctx, 968, 155, "On branch main", { size: 11, fill: t.secondary, cls: "fade", delay: 560 });
      out += txt(ctx, 968, 175, "nothing to commit", { size: 11, fill: t.secondary, cls: "fade", delay: 620 });
      out += txt(ctx, 968, 195, "working tree clean", { size: 11, fill: t.secondary, cls: "fade", delay: 680 });

      for (let i = 0; i < 20; i++) {
        out += rect(968 + i * 11.5, 209, 9, 9, t.squares[i % 5], {
          rx: 2,
          cls: "pop",
          delay: 730 + i * 18,
        });
      }

      out += txt(ctx, 968, 238, `${aboutRows.length} commits / main`, {
        size: 9.5,
        fill: t.secondary,
        cls: "fade",
        delay: 900,
      });

      out += rect(968, 248, 232, 4, t.surfaceBorder, { rx: 2 });
      out += `<g clip-path="url(#aboutBarClip)">${rect(968, 248, 232, 4, t.accent, {
        rx: 2,
        cls: "statusBar",
      })}</g>`;

      return out;
    },
    `<clipPath id="aboutBarClip"><rect x="968" y="248" width="232" height="4" rx="2"/></clipPath>`
  );
}

/* ------------------------------------------------------------------ */
/* 02c - What I build                                                  */
/* ------------------------------------------------------------------ */

function serviceIcon(kind, x, y, size, fill) {
  return pixelGlyph(PIXEL_ICONS[kind] ?? PIXEL_ICONS.agents, x, y, size, fill);
}

function buildServices(theme) {
  const services = (config.services ?? []).slice(0, 4);
  card(
    "16-services",
    1280,
    220,
    theme,
    `What I build: ${services.map((service) => service.title).join(", ")}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/services", "4 pillars");

      services.forEach((service, index) => {
        const x = 36 + index * 306;
        const y = 84;
        const w = 290;
        const h = 112;
        const delay = loopDelay(0, index * SLOT);

        out += rect(x, y, w, h, t.surface, { rx: 4, stroke: t.surfaceBorder });
        out += rect(x, y, w, h, "none", {
          rx: 4,
          stroke: t.state,
          sw: 1.5,
          cls: "svcPulse",
          extra: `opacity="0" style="animation-delay:${delay}"`,
        });
        out += rect(x + 16, y + 14, 34, 34, t.card, { rx: 4, stroke: t.surfaceBorder });
        out += `<g class="svcIcon" style="animation-delay:${delay}">${serviceIcon(
          service.icon,
          x + 21,
          y + 19,
          24,
          t.accent
        )}</g>`;
        out += txt(ctx, x + w - 16, y + 28, String(index + 1).padStart(2, "0"), {
          size: 9.5,
          fill: t.secondary,
          anchor: "end",
          ls: 1,
        });
        out += txt(ctx, x + 16, y + 75, clipText(service.title, 22).toUpperCase(), {
          size: 14,
          weight: 700,
          ls: 0.4,
        });
        out += txt(ctx, x + 16, y + 94, clipText(service.note ?? "", 42), {
          size: 10.5,
          fill: t.secondary,
        });
        out += rect(x + 16, y + 102, w - 32, 3, t.accent, { rx: 1.5 });
      });

      return out;
    },
    "",
    `
.svcPulse{animation:svcPulse 12s ease-in-out infinite both}
@keyframes svcPulse{0%,14%{opacity:1}18%,100%{opacity:0}}
.svcIcon{transform-box:fill-box;transform-origin:center;animation:svcIcon 12s ease-in-out infinite both}
@keyframes svcIcon{0%{transform:translateY(0)}4%{transform:translateY(-2.5px)}8%,100%{transform:translateY(0)}}
`
  );
}

/* ------------------------------------------------------------------ */
/* 02b - Ticker                                                        */
/* ------------------------------------------------------------------ */

function buildTicker(theme) {
  const items = (config.ticker ?? []).map((item) => String(item).toUpperCase());
  card("10-ticker", 1280, 56, theme, `Ticker: ${items.join(" / ")}`, (ctx) => {
    const t = ctx.theme;
    const height = 56;
    let out = rect(0.5, 0.5, 1279, height - 1, t.surface, { rx: 8, stroke: t.border });

    const size = 12.5;
    const ls = 1.4;
    const charW = size * 0.602 + ls;
    const slotGap = 42;
    const slots = items.map((item) => {
      const textW = item.length * charW;
      return { item, textW, slotW: textW + slotGap };
    });
    const ordered = [...slots];
    let used = slots.reduce((sum, slot) => sum + slot.slotW, 0);
    let idx = 0;
    while (used < 1360) {
      const slot = slots[idx % slots.length];
      ordered.push(slot);
      used += slot.slotW;
      idx++;
    }
    const total = used;

    const copy = (xOffset) => {
      let inner = "";
      let x = 0;
      for (const [index, slot] of ordered.entries()) {
        const isOpen = slot.item.includes("OPEN TO WORK");
        const fill = isOpen ? t.state : index % 2 === 0 ? t.text : t.secondary;
        inner += `<text x="${x + xOffset}" y="34.5" font-size="${size}" font-weight="700" fill="${fill}" textLength="${slot.textW.toFixed(1)}" lengthAdjust="spacing">${esc(slot.item)}</text>`;
        ctx.texts.add(slot.item);
        const squareX = x + xOffset + slot.textW + 16;
        inner += rect(squareX, 24, 10, 10, isOpen ? t.state : index % 3 === 0 ? t.bright : t.accent, { rx: 2 });
        x += slot.slotW;
      }
      return inner;
    };

    ctx.defs +=
      `<clipPath id="tickerClip"><rect x="1" y="1" width="1278" height="${height - 2}" rx="8"/></clipPath>` +
      `<linearGradient id="tickerFadeL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.surface}" stop-opacity="1"/><stop offset="1" stop-color="${t.surface}" stop-opacity="0"/></linearGradient>` +
      `<linearGradient id="tickerFadeR" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.surface}" stop-opacity="0"/><stop offset="1" stop-color="${t.surface}" stop-opacity="1"/></linearGradient>`;

    ctx.css +=
      `.tickerScroll{animation:tickerScroll 12s linear infinite both}` +
      `@keyframes tickerScroll{from{transform:translateX(0)}to{transform:translateX(-${total.toFixed(1)}px)}}`;

    out += `<g clip-path="url(#tickerClip)">`;
    out += `<g class="tickerScroll">${copy(0)}<g transform="translate(${total.toFixed(1)} 0)">${copy(0)}</g></g>`;
    out += `</g>`;
    out += rect(1, 1, 46, height - 2, "url(#tickerFadeL)");
    out += rect(1233, 1, 46, height - 2, "url(#tickerFadeR)");
    return out;
  }, "");
}

const STACK_ICONS = {
  TypeScript: si.siTypescript,
  React: si.siReact,
  "Node.js": si.siNodedotjs,
  Laravel: si.siLaravel,
  Python: si.siPython,
  PostgreSQL: si.siPostgresql,
  Docker: si.siDocker,
  MongoDB: si.siMongodb,
  n8n: si.siN8n,
  Make: si.siMake,
  Zapier: si.siZapier,
  LangChain: si.siLangchain,
  HuggingFace: si.siHuggingface,
  Figma: si.siFigma,
  FastAPI: si.siFastapi,
  "Apache Spark": si.siApachespark,
  "Apache Kafka": si.siApachekafka,
  "Apache Airflow": si.siApacheairflow,
  Snowflake: si.siSnowflake,
  "Google Cloud": si.siGooglecloud,
  Kubernetes: si.siKubernetes,
  Terraform: si.siTerraform,
  Databricks: si.siDatabricks,
};

function stackIcon(ctx, tech, x, y, size, fill) {
  const icon = STACK_ICONS[tech];
  if (icon) return iconPath(icon, x, y, size, fill);
  const label = tech === "OpenAI" ? "AI" : tech.slice(0, 2).toUpperCase();
  return txt(ctx, x + size / 2, y + size * 0.72, label, {
    size: size * 0.62,
    weight: 700,
    fill,
    anchor: "middle",
  });
}

const STACK_GROUPS = ["FRONTEND / BACKEND", "DATA / AI / AUTOMATION", "BIG DATA / CLOUD"];

function buildStack(theme) {
  card(
    "3-stack",
    1280,
    440,
    theme,
    `Tech stack: ${config.stack.join(", ")}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/stack", "24 tools / 3 groups");

      const tiles = config.stack.slice(0, 24);
      const groups = [tiles.slice(0, 8), tiles.slice(8, 16), tiles.slice(16, 24)];
      const blockW = 388;
      const blockGap = 22;
      const blockY = 74;
      const blockH = 338;
      const tileW = 175;
      const tileH = 62;
      const colGap = 10;
      const rowGap = 10;

      groups.forEach((group, blockIndex) => {
        const blockX = 36 + blockIndex * (blockW + blockGap);
        out += rect(blockX, blockY, blockW, blockH, t.surface, { rx: 4, stroke: t.surfaceBorder });
        out += txt(ctx, blockX + 14, blockY + 27, STACK_GROUPS[blockIndex] ?? "", {
          size: 13,
          weight: 700,
          fill: t.accent,
          ls: 0.4,
        });
        out += line(blockX + 14, blockY + 37, blockX + blockW - 14, blockY + 37, t.surfaceBorder);

        group.forEach((tech, slot) => {
          const col = slot % 2;
          const row = Math.floor(slot / 2);
          const globalIndex = blockIndex * 8 + slot;
          const x = blockX + 14 + col * (tileW + colGap);
          const y = blockY + 46 + row * (tileH + rowGap);
          const delay = `-${(globalIndex * 0.05).toFixed(2)}s`;
          const backFill = (blockIndex + row + col) % 2 === 0 ? t.accent : t.bright;
          const backFg = contrast(backFill);

          out += `<g class="flip" style="animation-delay:${delay}">`;
          out += `<g class="front" style="animation-delay:${delay}">`;
          out += rect(x, y, tileW, tileH, t.card, { rx: 4, stroke: t.surfaceBorder });
          out += stackIcon(ctx, tech, x + 12, y + 19, 24, t.text);
          out += txt(ctx, x + 44, y + 36, tech, { size: 13, weight: 700 });
          out += `</g>`;
          out += `<g class="back" opacity="0" style="animation-delay:${delay}">`;
          out += rect(x, y, tileW, tileH, backFill, { rx: 4 });
          out += stackIcon(ctx, tech, x + 12, y + 19, 24, backFg);
          out += txt(ctx, x + 44, y + 36, tech, { size: 13, weight: 700, fill: backFg });
          out += `</g>`;
          out += `</g>`;
          out += `<rect class="tileHalo" x="${x - 4}" y="${y - 4}" width="${tileW + 8}" height="${tileH + 8}" rx="8" fill="none" stroke="${t.accent}" stroke-width="2" opacity="0" style="animation-delay:${delay};filter:drop-shadow(0 0 6px ${t.accent}aa)"/>`;
        });
      });

      return out;
    },
    "",
    `
.flip{transform-box:fill-box;transform-origin:center;animation:flip 12s ease-in-out infinite both}
@keyframes flip{0%,56%{transform:scaleX(1)}58%{transform:scaleX(.04)}60%,100%{transform:scaleX(1)}}
.front{animation:faceA 12s linear infinite both}
.back{animation:faceB 12s linear infinite both}
@keyframes faceA{0%,58%{opacity:1}59%,68%{opacity:0}69%,100%{opacity:1}}
@keyframes faceB{0%,58%{opacity:0}59%,68%{opacity:1}69%,100%{opacity:0}}
`
  );
}

/* ------------------------------------------------------------------ */
/* Data helpers                                                       */
/* ------------------------------------------------------------------ */

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const CALENDAR_DAYS = (() => {
  const days = [];
  for (const week of data.contributionCalendar?.weeks ?? []) {
    for (const day of week.contributionDays ?? []) days.push(day);
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
})();

function calendarMatrix() {
  return (data.contributionCalendar?.weeks ?? []).map((week) => {
    const slots = Array(7).fill(null);
    for (const day of week.contributionDays ?? []) {
      const dow = new Date(day.date + "T12:00:00Z").getUTCDay();
      slots[dow] = day;
    }
    return slots;
  });
}

function computeStreaks() {
  const todayIso = new Date().toISOString().slice(0, 10);
  const past = CALENDAR_DAYS.filter((day) => day.date <= todayIso);
  const total = data.contributionCalendar?.totalContributions ?? past.reduce((sum, day) => sum + day.contributionCount, 0);

  let longest = 0;
  let run = 0;
  for (const day of past) {
    if (day.contributionCount > 0) {
      run++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  let index = past.length - 1;
  if (index >= 0 && past[index].contributionCount === 0) index--;
  const currentEnd = index;
  let current = 0;
  while (index >= 0 && past[index].contributionCount > 0) {
    current++;
    index--;
  }
  const currentStart = current > 0 ? index + 1 : null;

  return {
    total,
    current,
    longest,
    currentStart: currentStart === null ? null : past[currentStart]?.date ?? null,
    currentEnd: current > 0 ? past[currentEnd]?.date ?? null : null,
  };
}

function withPercentages(totals) {
  const sum = totals.reduce((acc, item) => acc + item.size, 0);
  if (!sum) return [];
  const exact = totals.map((item) => (item.size / sum) * 100);
  const base = exact.map(Math.floor);
  let remainder = 100 - base.reduce((acc, value) => acc + value, 0);
  const order = exact
    .map((_, index) => index)
    .sort((a, b) => exact[b] - base[b] - (exact[a] - base[a]));
  for (let i = 0; i < remainder; i++) base[order[i % order.length]]++;
  return totals.map((item, index) => ({ ...item, percent: base[index] }));
}

function topLanguages() {
  const all = (data.languageTotals ?? []).filter((item) => item.size > 0);
  if (!all.length) return [];
  if (all.length <= 5) return withPercentages(all);
  const head = all.slice(0, 4);
  const otherSize = all.slice(4).reduce((sum, item) => sum + item.size, 0);
  return withPercentages([...head, { name: "Other", size: otherSize }]);
}

/* ------------------------------------------------------------------ */
/* 04 - Stats                                                         */
/* ------------------------------------------------------------------ */

function buildStats(theme) {
  card(
    "4-stats",
    630,
    320,
    theme,
    "GitHub stats: commits, pull requests, issues, stars and repositories on a log scale",
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/stats", "last 12 months");
      out += sampleBadge(ctx);
      ctx.defs +=
        `<linearGradient id="statsScanGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.accent}" stop-opacity="0"/><stop offset=".5" stop-color="${t.accent}" stop-opacity=".7"/><stop offset="1" stop-color="${t.accent}" stop-opacity="0"/></linearGradient>` +
        `<clipPath id="statsPlotClip"><rect x="64" y="98" width="536" height="156"/></clipPath>`;

      const metrics = [
        { label: "COMMITS", value: data.totalCommits },
        { label: "PRS", value: data.totalPullRequests },
        { label: "ISSUES", value: data.totalIssues },
        { label: "STARS", value: data.totalStars },
        { label: "REPOS", value: data.totalRepos },
      ];

      const values = metrics.map((metric) => (Number.isFinite(metric.value) ? Math.max(0, metric.value) : null));
      const maxValue = Math.max(1, ...values.filter((value) => value !== null));
      const scaleMax = Math.pow(10, Math.ceil(Math.log10(maxValue + 1)));
      const baseline = 252;
      const plotHeight = 150;

      for (let power = 0; power <= Math.log10(scaleMax); power++) {
        const value = Math.pow(10, power);
        const y = baseline - (Math.log10(value + 1) / Math.log10(scaleMax + 1)) * plotHeight;
        out += line(64, y, 600, y, t.border, { opacity: 0.55 });
        out += txt(ctx, 56, y + 3, value >= 1000 ? `${value / 1000}K` : String(value), {
          size: 9.5,
          fill: t.secondary,
          anchor: "end",
        });
      }

      out += txt(ctx, 600, 96, "LOG SCALE", { size: 9.5, fill: t.secondary, anchor: "end", ls: 1 });

      out += `<g clip-path="url(#statsPlotClip)"><rect class="graphScan" x="64" y="96" width="536" height="3" fill="url(#statsScanGrad)" opacity="0" pointer-events="none"/></g>`;

      const towerWidth = 64;
      const gap = 38;
      const startX = (630 - (5 * towerWidth + 4 * gap)) / 2;

      metrics.forEach((metric, index) => {
        const x = startX + index * (towerWidth + gap);
        const value = values[index];
        const normalised = value === null ? 0 : Math.log10(value + 1) / Math.log10(scaleMax + 1);
        const count = value === null ? 0 : Math.min(10, Math.max(value > 0 ? 1 : 0, Math.round(normalised * 10)));

        for (let row = 0; row < count; row++) {
          const y = baseline - (row + 1) * 14;
          const level =
            theme.name === "dark"
              ? 2 + Math.round((row / Math.max(1, count - 1)) * 2)
              : 4 - Math.round((row / Math.max(1, count - 1)) * 2);
          out += rect(x + 1, y, towerWidth - 2, 12, t.squares[level], {
            rx: 2,
            cls: "towerBlock",
            delay: 140 + index * 110 + row * 50,
          });
        }

        if (count > 0) {
          out += rect(x + 1, baseline - count * 14, towerWidth - 2, count * 14, t.bright, {
            rx: 2,
            opacity: 0,
            cls: "towerShine",
            delay: index * 190,
          });
        }

        out += txt(ctx, x + towerWidth / 2, baseline - count * 14 - 10, value === null ? "n/a" : String(value), {
          size: 15,
          weight: 700,
          anchor: "middle",
          cls: "fade",
          delay: 500 + index * 70,
        });
        out += txt(ctx, x + towerWidth / 2, 276, metric.label, {
          size: 10,
          fill: t.secondary,
          anchor: "middle",
          ls: 0.8,
          cls: "fade",
          delay: 550 + index * 70,
        });
      });

      return out;
    }
  );
}

/* ------------------------------------------------------------------ */
/* 05 - Languages                                                     */
/* ------------------------------------------------------------------ */

function buildLanguages(theme) {
  card(
    "5-languages",
    630,
    320,
    theme,
    "Languages: a 10 by 10 contribution grid showing the share of each language",
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/languages", "by repository bytes");
      out += sampleBadge(ctx);

      const languages = topLanguages();
      const shades = theme.name === "dark" ? [4, 3, 2, 1, 1] : [4, 3, 2, 1, 0];

      const cell = 19;
      const gap = 4;
      const gridX = 32;
      const gridY = 84;

      for (let index = 0; index < 100; index++) {
        const col = index % 10;
        const row = Math.floor(index / 10);
        out += rect(gridX + col * (cell + gap), gridY + row * (cell + gap), cell, cell, "none", {
          rx: 3,
          stroke: t.border,
        });
      }

      let cursor = 0;
      languages.forEach((language, rank) => {
        for (let step = 0; step < language.percent; step++) {
          const index = cursor + step;
          if (index >= 100) break;
          const col = index % 10;
          const row = Math.floor(index / 10);
          const x = gridX + col * (cell + gap);
          const y = gridY + row * (cell + gap);
          out += rect(x, y, cell, cell, t.squares[shades[rank] ?? 0], {
            rx: 3,
            cls: "langCell",
            delay: 140 + (col + row) * 42,
          });
          if (rank < 2) {
            out += rect(x, y, cell, cell, t.bright, {
              rx: 3,
              opacity: 0,
              cls: "spark",
              delay: ((col * 7 + row * 11) % 12) * 85,
            });
          }
        }
        cursor += language.percent;
      });

      if (!languages.length) {
        out += txt(ctx, 160, 190, "NO LANGUAGE DATA", {
          size: 11,
          fill: t.secondary,
          anchor: "middle",
          ls: 1,
        });
      }

      languages.forEach((language, index) => {
        const y = 102 + index * 36;
        out += rect(330, y - 11, 13, 13, t.squares[shades[index] ?? 0], {
          rx: 2,
          cls: "pop",
          delay: 350 + index * 80,
        });
        out += txt(ctx, 352, y, clipText(language.name, 16), {
          size: 13.5,
          weight: 700,
          cls: "fade",
          delay: 400 + index * 80,
        });
        out += txt(ctx, 598, y, `${language.percent}%`, {
          size: 12,
          fill: t.secondary,
          anchor: "end",
          cls: "fade",
          delay: 420 + index * 80,
        });
      });

      out += txt(ctx, 330, 292, "100 squares = 100% of detected bytes", {
        size: 10,
        fill: t.secondary,
        cls: "fade",
        delay: 800,
      });

      return out;
    }
  );
}

/* ------------------------------------------------------------------ */
/* 06 - Streak                                                        */
/* ------------------------------------------------------------------ */

function buildStreak(theme) {
  card(
    "6-streak",
    630,
    300,
    theme,
    "Contribution calendar for the last 12 months with current and longest streaks",
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/contributions", "last 12 months");
      out += sampleBadge(ctx);
      ctx.defs +=
        `<clipPath id="calendarClip"><rect x="${64}" y="${88}" width="528" height="68" rx="2"/></clipPath>` +
        `<linearGradient id="calScanGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.accent}" stop-opacity="0"/><stop offset=".5" stop-color="${t.bright}" stop-opacity=".85"/><stop offset="1" stop-color="${t.accent}" stop-opacity="0"/></linearGradient>`;

      const weeks = calendarMatrix();
      const cell = 8;
      const gap = 2;
      const gridX = 64;
      const gridY = 88;

      let lastMonth = -1;
      let lastLabelWeek = -10;
      weeks.forEach((week, weekIndex) => {
        const first = week.find(Boolean);
        if (!first) return;
        const month = new Date(first.date + "T12:00:00Z").getUTCMonth();
        if (month !== lastMonth && weekIndex - lastLabelWeek >= 3) {
          out += txt(ctx, gridX + weekIndex * (cell + gap), 80, MONTHS[month], {
            size: 9,
            fill: t.secondary,
            ls: 0.4,
            cls: "fade",
            delay: 200 + weekIndex * 8,
          });
          lastMonth = month;
          lastLabelWeek = weekIndex;
        } else if (month !== lastMonth) {
          lastMonth = month;
        }
      });

      ["M", "W", "F"].forEach((label, index) => {
        const day = [1, 3, 5][index];
        out += txt(ctx, 52, gridY + day * (cell + gap) + 7, label, {
          size: 9,
          fill: t.secondary,
          anchor: "end",
        });
      });

      const positions = new Map();
      weeks.forEach((week, weekIndex) => {
        let cells = "";
        for (let day = 0; day < 7; day++) {
          const entry = week[day];
          if (entry) positions.set(entry.date, { week: weekIndex, day });
          const count = entry?.contributionCount ?? 0;
          let level = 0;
          if (count >= 10) level = 4;
          else if (count >= 6) level = 3;
          else if (count >= 3) level = 2;
          else if (count >= 1) level = 1;
          cells += rect(gridX + weekIndex * (cell + gap), gridY + day * (cell + gap), cell, cell, t.squares[level], {
            rx: 1.5,
          });
        }
        out += `<g class="wave" style="animation-delay:${150 + weekIndex * 9}ms">${cells}</g>`;
      });

      if (!weeks.length) {
        out += txt(ctx, 315, 130, "NO CONTRIBUTION DATA", {
          size: 11,
          fill: t.secondary,
          anchor: "middle",
          ls: 1,
        });
      } else {
        out += `<g clip-path="url(#calendarClip)"><rect class="calScan" x="${gridX - 9}" y="${gridY}" width="18" height="68" fill="url(#calScanGrad)" opacity="0" pointer-events="none"/></g>`;
      }

      const streak = computeStreaks();

      const todayIso = new Date().toISOString().slice(0, 10);
      const latestPast = [...positions.keys()].filter((date) => date <= todayIso).sort().pop();
      const todayPos = positions.get(todayIso) ?? (latestPast ? positions.get(latestPast) : null);
      if (todayPos) {
        const tx = gridX + todayPos.week * (cell + gap);
        const ty = gridY + todayPos.day * (cell + gap);
        out += rect(tx - 1.5, ty - 1.5, cell + 3, cell + 3, "none", {
          rx: 2.5,
          stroke: t.bright,
          sw: 2,
          cls: "todayPulse",
          opacity: 0,
        });
      }

      if (streak.currentStart && streak.currentEnd) {
        const start = positions.get(streak.currentStart);
        const end = positions.get(streak.currentEnd);
        if (start && end) {
          const x1 = gridX + start.week * (cell + gap);
          const x2 = gridX + end.week * (cell + gap) + cell;
          out += rect(x1, 164, x2 - x1, 2, t.state, { cls: "growX", delay: 600 });
          out += txt(ctx, x2, 180, "CURRENT STREAK", {
            size: 9,
            fill: t.state,
            weight: 700,
            ls: 1,
            anchor: "end",
            cls: "fade",
            delay: 650,
          });
        }
      }

      const stats = [
        { x: 32, value: streak.total, label: "TOTAL CONTRIBUTIONS" },
        { x: 256, value: streak.current, label: "CURRENT STREAK / DAYS" },
        { x: 450, value: streak.longest, label: "LONGEST STREAK / DAYS" },
      ];

      [210, 420].forEach((x) => {
        out += line(x, 206, x, 258, t.border);
      });

      out += rect(224, 202, 190, 62, t.surface, {
        rx: 4,
        stroke: t.state,
        cls: "pulseSoft",
      });
      out += `<circle class="statusDot" cx="240" cy="246" r="3.5" fill="${t.state}"/>`;

      stats.forEach((stat, index) => {
        out += txt(ctx, stat.x, 230, String(stat.value), {
          size: 24,
          weight: 700,
          cls: "fade",
          delay: 700 + index * 60,
        });
        out += txt(ctx, stat.x, 251, stat.label, {
          size: 10,
          fill: t.secondary,
          ls: 0.8,
          cls: "fade",
          delay: 720 + index * 60,
        });
      });

      return out;
    }
  );
}

/* ------------------------------------------------------------------ */
/* 06b - Snake card                                                    */
/* ------------------------------------------------------------------ */

function buildSnake(theme) {
  const weeks = calendarMatrix();
  const totalWeeks = Math.max(1, weeks.length);
  const totalSteps = totalWeeks * 7 - 1;
  const cellSize = 18;
  const gap = 4;
  const stride = cellSize + gap;
  const gridWidth = totalWeeks * stride - gap;
  const gridHeight = 7 * stride - gap;
  const gridX = (1280 - gridWidth) / 2;
  const gridY = 112;
  const total = data.contributionCalendar?.totalContributions ??
    CALENDAR_DAYS.reduce((sum, day) => sum + day.contributionCount, 0);
  const streak = computeStreaks();

  card(
    "11-snake",
    1280,
    332,
    theme,
    `SNAKE.EXE: animated contribution snake crossing ${totalWeeks} weeks of GitHub contributions`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "./snake.exe", "contribution graph eater");
      out += sampleBadge(ctx);
      out += txt(ctx, 1240, 57, `TOTAL ${Number(total).toLocaleString("en-US")} CONTRIBUTIONS`, {
        size: 10,
        fill: t.secondary,
        anchor: "end",
        ls: 1,
      });

      // Serpentine path through every cell centre; pathLength normalises dash timing.
      const points = [];
      for (let day = 0; day < 7; day++) {
        const forward = day % 2 === 0;
        for (let step = 0; step < totalWeeks; step++) {
          const weekIndex = forward ? step : totalWeeks - 1 - step;
          points.push([
            gridX + weekIndex * stride + cellSize / 2,
            gridY + day * stride + cellSize / 2,
          ]);
        }
      }
      const pathD = points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");

      out += `<g class="snakeGrid">${weeks
        .map((week, weekIndex) => {
          let group = "";
          for (let day = 0; day < 7; day++) {
            const entry = week[day];
            if (!entry) continue;
            const count = entry.contributionCount ?? 0;
            let level = 0;
            if (count >= 10) level = 4;
            else if (count >= 6) level = 3;
            else if (count >= 3) level = 2;
            else if (count >= 1) level = 1;
            const x = gridX + weekIndex * stride;
            const y = gridY + day * stride;
            const orderIndex = day * totalWeeks + (day % 2 === 0 ? weekIndex : totalWeeks - 1 - weekIndex);
            const fraction = orderIndex / Math.max(1, totalSteps);
            const delay = 12 * fraction - 0.56 * 12;
            group += `<rect class="snakeCell" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="3" fill="${t.squares[level]}" style="animation-delay:${delay.toFixed(2)}s"/>`;
          }
          return group;
        })
        .join("")}</g>`;

      out += `<g class="snakeGlow" pointer-events="none">`;
      out += `<path class="snakeDash snakeBody" d="${pathD}" fill="none" stroke="${t.accent}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" opacity=".16" pathLength="1000"/>`;
      out += `<path class="snakeDash snakeBody" d="${pathD}" fill="none" stroke="${t.accent}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" opacity=".95" pathLength="1000"/>`;
      out += `<path class="snakeDash snakeHead" d="${pathD}" fill="none" stroke="${t.bright}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" pathLength="1000"/>`;
      out += `</g>`;

      out += line(60, 280, 1220, 280, t.border, { cls: "growX", delay: 200 });

      out += txt(ctx, 44, 303, "LESS", { size: 9.5, fill: t.secondary, anchor: "end", ls: 1 });
      for (let i = 0; i < 5; i++) {
        out += rect(60 + i * 16, 292, 11, 11, t.squares[i], {
          rx: 2,
          stroke: i === 0 ? t.border : null,
        });
      }
      out += txt(ctx, 60 + 5 * 16 + 1, 303, "MORE", { size: 9.5, fill: t.secondary, ls: 1 });

      out += txt(ctx, 640, 303, "SNAKE EATS SQUARES / THEY REGROW BEHIND", {
        size: 9.5,
        fill: t.secondary,
        anchor: "middle",
        ls: 1,
      });
      out += txt(ctx, 1220, 303, `${totalWeeks} WEEKS / ${streak.current} DAY STREAK`, {
        size: 9.5,
        fill: t.secondary,
        anchor: "end",
        ls: 1,
      });

      return out;
    },
    "",
    `
.snakeCell{transform-box:fill-box;transform-origin:center;animation:snakeCell 12s linear infinite both}
@keyframes snakeCell{0%,54%{transform:scale(1);opacity:1}58%,95%{transform:scale(.14);opacity:.08}100%{transform:scale(1);opacity:1}}
.snakeBody{stroke-dasharray:70 930;stroke-dashoffset:70;animation:snakeBody 12s linear infinite both}
@keyframes snakeBody{from{stroke-dashoffset:70}to{stroke-dashoffset:-930}}
.snakeHead{stroke-dasharray:9 991;stroke-dashoffset:9;animation:snakeHead 12s linear infinite both}
@keyframes snakeHead{from{stroke-dashoffset:9}to{stroke-dashoffset:-991}}
.snakeGlow{filter:drop-shadow(0 0 6px ${theme.accent}88)}
`
  );
}

/* ------------------------------------------------------------------ */
/* 07 - Projects                                                      */
/* ------------------------------------------------------------------ */

const LANGUAGE_ICONS = {
  TypeScript: si.siTypescript,
  JavaScript: si.siJavascript,
  Python: si.siPython,
  HTML: si.siHtml5,
  CSS: null,
};

function languageColor(theme, language) {
  const palette =
    theme.name === "dark"
      ? { TypeScript: "#58A6FF", JavaScript: "#F7DF1E", Python: "#58A6FF", HTML: "#FF7B72", CSS: "#58A6FF" }
      : { TypeScript: "#3178C6", JavaScript: "#B45309", Python: "#3572A5", HTML: "#E34F26", CSS: "#2965F1" };
  return palette[language] ?? theme.accent;
}

function languageIcon(ctx, language, x, y, size, fill) {
  const icon = LANGUAGE_ICONS[language];
  if (icon) return iconPath(icon, x, y, size, fill);
  return txt(ctx, x + size / 2, y + size * 0.72, "{}", {
    size: size * 0.7,
    weight: 700,
    fill,
    anchor: "middle",
  });
}

function wrapText(value, maxChars, maxLines = 2) {
  const words = String(value ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        const rest = [word, ...words.slice(index + 1)].join(" ");
        lines.push(clipText(rest, maxChars));
        return lines;
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function normaliseRepoUrl(url) {
  return String(url ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

function findProjectRepo(project) {
  const repos = data.repositories ?? [];
  const target = normaliseRepoUrl(project.link);
  const byUrl = repos.find((repo) => normaliseRepoUrl(repo.url) === target);
  if (byUrl) return byUrl;
  const slug = target.split("/").pop();
  return slug ? repos.find((repo) => String(repo.name ?? "").toLowerCase() === slug) ?? null : null;
}

function repoLanguageMix(repo) {
  const langs = (repo?.languages ?? []).filter((lang) => lang && lang.size > 0);
  if (!langs.length) return [];
  if (langs.length <= 4) return withPercentages(langs);
  const head = langs.slice(0, 3);
  const otherSize = langs.slice(3).reduce((sum, lang) => sum + lang.size, 0);
  return withPercentages([...head, { name: "Other", size: otherSize }]);
}

function starIcon(x, y, size, fill) {
  const scale = size / 24;
  return `<path d="M12 2.2l3 6.1 6.7.9-4.9 4.7 1.2 6.7L12 17.4 6 20.6l1.2-6.7L2.3 9.2 9 8.3 12 2.2z" fill="${fill}" transform="translate(${x} ${y}) scale(${scale})"/>`;
}

function buildProject(theme, project, index) {
  const repo = findProjectRepo(project);
  const stars = repo && Number.isFinite(repo.stargazerCount) ? repo.stargazerCount : null;
  const mix = repoLanguageMix(repo);
  const featured = index === 0;
  const title = clipText(project.name, 26);
  const titleWidth = title.length * 19 * 0.602;
  const cardHeight = 204;

  card(
    `7-projects-${index + 1}`,
    630,
    cardHeight,
    theme,
    `Project ${index + 1}: ${project.name} - ${project.description}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      const langColor = languageColor(t, project.language);
      ctx.defs +=
        `<clipPath id="cardClip"><rect width="630" height="${cardHeight}" rx="4"/></clipPath>` +
        `<clipPath id="projectBarClip"><rect x="360" y="147" width="206" height="9" rx="4.5"/></clipPath>`;

      out += `<g clip-path="url(#cardClip)">${rect(0, 0, 630, 3, t.accent, {
        cls: "growX",
        delay: 100,
      })}</g>`;

      out += rect(26, 24, 44, 44, t.surface, {
        rx: 4,
        stroke: t.surfaceBorder,
        cls: "pop",
        delay: 120,
      });
      out += `<g class="fade" style="animation-delay:180ms">${languageIcon(
        ctx,
        project.language,
        35.5,
        33.5,
        25,
        langColor
      )}</g>`;

      out += txt(ctx, 84, 48, title, {
        size: 19,
        weight: 700,
        cls: "fade",
        delay: 200,
      });

      if (featured) {
        const badgeX = 84 + titleWidth + 12;
        out += `<g class="fade" style="animation-delay:240ms">`;
        out += rect(badgeX, 30, 76, 20, t.state, { rx: 10 });
        out += txt(ctx, badgeX + 38, 44, "FEATURED", {
          size: 9,
          weight: 700,
          fill: contrast(t.state),
          anchor: "middle",
          ls: 0.8,
        });
        out += `</g>`;
      }

      if (SAMPLE) {
        const sampleX = 84 + titleWidth + (featured ? 12 + 76 + 8 : 12);
        out += sampleBadge(ctx, sampleX, 29);
      }

      // Real star count pill from profile/data/github.json.
      const pillText = stars === null ? "STARS N/A" : `${stars} STAR${stars === 1 ? "" : "S"}`;
      const pillW = stars === null ? 88 : Math.max(84, Math.round(pillText.length * 6.2 + 46));
      const pillX = 600 - pillW;
      out += `<g class="fade" style="animation-delay:230ms">`;
      out += rect(pillX, 29, pillW, 26, t.surface, { rx: 13, stroke: t.surfaceBorder });
      if (stars !== null) {
        out += starIcon(pillX + 11, 36, 13, t.accent);
        out += txt(ctx, pillX + 29, 47, pillText, {
          size: 10,
          weight: 700,
          fill: t.text,
        });
      } else {
        out += txt(ctx, pillX + pillW / 2, 46.5, pillText, {
          size: 9,
          weight: 700,
          fill: t.secondary,
          anchor: "middle",
          ls: 0.6,
        });
      }
      out += `</g>`;

      const lines = wrapText(project.description, 58, 2);
      const descriptionY = lines.length === 1 ? 102 : 90;
      lines.forEach((line, lineIndex) => {
        out += txt(ctx, 28, descriptionY + lineIndex * 22, line, {
          size: 15,
          fill: t.secondary,
          cls: "fade",
          delay: 300 + lineIndex * 60,
        });
      });

      out += line(28, 137, 602, 137, t.border, { cls: "growX", delay: 340 });

      out += `<circle cx="32" cy="162" r="4.5" fill="${langColor}" class="headPulse"/>`;
      out += txt(ctx, 46, 166, project.language || "Code", {
        size: 14,
        weight: 700,
        cls: "fade",
        delay: 380,
      });

      // Micro language distribution bar from the repository's real byte totals.
      out += txt(ctx, 302, 166, "LANG MIX", {
        size: 9,
        fill: t.secondary,
        ls: 1,
        cls: "fade",
        delay: 420,
      });
      out += rect(360, 147, 206, 9, t.surfaceBorder, { rx: 4.5 });
      if (mix.length) {
        const shades = theme.name === "dark" ? [4, 3, 2, 1] : [3, 2, 1, 0];
        let segX = 360;
        let segments = "";
        mix.forEach((item, segmentIndex) => {
          const width = (item.percent / 100) * 206;
          if (width <= 0) return;
          segments += rect(segX, 147, width + 0.6, 9, t.squares[shades[segmentIndex % shades.length]], {
            cls: "growX",
            delay: 430 + segmentIndex * 110,
          });
          segX += width;
        });
        out += `<g clip-path="url(#projectBarClip)">${segments}</g>`;
      } else {
        out += txt(ctx, 463, 166, "NO MIX DATA", {
          size: 9,
          fill: t.secondary,
          anchor: "middle",
          ls: 0.8,
        });
      }

      out += `<g class="fade" style="animation-delay:360ms"><g class="arrowPulse">${txt(ctx, 600, 166, "->", {
        size: 14,
        weight: 700,
        fill: t.accent,
        anchor: "end",
      })}</g></g>`;

      return out;
    },
    "",
    "",
    { enterDelay: index * 140 }
  );
}

/* ------------------------------------------------------------------ */
/* 08 - Links                                                         */
/* ------------------------------------------------------------------ */

const LINK_META = {
  instagram: { label: "Instagram", icon: si.siInstagram },
  github: { label: "GitHub", icon: si.siGithub },
  linkedin: { label: "LinkedIn", icon: null },
  email: { label: "Email", icon: null },
};

const LINKEDIN_PATH =
  "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z";

function linkIcon(ctx, name, x, y, size, fill) {
  const meta = LINK_META[name];
  if (meta?.icon) return iconPath(meta.icon, x, y, size, fill);
  if (name === "linkedin") {
    return `<path d="${LINKEDIN_PATH}" fill="${fill}" transform="translate(${x} ${y}) scale(${size / 24})"/>`;
  }
  if (name === "email") return pixelGlyph(PIXEL_ICONS.inbox, x, y, size, fill);
  return txt(ctx, x + size / 2, y + size * 0.72, name.slice(0, 2).toUpperCase(), {
    size: size * 0.55,
    weight: 700,
    fill,
    anchor: "middle",
  });
}

function linkHandle(name, url) {
  if (url.startsWith("mailto:")) return url.slice(7);
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.replace(/^\/|\/$/g, "").split("/").filter(Boolean);
    if (name === "instagram" || name === "github") return "@" + (parts[0] ?? "");
    return parts.join("/");
  } catch {
    return url;
  }
}

function buildLink(theme, name, url) {
  card(
    `8-links-${name}`,
    630,
    112,
    theme,
    `${LINK_META[name]?.label ?? name} link: ${url}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx, 4);

      out += rect(24, 30, 52, 52, t.surface, {
        rx: 4,
        stroke: t.surfaceBorder,
        cls: "pop",
        delay: 100,
      });
      const icon = name === "email" ? linkIcon(ctx, name, 38, 44, 24, t.accent) : linkIcon(ctx, name, 36, 42, 28, t.accent);
      out += `<g class="fade" style="animation-delay:170ms"><g class="iconPulse">${icon}</g></g>`;

      out += txt(ctx, 94, 49, LINK_META[name]?.label ?? name, {
        size: 19,
        weight: 700,
        cls: "fade",
        delay: 200,
      });
      out += txt(ctx, 94, 74, clipText(linkHandle(name, url), 34), {
        size: 13.5,
        fill: t.secondary,
        cls: "fade",
        delay: 280,
      });
      out += `<g class="fade" style="animation-delay:340ms"><g class="arrowPulse">${txt(ctx, 602, 52, "->", {
        size: 15,
        weight: 700,
        fill: t.accent,
        anchor: "end",
      })}</g></g>`;

      out += `<g clip-path="url(#linkClip)">${rect(0, 109, 630, 3, t.accent, {
        cls: "growX",
        delay: 200,
      })}</g>`;

      return out;
    },
    `<clipPath id="linkClip"><rect width="630" height="112" rx="4"/></clipPath>`
  );
}

/* ------------------------------------------------------------------ */
/* 08b - Now                                                           */
/* ------------------------------------------------------------------ */

function buildNow(theme) {
  const entries = (config.now ?? []).slice(0, 3);
  card(
    "12-now",
    1280,
    200,
    theme,
    `Now: ${entries.map((entry) => `${entry.label}: ${entry.value}`).join("; ")}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/now", "status --watch");

      out += `<g class="fade" style="animation-delay:200ms">`;
      out += `<circle class="statusPing" cx="1168" cy="36" r="3.5" fill="none" stroke="${t.state}" stroke-width="1.3"/>`;
      out += `<circle class="statusDot" cx="1168" cy="36" r="3.5" fill="${t.state}"/>`;
      out += txt(ctx, 1240, 40.5, "LIVE NOW", {
        size: 10.5,
        weight: 700,
        fill: t.state,
        anchor: "end",
        ls: 1.3,
      });
      out += `</g>`;

      out += rect(32, 74, 1216, 108, t.surface, { rx: 4, stroke: t.surfaceBorder });
      out += line(50, 116, 1230, 116, t.surfaceBorder, { opacity: 0.6 });
      out += line(50, 146, 1230, 146, t.surfaceBorder, { opacity: 0.6 });

      if (!entries.length) {
        out += txt(ctx, 640, 134, "NO STATUS ENTRIES", {
          size: 11,
          fill: t.secondary,
          anchor: "middle",
          ls: 1,
        });
      }

      entries.forEach((entry, index) => {
        const y = 101 + index * 30;
        const start = 7 + index * 13;
        const end = start + 17;
        out += `<g class="fade" style="animation-delay:${120 + index * 100}ms">`;
        const label = String(entry.label ?? "").toUpperCase();
        const pillW = Math.max(92, Math.round(label.length * 6.6 + 28));
        out += rect(50, y - 15, pillW, 22, t.card, { rx: 11, stroke: t.surfaceBorder });
        out += txt(ctx, 50 + pillW / 2, y, label, {
          size: 9.5,
          weight: 700,
          fill: index === entries.length - 1 ? t.state : t.accent,
          anchor: "middle",
          ls: 0.8,
        });
        out += `</g>`;
        out += typedReveal(ctx, {
          id: `now${index}`,
          x: 164,
          y,
          text: String(entry.value ?? ""),
          size: 13.5,
          fill: t.text,
          start,
          end: Math.min(74, end),
          keepCursor: index === entries.length - 1,
          cursorColor: t.accent,
          cover: t.surface,
        });
      });

      return out;
    }
  );
}

/* ------------------------------------------------------------------ */
/* 08d - AI automation pipeline                                        */
/* ------------------------------------------------------------------ */

function automationIcon(kind, x, y, size, fill) {
  return pixelGlyph(PIXEL_ICONS[kind] ?? PIXEL_ICONS.reason, x, y, size, fill);
}

function buildAutomation(theme) {
  const pipeline = (config.automation?.pipeline ?? []).slice(0, 5);
  const tags = (config.automation?.tags ?? []).slice(0, 4);
  card(
    "14-automation",
    1280,
    286,
    theme,
    `AI automation pipeline: ${pipeline.map((step) => step.label).join(" -> ")} with animated packets and status lights`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/automation", "event-driven pipelines / agents");

      const nodeW = 176;
      const nodeH = 88;
      const gap = 48;
      const count = Math.max(1, pipeline.length);
      const total = count * nodeW + (count - 1) * gap;
      const startX = (1280 - total) / 2;
      const nodeY = 88;
      const iconKinds = ["trigger", "context", "reason", "act", "ship"];
      const phases = pipeline.map((_, index) => loopDelay(0, index * SLOT));

      pipeline.forEach((step, index) => {
        const x = startX + index * (nodeW + gap);
        out += rect(x, nodeY, nodeW, nodeH, t.surface, { rx: 4, stroke: t.surfaceBorder });
        out += rect(x, nodeY, nodeW, nodeH, "none", {
          rx: 4,
          stroke: t.state,
          sw: 1.5,
          cls: "flowPulse",
          extra: `opacity="0" style="animation-delay:${phases[index]}"`,
        });
        out += txt(ctx, x + 14, nodeY + 23, String(index + 1).padStart(2, "0"), {
          size: 9.5,
          fill: t.secondary,
          ls: 1,
        });
        out += `<g opacity=".9">${automationIcon(
          iconKinds[index] ?? "reason",
          x + nodeW - 34,
          nodeY + 14,
          20,
          t.accent
        )}</g>`;
        out += txt(ctx, x + 14, nodeY + 51, clipText(step.label, 14).toUpperCase(), {
          size: 13.5,
          weight: 700,
        });
        out += txt(ctx, x + 14, nodeY + 70, clipText(step.note ?? "", 24), {
          size: 10,
          fill: t.secondary,
        });

        if (index < pipeline.length - 1) {
          const cx = x + nodeW;
          out += line(cx + 4, nodeY + 44, cx + gap - 6, nodeY + 44, t.accent, {
            sw: 1.4,
            opacity: 0.5,
          });
          out += `<path d="M${cx + gap - 7} ${nodeY + 40}l5 4-5 4z" fill="${t.accent}" opacity=".8"/>`;
          out += `<circle class="flowPacket" cx="${cx + 7}" cy="${nodeY + 44}" r="3.6" fill="${t.state}" opacity="0" style="animation-delay:${loopDelay(0, index * SLOT + 0.5)}"/>`;
        }
      });

      // Loopback from SHIP to TRIGGER.
      if (pipeline.length > 1) {
        const lastX = startX + (pipeline.length - 1) * (nodeW + gap) + nodeW / 2;
        const firstX = startX + nodeW / 2;
        const loopY = nodeY + nodeH + 26;
        out += `<path class="flowLoop" d="M${lastX} ${nodeY + nodeH}V${loopY - 8}Q${lastX} ${loopY} ${lastX - 8} ${loopY}H${firstX + 8}Q${firstX} ${loopY} ${firstX} ${loopY - 8}V${nodeY + nodeH}" fill="none" stroke="${t.accent}" stroke-width="1.2" stroke-dasharray="3 9" opacity=".5"/>`;
        out += `<path d="M${firstX - 4} ${nodeY + nodeH + 8}l4-7 4 7z" fill="${t.accent}" opacity=".7"/>`;
        out += txt(ctx, 640, loopY + 16, "RETRY / SCHEDULE / LOOP", {
          size: 9.5,
          fill: t.secondary,
          anchor: "middle",
          ls: 1,
        });
      }

      // Capability chips.
      if (tags.length) {
        const chipH = 24;
        const chipY = 240;
        const widths = tags.map((tag) => Math.round(String(tag).length * 6 + 32));
        const totalW = widths.reduce((sum, width) => sum + width, 0) + (tags.length - 1) * 10;
        let cx = (1280 - totalW) / 2;
        tags.forEach((tag, index) => {
          const width = widths[index];
          out += rect(cx, chipY, width, chipH, t.card, { rx: 12, stroke: t.surfaceBorder });
          out += `<circle cx="${cx + 12}" cy="${chipY + 12}" r="2.8" fill="${t.accent}"/>`;
          out += txt(ctx, cx + 22, chipY + 16, String(tag).toUpperCase(), {
            size: 9.5,
            weight: 700,
            fill: t.secondary,
            ls: 0.6,
          });
          cx += width + 10;
        });
      }

      return out;
    },
    "",
    `
.flowPulse{animation:flowPulse 12s ease-in-out infinite both}
@keyframes flowPulse{0%,14%{opacity:1}18%,100%{opacity:0}}
.flowPacket{animation:flowPacket 12s linear infinite both}
@keyframes flowPacket{0%{transform:translateX(0);opacity:1}8%,100%{transform:translateX(34px);opacity:0}}
.flowLoop{animation:flowLoop 12s linear infinite both}
@keyframes flowLoop{to{stroke-dashoffset:-160}}
`
  );
}

/* ------------------------------------------------------------------ */
/* 08e - Agent run                                                     */
/* ------------------------------------------------------------------ */

function buildAgent(theme) {
  const steps = (config.automation?.agent ?? []).slice(0, 4);
  const tools = (config.automation?.tools ?? []).slice(0, 6);
  card(
    "15-agent",
    1280,
    246,
    theme,
    "Agent run: ingest, plan, act and ship steps with a live AI toolbelt",
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/agent", "reference workflow");

      // Terminal panel.
      out += rect(32, 76, 760, 146, t.surface, { rx: 4, stroke: t.surfaceBorder });
      out += line(32, 106, 792, 106, t.surfaceBorder);
      [t.squares[3], t.squares[2], t.squares[1]].forEach((fill, index) => {
        out += `<circle cx="${50 + index * 18}" cy="91" r="4" fill="${fill}"/>`;
      });
      out += txt(ctx, 106, 96, "agent@workflow: ~/run", { size: 10.5, fill: t.secondary });
      out += `<circle class="statusDot" cx="716" cy="91" r="3" fill="${t.state}"/>`;
      out += txt(ctx, 726, 96, "STREAM", {
        size: 9.5,
        weight: 700,
        fill: t.state,
        ls: 1,
      });

      out += txt(ctx, 48, 129, "$", { size: 13, weight: 700, fill: t.accent });
      out += typedReveal(ctx, {
        id: "agentcmd",
        x: 64,
        y: 129,
        text: "agent run --workflow inbox-ops",
        size: 13,
        fill: t.text,
        start: 4,
        end: 15,
        keepCursor: true,
        cursorColor: t.accent,
        cover: t.surface,
      });

      steps.forEach((step, index) => {
        const y = 151 + index * 18.5;
        out += `<g class="fade" style="animation-delay:${300 + index * 120}ms">`;
        out += `<circle cx="54" cy="${y - 4}" r="3.6" fill="${t.accent}" class="agentStep" style="animation-delay:${loopDelay(0, index * SLOT)}"/>`;
        out += txt(ctx, 67, y, String(step.label ?? "").toUpperCase(), {
          size: 10.5,
          weight: 700,
          fill: t.accent,
        });
        out += txt(ctx, 158, y, clipText(step.value ?? "", 80), {
          size: 12.5,
          fill: t.text,
        });
        out += `</g>`;
      });

      out += rect(48, 216, 728, 4, t.surfaceBorder, { rx: 2 });
      out += rect(48, 216, 728, 4, t.accent, { rx: 2, cls: "agentBar" });

      // Toolbelt panel.
      out += rect(816, 76, 432, 146, t.surface, { rx: 4, stroke: t.surfaceBorder });
      out += txt(ctx, 834, 99, "TOOLBELT", { size: 10.5, weight: 700, ls: 1.4 });
      out += `<circle class="statusDot" cx="1153" cy="95" r="2.6" fill="${t.state}"/>`;
      out += txt(ctx, 1230, 99, `${tools.length} CONNECTED`, {
        size: 9.5,
        fill: t.secondary,
        anchor: "end",
        ls: 0.6,
      });
      tools.forEach((tool, index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const x = 834 + col * 202;
        const y = 111 + row * 36;
        out += `<g class="fade" style="animation-delay:${360 + index * 90}ms">`;
        out += rect(x, y, 190, 30, t.card, { rx: 4, stroke: t.surfaceBorder });
        out += `<g opacity=".95">${stackIcon(ctx, tool, x + 10, y + 7, 16, t.accent)}</g>`;
        out += txt(ctx, x + 34, y + 20, clipText(tool, 13), { size: 11, weight: 700 });
        out += `<circle cx="${x + 176}" cy="${y + 15}" r="2.6" fill="${t.accent}" opacity=".8"/>`;
        out += `</g>`;
      });

      return out;
    },
    "",
    `
.agentBar{transform-box:fill-box;transform-origin:left;animation:agentBar 12s ease-in-out infinite both}
@keyframes agentBar{0%,86%{transform:scaleX(1)}92%{transform:scaleX(0)}96%,100%{transform:scaleX(1)}}
.agentStep{animation:agentStep 12s ease-in-out infinite both}
@keyframes agentStep{0%,14%{opacity:1}18%,100%{opacity:.5}}
`
  );
}

/* ------------------------------------------------------------------ */
/* 08f - Workflow blueprints                                           */
/* ------------------------------------------------------------------ */

function blueprintIcon(kind, x, y, size, fill) {
  const glyph = kind === "rag" ? PIXEL_ICONS.ragdoc : PIXEL_ICONS[kind] ?? PIXEL_ICONS.ragdoc;
  return pixelGlyph(glyph, x, y, size, fill);
}

function buildBlueprints(theme) {
  const items = (config.blueprints ?? []).slice(0, 4);
  card(
    "17-blueprints",
    1280,
    300,
    theme,
    `Workflow blueprints: ${items.map((item) => item.title).join(", ")} with animated step flows`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/blueprints", "4 automation plays");

      items.forEach((item, index) => {
        const x = 36 + index * 306;
        const y = 82;
        const w = 290;
        const h = 190;
        const delay = loopDelay(0, index * SLOT);
        const startStyle = `animation-delay:${delay}`;

        out += rect(x, y, w, h, t.surface, { rx: 4, stroke: t.surfaceBorder });
        out += rect(x, y, w, h, "none", {
          rx: 4,
          stroke: t.state,
          sw: 1.5,
          cls: "bpPulse",
          extra: `opacity="0" style="${startStyle}"`,
        });

        out += rect(x + 14, y + 14, 38, 38, t.card, { rx: 4, stroke: t.surfaceBorder });
        out += `<g class="bpIcon" style="${startStyle}">${blueprintIcon(
          item.icon,
          x + 21,
          y + 21,
          24,
          t.accent
        )}</g>`;

        out += txt(ctx, x + w - 14, y + 27, String(index + 1).padStart(2, "0"), {
          size: 10,
          fill: t.secondary,
          anchor: "end",
          ls: 1,
        });
        out += txt(
          ctx,
          x + w - 14,
          y + 43,
          clipText((item.stack ?? []).join(" + ").toUpperCase(), 22),
          {
            size: 9,
            weight: 700,
            fill: t.accent,
            anchor: "end",
            ls: 0.2,
          }
        );

        out += txt(ctx, x + 14, y + 74, clipText(String(item.title ?? "").toUpperCase(), 22), {
          size: 13.5,
          weight: 700,
          ls: 0.3,
        });

        const lines = wrapText(item.note ?? "", 38, 2);
        lines.forEach((lineText, lineIndex) => {
          out += txt(ctx, x + 14, y + 93 + lineIndex * 16, lineText, {
            size: 11,
            fill: t.secondary,
          });
        });

        const steps = (item.steps ?? []).slice(0, 4);
        const nodeY = y + 139;
        const firstX = x + 42;
        const lastX = x + w - 42;
        if (steps.length > 1) {
          const gap = (lastX - firstX) / (steps.length - 1);
          for (let s = 0; s < steps.length - 1; s++) {
            out += `<line x1="${(firstX + s * gap + 10).toFixed(1)}" y1="${nodeY}" x2="${(
              firstX +
              (s + 1) * gap -
              10
            ).toFixed(1)}" y2="${nodeY}" stroke="${t.accent}" stroke-width="1" stroke-dasharray="2 4" opacity=".5"/>`;
          }
        }
        steps.forEach((step, s) => {
          const cx =
            steps.length > 1 ? firstX + s * ((lastX - firstX) / (steps.length - 1)) : x + w / 2;
          const level = Math.min(s, 3);
          out += `<g class="bpStep${level}" style="${startStyle}">`;
          out += `<circle cx="${cx.toFixed(1)}" cy="${nodeY}" r="6" fill="${t.card}" stroke="${t.accent}" stroke-width="1.5"/>`;
          out += `<circle cx="${cx.toFixed(1)}" cy="${nodeY}" r="2.4" fill="${t.accent}"/>`;
          out += `</g>`;
          out += txt(ctx, cx, nodeY + 21, clipText(String(step ?? "").toUpperCase(), 10), {
            size: 9.6,
            weight: 700,
            fill: t.secondary,
            anchor: "middle",
            ls: 0.1,
          });
        });

        out += rect(x + 14, y + 176, w - 28, 3, t.surfaceBorder, { rx: 1.5 });
        out += rect(x + 14, y + 176, w - 28, 3, t.accent, {
          rx: 1.5,
          cls: "bpBar",
          extra: `style="${startStyle}"`,
        });
      });

      return out;
    },
    "",
    `
.bpPulse{animation:bpPulse 12s ease-in-out infinite both}
@keyframes bpPulse{0%,10%{opacity:1}14%,100%{opacity:0}}
.bpIcon{transform-box:fill-box;transform-origin:center;animation:bpIcon 12s ease-in-out infinite both}
@keyframes bpIcon{0%,2%{transform:translateY(0)}5%,8%{transform:translateY(-2.5px)}11%,100%{transform:translateY(0)}}
.bpStep0,.bpStep1,.bpStep2,.bpStep3{transform-box:fill-box;transform-origin:center;animation-duration:12s;animation-timing-function:ease-in-out;animation-iteration-count:infinite;animation-fill-mode:both}
.bpStep0{animation-name:bpStep0}
.bpStep1{animation-name:bpStep1}
.bpStep2{animation-name:bpStep2}
.bpStep3{animation-name:bpStep3}
@keyframes bpStep0{0%,4%{opacity:1;transform:scale(1.16)}7%,100%{opacity:.5;transform:scale(.9)}}
@keyframes bpStep1{0%,3%{opacity:.5;transform:scale(.9)}5%,7%{opacity:1;transform:scale(1.16)}10%,100%{opacity:.5;transform:scale(.9)}}
@keyframes bpStep2{0%,6%{opacity:.5;transform:scale(.9)}8%,10%{opacity:1;transform:scale(1.16)}13%,100%{opacity:.5;transform:scale(.9)}}
@keyframes bpStep3{0%,9%{opacity:.5;transform:scale(.9)}11%,13%{opacity:1;transform:scale(1.16)}16%,100%{opacity:.5;transform:scale(.9)}}
.bpBar{transform-box:fill-box;transform-origin:left;animation:bpBar 12s ease-in-out infinite both}
@keyframes bpBar{0%{transform:scaleX(0)}11%,100%{transform:scaleX(1)}}
`
  );
}

/* ------------------------------------------------------------------ */
/* 08g - Big Data & Cloud                                              */
/* ------------------------------------------------------------------ */

function datacloudIcon(kind, x, y, size, fill) {
  return pixelGlyph(PIXEL_ICONS[kind] ?? PIXEL_ICONS.process, x, y, size, fill);
}

function buildDatacloud(theme) {
  const pipeline = (config.datacloud?.pipeline ?? []).slice(0, 4);
  const tools = (config.datacloud?.tools ?? []).slice(0, 8);
  card(
    "18-datacloud",
    1280,
    282,
    theme,
    `Big Data and Cloud pipeline: ${pipeline
      .map((step) => step.label)
      .join(" -> ")} with animated data packets and cloud stack chips`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "~/bigdata", "streaming / warehouse / cloud");

      const nodeW = 256;
      const nodeH = 92;
      const gap = 54;
      const count = Math.max(1, pipeline.length);
      const total = count * nodeW + (count - 1) * gap;
      const startX = (1280 - total) / 2;
      const nodeY = 84;
      const iconKinds = ["ingest", "store", "process", "serve"];

      pipeline.forEach((step, index) => {
        const x = startX + index * (nodeW + gap);
        out += rect(x, nodeY, nodeW, nodeH, t.surface, { rx: 4, stroke: t.surfaceBorder });
        out += rect(x, nodeY, nodeW, nodeH, "none", {
          rx: 4,
          stroke: t.state,
          sw: 1.5,
          cls: "dcPulse",
          extra: `opacity="0" style="animation-delay:${loopDelay(0, index * SLOT)}"`,
        });
        out += txt(ctx, x + 15, nodeY + 23, String(index + 1).padStart(2, "0"), {
          size: 10,
          fill: t.secondary,
          ls: 1,
        });
        out += `<g opacity=".9">${datacloudIcon(
          iconKinds[index] ?? "process",
          x + nodeW - 34,
          nodeY + 12,
          20,
          t.accent
        )}</g>`;
        out += txt(ctx, x + 15, nodeY + 52, clipText(String(step.label ?? "").toUpperCase(), 22), {
          size: 14,
          weight: 700,
          ls: 0.3,
        });
        out += txt(ctx, x + 15, nodeY + 72, clipText(step.note ?? "", 38), {
          size: 10.5,
          fill: t.secondary,
        });

        if (index < pipeline.length - 1) {
          const cx = x + nodeW;
          out += line(cx + 5, nodeY + 46, cx + gap - 6, nodeY + 46, t.accent, {
            sw: 1.4,
            opacity: 0.5,
          });
          out += `<path d="M${cx + gap - 7} ${nodeY + 42}l5 4-5 4z" fill="${t.accent}" opacity=".8"/>`;
          out += `<circle class="dcPacket" cx="${cx + 7}" cy="${nodeY + 46}" r="3.6" fill="${t.state}" opacity="0" style="animation-delay:${loopDelay(0, index * SLOT + 0.5)}"/>`;
        }
      });

      if (tools.length) {
        out += txt(ctx, 51, 212, "DATA + CLOUD STACK", {
          size: 9.5,
          weight: 700,
          fill: t.accent,
          ls: 1.4,
        });

        const chipH = 36;
        const chipY = 222;
        const widths = tools.map((tool) => Math.round(String(tool).length * 6.3 + 60));
        const totalW = widths.reduce((sum, width) => sum + width, 0) + (tools.length - 1) * 10;
        let cx = (1280 - totalW) / 2;
        tools.forEach((tool, index) => {
          const width = widths[index];
          out += `<g class="fade" style="animation-delay:${400 + index * 70}ms">`;
          out += rect(cx, chipY, width, chipH, t.card, { rx: 18, stroke: t.surfaceBorder });
          out += `<g opacity=".95">${stackIcon(ctx, tool, cx + 13, chipY + 9, 18, t.accent)}</g>`;
          out += txt(ctx, cx + 37, chipY + 23, clipText(tool, 16), {
            size: 10.5,
            weight: 700,
          });
          out += `<circle class="statusDot" cx="${cx + width - 14}" cy="${chipY + 18}" r="3" fill="${t.accent}" style="animation-delay:-${(index * 0.23).toFixed(2)}s"/>`;
          out += `</g>`;
          cx += width + 10;
        });
      }

      return out;
    },
    "",
    `
.dcPulse{animation:dcPulse 12s ease-in-out infinite both}
@keyframes dcPulse{0%,14%{opacity:1}18%,100%{opacity:0}}
.dcPacket{animation:dcPacket 12s linear infinite both}
@keyframes dcPacket{0%{transform:translateX(0);opacity:1}8%,100%{transform:translateX(42px);opacity:0}}
`
  );
}

/* ------------------------------------------------------------------ */
/* 08c - Ticker separator                                              */
/* ------------------------------------------------------------------ */

function buildSeparator(theme) {
  card(
    "13-separator",
    1280,
    28,
    theme,
    "Animated section separator with travelling squares",
    (ctx) => {
      const t = ctx.theme;
      let out = line(24, 14, 1256, 14, t.border, { sw: 1 });
      out += `<line class="sepDash" x1="24" y1="14" x2="1256" y2="14" stroke="${t.accent}" stroke-width="1.5" stroke-dasharray="2 16" opacity=".75"/>`;
      for (let i = 0; i < 4; i++) {
        out += `<rect class="sepComet" x="0" y="10" width="8" height="8" rx="2" fill="${i % 2 === 0 ? t.accent : t.bright}" style="animation-delay:-${i * 3}s"/>`;
      }
      return out;
    },
    "",
    `
.sepDash{animation:sepDash 12s linear infinite both}
@keyframes sepDash{from{stroke-dashoffset:0}to{stroke-dashoffset:-180}}
.sepComet{animation:sepComet 12s linear infinite both}
@keyframes sepComet{from{transform:translateX(-12px);opacity:0}4%{opacity:1}92%{opacity:1}to{transform:translateX(1292px);opacity:0}}
`,
    { ambient: false }
  );
}

/* ------------------------------------------------------------------ */
/* 09 - Footer                                                        */
/* ------------------------------------------------------------------ */

function buildFooter(theme) {
  card("9-footer", 1280, 120, theme, "Footer: git push origin main - Everything up-to-date", (ctx) => {
    const t = ctx.theme;
    let out = cardBase(ctx);

    out += txt(ctx, 32, 45, "$", { size: 14.5, weight: 700, fill: t.accent, cls: "fade", delay: 80 });
    out += typedReveal(ctx, {
      id: "push",
      x: 52,
      y: 45,
      text: "git push origin main",
      size: 14.5,
      fill: t.text,
      start: 6,
      end: 18,
      keepCursor: false,
      cursorColor: t.accent,
      cover: t.card,
    });

    for (let index = 0; index < 30; index++) {
      const x = 32 + index * 22;
      out += rect(x, 60, 18, 18, t.squares[0], {
        rx: 2,
        stroke: t.surfaceBorder,
        cls: "fade",
        delay: 180 + index * 10,
      });
      out += rect(x, 60, 18, 18, t.accent, {
        rx: 2,
        cls: "barFill",
        delay: -Math.round((12 - (0.43 + index * 0.03)) * 1000),
      });
    }

    out += `<g class="fade" style="animation-delay:1900ms">`;
    out += checkIcon(720, 62, 16, t.accent);
    out += txt(ctx, 744, 76, "Everything up-to-date", { size: 14, weight: 700 });
    out += `</g>`;
    out += rect(744 + 21 * 14 * 0.602 + 10, 62, 8, 15, t.accent, {
      cls: "footerCursor",
      opacity: 0,
    });

    out += txt(ctx, 1248, 76, "main -> main", {
      size: 10.5,
      fill: t.secondary,
      anchor: "end",
      cls: "fade",
      delay: 2000,
    });

    out += txt(ctx, 32, 106, "nothing to commit, working tree clean", {
      size: 11,
      fill: t.secondary,
      cls: "fade",
      delay: 2100,
    });

    return out;
  }, "", `
.barFill{animation:barFill 12s linear infinite both}
@keyframes barFill{0%{opacity:.25}6%,100%{opacity:1}}
.footerCursor{animation:footerCursor 12s steps(1,end) infinite both}
@keyframes footerCursor{0%,17%{opacity:0}19%,23%{opacity:1}25%,29%{opacity:0}31%,35%{opacity:1}37%,41%{opacity:0}43%,47%{opacity:1}49%,100%{opacity:0}}
`);
}

/* ------------------------------------------------------------------ */
/* Build every card in both themes                                    */
/* ------------------------------------------------------------------ */

const projects = (config.projects ?? []).slice(0, 6);
const linkEntries = Object.entries(config.links ?? {});

for (const themeName of ["light", "dark"]) {
  const theme = THEMES[themeName];
  buildHeader(theme);
  buildTicker(theme);
  buildAbout(theme);
  buildServices(theme);
  buildStack(theme);
  buildAutomation(theme);
  buildAgent(theme);
  buildBlueprints(theme);
  buildDatacloud(theme);
  buildSeparator(theme);
  buildStats(theme);
  buildLanguages(theme);
  buildStreak(theme);
  buildSnake(theme);
  projects.forEach((project, index) => buildProject(theme, project, index));
  buildNow(theme);
  linkEntries.forEach(([name, url]) => buildLink(theme, name, url));
  buildFooter(theme);
}

/* ------------------------------------------------------------------ */
/* Write SVGs                                                         */
/* ------------------------------------------------------------------ */

mkdirSync(CARDS, { recursive: true });
for (const file of readdirSync(CARDS)) {
  if (file.endsWith(".svg")) unlinkSync(path.join(CARDS, file));
}

const rendered = await Promise.all(
  CARDS_LIST.map(async (entry) => {
    const font = await fontCss(entry.texts);
    return {
      file: `${entry.file}-${entry.theme.name}.svg`,
      content: svgDoc(entry, font),
    };
  })
);

for (const output of rendered) {
  writeFileSync(path.join(CARDS, output.file), output.content, "utf8");
}

const HASH = createHash("sha256")
  .update(rendered.map((entry) => entry.content).join(""))
  .digest("hex")
  .slice(0, 10);

/* ------------------------------------------------------------------ */
/* README                                                             */
/* ------------------------------------------------------------------ */

function pictureBlock(name, alt, width, inline = false) {
  const light = `profile/cards/${name}-light.svg?v=${HASH}`;
  const dark = `profile/cards/${name}-dark.svg?v=${HASH}`;
  if (inline) {
    return `<picture><source media="(prefers-color-scheme: dark)" srcset="${dark}"><source media="(prefers-color-scheme: light)" srcset="${light}"><img src="${light}" alt="${esc(alt)}" width="${width}"></picture>`;
  }
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${dark}">
  <source media="(prefers-color-scheme: light)" srcset="${light}">
  <img src="${light}" alt="${esc(alt)}" width="${width}">
</picture>`;
}

const sampleSuffix = SAMPLE ? " (sample data)" : "";

const blocks = [];

blocks.push(
  pictureBlock(
    "1-header",
    `${config.shortName} - ${config.role}, ${config.location} - Open to work`,
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "10-ticker",
    `Ticker: ${(config.ticker ?? []).join(" / ")}`,
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "2-about",
    `About ${config.shortName}: git log with ${config.about.length} entries`,
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "16-services",
    `What I build: ${(config.services ?? []).map((service) => service.title).join(", ")}`,
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "3-stack",
    `Tech stack: ${config.stack.join(", ")}`,
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "14-automation",
    `AI automation pipeline: ${(config.automation?.pipeline ?? [])
      .map((step) => step.label)
      .join(" -> ")} with animated packets and status lights`,
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "15-agent",
    "Agent run trace with ingest, plan, act and ship steps plus a live AI toolbelt",
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "17-blueprints",
    `Workflow blueprints: ${(config.blueprints ?? [])
      .map((item) => item.title)
      .join(", ")} with animated step flows`,
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "18-datacloud",
    `Big Data and Cloud pipeline: ${(config.datacloud?.pipeline ?? [])
      .map((step) => step.label)
      .join(" -> ")} with animated data packets and cloud stack chips`,
    "100%"
  )
);

blocks.push(pictureBlock("13-separator", "Animated section separator with travelling squares", "100%"));

blocks.push(
  pictureBlock(
    "4-stats",
    `GitHub stats: commits, pull requests, issues, stars and repositories${sampleSuffix}`,
    "49%"
  ) +
    "\n" +
    pictureBlock(
      "5-languages",
      `Languages by repository bytes: ${topLanguages()
        .map((language) => `${language.name} ${language.percent}%`)
        .join(", ")}${sampleSuffix}`,
      "49%"
    )
);

blocks.push(
  pictureBlock(
    "6-streak",
    `Contribution calendar for the last 12 months with current and longest streaks${sampleSuffix}`,
    "100%"
  )
);

blocks.push(
  pictureBlock(
    "11-snake",
    `Animated SNAKE.EXE snake eating squares across ${config.shortName}'s GitHub contribution graph${sampleSuffix}`,
    "100%"
  )
);

blocks.push(pictureBlock("13-separator", "Animated section separator with travelling squares", "100%"));

for (let index = 0; index < projects.length; index += 2) {
  const pair = projects
    .slice(index, index + 2)
    .map((project, offset) => {
      const number = index + offset + 1;
      const repo = findProjectRepo(project);
      const stars = repo && Number.isFinite(repo.stargazerCount) ? repo.stargazerCount : null;
      const starsPart = stars === null ? "" : `, ${stars} GitHub stars`;
      return `<a href="${project.link}">${pictureBlock(
        `7-projects-${number}`,
        `Project: ${project.name} - ${project.description}${starsPart}${sampleSuffix}`,
        "49%",
        true
      )}</a>`;
    })
    .join(" ");
  blocks.push(pair);
}

blocks.push(
  pictureBlock(
    "12-now",
    `Now: ${(config.now ?? []).map((entry) => `${entry.label}: ${entry.value}`).join("; ")}`,
    "100%"
  )
);

for (let index = 0; index < linkEntries.length; index += 2) {
  const pair = linkEntries
    .slice(index, index + 2)
    .map(([name, url]) => {
      const label = LINK_META[name]?.label ?? name;
      return `<a href="${url}">${pictureBlock(
        `8-links-${name}`,
        `${label} - ${linkHandle(name, url)}`,
        "49%",
        true
      )}</a>`;
    })
    .join(" ");
  blocks.push(pair);
}

blocks.push(
  pictureBlock(
    "9-footer",
    "git push origin main - Everything up-to-date",
    "100%"
  )
);

const readme = `<!-- Generated by profile/render.mjs. Edit profile/config.json, not this file. -->
<div align="center">

${blocks.join("\n\n")}

</div>
`;

writeFileSync(path.join(ROOT, "README.md"), readme, "utf8");

/* ------------------------------------------------------------------ */
/* Summary                                                            */
/* ------------------------------------------------------------------ */

const themesCount = 2;
const cardsCount = CARDS_LIST.length / themesCount;
console.log(`Rendered ${CARDS_LIST.length} SVGs (${cardsCount} cards x ${themesCount} themes) into profile/cards/.`);
console.log(`README.md written${SAMPLE ? " with sample data badges" : ""}.`);

