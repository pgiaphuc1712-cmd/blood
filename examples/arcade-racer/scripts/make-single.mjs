// Builds sunset-apex.html: a fully self-contained single file with the
// bundled JS inlined into dist/index.html. No server needed — just open it
// in a browser (double-click works). Google Fonts are still linked and fall
// back to system fonts when offline; everything else is inline/procedural.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const assets = readdirSync('dist/assets').filter((f) => f.endsWith('.js'));
if (assets.length !== 1) throw new Error(`expected exactly 1 JS asset in dist/assets, got ${assets.length}: ${assets.join(', ')}`);

let html = readFileSync('dist/index.html', 'utf8');
const js = readFileSync(`dist/assets/${assets[0]}`, 'utf8');

// In an inline <script>, the literal sequence "</script" would end the
// element early. Escape it — in JS strings/regexes <\/script is identical.
const safe = js.replace(/<\/script/gi, '<\\/script');

const esc = assets[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tag = new RegExp(`<script type="module"[^>]*src="[^"]*${esc}"[^>]*></script>`);
if (!tag.test(html)) throw new Error(`script tag for ${assets[0]} not found in dist/index.html`);

html = html.replace(tag, () => `<script type="module">\n/* Sunset Apex bundle (three.js + game) — inlined by scripts/make-single.mjs */\n${safe}\n</script>`);
html = html.replace(/<link[^>]*rel="modulepreload"[^>]*>\n?/g, '');
html = html.replace(
  '</head>',
  '<!-- Sunset Apex — single-file build. Open this file directly in a browser; no server needed.\n'
  + '     Regenerate with: npm run single  (runs the production build, then this script).\n'
  + '     Fonts load from Google Fonts when online and fall back gracefully offline. -->\n</head>'
);

writeFileSync('sunset-apex.html', html);
const kb = (html.length / 1024).toFixed(0);
console.log(`wrote sunset-apex.html (${kb} KB) from dist/assets/${assets[0]}`);
