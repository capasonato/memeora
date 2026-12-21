'use strict';
// Theme engine. A theme is a bundle, not a page: tokens, background art (SVG, generated here
// so there is no image hosting and no stock photography), a display typeface, decorative
// elements and the rules that make its controls look like themselves. One guest page renders
// all of them, so adding a theme never means touching the flow.
//
// Everything is inline SVG or CSS: no external fonts, no trackers, nothing to load from a CDN.

const FONTS = {
  // Device fonts first, then the free equivalents a Linux server or desktop actually has.
  palatino: "'Iowan Old Style','Palatino Linotype',Palatino,'P052','URW Palladio L',Georgia,serif",
  bookman: "'Bookman Old Style','URW Bookman',Georgia,serif",
  schoolbook: "'C059','Century Schoolbook L','Century Schoolbook',Georgia,serif",
  charter: "'Charter','Bitstream Charter',Georgia,serif",
  geometric: "'Century Gothic','URW Gothic','Futura','Avenir Next','Nimbus Sans',system-ui,sans-serif",
  humanist: "-apple-system,BlinkMacSystemFont,'Segoe UI','Carlito','Liberation Sans','Nimbus Sans',Arial,sans-serif",
  condensed: "'Arial Narrow','Liberation Sans Narrow','Nimbus Sans Narrow',system-ui,sans-serif",
  script: "'Snell Roundhand','URW Chancery L','Z003','Apple Chancery',cursive",
};

// deterministic pseudo-random so the art is identical on every render and in every test
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const svgWrap = (inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1600" preserveAspectRatio="xMidYMid slice" width="800" height="1600">${inner}</svg>`;

// ---------- background art ----------
function artBlackTie() {
  const rays = [];
  for (let a = -78; a <= 78; a += 6) {
    const rad = (a * Math.PI) / 180;
    rays.push(`<line x1="400" y1="-120" x2="${(400 + 1400 * Math.sin(rad)).toFixed(1)}" y2="${(1400 * Math.cos(rad) - 120).toFixed(1)}"/>`);
  }
  return svgWrap(`
<defs>
  <radialGradient id="bt" cx="50%" cy="0%" r="90%">
    <stop offset="0" stop-color="#1c1a17"/><stop offset="55%" stop-color="#111110"/><stop offset="1" stop-color="#08080a"/>
  </radialGradient>
</defs>
<rect width="800" height="1600" fill="url(#bt)"/>
<g stroke="#c9a86a" stroke-opacity=".16" stroke-width="1.1">${rays.join('')}</g>
<g fill="none" stroke="#c9a86a" stroke-opacity=".38">
  <rect x="26" y="26" width="748" height="1548" stroke-width="1.4"/>
  <rect x="38" y="38" width="724" height="1524" stroke-width=".7"/>
</g>
<g fill="#c9a86a" fill-opacity=".5">
  <rect x="26" y="26" width="16" height="16"/><rect x="758" y="26" width="16" height="16"/>
  <rect x="26" y="1558" width="16" height="16"/><rect x="758" y="1558" width="16" height="16"/>
</g>`);
}

function artCandy() {
  const rnd = seeded(7);
  const confetti = [];
  const colors = ['#ff5c8a', '#ffc93c', '#7ad7f0', '#b892ff', '#63e6a8'];
  for (let i = 0; i < 90; i++) {
    const x = (rnd() * 800).toFixed(1);
    const y = (rnd() * 1600).toFixed(1);
    const r = (2 + rnd() * 5).toFixed(1);
    const c = colors[Math.floor(rnd() * colors.length)];
    const kind = rnd();
    if (kind < 0.45) confetti.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity=".55"/>`);
    else if (kind < 0.8) confetti.push(`<rect x="${x}" y="${y}" width="${(+r * 2).toFixed(1)}" height="${(+r * 1.2).toFixed(1)}" rx="2" fill="${c}" opacity=".5" transform="rotate(${Math.floor(rnd() * 90)} ${x} ${y})"/>`);
    else confetti.push(`<path d="M${x} ${y} q 10 -12 20 0 q -10 12 -20 0" fill="${c}" opacity=".45"/>`);
  }
  return svgWrap(`
<defs>
  <linearGradient id="cb" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff2f8"/><stop offset="45%" stop-color="#ffe6f2"/><stop offset="75%" stop-color="#f3e8ff"/><stop offset="1" stop-color="#fff7e8"/>
  </linearGradient>
  <radialGradient id="cblob" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="#ffd1e6" stop-opacity=".85"/><stop offset="1" stop-color="#ffd1e6" stop-opacity="0"/>
  </radialGradient>
</defs>
<rect width="800" height="1600" fill="url(#cb)"/>
<circle cx="120" cy="180" r="300" fill="url(#cblob)"/>
<circle cx="700" cy="1250" r="340" fill="url(#cblob)"/>
<circle cx="640" cy="330" r="180" fill="url(#cblob)"/>
${confetti.join('')}`);
}

function artCorporate() {
  const grid = [];
  for (let x = 0; x <= 800; x += 40) grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="1600"/>`);
  for (let y = 0; y <= 1600; y += 40) grid.push(`<line x1="0" y1="${y}" x2="800" y2="${y}"/>`);
  return svgWrap(`
<defs>
  <linearGradient id="cw" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset="60%" stop-color="#fbfcff"/><stop offset="1" stop-color="#f2f6ff"/>
  </linearGradient>
  <linearGradient id="cwedge" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#1f5eff" stop-opacity=".14"/><stop offset="1" stop-color="#1f5eff" stop-opacity="0"/>
  </linearGradient>
</defs>
<rect width="800" height="1600" fill="url(#cw)"/>
<g stroke="#1f5eff" stroke-opacity=".07" stroke-width="1">${grid.join('')}</g>
<path d="M800 0 H480 L800 300 Z" fill="url(#cwedge)"/>
<path d="M0 1600 H250 L0 1330 Z" fill="url(#cwedge)"/>
<rect x="0" y="0" width="800" height="5" fill="#1f5eff"/>`);
}


function artClassic() {
  const lines = [];
  for (let x = 24; x < 800; x += 46) lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="1600"/>`);
  return svgWrap(`
<defs>
  <linearGradient id="cl" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fffdf7"/><stop offset="55%" stop-color="#faf4e8"/><stop offset="1" stop-color="#f4ecdd"/>
  </linearGradient>
  <radialGradient id="clglow" cx="50%" cy="12%" r="70%">
    <stop offset="0" stop-color="#fff8e8" stop-opacity=".9"/><stop offset="1" stop-color="#fff8e8" stop-opacity="0"/>
  </radialGradient>
</defs>
<rect width="800" height="1600" fill="url(#cl)"/>
<g stroke="#e7d9bf" stroke-opacity=".5" stroke-width="1">${lines.join('')}</g>
<rect width="800" height="1600" fill="url(#clglow)"/>
<g fill="none" stroke="#c8a86b" stroke-opacity=".45">
  <rect x="22" y="22" width="756" height="1556" stroke-width="1.2"/>
</g>`);
}

function artRose() {
  const rnd = seeded(21);
  const petals = [];
  for (let i = 0; i < 46; i++) {
    const x = (rnd() * 800).toFixed(1), y = (rnd() * 1600).toFixed(1);
    const r = (3 + rnd() * 6).toFixed(1);
    petals.push(`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${(+r * 0.62).toFixed(1)}" fill="#d98aa0" opacity=".28" transform="rotate(${Math.floor(rnd() * 180)} ${x} ${y})"/>`);
  }
  return svgWrap(`
<defs>
  <linearGradient id="ro" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fdf3f3"/><stop offset="50%" stop-color="#fbe9ec"/><stop offset="1" stop-color="#f7e4e8"/>
  </linearGradient>
  <radialGradient id="roblob" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="#f6c9d3" stop-opacity=".75"/><stop offset="1" stop-color="#f6c9d3" stop-opacity="0"/>
  </radialGradient>
</defs>
<rect width="800" height="1600" fill="url(#ro)"/>
<circle cx="150" cy="240" r="290" fill="url(#roblob)"/>
<circle cx="690" cy="1120" r="320" fill="url(#roblob)"/>
<circle cx="620" cy="380" r="200" fill="url(#roblob)"/>
${petals.join('')}`);
}

function artSage() {
  const stem = (x, flip) => `<g transform="translate(${x} 0) scale(${flip} 1)" fill="none" stroke="#7d9a83" stroke-opacity=".34" stroke-width="2.2">
    <path d="M0 0 q 60 180 40 420 q -16 210 30 400"/>
    <path d="M30 150 q 70 -30 96 40 q -66 26 -96 -40"/>
    <path d="M40 300 q -66 -24 -92 42 q 62 22 92 -42"/>
    <path d="M46 470 q 74 -20 100 52 q -70 20 -100 -52"/>
    <path d="M60 660 q -70 -18 -94 50 q 66 18 94 -50"/>
    <path d="M66 840 q 70 -14 96 56 q -66 16 -96 -56"/>
  </g>`;
  return svgWrap(`
<defs>
  <linearGradient id="sa" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f8f9f3"/><stop offset="60%" stop-color="#f2f4ea"/><stop offset="1" stop-color="#eaeede"/>
  </linearGradient>
</defs>
<rect width="800" height="1600" fill="url(#sa)"/>
${stem(-40, 1)}
${stem(840, -1)}
<rect x="0" y="0" width="800" height="1600" fill="#f7f8f1" opacity=".25"/>`);
}


function artTerracotta() {
  const rnd = seeded(33);
  const dots = [];
  for (let i = 0; i < 34; i++) dots.push(`<circle cx="${(rnd() * 800).toFixed(1)}" cy="${(rnd() * 1600).toFixed(1)}" r="${(1.6 + rnd() * 2.4).toFixed(1)}" fill="#b5623c" opacity=".2"/>`);
  return svgWrap(`
<defs>
  <linearGradient id="te" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fdf4ea"/><stop offset="45%" stop-color="#f9ead9"/><stop offset="1" stop-color="#f3dcc7"/>
  </linearGradient>
  <linearGradient id="tesun" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#e8a06a" stop-opacity=".55"/><stop offset="1" stop-color="#d98a52" stop-opacity="0"/>
  </linearGradient>
</defs>
<rect width="800" height="1600" fill="url(#te)"/>
<circle cx="400" cy="250" r="250" fill="url(#tesun)"/>
<g fill="none" stroke="#b5623c" stroke-opacity=".32" stroke-width="1.6">
  <path d="M130 700 V420 a270 270 0 0 1 540 0 V700"/>
  <path d="M168 700 V430 a232 232 0 0 1 464 0 V700"/>
  <path d="M0 1180 H800"/>
</g>
${dots.join('')}`);
}

function artMidnight() {
  const rnd = seeded(11);
  const stars = [];
  for (let i = 0; i < 120; i++) {
    const x = (rnd() * 800).toFixed(1), y = (rnd() * 1600).toFixed(1), r = (0.7 + rnd() * 1.9).toFixed(2);
    stars.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#f4f1ea" opacity="${(0.25 + rnd() * 0.6).toFixed(2)}"/>`);
  }
  return svgWrap(`
<defs>
  <linearGradient id="mi" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0e1729"/><stop offset="55%" stop-color="#0b1322"/><stop offset="1" stop-color="#080f1c"/>
  </linearGradient>
  <radialGradient id="mimoon" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="#f6e7b8" stop-opacity=".5"/><stop offset="1" stop-color="#f6e7b8" stop-opacity="0"/>
  </radialGradient>
</defs>
<rect width="800" height="1600" fill="url(#mi)"/>
${stars.join('')}
<circle cx="660" cy="170" r="150" fill="url(#mimoon)"/>
<circle cx="660" cy="170" r="46" fill="#f3e6bd" opacity=".85"/>
<circle cx="682" cy="158" r="42" fill="#0c1424"/>
<g fill="none" stroke="#c9a227" stroke-opacity=".3">
  <rect x="26" y="26" width="748" height="1548" stroke-width="1"/>
</g>`);
}

function artSunset() {
  const rays = [];
  for (let a = 0; a < 360; a += 15) {
    const rad = (a * Math.PI) / 180;
    rays.push(`<line x1="400" y1="470" x2="${(400 + 900 * Math.cos(rad)).toFixed(1)}" y2="${(470 + 900 * Math.sin(rad)).toFixed(1)}"/>`);
  }
  return svgWrap(`
<defs>
  <linearGradient id="su" x1="0" y1="0" x2="0.4" y2="1">
    <stop offset="0" stop-color="#fff3e6"/><stop offset="38%" stop-color="#ffe2c9"/><stop offset="72%" stop-color="#ffcfae"/><stop offset="1" stop-color="#ffd9c7"/>
  </linearGradient>
  <linearGradient id="susun" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ff9a52"/><stop offset="1" stop-color="#f2653a"/>
  </linearGradient>
  <clipPath id="suclip"><rect width="800" height="1600"/></clipPath>
</defs>
<rect width="800" height="1600" fill="url(#su)"/>
<g clip-path="url(#suclip)">
  <g stroke="#f08a4b" stroke-opacity=".18" stroke-width="2">${rays.join('')}</g>
  <circle cx="400" cy="470" r="150" fill="url(#susun)" opacity=".9"/>
  <g stroke="#ef6c3d" stroke-opacity=".16" stroke-width="1.4">
    <path d="M0 1180 q200 -40 400 0 q200 40 400 0"/><path d="M0 1260 q200 -34 400 0 q200 34 400 0"/>
    <path d="M0 1340 q200 -28 400 0 q200 28 400 0"/>
  </g>
</g>`);
}


function artNeon() {
  const rnd = seeded(5);
  const horizon = [];
  for (let i = 1; i <= 12; i++) {
    const y = 980 + Math.pow(i / 12, 2.1) * 620;
    horizon.push(`<line x1="0" y1="${y.toFixed(1)}" x2="800" y2="${y.toFixed(1)}"/>`);
  }
  for (let i = -14; i <= 14; i++) horizon.push(`<line x1="400" y1="980" x2="${400 + i * 130}" y2="1600"/>`);
  const sparks = [];
  for (let i = 0; i < 26; i++) sparks.push(`<circle cx="${(rnd() * 800).toFixed(1)}" cy="${(rnd() * 900).toFixed(1)}" r="${(0.8 + rnd() * 1.6).toFixed(1)}" fill="#d946ef" opacity="${(0.3 + rnd() * 0.5).toFixed(2)}"/>`);
  return svgWrap(`
<defs>
  <linearGradient id="ne" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0a0714"/><stop offset="60%" stop-color="#120a24"/><stop offset="100%" stop-color="#1a0b2e"/>
  </linearGradient>
  <radialGradient id="neglow" cx="50%" cy="100%" r="70%">
    <stop offset="0" stop-color="#d946ef" stop-opacity=".38"/><stop offset="1" stop-color="#d946ef" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="nesun" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f0abfc"/><stop offset="1" stop-color="#a21caf"/>
  </linearGradient>
</defs>
<rect width="800" height="1600" fill="url(#ne)"/>
${sparks.join('')}
<circle cx="400" cy="980" r="430" fill="url(#neglow)"/>
<circle cx="400" cy="980" r="150" fill="url(#nesun)" opacity=".85"/>
<g stroke="#d946ef" stroke-opacity=".28" stroke-width="1.2">${horizon.join('')}</g>
<g stroke="#22d3ee" stroke-opacity=".18" stroke-width="1"><path d="M0 940 H800"/></g>`);
}

function artSky() {
  const clouds = [
    [110, 210, 1.15], [640, 330, .9], [230, 1180, 1], [600, 1320, .8],
  ].map(([x, y, k]) => `<g transform="translate(${x} ${y}) scale(${k})" fill="#ffffff" opacity=".85">
      <ellipse cx="0" cy="0" rx="86" ry="34"/><ellipse cx="-52" cy="10" rx="52" ry="26"/>
      <ellipse cx="48" cy="12" rx="58" ry="24"/><ellipse cx="0" cy="-16" rx="44" ry="26"/>
    </g>`).join('');
  return svgWrap(`
<defs>
  <linearGradient id="sk" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#e8f4ff"/><stop offset="45%" stop-color="#f2f9ff"/><stop offset="100%" stop-color="#e3f0ff"/>
  </linearGradient>
</defs>
<rect width="800" height="1600" fill="url(#sk)"/>
${clouds}
<g stroke="#2f80ed" stroke-opacity=".3" stroke-width="1.6" fill="none" stroke-dasharray="6 10">
  <path d="M60 1420 q 220 -120 360 -30 q 160 100 320 -60"/>
</g>
<g fill="#2f80ed" opacity=".5" transform="translate(690 1310) rotate(-16)">
  <path d="M0 0 L46 14 L0 30 L10 15 Z"/>
</g>`);
}

function artGala() {
  return svgWrap(`
<defs>
  <linearGradient id="ga" x1="0" y1="0" x2="0.6" y2="1">
    <stop offset="0" stop-color="#15162a"/><stop offset="55%" stop-color="#1b1c33"/><stop offset="1" stop-color="#121322"/>
  </linearGradient>
  <linearGradient id="gaaur" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#8ea2ff" stop-opacity="0"/><stop offset="45%" stop-color="#8ea2ff" stop-opacity=".55"/><stop offset="100%" stop-color="#c084fc" stop-opacity="0"/>
  </linearGradient>
  <radialGradient id="gahalo" cx="50%" cy="0%" r="80%">
    <stop offset="0" stop-color="#8ea2ff" stop-opacity=".28"/><stop offset="1" stop-color="#8ea2ff" stop-opacity="0"/>
  </radialGradient>
</defs>
<rect width="800" height="1600" fill="url(#ga)"/>
<rect width="800" height="620" fill="url(#gahalo)"/>
<g fill="none" stroke="url(#gaaur)" stroke-width="1.6">
  <path d="M-60 420 q 460 -260 920 0"/>
  <path d="M-60 520 q 460 -300 920 0"/>
  <path d="M-60 640 q 460 -340 920 0"/>
</g>
<g fill="#8ea2ff" fill-opacity=".35">
  <circle cx="120" cy="240" r="2"/><circle cx="300" cy="150" r="1.6"/><circle cx="520" cy="210" r="1.8"/>
  <circle cx="690" cy="300" r="2.2"/><circle cx="400" cy="90" r="1.4"/>
</g>
<g fill="none" stroke="#8ea2ff" stroke-opacity=".18"><rect x="30" y="30" width="740" height="1540"/></g>`);
}

// ---------- bundles ----------
const THEMES = [
  {
    id: 'classic', name: 'Classic', occasion: 'wedding',
    swatch: ['#fbf7f0', '#8a6b3f', '#2b2118'],
    display: FONTS.palatino,
    vars: { bg: '#fbf7f0', ink: '#2b2118', body: '#4a3d31', muted: '#8a7a68', line: '#e6dbcb', card: '#fffdf9', btn: '#8a6b3f', btnInk: '#fffdf7', glow: 'rgba(138,107,63,.24)', accent: '#8a6b3f', rec: '#b42318', errorBg: '#fdf1ef', errorInk: '#8d2418', radius: '4px' },
    art: artClassic(),
    decor: `<svg class="g-decor-svg" viewBox="0 0 400 130" aria-hidden="true">
      <g fill="none" stroke="#a8874f" stroke-opacity=".75" stroke-width="1.3">
        <path d="M200 124 V52"/><path d="M200 96 q-26 -6 -34 -30 q26 2 34 30"/>
        <path d="M200 96 q26 -6 34 -30 q-26 2 -34 30"/>
        <path d="M200 72 q-20 -8 -24 -28 q22 4 24 28"/><path d="M200 72 q20 -8 24 -28 q-22 4 -24 28"/>
        <circle cx="200" cy="40" r="7"/><path d="M200 33 v-14"/>
      </g></svg>`,
    rules: `
.theme-classic .g-head{padding-top:96px}
.theme-classic .g-title{font-family:var(--g-display);font-weight:600;letter-spacing:.005em;font-size:clamp(27px,7.4vw,35px)}
.theme-classic .g-kicker{letter-spacing:.3em;text-transform:uppercase;font-size:9.5px;color:var(--g-accent)}
.theme-classic .g-welcome{font-family:var(--g-display);font-size:17px;font-style:italic;color:var(--g-body)}
.theme-classic .g-mic{background:linear-gradient(170deg,#fffdf8,#f3e9d6);color:#6f5530;border:1px solid #d9c4a0;box-shadow:inset 0 0 0 7px rgba(255,255,255,.7),0 16px 34px rgba(138,107,63,.22)}
.theme-classic .g-mic.is-recording{background:linear-gradient(170deg,#fdf2f0,#f6dcd7);color:var(--g-rec);border-color:#e4b6ae}
.theme-classic .g-mic-label{letter-spacing:.14em;text-transform:uppercase;font-size:11px;font-weight:600}
.theme-classic .g-primary{background:var(--g-accent);border-radius:4px;text-transform:uppercase;letter-spacing:.14em;font-size:12.5px;font-weight:600;padding:16px 20px}
.theme-classic .g-secondary{background:#fffdf8;border:1px solid #ddc9a8;border-radius:4px;text-transform:uppercase;letter-spacing:.12em;font-size:11.5px;color:#6f5530}
.theme-classic .g-question{background:#fffdf9;border:1px solid #e6dbcb;box-shadow:inset 0 0 0 3px #fffdf9,inset 0 0 0 4px #ecdfcb;border-radius:4px}
.theme-classic .g-q-text{font-style:italic}
.theme-classic .g-timer{font-family:var(--g-display)}`,
  },
  {
    id: 'rose', name: 'Rose', occasion: 'wedding',
    swatch: ['#fdf2f2', '#a8455c', '#3a2027'],
    display: FONTS.palatino,
    vars: { bg: '#fdf2f2', ink: '#3a2027', body: '#5b3a42', muted: '#9a7480', line: '#f0d9dc', card: '#fffafa', btn: '#a8455c', btnInk: '#fff', glow: 'rgba(168,69,92,.24)', accent: '#a8455c', rec: '#9f1239', errorBg: '#fdf0f2', errorInk: '#8d1f36', radius: '20px' },
    art: artRose(),
    decor: `<svg class="g-decor-svg" viewBox="0 0 400 120" aria-hidden="true">
      <g stroke="#c2708a" stroke-opacity=".55" fill="none" stroke-width="1.2">
        <path d="M120 118 q40 -60 80 -96"/><path d="M200 22 q40 36 80 96"/>
      </g>
      <g fill="#d98aa0" opacity=".75">
        <circle cx="200" cy="24" r="7"/><circle cx="168" cy="46" r="5"/><circle cx="232" cy="46" r="5"/>
        <circle cx="148" cy="74" r="4"/><circle cx="252" cy="74" r="4"/>
        <circle cx="132" cy="98" r="3.4"/><circle cx="268" cy="98" r="3.4"/>
      </g></svg>`,
    rules: `
.theme-rose .g-head{padding-top:84px}
.theme-rose .g-title{font-family:var(--g-display);font-style:italic;font-weight:500;letter-spacing:.01em;font-size:clamp(28px,7.8vw,37px)}
.theme-rose .g-kicker{letter-spacing:.28em;text-transform:uppercase;font-size:9.5px;color:var(--g-accent)}
.theme-rose .g-welcome{font-size:17px;color:var(--g-body)}
.theme-rose .g-mic{background:linear-gradient(165deg,#c25a72,#a8455c 60%,#8e3550);box-shadow:0 0 0 8px rgba(255,255,255,.75),0 18px 40px rgba(168,69,92,.3)}
.theme-rose .g-mic.is-recording{background:linear-gradient(165deg,#b31d4e,#9f1239)}
.theme-rose .g-mic-label{font-family:var(--g-display);font-style:italic;font-size:17px;font-weight:500}
.theme-rose .g-primary{background:linear-gradient(165deg,#bd5471,#a8455c);border-radius:999px;box-shadow:0 10px 24px rgba(168,69,92,.28);font-weight:600}
.theme-rose .g-secondary{background:#fffafa;border:1px solid #eccfd4;color:var(--g-accent);border-radius:999px}
.theme-rose .g-question{background:#fffafa;border:1px solid #f2dade;border-radius:20px}
.theme-rose .g-q-text{font-style:italic}
.theme-rose .g-done-title{font-style:italic;font-weight:500}`,
  },
  {
    id: 'sage', name: 'Sage', occasion: 'wedding',
    swatch: ['#f3f5ef', '#5f7d63', '#26312a'],
    display: FONTS.palatino,
    vars: { bg: '#f3f5ef', ink: '#26312a', body: '#4a5750', muted: '#7f8b83', line: '#dde3d6', card: '#fbfcf8', btn: '#5f7d63', btnInk: '#fbfcf8', glow: 'rgba(95,125,99,.22)', accent: '#5f7d63', rec: '#a33a2a', errorBg: '#f6efec', errorInk: '#8a3226', radius: '16px' },
    art: artSage(),
    decor: `<svg class="g-decor-svg" viewBox="0 0 400 120" aria-hidden="true">
      <g fill="none" stroke="#6f8f75" stroke-opacity=".7" stroke-width="1.4">
        <path d="M200 118 V34"/><path d="M200 92 q-30 -4 -40 -32 q30 2 40 32"/>
        <path d="M200 92 q30 -4 40 -32 q-30 2 -40 32"/>
        <path d="M200 62 q-22 -6 -28 -30 q24 4 28 30"/><path d="M200 62 q22 -6 28 -30 q-24 4 -28 30"/>
        <path d="M200 34 q-10 -14 0 -28 q10 14 0 28"/>
      </g></svg>`,
    rules: `
.theme-sage .g-head{padding-top:96px}
.theme-sage .g-title{font-family:var(--g-display);font-weight:600;letter-spacing:0;font-size:clamp(27px,7.2vw,34px)}
.theme-sage .g-kicker{letter-spacing:.26em;text-transform:uppercase;font-size:10px;color:var(--g-accent)}
.theme-sage .g-welcome{font-size:16.5px}
.theme-sage .g-mic{background:linear-gradient(168deg,#74917a,#5f7d63 62%,#4f6a54);box-shadow:0 0 0 10px rgba(95,125,99,.09),0 16px 36px rgba(95,125,99,.26)}
.theme-sage .g-mic.is-recording{background:linear-gradient(168deg,#b84a37,#a33a2a)}
.theme-sage .g-mic-label{font-weight:600}
.theme-sage .g-primary{background:var(--g-btn);border-radius:18px;font-weight:600}
.theme-sage .g-secondary{background:#fbfcf8;border:1.5px solid #d3ddc9;color:var(--g-accent);border-radius:18px}
.theme-sage .g-question{background:#fbfcf8;border:1px solid #dde3d6;border-radius:18px}
.theme-sage .g-done-title{font-weight:600}`,
  },
  {
    id: 'terracotta', name: 'Terracotta', occasion: 'wedding',
    swatch: ['#fbf1e8', '#b5623c', '#3d2a20'],
    display: FONTS.schoolbook,
    vars: { bg: '#fbf1e8', ink: '#3d2a20', body: '#5c4235', muted: '#96786a', line: '#ecd9c9', card: '#fffaf5', btn: '#b5623c', btnInk: '#fffaf5', glow: 'rgba(181,98,60,.24)', accent: '#b5623c', rec: '#a32c1c', errorBg: '#fbeee7', errorInk: '#8a2b18', radius: '18px' },
    art: artTerracotta(),
    decor: `<svg class="g-decor-svg" viewBox="0 0 400 130" aria-hidden="true">
      <g fill="none" stroke="#b5623c" stroke-opacity=".7" stroke-width="1.4">
        <path d="M140 126 V64 a60 60 0 0 1 120 0 V126"/>
        <path d="M158 126 V68 a42 42 0 0 1 84 0 V126"/>
        <circle cx="200" cy="60" r="13"/>
      </g>
      <g stroke="#b5623c" stroke-opacity=".45" stroke-width="1.2">
        <path d="M200 34 v-14"/><path d="M186 40 l-9 -9"/><path d="M214 40 l9 -9"/>
      </g></svg>`,
    rules: `
.theme-terracotta .g-head{padding-top:100px}
.theme-terracotta .g-title{font-family:var(--g-display);font-weight:600;font-size:clamp(27px,7.3vw,35px)}
.theme-terracotta .g-kicker{letter-spacing:.24em;text-transform:uppercase;font-size:10px;color:var(--g-accent)}
.theme-terracotta .g-welcome{font-size:16.5px}
.theme-terracotta .g-mic{background:linear-gradient(168deg,#c97347,#b5623c 60%,#9c4f2f);box-shadow:0 0 0 9px rgba(181,98,60,.08),0 18px 38px rgba(181,98,60,.28)}
.theme-terracotta .g-mic.is-recording{background:linear-gradient(168deg,#b5391f,#a32c1c)}
.theme-terracotta .g-primary{background:linear-gradient(168deg,#c97347,#b5623c);border-radius:999px;font-weight:600}
.theme-terracotta .g-secondary{background:#fffaf5;border:1.5px solid #e3c9b2;color:var(--g-accent);border-radius:999px}
.theme-terracotta .g-question{background:#fffaf5;border:1px solid #ecd9c9;border-radius:22px}
.theme-terracotta .g-done-title{font-weight:600}`,
  },
  {
    id: 'midnight', name: 'Midnight', occasion: 'wedding',
    swatch: ['#0d1526', '#c9a227', '#f4f1ea'],
    display: FONTS.palatino,
    vars: { bg: '#0d1526', ink: '#f4f1ea', body: '#c9c6bf', muted: '#8e97a8', line: '#233047', card: '#131d31', btn: '#c9a227', btnInk: '#151109', glow: 'rgba(201,162,39,.24)', accent: '#c9a227', rec: '#e5484d', errorBg: '#2a1620', errorInk: '#ffb4b8', radius: '8px' },
    art: artMidnight(),
    decor: `<svg class="g-decor-svg" viewBox="0 0 400 110" aria-hidden="true">
      <g stroke="#c9a227" stroke-opacity=".6" stroke-width="1">
        <path d="M60 92 L120 54 L168 74 L232 30 L292 62 L344 44" fill="none"/>
      </g>
      <g fill="#f4f1ea" opacity=".85">
        <circle cx="120" cy="54" r="2.6"/><circle cx="168" cy="74" r="2"/><circle cx="232" cy="30" r="3"/>
        <circle cx="292" cy="62" r="2.2"/><circle cx="344" cy="44" r="1.8"/><circle cx="60" cy="92" r="2"/>
      </g></svg>`,
    rules: `
.theme-midnight .g-head{padding-top:80px}
.theme-midnight .g-title{font-family:var(--g-display);font-weight:500;letter-spacing:.03em;font-size:clamp(26px,7vw,34px)}
.theme-midnight .g-kicker{letter-spacing:.3em;text-transform:uppercase;font-size:9.5px;color:var(--g-accent)}
.theme-midnight .g-welcome{font-family:var(--g-display);font-style:italic;font-size:17px;color:var(--g-body)}
.theme-midnight .g-mic{background:radial-gradient(circle at 50% 30%,#1b2740,#111a2c 70%);color:var(--g-accent);border:1px solid rgba(201,162,39,.55);box-shadow:0 0 40px rgba(201,162,39,.18),inset 0 0 0 8px rgba(201,162,39,.06)}
.theme-midnight .g-mic.is-recording{color:var(--g-rec);border-color:rgba(229,72,77,.7);box-shadow:0 0 40px rgba(229,72,77,.25)}
.theme-midnight .g-mic-label{letter-spacing:.18em;text-transform:uppercase;font-size:10.5px}
.theme-midnight .g-primary{background:var(--g-accent);color:#151109;border-radius:6px;letter-spacing:.1em;text-transform:uppercase;font-size:12.5px;font-weight:600}
.theme-midnight .g-secondary{background:transparent;border:1px solid #2f3d55;color:var(--g-body);border-radius:6px}
.theme-midnight .g-question{background:#111a2c;border:1px solid #233047;border-radius:8px}
.theme-midnight .g-timer{font-family:var(--g-display);color:var(--g-accent)}`,
  },
  {
    id: 'sunset', name: 'Sunset', occasion: 'birthday-adult',
    swatch: ['#fff1e6', '#ef6c3d', '#3a1f17'],
    display: FONTS.geometric,
    vars: { bg: '#fff1e6', ink: '#3a1f17', body: '#5e392c', muted: '#a1765f', line: '#f6d9c6', card: '#fff8f2', btn: '#ef6c3d', btnInk: '#fff', glow: 'rgba(239,108,61,.3)', accent: '#ef6c3d', rec: '#c2410c', errorBg: '#fdeee6', errorInk: '#8a3410', radius: '18px' },
    art: artSunset(),
    decor: '',
    rules: `
.theme-sunset .g-kicker{display:inline-block;background:rgba(255,255,255,.7);border:1px solid rgba(239,108,61,.35);color:#b8451f;border-radius:999px;padding:5px 12px;font-size:10px;font-weight:700;letter-spacing:.16em}
.theme-sunset .g-title{font-family:var(--g-display);font-weight:800;letter-spacing:-.015em;font-size:clamp(30px,8.4vw,40px);line-height:1.05}
.theme-sunset .g-welcome{font-size:17px;font-weight:500}
.theme-sunset .g-mic{background:linear-gradient(165deg,#ff8f5a,#ef6c3d 55%,#d9512a);box-shadow:0 0 0 10px rgba(255,255,255,.55),0 20px 44px rgba(239,108,61,.35)}
.theme-sunset .g-mic.is-recording{background:linear-gradient(165deg,#e8541f,#c2410c)}
.theme-sunset .g-mic-label{font-weight:800;font-size:16px}
.theme-sunset .g-primary{background:linear-gradient(165deg,#ff8a55,#ef6c3d);border-radius:999px;font-weight:800;font-size:16.5px;box-shadow:0 12px 26px rgba(239,108,61,.3)}
.theme-sunset .g-secondary{background:#fff8f2;border:2px solid #f3cdb4;color:#b8451f;border-radius:999px;font-weight:700}
.theme-sunset .g-question{background:#fff8f2;border:1px solid #f6d9c6;border-radius:20px}
.theme-sunset .g-done-title{font-weight:800}`,
  },
  {
    id: 'neon', name: 'Neon night', occasion: 'birthday-adult',
    swatch: ['#0a0714', '#d946ef', '#f6f2ff'],
    display: FONTS.geometric,
    vars: { bg: '#0a0714', ink: '#f6f2ff', body: '#cfc6e8', muted: '#8f86ab', line: '#2a2140', card: '#150e26', btn: '#d946ef', btnInk: '#ffffff', glow: 'rgba(217,70,239,.4)', accent: '#d946ef', rec: '#f43f5e', errorBg: '#26101f', errorInk: '#ffb3c8', radius: '22px' },
    art: artNeon(),
    decor: '',
    rules: `
.theme-neon .g-kicker{display:inline-block;border:1px solid rgba(217,70,239,.6);border-radius:999px;padding:5px 12px;color:#f0abfc;font-size:9.5px;letter-spacing:.28em;text-transform:uppercase;text-shadow:0 0 12px rgba(217,70,239,.8)}
.theme-neon .g-title{font-family:var(--g-display);font-weight:800;text-transform:uppercase;letter-spacing:.02em;font-size:clamp(26px,7.4vw,35px);color:#fff;text-shadow:0 0 18px rgba(217,70,239,.65),0 0 44px rgba(217,70,239,.35)}
.theme-neon .g-welcome{font-size:16.5px;color:var(--g-body)}
.theme-neon .g-mic{background:radial-gradient(circle at 50% 35%,#3b1155,#1b0a2c 72%);color:#f0abfc;border:1px solid rgba(217,70,239,.7);box-shadow:0 0 34px rgba(217,70,239,.55),inset 0 0 0 8px rgba(217,70,239,.08)}
.theme-neon .g-mic.is-recording{color:#ffb3c8;border-color:rgba(244,63,94,.85);box-shadow:0 0 40px rgba(244,63,94,.6)}
.theme-neon .g-mic-label{text-transform:uppercase;letter-spacing:.16em;font-size:11px;font-weight:700}
.theme-neon .g-primary{background:linear-gradient(120deg,#d946ef,#8b5cf6);border-radius:999px;font-weight:800;box-shadow:0 0 28px rgba(217,70,239,.5);letter-spacing:.02em}
.theme-neon .g-secondary{background:rgba(217,70,239,.08);border:1px solid rgba(217,70,239,.45);color:#f0abfc;border-radius:999px;font-weight:600}
.theme-neon .g-question{background:rgba(21,14,38,.9);border:1px solid rgba(217,70,239,.35);border-radius:20px}
.theme-neon .g-timer{color:#f0abfc;text-shadow:0 0 16px rgba(217,70,239,.7)}
.theme-neon .g-meter span{background:#d946ef;box-shadow:0 0 10px rgba(217,70,239,.8)}`,
  },
  {
    id: 'sky', name: 'Sky', occasion: 'birthday-kids',
    swatch: ['#eef7ff', '#2f80ed', '#102a43'],
    display: FONTS.geometric,
    vars: { bg: '#eef7ff', ink: '#102a43', body: '#33526f', muted: '#7593b0', line: '#d3e6f7', card: '#f8fcff', btn: '#2f80ed', btnInk: '#ffffff', glow: 'rgba(47,128,237,.28)', accent: '#2f80ed', rec: '#d64545', errorBg: '#fdecec', errorInk: '#8c2020', radius: '24px' },
    art: artSky(),
    decor: '',
    rules: `
.theme-sky .g-kicker{display:inline-block;background:#fff;border-radius:999px;padding:5px 12px;color:var(--g-accent);font-size:10px;font-weight:700;letter-spacing:.14em;box-shadow:0 4px 12px rgba(47,128,237,.16)}
.theme-sky .g-title{font-family:var(--g-display);font-weight:800;letter-spacing:-.01em;font-size:clamp(28px,8vw,38px)}
.theme-sky .g-welcome{font-size:16.5px;font-weight:500}
.theme-sky .g-mic{background:linear-gradient(165deg,#5aa2ff,#2f80ed 60%,#1e63c8);box-shadow:0 0 0 8px rgba(255,255,255,.9),0 18px 38px rgba(47,128,237,.32)}
.theme-sky .g-mic.is-recording{background:linear-gradient(165deg,#e26868,#d64545)}
.theme-sky .g-mic-label{font-weight:800;font-size:16px}
.theme-sky .g-primary{background:linear-gradient(165deg,#5aa2ff,#2f80ed);border-radius:999px;font-weight:800;font-size:16.5px}
.theme-sky .g-secondary{background:#fff;border:2px solid #cfe4fa;color:var(--g-accent);border-radius:999px;font-weight:700}
.theme-sky .g-question{background:#fff;border:1px solid #d9eaf9;border-radius:22px}
.theme-sky .g-done-title{font-weight:800}`,
  },
  {
    id: 'gala', name: 'Gala', occasion: 'corporate',
    swatch: ['#191a2b', '#8ea2ff', '#f2f1f8'],
    display: FONTS.schoolbook,
    vars: { bg: '#191a2b', ink: '#f2f1f8', body: '#c8c7d8', muted: '#8e8ea8', line: '#2d2e46', card: '#20213a', btn: '#8ea2ff', btnInk: '#12131f', glow: 'rgba(142,162,255,.28)', accent: '#8ea2ff', rec: '#e5484d', errorBg: '#261a2a', errorInk: '#ffb4c0', radius: '4px' },
    art: artGala(),
    decor: '',
    rules: `
.theme-gala .g-kicker{letter-spacing:.34em;text-transform:uppercase;font-size:9.5px;color:var(--g-accent)}
.theme-gala .g-title{font-family:var(--g-display);font-weight:500;letter-spacing:.015em;font-size:clamp(26px,7vw,34px)}
.theme-gala .g-welcome{font-family:var(--g-display);font-size:17px;color:var(--g-body)}
.theme-gala .g-mic{background:radial-gradient(circle at 50% 30%,#2a2c4a,#1b1c30 70%);color:var(--g-accent);border:1px solid rgba(142,162,255,.55);box-shadow:0 0 36px rgba(142,162,255,.25),inset 0 0 0 8px rgba(142,162,255,.06)}
.theme-gala .g-mic.is-recording{color:#ffb4c0;border-color:rgba(229,72,77,.7);box-shadow:0 0 36px rgba(229,72,77,.3)}
.theme-gala .g-mic-label{letter-spacing:.2em;text-transform:uppercase;font-size:10.5px}
.theme-gala .g-primary{background:var(--g-accent);color:#12131f;border-radius:3px;letter-spacing:.14em;text-transform:uppercase;font-size:12px;font-weight:600}
.theme-gala .g-secondary{background:transparent;border:1px solid #3a3b57;color:var(--g-body);border-radius:3px;letter-spacing:.1em;text-transform:uppercase;font-size:11.5px}
.theme-gala .g-question{background:#20213a;border:1px solid #2d2e46;border-radius:4px}
.theme-gala .g-timer{font-family:var(--g-display);color:var(--g-accent)}`,
  },
  {
    id: 'blacktie', name: 'Black tie', occasion: 'wedding',
    swatch: ['#0b0b0c', '#c9a86a', '#f6f3ea'],
    display: FONTS.palatino,
    vars: { bg: '#0b0b0c', ink: '#f6f3ea', body: '#d7d2c6', muted: '#9a9488', line: '#2b2b2c', card: '#141415', btn: '#c9a86a', btnInk: '#14110a', glow: 'rgba(201,168,106,.22)', accent: '#c9a86a', rec: '#c0392b', errorBg: '#241413', errorInk: '#eab3a7', radius: '2px' },
    art: artBlackTie(),
    decor: `<svg class="g-decor-svg" viewBox="0 0 400 120" aria-hidden="true">
      <g fill="none" stroke="#c9a86a" stroke-opacity=".55" stroke-width="1">
        <path d="M200 8 v26"/><path d="M170 34 q30 -22 60 0"/><circle cx="200" cy="58" r="4"/>
        <path d="M186 44 q-8 10 0 18"/><path d="M214 44 q8 10 0 18"/>
      </g></svg>`,
    rules: `
.theme-blacktie .g-head{padding-top:70px}
.theme-blacktie .g-title{font-family:var(--g-display);font-weight:400;text-transform:uppercase;letter-spacing:.13em;font-size:clamp(22px,6.2vw,28px);line-height:1.35}
.theme-blacktie .g-kicker,.theme-blacktie .g-q-label{letter-spacing:.34em;text-transform:uppercase;font-size:9.5px;color:var(--g-accent)}
.theme-blacktie .g-welcome{font-family:var(--g-display);font-style:italic;font-size:17px;color:var(--g-body)}
.theme-blacktie .g-mic{border:1px solid var(--g-accent);background:transparent;color:var(--g-accent);box-shadow:inset 0 0 0 6px rgba(201,168,106,.07),0 0 0 1px rgba(201,168,106,.25),0 18px 44px rgba(0,0,0,.55)}
.theme-blacktie .g-mic.is-recording{background:transparent;border-color:var(--g-rec);color:var(--g-rec);box-shadow:inset 0 0 0 6px rgba(192,57,43,.1)}
.theme-blacktie .g-mic-label{letter-spacing:.24em;text-transform:uppercase;font-size:10px;font-weight:500}
.theme-blacktie .g-primary{background:var(--g-accent);color:#14110a;border-radius:2px;text-transform:uppercase;letter-spacing:.18em;font-size:12px;padding:16px 20px}
.theme-blacktie .g-secondary{background:transparent;border:1px solid #3a3a3c;color:var(--g-body);border-radius:2px;text-transform:uppercase;letter-spacing:.16em;font-size:11.5px}
.theme-blacktie .g-question,.theme-blacktie .g-error{border-radius:2px;border-color:#2f2f31}
.theme-blacktie .g-timer{font-family:var(--g-display);letter-spacing:.06em}
.theme-blacktie .g-meter span{background:var(--g-accent);border-radius:0}`,
  },
  {
    id: 'candy', name: 'Candy', occasion: 'birthday-kids',
    swatch: ['#fff0f6', '#ff5c8a', '#4a1d33'],
    display: FONTS.geometric,
    vars: { bg: '#fff0f6', ink: '#4a1d33', body: '#713a54', muted: '#a3748c', line: '#fbd3e3', card: '#fff7fb', btn: '#ff5c8a', btnInk: '#ffffff', glow: 'rgba(255,92,138,.35)', accent: '#ff5c8a', rec: '#e11d48', errorBg: '#fdeaf1', errorInk: '#8d1236', radius: '26px' },
    art: artCandy(),
    decor: `<svg class="g-decor-svg" viewBox="0 0 400 150" aria-hidden="true">
      <g>
        <ellipse cx="90" cy="42" rx="30" ry="38" fill="#ff5c8a" opacity=".85"/>
        <path d="M90 80 l-8 30 h16 z" fill="#ff5c8a" opacity=".6"/>
        <ellipse cx="200" cy="30" rx="34" ry="42" fill="#ffc93c" opacity=".85"/>
        <path d="M200 72 l-8 32 h16 z" fill="#ffc93c" opacity=".6"/>
        <ellipse cx="312" cy="46" rx="28" ry="36" fill="#b892ff" opacity=".85"/>
        <path d="M312 82 l-8 28 h16 z" fill="#b892ff" opacity=".6"/>
        <path d="M60 40 q20 -10 40 0" stroke="#ff8fb2" stroke-width="2" fill="none" opacity=".7"/>
        <path d="M170 28 q20 -10 40 0" stroke="#ffd66b" stroke-width="2" fill="none" opacity=".7"/>
        <path d="M282 44 q20 -10 40 0" stroke="#cbb0ff" stroke-width="2" fill="none" opacity=".7"/>
      </g></svg>`,
    rules: `
.theme-candy .g-head{padding-top:150px}
.theme-candy .g-title{font-family:var(--g-display);font-weight:800;letter-spacing:-.01em;font-size:clamp(28px,8vw,38px);color:var(--g-ink)}
.theme-candy .g-kicker{display:inline-block;background:#fff;color:var(--g-accent);border-radius:999px;padding:5px 12px;font-size:10.5px;font-weight:700;letter-spacing:.14em;box-shadow:0 4px 12px rgba(255,92,138,.18)}
.theme-candy .g-welcome{font-size:16.5px;font-weight:500}
.theme-candy .g-mic{background:linear-gradient(160deg,#ff8fb2,#ff5c8a 60%,#ff3d73);box-shadow:0 0 0 7px #fff,0 16px 34px rgba(255,92,138,.45)}
.theme-candy .g-mic.is-recording{background:linear-gradient(160deg,#ff6b81,#e11d48)}
.theme-candy .g-mic-label{font-weight:700;font-size:16px}
.theme-candy .g-primary{background:linear-gradient(160deg,#ff7aa4,#ff4f86);border:3px solid #fff;border-radius:999px;box-shadow:0 10px 24px rgba(255,92,138,.35);font-weight:800;font-size:17px}
.theme-candy .g-secondary{background:#fff;border:2px solid #ffd0e0;color:var(--g-accent);border-radius:999px;font-weight:700}
.theme-candy .g-question{background:#fff;border:2px dashed #ffc2da;border-radius:22px}
.theme-candy .g-done-title{font-weight:800}
.theme-candy .g-timer{font-weight:800;color:var(--g-accent)}`,
  },
  {
    id: 'corporate', name: 'Corporate', occasion: 'corporate',
    swatch: ['#ffffff', '#1f5eff', '#101828'],
    display: FONTS.humanist,
    vars: { bg: '#ffffff', ink: '#101828', body: '#3f4a5a', muted: '#8a94a6', line: '#e4e8ef', card: '#f8fafc', btn: '#1f5eff', btnInk: '#ffffff', glow: 'rgba(31,94,255,.2)', accent: '#1f5eff', rec: '#d92d20', errorBg: '#fef3f2', errorInk: '#912018', radius: '8px' },
    art: artCorporate(),
    decor: '',
    rules: `
.theme-corporate .g-kicker{display:flex;align-items:center;gap:10px;letter-spacing:.22em;text-transform:uppercase;font-size:10.5px;font-weight:700;color:var(--g-accent)}
.theme-corporate .g-kicker::after{content:'';flex:1;height:1px;background:var(--g-line)}
.theme-corporate .g-title{font-weight:650;letter-spacing:-.018em;font-size:clamp(26px,7vw,34px)}
.theme-corporate .g-welcome{font-size:16px;max-width:40ch}
.theme-corporate .g-mic{background:var(--g-btn);box-shadow:0 0 0 10px rgba(31,94,255,.07),0 14px 30px rgba(31,94,255,.28)}
.theme-corporate .g-mic-label{font-weight:600;letter-spacing:.01em}
.theme-corporate .g-primary{display:flex;align-items:center;justify-content:center;gap:8px;font-weight:600}
.theme-corporate .g-primary::after{content:'→';font-weight:400}
.theme-corporate .g-secondary{background:#fff;border:1px solid var(--g-line);color:var(--g-ink);font-weight:600}
.theme-corporate .g-question{background:var(--g-card);border:1px solid var(--g-line);border-left:3px solid var(--g-accent);border-radius:4px}
.theme-corporate .g-foot{border-top:1px solid var(--g-line)}
.theme-corporate .g-timer{font-variant-numeric:tabular-nums;font-weight:600}`,
  },
];

const byId = new Map(THEMES.map((t) => [t.id, t]));

function varsCss(t) {
  const v = t.vars;
  return `--g-bg:${v.bg};--g-ink:${v.ink};--g-body:${v.body};--g-muted:${v.muted};--g-line:${v.line};--g-card:${v.card};--g-btn:${v.btn};--g-btn-ink:${v.btnInk};--g-glow:${v.glow};--g-accent:${v.accent};--g-rec:${v.rec};--g-error-bg:${v.errorBg};--g-error-ink:${v.errorInk};--g-radius:${v.radius};--g-display:${t.display}`;
}

function css() {
  const parts = ['/* generated from lib/themes.js — edit the bundle, not this file */'];
  for (const t of THEMES) {
    parts.push(`.theme-${t.id}{${varsCss(t)}}`);
    parts.push(`.theme-${t.id}{background-color:var(--g-bg);color:var(--g-ink)}`);
    parts.push(`.theme-${t.id} .g-art{background-image:url("/assets/theme-art/${t.id}.svg")}`);
    if (t.rules) parts.push(t.rules.trim());
  }
  return parts.join('\n') + '\n';
}

function artSvg(id) {
  const t = byId.get(id);
  return t ? t.art : null;
}

function list() {
  return THEMES.map((t) => ({
    id: t.id, name: t.name, occasion: t.occasion, swatch: t.swatch,
    display: t.display, artUrl: `/assets/theme-art/${t.id}.svg`,
    decor: t.decor || '',
  }));
}

module.exports = { THEMES, byId, css, artSvg, list, FONTS };
