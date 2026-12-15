import { readFileSync, writeFileSync } from "node:fs";

/* ---------- data ---------- */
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

const BG_T = 232, SKIN_BOOST = 1.25;
const bg = rgb.map((row, y) => row.map((_, x) => (luma[y][x] > BG_T && sat[y][x] < 0.16) || luma[y][x] > 250));
const b = blur3(luma);
const sharp = luma.map((row, y) => row.map((v, x) => {
  let s = Math.min(255, Math.max(0, v + 1.4 * (v - b[y][x])));
  if (skin[y][x]) s = Math.min(255, s * SKIN_BOOST);
  return s;
}));

function makeGrid(F) {
  const N = W / F;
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
  const flat = grid.flat().sort((a, b) => a - b);
  const p = (q) => flat[Math.floor(q * (flat.length - 1))];
  return { grid, bgGrid, lo: p(0.05), hi: p(0.995), N };
}

const big = makeGrid(2);
const mini = makeGrid(4);

const PALETTE = ["#161b22", "#0b3d24", "#0e4429", "#006d32", "#26a641", "#39d353", "#b7ffcf"];
const GAMMA = 0.95;

function cellIndex(g, x, y) {
  const cx = (x - (g.N - 1) / 2) / (g.N / 2);
  const cy = (y - g.N * 0.47) / (g.N / 2);
  const inEllipse = (cx * cx) / (0.88 * 0.88) + (cy * cy) / (0.98 * 0.98) <= 1;
  const cell = g.bgGrid[y][x];
  const isBg = cell.bg >= 0.5 && !(cell.skin >= 0.5 && cell.bg < 1);
  if (!inEllipse || isBg) return 0;
  const v = Math.min(1, Math.max(0, (g.grid[y][x] - g.lo) / (g.hi - g.lo)));
  return Math.min(PALETTE.length - 1, Math.floor(Math.pow(v, GAMMA) * PALETTE.length));
}

/* ---------- contribution portrait ---------- */
const P_CELL = 15, P_GAP = 5, P_PITCH = P_CELL + P_GAP;
const PAD = 44;
const GW = big.N * P_PITCH - P_GAP;
const CANVAS_W = GW + PAD * 2;
const HEADER = 74, FOOTER = 64;
const CANVAS_H = HEADER + GW + FOOTER;

let bigRects = "";
for (let y = 0; y < big.N; y++) {
  for (let x = 0; x < big.N; x++) {
    const idx = cellIndex(big, x, y);
    bigRects += `<rect x="${PAD + x * P_PITCH}" y="${HEADER + y * P_PITCH}" width="${P_CELL}" height="${P_CELL}" rx="3" fill="${PALETTE[idx]}"/>`;
  }
}

const portraitSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_W}" height="${CANVAS_H}" viewBox="0 0 ${CANVAS_W} ${CANVAS_H}" role="img" aria-label="Contribution portrait of Haitam Najim">
  <defs>
    <linearGradient id="scan" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#39d353" stop-opacity="0"/>
      <stop offset="0.5" stop-color="#b7ffcf" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#39d353" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="gridClip">
      <rect x="${PAD}" y="${HEADER}" width="${GW}" height="${GW}" rx="10"/>
    </clipPath>
    <style>
      .blink { animation: blink 1.6s steps(2, start) infinite; }
      @keyframes blink { to { opacity: 0; } }
      .frame { animation: framePulse 5s ease-in-out infinite; }
      @keyframes framePulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
    </style>
  </defs>

  <rect width="${CANVAS_W}" height="${CANVAS_H}" fill="#0d1117"/>

  <text x="${PAD}" y="40" font-family="'Fira Code', Consolas, monospace" font-size="14" letter-spacing="3" fill="#39d353">CONTRIBUTION_PORTRAIT<span class="blink">_</span></text>
  <text x="${CANVAS_W - PAD}" y="40" text-anchor="end" font-family="'Fira Code', Consolas, monospace" font-size="11" letter-spacing="2" fill="#3f6b4f">${big.N} × ${big.N} CELLS // 0x2F4A</text>

  <rect x="${PAD - 1}" y="${HEADER - 1}" width="${GW + 2}" height="${GW + 2}" rx="11" fill="none" stroke="#1f6f3f" stroke-opacity="0.55"/>

  ${bigRects}

  <g clip-path="url(#gridClip)">
    <rect class="scanbeam" x="${PAD}" y="${HEADER}" width="${GW}" height="90" fill="url(#scan)" opacity="0.5">
      <animate attributeName="y" values="${HEADER - 90};${HEADER + GW}" dur="9s" repeatCount="indefinite"/>
    </rect>
  </g>

  <g stroke="#39d353" stroke-width="2" stroke-linecap="round" class="frame">
    <path d="M ${PAD - 10} ${HEADER + 26} V ${HEADER - 10} H ${PAD + 26}"/>
    <path d="M ${PAD + GW - 26} ${HEADER - 10} H ${PAD + GW + 10} V ${HEADER + 26}"/>
    <path d="M ${PAD - 10} ${HEADER + GW - 26} V ${HEADER + GW + 10} H ${PAD + 26}"/>
    <path d="M ${PAD + GW - 26} ${HEADER + GW + 10} H ${PAD + GW + 10} V ${HEADER + GW - 26}"/>
  </g>

  <text x="${PAD}" y="${CANVAS_H - 26}" font-family="'Fira Code', Consolas, monospace" font-size="12" letter-spacing="2" fill="#4ade80">IDENTITY: HAYTAMNAJIM</text>
  <text x="${CANVAS_W - PAD}" y="${CANVAS_H - 26}" text-anchor="end" font-family="'Fira Code', Consolas, monospace" font-size="12" letter-spacing="2" fill="#3f6b4f">SOURCE: avatars.githubusercontent.com</text>
</svg>
`;

writeFileSync("assets/contribution-portrait.svg", portraitSvg);

/* ---------- mini portrait fragment ---------- */
const M_CELL = 6, M_GAP = 2, M_PITCH = M_CELL + M_GAP;
const M_SIZE = mini.N * M_PITCH - M_GAP;
let miniRects = "";
for (let y = 0; y < mini.N; y++) {
  for (let x = 0; x < mini.N; x++) {
    const idx = cellIndex(mini, x, y);
    miniRects += `<rect x="${x * M_PITCH}" y="${y * M_PITCH}" width="${M_CELL}" height="${M_CELL}" rx="1.5" fill="${PALETTE[idx]}"/>`;
  }
}

/* ---------- banner ---------- */
const bannerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="460" viewBox="0 0 1280 460" role="img" aria-label="Haitam Najim — Full-Stack Developer and AI Automation Builder">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#02060a"/>
      <stop offset="0.55" stop-color="#04100a"/>
      <stop offset="1" stop-color="#02070c"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#39d353" stop-opacity="0.28"/>
      <stop offset="0.6" stop-color="#39d353" stop-opacity="0.08"/>
      <stop offset="1" stop-color="#39d353" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="nameFill" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#eafff2"/>
      <stop offset="0.55" stop-color="#b7ffcf"/>
      <stop offset="1" stop-color="#39d353"/>
    </linearGradient>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#39d353" stroke-opacity="0.06" stroke-width="1"/>
    </pattern>
    <clipPath id="portraitClip"><circle cx="${M_SIZE / 2}" cy="${M_SIZE / 2}" r="${M_SIZE / 2}"/></clipPath>
    <filter id="softGlow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
    <style>
      .blink { animation: blink 1.6s steps(2, start) infinite; }
      @keyframes blink { to { opacity: 0; } }
      .glitch-a { animation: glitchA 4.2s infinite; }
      .glitch-b { animation: glitchB 4.2s infinite; }
      @keyframes glitchA {
        0%, 88%, 100% { transform: translate(0, 0); opacity: 0; }
        89% { transform: translate(-4px, 2px); opacity: 0.55; }
        91% { transform: translate(3px, -2px); opacity: 0.45; }
        93% { transform: translate(-2px, 1px); opacity: 0.5; }
        95% { opacity: 0; }
      }
      @keyframes glitchB {
        0%, 89%, 100% { transform: translate(0, 0); opacity: 0; }
        90% { transform: translate(4px, -2px); opacity: 0.5; }
        92% { transform: translate(-3px, 2px); opacity: 0.4; }
        94% { transform: translate(2px, 1px); opacity: 0.5; }
        96% { opacity: 0; }
      }
      .spin-slow { animation: spin 26s linear infinite; transform-box: fill-box; transform-origin: center; }
      .spin-rev { animation: spin 18s linear infinite reverse; transform-box: fill-box; transform-origin: center; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .pulse-ring { animation: pulseRing 3.4s ease-in-out infinite; }
      @keyframes pulseRing { 0%, 100% { opacity: 0.25; } 50% { opacity: 0.7; } }
      .eq { animation: eq 1.1s ease-in-out infinite alternate; transform-box: fill-box; transform-origin: bottom; }
      @keyframes eq { from { transform: scaleY(0.18); } to { transform: scaleY(1); } }
    </style>
  </defs>

  <rect width="1280" height="460" fill="url(#bg)"/>
  <rect width="1280" height="460" fill="url(#grid)"/>
  <rect width="1280" height="460" fill="url(#glow)"/>

  <!-- HUD frame -->
  <g stroke="#39d353" stroke-opacity="0.35" fill="none">
    <rect x="18" y="18" width="1244" height="424" rx="14"/>
    <path d="M 18 58 V 18 H 58" stroke-width="2" stroke-opacity="0.8"/>
    <path d="M 1222 18 H 1262 V 58" stroke-width="2" stroke-opacity="0.8"/>
    <path d="M 18 402 V 442 H 58" stroke-width="2" stroke-opacity="0.8"/>
    <path d="M 1222 442 H 1262 V 402" stroke-width="2" stroke-opacity="0.8"/>
  </g>

  <!-- Top bar -->
  <g font-family="'Fira Code', Consolas, monospace">
    <circle class="blink" cx="54" cy="44" r="5" fill="#39d353"/>
    <text x="68" y="49" font-size="12" letter-spacing="2.5" fill="#7ee787">LIVE</text>
    <text x="116" y="49" font-size="12" letter-spacing="2.5" fill="#2f5a3f">// PROFILE.SYS</text>
    <text x="1226" y="49" text-anchor="end" font-size="11" letter-spacing="2" fill="#2f5a3f">33.5731° N // 7.5898° W</text>
  </g>

  <!-- Left: identity -->
  <text x="66" y="128" font-family="'Fira Code', Consolas, monospace" font-size="14" letter-spacing="4" fill="#4ade80">&gt; WHOAMI<span class="blink">_</span></text>

  <g font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, Arial, sans-serif" font-size="104" font-weight="800">
    <text x="68" y="228" letter-spacing="4" fill="#22d3ee" opacity="0.35" class="glitch-a">HAITAM</text>
    <text x="68" y="228" letter-spacing="4" fill="#e879f9" opacity="0.3" class="glitch-b">HAITAM</text>
    <text x="68" y="228" letter-spacing="4" fill="url(#nameFill)">HAITAM</text>

    <text x="68" y="326" letter-spacing="4" fill="#22d3ee" opacity="0.35" class="glitch-b">NAJIM</text>
    <text x="68" y="326" letter-spacing="4" fill="#e879f9" opacity="0.3" class="glitch-a">NAJIM</text>
    <text x="68" y="326" letter-spacing="4" fill="url(#nameFill)">NAJIM</text>
  </g>

  <text x="70" y="366" font-family="'Fira Code', Consolas, monospace" font-size="13" letter-spacing="2.6" fill="#86efac">FULL-STACK DEVELOPER  //  AI AUTOMATION BUILDER</text>

  <text x="70" y="392" font-family="'Fira Code', Consolas, monospace" font-size="13" letter-spacing="1.5" fill="#3f6b4f">&gt; initializing <tspan fill="#b7ffcf">haitam.exe</tspan> ... <tspan fill="#4ade80">OK</tspan></text>

  <!-- Equalizer -->
  <g fill="#39d353" opacity="0.75">
    ${Array.from({ length: 30 }, (_, i) => {
      const x = 70 + i * 14;
      const d = (0.55 + ((i * 13) % 10) / 10).toFixed(2);
      const s = (0.25 + ((i * 7) % 10) / 14).toFixed(2);
      return `<rect class="eq" x="${x}" y="402" width="7" height="34" rx="2" style="animation-delay:-${d}s;animation-duration:${d}s;scale:1 ${s}"/>`;
    }).join("")}
  </g>

  <!-- Right: hologram portrait -->
  <g>
    <circle cx="1010" cy="214" r="150" fill="#39d353" opacity="0.08"/>
    <circle cx="1010" cy="214" r="150" fill="none" stroke="#39d353" stroke-opacity="0.22" stroke-dasharray="4 10" class="spin-slow"/>
    <circle cx="1010" cy="214" r="132" fill="none" stroke="#39d353" stroke-opacity="0.16" stroke-dasharray="1 14" class="spin-rev"/>
    <circle cx="1010" cy="214" r="118" fill="none" stroke="#39d353" stroke-opacity="0.25" class="pulse-ring"/>

    <g stroke="#39d353" stroke-opacity="0.5">
      <path d="M 1010 52 v 14"/>
      <path d="M 1010 362 v 14"/>
      <path d="M 848 214 h 14"/>
      <path d="M 1158 214 h 14"/>
    </g>

    <circle cx="1010" cy="214" r="104" fill="#0a1410"/>
    <g transform="translate(${1010 - M_SIZE / 2}, ${214 - M_SIZE / 2})">
      <g clip-path="url(#portraitClip)">
        ${miniRects}
        <rect x="-10" y="-10" width="${M_SIZE + 20}" height="26" fill="url(#scan)" opacity="0.7">
          <animate attributeName="y" values="-30;${M_SIZE + 10}" dur="4.5s" repeatCount="indefinite"/>
        </rect>
      </g>
    </g>
    <circle cx="1010" cy="214" r="104" fill="none" stroke="#39d353" stroke-opacity="0.55" stroke-width="1.5"/>
    <circle cx="1010" cy="214" r="112" fill="none" stroke="#39d353" stroke-opacity="0.12"/>

    <text x="1010" y="352" text-anchor="middle" font-family="'Fira Code', Consolas, monospace" font-size="11" letter-spacing="2.5" fill="#4ade80">ID.HN-155264953</text>
    <text x="1010" y="372" text-anchor="middle" font-family="'Fira Code', Consolas, monospace" font-size="10" letter-spacing="2" fill="#2f5a3f">BIOMETRIC.SYNC 98.4%</text>
  </g>

  <!-- Bottom line -->
  <rect x="54" y="436" width="1172" height="1.5" fill="#39d353" opacity="0.3"/>
</svg>
`;

writeFileSync("assets/banner.svg", bannerSvg);
console.log("portrait:", (portraitSvg.length / 1024).toFixed(0), "KB |", "banner:", (bannerSvg.length / 1024).toFixed(0), "KB");
