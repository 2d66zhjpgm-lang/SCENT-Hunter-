// Generates the app icon, maskable icon, Apple touch icon and iPhone launch screens from SVG.
// Run: node scripts/make-icons.mjs
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

mkdirSync('public/icons', { recursive: true });
mkdirSync('public/splash', { recursive: true });

// Minimal white perfume bottle inside a thin "scope" ring, on pure black.
const glyph = (s = 1) => `
  <g transform="scale(${s})" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="256" cy="256" r="168" stroke-width="6" opacity=".55"/>
    <line x1="256" y1="64" x2="256" y2="100" stroke-width="6" opacity=".55"/>
    <line x1="256" y1="412" x2="256" y2="448" stroke-width="6" opacity=".55"/>
    <line x1="64" y1="256" x2="100" y2="256" stroke-width="6" opacity=".55"/>
    <line x1="412" y1="256" x2="448" y2="256" stroke-width="6" opacity=".55"/>
    <rect x="226" y="140" width="60" height="34" rx="6" fill="#fff" stroke="none"/>
    <rect x="240" y="174" width="32" height="20" fill="#fff" stroke="none"/>
    <rect x="186" y="194" width="140" height="160" rx="22" stroke-width="12"/>
    <line x1="206" y1="290" x2="306" y2="290" stroke-width="6" opacity=".7"/>
  </g>`;

const icon = (pad = 0) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#000"/>
  <g transform="translate(${pad} ${pad}) scale(${(512 - 2 * pad) / 512})">${glyph()}</g></svg>`);

await sharp(icon(0)).resize(512).png().toFile('public/icons/icon-512.png');
await sharp(icon(0)).resize(192).png().toFile('public/icons/icon-192.png');
await sharp(icon(56)).resize(512).png().toFile('public/icons/icon-maskable-512.png');
await sharp(icon(10)).resize(180).png().toFile('public/icons/apple-touch-icon.png');
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${glyph()}</svg>`)).resize(96).png().toFile('public/icons/badge-96.png');

for (const [w, h] of [[1206, 2622], [1320, 2868], [1260, 2736], [1179, 2556]]) {
  const g = w * 0.36; // glyph size
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="${w}" height="${h}" fill="#000"/>
    <g transform="translate(${(w - g) / 2} ${h * 0.4 - g / 2}) scale(${g / 512})">${glyph()}</g>
    <text x="${w / 2}" y="${h * 0.4 + g / 2 + 120}" fill="#fff" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="300"
      font-size="${w * 0.058}" letter-spacing="${w * 0.022}" text-anchor="middle">SCENT HUNTER</text>
    <text x="${w / 2}" y="${h * 0.4 + g / 2 + 200}" fill="#8e8e93" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="400"
      font-size="${w * 0.026}" letter-spacing="${w * 0.006}" text-anchor="middle">every bottle, every shop, one price</text>
  </svg>`;
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(`public/splash/splash-${w}x${h}.png`);
}
console.log('icons + splash generated');
