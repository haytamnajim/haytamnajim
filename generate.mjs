import { readFileSync, writeFileSync } from "node:fs";

const parsed = JSON.parse(readFileSync("rgb-head.json", "utf8").replace(/^\uFEFF/, ""));
const rgb = parsed.map((row) => row.value ?? row);
const H = rgb.length, W = rgb[0].length;

const luma = rgb.map((row) => row.map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b));
const sat = rgb.map((row) => row.map(([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; }));
const skin = rgb.map((row) => row.map(([r, g, b]) => r > 55 && r > b + 18 && g > b + 5 && r > g - 10));

function blur3(g) {
  const out = [];
  const k = [[1, 2, 1], [2, 4, 2], [1, 2, 1]];
  for (let y = 0; y < H; y++) {
    const row = [];
    for (let x = 0; x < W; x++) {
      let s = 0, wsum = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const yy = Math.min(H - 1, Math.max(0, y + dy));
          const xx = Math.min(W - 1, Math.max(0, x + dx));
          const wt = k[dy + 1][dx + 1];
          s += g[yy][xx] * wt;
          wsum += wt;
        }
      row.push(s / wsum);
    }
    out.push(row);
  }
  return out;
}

function prep(bgThreshold, skinBoost) {
  const bg = rgb.map((row, y) => row.map((_, x) =>
    (luma[y][x] > bgThreshold && sat[y][x] < 0.16) || luma[y][x] > 250));
  const b = blur3(luma);
  const sharp = luma.map((row, y) => row.map((v, x) => {
    let s = Math.min(255, Math.max(0, v + 1.4 * (v - b[y][x])));
    if (skin[y][x]) s = Math.min(255, s * skinBoost);
    return s;
  }));
  const F = 2, N = W / F;
  const grid = [], bgGrid = [];
  for (let y = 0; y < N; y++) {
    const row = [], brow = [];
    for (let x = 0; x < N; x++) {
      let s = 0, bcount = 0, scount = 0;
      for (let dy = 0; dy < F; dy++) for (let dx = 0; dx < F; dx++) {
        s += sharp[y * F + dy][x * F + dx];
        if (bg[y * F + dy][x * F + dx]) bcount++;
        if (skin[y * F + dy][x * F + dx]) scount++;
      }
      row.push(s / (F * F));
      brow.push({ bg: bcount / (F * F), skin: scount / (F * F) });
    }
    grid.push(row); bgGrid.push(brow);
  }
  return { grid, bgGrid };
}

const palette = ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353", "#b7ffcf"];

function buildSvg({ grid, bgGrid }, { gamma = 0.8, ellipse = true, keepBg = false } = {}) {
  const N = grid.length;
  const flat = grid.flat().sort((a, b) => a - b);
  const p = (q) => flat[Math.floor(q * (flat.length - 1))];
  const lo = p(0.05), hi = p(0.995);
  const norm = (v) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  const cell = 15, gap = 5, pitch = cell + gap;
  const size = N * pitch - gap + 24;
  let rects = "";
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const cx = (x - (N - 1) / 2) / (N / 2);
      const cy = (y - N * 0.48) / (N / 2);
      const inMask = !ellipse || (cx * cx / (0.92 * 0.92) + cy * cy / (0.98 * 0.98)) <= 1;
      let idx = 0;
      const isBg = bgGrid[y][x].bg >= 0.5 && !(bgGrid[y][x].skin >= 0.5 && bgGrid[y][x].bg < 1);
      if (inMask && (!isBg || keepBg)) {
        let v = Math.pow(norm(grid[y][x]), gamma);
        idx = Math.min(palette.length - 1, Math.floor(v * palette.length));
      }
      rects += `<rect x="${12 + x * pitch}" y="${12 + y * pitch}" width="${cell}" height="${cell}" rx="3" fill="${palette[idx]}"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="#0d1117"/>${rects}</svg>`;
}

const a = prep(205, 1.45);
const b = prep(225, 1.6);
const c = prep(250, 1.55);

const variants = [
  ["A bg205 boost1.45", buildSvg(a, { ellipse: true })],
  ["B bg225 boost1.6", buildSvg(b, { ellipse: true })],
  ["C bg250 boost1.55", buildSvg(c, { ellipse: true })],
  ["A no-ellipse", buildSvg(a, { ellipse: false })],
];
const cells = variants.map(([n, svg]) => `<div style="text-align:center;color:#39d353;font:12px monospace;margin:6px"><div>${n}</div><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}" width="400" style="border:1px solid #1f6f3f"/></div>`).join("");
writeFileSync("variants.html", `<html><body style="margin:0;background:#010409;display:flex;flex-wrap:wrap;justify-content:center">${cells}</body></html>`);
console.log("ok");
