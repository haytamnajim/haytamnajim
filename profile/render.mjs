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
  },
  dark: {
    name: "dark",
    ...config.colors.dark,
    surface: "#111A2E",
    surfaceBorder: "#22304D",
    accent: config.colors.dark.squares[3],
    bright: config.colors.dark.squares[4],
    soft: config.colors.dark.squares[2],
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

function iconPath(icon, x, y, size, fill) {
  const scale = size / 24;
  return `<path d="${icon.path}" fill="${fill}" transform="translate(${x} ${y}) scale(${scale})"/>`;
}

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

function card(file, width, height, theme, label, build, defs = "", css = "") {
  const ctx = { width, height, theme, texts: new Set(), file };
  const body = build(ctx);
  CARDS_LIST.push({ file, width, height, theme, label, body, texts: ctx.texts, defs, css });
}

const BASE_CSS = `
text{font-family:'JetBrains Mono',ui-monospace,monospace}
.fade{animation:fade 12s ease-in-out infinite both}
@keyframes fade{0%,3%{opacity:0;transform:translateY(6px)}6%,90%{opacity:1;transform:translateY(0)}94%,100%{opacity:0;transform:translateY(-4px)}}
.pop{transform-box:fill-box;transform-origin:center;animation:pop 12s ease-in-out infinite both}
@keyframes pop{0%{opacity:0;transform:scale(.2)}3%{opacity:1;transform:scale(1)}90%{opacity:1;transform:scale(1)}94%,100%{opacity:0;transform:scale(.8)}}
.wave{animation:wave 12s ease-in-out infinite both}
@keyframes wave{0%{opacity:0}5%,90%{opacity:1}95%,100%{opacity:0}}
.blink{animation:blink 1.1s steps(1,end) infinite}
@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}
.growX{transform-box:fill-box;transform-origin:left;animation:growX 12s ease-in-out infinite both}
@keyframes growX{0%{transform:scaleX(0)}5%,90%{transform:scaleX(1)}95%,100%{transform:scaleX(0)}}
.growY{transform-box:fill-box;transform-origin:top;animation:growY 12s ease-in-out infinite both}
@keyframes growY{0%{transform:scaleY(0)}5%,90%{transform:scaleY(1)}95%,100%{transform:scaleY(0)}}
`;

function svgDoc(entry, font) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${entry.width}" height="${entry.height}" viewBox="0 0 ${entry.width} ${entry.height}" role="img" aria-label="${esc(entry.label)}">
<defs>${entry.defs}</defs>
<style>${font}
${BASE_CSS}
${entry.css}
@media (prefers-reduced-motion: reduce){*{animation:none !important}}
</style>
${entry.body}
</svg>
`;
}

function cardBase(ctx, rx = 8) {
  return rect(0.5, 0.5, ctx.width - 1, ctx.height - 1, ctx.theme.card, {
    rx,
    stroke: ctx.theme.border,
  });
}

function head(ctx, title, subtitle) {
  const t = ctx.theme;
  let out = rect(32, 29, 9, 9, t.accent, { rx: 2 });
  out += txt(ctx, 50, 39, title.toUpperCase(), { size: 13, weight: 700, ls: 2 });
  if (subtitle) out += txt(ctx, 50, 56, subtitle, { size: 9.5, fill: t.secondary });
  return out;
}

function sampleBadge(ctx) {
  if (!SAMPLE) return "";
  const t = ctx.theme;
  const label = "SAMPLE DATA";
  const w = 108;
  const x = ctx.width - 24 - w;
  let out = rect(x, 22, w, 22, t.card, { rx: 11, stroke: t.accent, sw: 1 });
  out += `<circle cx="${x + 13}" cy="33" r="3" fill="${t.accent}"/>`;
  out += txt(ctx, x + 23, 36.5, label, { size: 8, weight: 700, ls: 0.5, fill: t.accent });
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
    `${config.shortName} - ${config.role} - ${config.location}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);

      out += txt(ctx, 1240, 40, `PROFILE / ${YEAR}`, {
        size: 9,
        fill: t.secondary,
        anchor: "end",
        ls: 2,
      });

      out += rect(36, 46, 328, 328, "none", { rx: 10, stroke: t.border });

      const groups = new Map();
      for (let row = 0; row < 40; row++) {
        for (let col = 0; col < 40; col++) {
          const value = AVATAR[row * 40 + col];
          const brightness = avatarLevel(value);
          const index = theme.name === "light" ? 4 - brightness : brightness;
          const diagonal = row + col;
          if (!groups.has(diagonal)) groups.set(diagonal, []);
          groups.get(diagonal).push(rect(40 + col * 8, 50 + row * 8, 7, 7, t.squares[index], { rx: 1 }));
        }
      }
      for (const [diagonal, squares] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
        out += `<g class="wave" style="animation-delay:${100 + diagonal * 9}ms">${squares.join("")}</g>`;
      }

      out += txt(ctx, 40, 394, "40 x 40 / CONTRIBUTION PORTRAIT", {
        size: 9,
        fill: t.secondary,
        ls: 1,
      });

      out += txt(ctx, 420, 86, ">", { size: 12, weight: 700, fill: t.accent, cls: "fade", delay: 80 });
      out += txt(ctx, 436, 86, "whoami", { size: 12, fill: t.secondary, cls: "fade", delay: 120 });

      out += pixelWord(ctx, 420, 104, config.shortName, 15, {
        fill: t.bright,
        delay: 450,
        step: 8,
        letterStep: 95,
      });

      out += rect(968, 106, 9, 101, t.accent, { cls: "blink", opacity: 0.9, delay: 1900 });
      out += pixelWord(ctx, 1014, 112, "</>", 12, {
        fill: t.accent,
        delay: 1150,
        step: 6,
        letterStep: 70,
      });

      out += txt(ctx, 420, 254, config.role, {
        size: 18,
        weight: 700,
        cls: "fade",
        delay: 1450,
      });

      out += `<g class="fade" style="animation-delay:1600ms">`;
      out += pinIcon(420, 267, 13, t.accent);
      out += `</g>`;
      out += txt(ctx, 440, 280, config.location, {
        size: 12,
        fill: t.secondary,
        cls: "fade",
        delay: 1600,
      });

      out += line(420, 306, 1240, 306, t.border, { cls: "growX", delay: 1650 });

      const echo = `echo "${clipText(config.about[0], 60)}"`;
      out += txt(ctx, 420, 334, "$", {
        size: 11.5,
        weight: 700,
        fill: t.accent,
        cls: "fade",
        delay: 1800,
      });
      out += txt(ctx, 438, 334, echo, {
        size: 11.5,
        fill: t.secondary,
        cls: "fade",
        delay: 1850,
      });
      out += rect(438 + echo.length * 6.9 + 6, 324, 7, 13, t.accent, {
        cls: "blink",
        delay: 2200,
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
      out += head(ctx, "About", "git log --graph --oneline");

      out += rect(32, 72, 1216, 184, t.surface, { rx: 8, stroke: t.surfaceBorder });
      out += line(32, 104, 1248, 104, t.surfaceBorder);

      [t.squares[3], t.squares[2], t.squares[1]].forEach((fill, index) => {
        out += `<circle cx="${52 + index * 18}" cy="88" r="4" fill="${fill}"/>`;
      });
      out += txt(ctx, 104, 92, "haitam@casablanca: ~/about", { size: 9.5, fill: t.secondary });
      out += txt(ctx, 920, 92, "HEAD -> main", {
        size: 8.5,
        weight: 700,
        fill: t.accent,
        anchor: "end",
        ls: 1,
      });

      out += rect(59, 124, 2, 118, t.squares[1], { cls: "growY", delay: 150 });

      const aboutRows = config.about.slice(0, 4);
      aboutRows.forEach((message, index) => {
        const y = 132 + index * 34;
        const delay = 250 + index * 130;
        out += `<circle cx="60" cy="${y - 4}" r="4.5" fill="${t.card}" stroke="${t.accent}" stroke-width="2" class="pop" style="animation-delay:${delay}ms"/>`;
        out += txt(ctx, 80, y, shortHash(message), { size: 10, fill: t.secondary, cls: "fade", delay: delay + 50 });
        out += txt(ctx, 150, y, clipText(message, 88), { size: 12, cls: "fade", delay: delay + 90 });
        out += txt(ctx, 920, y, String(index + 1).padStart(2, "0"), {
          size: 9,
          fill: t.secondary,
          anchor: "end",
          cls: "fade",
          delay: delay + 110,
        });
      });

      out += line(944, 116, 944, 244, t.surfaceBorder);

      out += txt(ctx, 968, 132, "$ git status", { size: 10, fill: t.accent, cls: "fade", delay: 500 });
      out += txt(ctx, 968, 152, "On branch main", { size: 10, fill: t.secondary, cls: "fade", delay: 560 });
      out += txt(ctx, 968, 172, "nothing to commit", { size: 10, fill: t.secondary, cls: "fade", delay: 620 });
      out += txt(ctx, 968, 192, "working tree clean", { size: 10, fill: t.secondary, cls: "fade", delay: 680 });

      for (let i = 0; i < 20; i++) {
        out += rect(968 + i * 13, 214, 10, 10, t.squares[i % 5], {
          rx: 2,
          cls: "pop",
          delay: 750 + i * 18,
        });
      }

      out += txt(ctx, 968, 244, `${aboutRows.length} commits / main`, {
        size: 8.5,
        fill: t.secondary,
        cls: "fade",
        delay: 900,
      });

      return out;
    }
  );
}

/* ------------------------------------------------------------------ */
/* 03 - Stack                                                         */
/* ------------------------------------------------------------------ */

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

function buildStack(theme) {
  card(
    "3-stack",
    1280,
    400,
    theme,
    `Tech stack: ${config.stack.join(", ")}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);
      out += head(ctx, "Stack", "8 tiles per row / flipping on a 12s loop");

      const tiles = config.stack.slice(0, 16);
      const rows = [tiles.slice(0, 8), tiles.slice(8, 16)];
      const size = 132;
      const gap = 20;

      rows.forEach((row, rowIndex) => {
        const total = row.length * size + (row.length - 1) * gap;
        const startX = (1280 - total) / 2;
        const y = 84 + rowIndex * (size + gap);

        row.forEach((tech, colIndex) => {
          const index = rowIndex * 8 + colIndex;
          const x = startX + colIndex * (size + gap);
          const delay = 100 + index * 90;
          const brand = STACK_ICONS[tech]?.hex ?? t.accent;
          const brandFg = contrast(brand);

          out += `<g class="tile" style="animation-delay:${delay}ms">`;
          out += `<g class="flip" style="animation-delay:${delay}ms">`;

          out += `<g class="front" style="animation-delay:${delay}ms">`;
          out += rect(x, y, size, size, t.surface, { rx: 10, stroke: t.surfaceBorder });
          out += txt(ctx, x + 14, y + 22, String(index + 1).padStart(2, "0"), {
            size: 8,
            fill: t.secondary,
            ls: 1,
          });
          out += stackIcon(ctx, tech, x + 44, y + 34, 44, t.text);
          out += txt(ctx, x + size / 2, y + 108, tech, {
            size: 11,
            weight: 700,
            anchor: "middle",
          });
          out += `</g>`;

          out += `<g class="back" opacity="0" style="animation-delay:${delay}ms">`;
          out += rect(x, y, size, size, brand, { rx: 10 });
          out += stackIcon(ctx, tech, x + 44, y + 34, 44, brandFg);
          out += txt(ctx, x + size / 2, y + 108, tech, {
            size: 11,
            weight: 700,
            fill: brandFg,
            anchor: "middle",
          });
          out += `</g>`;

          out += `</g></g>`;
        });
      });

      return out;
    },
    "",
    `
.tile{transform-box:fill-box;transform-origin:center;animation:tile 12s ease-in-out infinite both}
@keyframes tile{0%,2%{opacity:0;transform:scale(.85)}5%,90%{opacity:1;transform:scale(1)}94%,100%{opacity:0;transform:scale(.9)}}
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
      out += head(ctx, "Stats", "last 12 months / log scale");
      out += sampleBadge(ctx);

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
          size: 8,
          fill: t.secondary,
          anchor: "end",
        });
      }

      out += txt(ctx, 600, 96, "LOG SCALE", { size: 8, fill: t.secondary, anchor: "end", ls: 1 });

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
            cls: "pop",
            delay: index * 70 + (count - 1 - row) * 45,
          });
        }

        out += txt(ctx, x + towerWidth / 2, baseline - count * 14 - 10, value === null ? "n/a" : String(value), {
          size: 14,
          weight: 700,
          anchor: "middle",
          cls: "fade",
          delay: 500 + index * 70,
        });
        out += txt(ctx, x + towerWidth / 2, 274, metric.label, {
          size: 9,
          fill: t.secondary,
          anchor: "middle",
          ls: 1,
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
      out += head(ctx, "Languages", "top languages by repository bytes");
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
          out += rect(
            gridX + col * (cell + gap),
            gridY + row * (cell + gap),
            cell,
            cell,
            t.squares[shades[rank] ?? 0],
            { rx: 3, cls: "pop", delay: 150 + index * 12 }
          );
        }
        cursor += language.percent;
      });

      if (!languages.length) {
        out += txt(ctx, 160, 190, "NO LANGUAGE DATA", {
          size: 10,
          fill: t.secondary,
          anchor: "middle",
          ls: 1,
        });
      }

      languages.forEach((language, index) => {
        const y = 100 + index * 36;
        out += rect(330, y - 11, 12, 12, t.squares[shades[index] ?? 0], {
          rx: 2,
          cls: "pop",
          delay: 350 + index * 80,
        });
        out += txt(ctx, 352, y, clipText(language.name, 16), {
          size: 12,
          weight: 700,
          cls: "fade",
          delay: 400 + index * 80,
        });
        out += txt(ctx, 598, y, `${language.percent}%`, {
          size: 11,
          fill: t.secondary,
          anchor: "end",
          cls: "fade",
          delay: 420 + index * 80,
        });
      });

      out += txt(ctx, 330, 292, "100 squares = 100% of detected bytes", {
        size: 9,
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
      out += head(ctx, "Contributions", "last 12 months / 53 weeks");
      out += sampleBadge(ctx);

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
            size: 8,
            fill: t.secondary,
            ls: 0.5,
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
          size: 8,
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
          size: 10,
          fill: t.secondary,
          anchor: "middle",
          ls: 1,
        });
      }

      const streak = computeStreaks();

      if (streak.currentStart && streak.currentEnd) {
        const start = positions.get(streak.currentStart);
        const end = positions.get(streak.currentEnd);
        if (start && end) {
          const x1 = gridX + start.week * (cell + gap);
          const x2 = gridX + end.week * (cell + gap) + cell;
          out += rect(x1, 164, x2 - x1, 2, t.accent, { cls: "growX", delay: 600 });
          out += txt(ctx, x2, 178, "CURRENT STREAK", {
            size: 7.5,
            fill: t.accent,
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
        { x: 240, value: streak.current, label: "CURRENT STREAK / DAYS" },
        { x: 450, value: streak.longest, label: "LONGEST STREAK / DAYS" },
      ];

      [210, 420].forEach((x) => {
        out += line(x, 206, x, 258, t.border);
      });

      stats.forEach((stat, index) => {
        out += txt(ctx, stat.x, 230, String(stat.value), {
          size: 22,
          weight: 700,
          cls: "fade",
          delay: 700 + index * 60,
        });
        out += txt(ctx, stat.x, 250, stat.label, {
          size: 8.5,
          fill: t.secondary,
          ls: 1,
          cls: "fade",
          delay: 720 + index * 60,
        });
      });

      return out;
    }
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

function buildProject(theme, project, index) {
  card(
    `7-projects-${index + 1}`,
    630,
    168,
    theme,
    `Project ${index + 1}: ${project.name} - ${project.description}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx);

      out += `<g clip-path="url(#cardClip)">${rect(0, 0, 630, 3, t.accent, {
        cls: "growX",
        delay: 100,
      })}</g>`;

      out += rect(26, 24, 44, 44, t.surface, {
        rx: 11,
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
        t.accent
      )}</g>`;

      out += txt(ctx, 84, 48, clipText(project.name, 32), {
        size: 20,
        weight: 700,
        cls: "fade",
        delay: 200,
      });
      out += txt(ctx, 600, 48, "->", {
        size: 13,
        weight: 700,
        fill: t.accent,
        anchor: "end",
        cls: "fade",
        delay: 260,
      });

      const lines = wrapText(project.description, 58, 2);
      const descriptionY = lines.length === 1 ? 96 : 84;
      lines.forEach((line, lineIndex) => {
        out += txt(ctx, 28, descriptionY + lineIndex * 22, line, {
          size: 15,
          fill: t.secondary,
          cls: "fade",
          delay: 300 + lineIndex * 60,
        });
      });

      out += line(28, 126, 602, 126, t.border, { cls: "growX", delay: 340 });

      out += `<circle cx="32" cy="148" r="4" fill="${t.accent}"/>`;
      out += txt(ctx, 46, 152, project.language || "Code", {
        size: 13,
        cls: "fade",
        delay: 380,
      });

      return out;
    },
    `<clipPath id="cardClip"><rect width="630" height="168" rx="8"/></clipPath>`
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
  if (name === "email") {
    const scale = size / 24;
    return (
      `<g transform="translate(${x} ${y}) scale(${scale})">` +
      `<rect x="2" y="5" width="20" height="14" rx="2" fill="none" stroke="${fill}" stroke-width="2"/>` +
      `<path d="M3 6l9 7 9-7" fill="none" stroke="${fill}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
      `</g>`
    );
  }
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
    280,
    96,
    theme,
    `${LINK_META[name]?.label ?? name} link: ${url}`,
    (ctx) => {
      const t = ctx.theme;
      let out = cardBase(ctx, 10);

      out += rect(18, 26, 44, 44, t.surface, {
        rx: 10,
        stroke: t.surfaceBorder,
        cls: "pop",
        delay: 100,
      });
      out += `<g class="fade" style="animation-delay:170ms">${linkIcon(
        ctx,
        name,
        27,
        35,
        26,
        t.accent
      )}</g>`;

      out += txt(ctx, 72, 43, LINK_META[name]?.label ?? name, {
        size: 17,
        weight: 700,
        cls: "fade",
        delay: 200,
      });
      out += txt(ctx, 72, 63, clipText(linkHandle(name, url), 26), {
        size: 11.5,
        fill: t.secondary,
        cls: "fade",
        delay: 280,
      });
      out += txt(ctx, 260, 43, "->", {
        size: 12,
        weight: 700,
        fill: t.accent,
        anchor: "end",
        cls: "fade",
        delay: 340,
      });

      out += `<g clip-path="url(#linkClip)">${rect(0, 93, 280, 3, t.accent, {
        cls: "growX",
        delay: 200,
      })}</g>`;

      return out;
    },
    `<clipPath id="linkClip"><rect width="280" height="96" rx="10"/></clipPath>`
  );
}

/* ------------------------------------------------------------------ */
/* 09 - Footer                                                        */
/* ------------------------------------------------------------------ */

function buildFooter(theme) {
  card("9-footer", 1280, 120, theme, "Footer: git push origin main - Everything up-to-date", (ctx) => {
    const t = ctx.theme;
    let out = cardBase(ctx);

    out += txt(ctx, 32, 44, "$", { size: 13.5, weight: 700, fill: t.accent, cls: "fade", delay: 80 });
    out += txt(ctx, 52, 44, "git push origin main", {
      size: 13.5,
      fill: t.text,
      cls: "fade",
      delay: 120,
    });
    out += rect(52 + 20 * 8.1 + 6, 33, 7, 13, t.accent, { cls: "blink", delay: 1600 });

    for (let index = 0; index < 30; index++) {
      const x = 32 + index * 22;
      out += rect(x, 60, 18, 18, t.squares[0], {
        rx: 3,
        stroke: t.surfaceBorder,
        cls: "fade",
        delay: 150 + index * 12,
      });
      out += rect(x, 60, 18, 18, t.accent, {
        rx: 3,
        cls: "barFill",
        delay: 200 + index * 35,
      });
    }

    out += `<g class="fade" style="animation-delay:1400ms">`;
    out += checkIcon(720, 63, 14, t.accent);
    out += txt(ctx, 742, 76, "Everything up-to-date", { size: 12.5, weight: 700 });
    out += `</g>`;

    out += txt(ctx, 1248, 76, "main -> main", {
      size: 9.5,
      fill: t.secondary,
      anchor: "end",
      cls: "fade",
      delay: 1500,
    });

    out += txt(ctx, 32, 104, "nothing to commit, working tree clean", {
      size: 9.5,
      fill: t.secondary,
      cls: "fade",
      delay: 1650,
    });
    out += txt(ctx, 1248, 104, "source: profile/config.json", {
      size: 9,
      fill: t.secondary,
      anchor: "end",
      cls: "fade",
      delay: 1700,
    });

    return out;
  }, "", `
.barFill{animation:barFill 12s linear infinite both}
@keyframes barFill{0%,2%{opacity:0}6%,92%{opacity:1}96%,100%{opacity:0}}
`);
}

/* ------------------------------------------------------------------ */
/* Build every card in both themes                                    */
/* ------------------------------------------------------------------ */

const projects = (config.projects ?? []).slice(0, 4);
const linkEntries = Object.entries(config.links ?? {});

for (const themeName of ["light", "dark"]) {
  const theme = THEMES[themeName];
  buildHeader(theme);
  buildAbout(theme);
  buildStack(theme);
  buildStats(theme);
  buildLanguages(theme);
  buildStreak(theme);
  projects.forEach((project, index) => buildProject(theme, project, index));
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
    `${config.shortName} - ${config.role}, ${config.location}`,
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
    "3-stack",
    `Tech stack: ${config.stack.join(", ")}`,
    "100%"
  )
);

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

blocks.push(`<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/${config.username}/${config.username}/output/snake-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/${config.username}/${config.username}/output/snake-light.svg">
  <img src="https://raw.githubusercontent.com/${config.username}/${config.username}/output/snake-light.svg" alt="Animated contribution snake eating ${esc(config.shortName)}'s GitHub contribution graph" width="100%">
</picture>`);

for (let index = 0; index < projects.length; index += 2) {
  const pair = projects
    .slice(index, index + 2)
    .map((project, offset) => {
      const number = index + offset + 1;
      return `<a href="${project.link}">${pictureBlock(
        `7-projects-${number}`,
        `Project: ${project.name} - ${project.description}`,
        "49%",
        true
      )}</a>`;
    })
    .join(" ");
  blocks.push(pair);
}

const linksRow = linkEntries
  .map(([name, url]) => {
    const label = LINK_META[name]?.label ?? name;
    return `<a href="${url}">${pictureBlock(
      `8-links-${name}`,
      `${label} - ${linkHandle(name, url)}`,
      "23%",
      true
    )}</a>`;
  })
  .join(" ");
blocks.push(linksRow);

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

