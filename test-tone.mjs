import { readFileSync, writeFileSync } from "node:fs";

const parsed = JSON.parse(readFileSync("rgb-head.json", "utf8").replace(/^\uFEFF/, ""));
const rgb = parsed.map((row) => row.value ?? row);
const H = rgb.length, W = rgb[0].length;

const luma = rgb.map((row) => row.map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b));
const sat = rgb.map((row) => row.map(([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; }));
const skin = rgb.map((row) => row.map(([r, g, b]) => r > 55 && r > b + 18 && g > b + 5 && r > g - 10));

function blur3(g) {
  const out = [], k = [[1, 2, 1], [2, 4, 2], [1, 2, 1]];
  for (let y = 0; y < H; y++) {
    const row = [];
    for (let x = 0; x < W; x++) {
      let s = 0, wsum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = Math.min(H - 1, Math.max(0, y + dy)), xx = Math.min(W - 1, Math.max(0, x + dx));
        const wt = k[dy + 1][dx + 1]; s += g[yy][xx] * wt; wsum += wt;
      }
      row.push(s / wsum);
    }
    out.push(row);
  }
  return out;
}

function makeGrids(bgT, boost) {
  const bg = rgb.map((row, y) => row.map((_, x) => (luma[y][x] > bgT && sat[y][x] < 0.16) || luma[y][x] > 250));
  const b = blur3(luma);
  const sharp = luma.map((row, y) => row.map((v, x) => {
    let s = Math.min(255, Math.max(0, v + 1.4 * (v - b[y][x])));
    if (skin[y][x]) s = Math.min(255, s * boost);
    return s;
  }));
  const out = {};
  for (const F of [2, 4]) {
    const N = W / F, grid = [], bgGrid = [];
    for (let y = 0; y < N; y++) {
      const row = [], brow = [];
      for (let x = 0; x < N; x++) {
        let s = 0, bc = 0, sc = 0;
        for (let dy = 0; dy < F; dy++) for (let dx = 0; dx < F; dx++) {
          s += sharp[y * F + dy][x * F + dx];
          if (bg[y * F + dy][x * F + dx]) bc++;
          if (skin[y * F + dy][x * F + dx]) sc++;
        }
        row.push(s / (F * F)); brow.push({ bg: bc / (F * F), skin: sc / (F * F) });
      }
      grid.push(row); bgGrid.push(brow);
    }
    const flat = grid.flat().sort((a, b) => a - b);
    const p = (q) => flat[Math.floor(q * (flat.length - 1))];
    out[F] = { grid, bgGrid, lo: p(0.05), hi: p(0.995), N };
  }
  return out;
}

function render(g, { palette, gamma }) {
  let rects = "";
  const cell = 15, gap = 5, pitch = cell + gap;
  for (let y = 0; y < g.N; y++) {
    for (let x = 0; x < g.N; x++) {
      const cx = (x - (g.N - 1) / 2) / (g.N / 2);
      const cy = (y - g.N * 0.47) / (g.N / 2);
      const inE = (cx * cx) / (0.88 * 0.88) + (cy * cy) / (0.98 * 0.98) <= 1;
      const c = g.bgGrid[y][x];
      const isBg = c.bg >= 0.5 && !(c.skin >= 0.5 && c.bg < 1);
      let idx = 0;
      if (inE && !isBg) {
        const v = Math.min(1, Math.max(0, (g.grid[y][x] - g.lo) / (g.hi - g.lo)));
        idx = Math.min(palette.length - 1, Math.floor(Math.pow(v, gamma) * palette.length));
      }
      rects += `<rect x="${12 + x * pitch}" y="${12 + y * pitch}" width="${cell}" height="${cell}" rx="3" fill="${palette[idx]}"/>`;
    }
  }
  const size = g.N * pitch - gap + 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="#0d1117"/>${rects}</svg>`;
}

const P6 = ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353", "#b7ffcf"];
const P7 = ["#161b22", "#0b3d24", "#0e4429", "#006d32", "#26a641", "#39d353", "#b7ffcf"];

const cases = [
  ["A boost1.1 g0.9 P6", makeGrids(232, 1.1)[2], { palette: P6, gamma: 0.9 }],
  ["B boost1.25 g0.95 P7", makeGrids(232, 1.25)[2], { palette: P7, gamma: 0.95 }],
  ["C boost1.2 g0.85 P7", makeGrids(232, 1.2)[2], { palette: P7, gamma: 0.85 }],
];

const cells = cases.map(([n, g, o]) => {
  const svg = render(g, o);
  return `<div style="text-align:center;color:#39d353;font:12px monospace;margin:6px"><div>${n}</div><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}" width="430" style="border:1px solid #1f6f3f"/></div>`;
}).join("");
writeFileSync("variants.html", `<html><body style="margin:0;background:#010409;display:flex;flex-wrap:wrap;justify-content:center">${cells}</body></html>`);
console.log("ok");
