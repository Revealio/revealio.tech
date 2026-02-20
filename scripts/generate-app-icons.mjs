#!/usr/bin/env node
/**
 * Génère les icônes de l'app mobile (Expo) depuis public/img/logo.png
 * Logo centré sur fond noir, rotation et proportions conservées.
 * Usage: node scripts/generate-app-icons.mjs (ou npm run generate-app-icons)
 */
import sharp from 'sharp';
import { mkdirSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'public', 'img', 'logo.png');
const OUT_DIR = join(ROOT, 'mobile', 'assets');
const BG_BLACK = '#000000';
/** Remplir le cadre : le logo est agrandi pour que sa plus petite dimension = size (centre rogné). */
const FILL_FRAME = true;

const SIZES = [
  { name: 'icon.png', size: 1024 },
  { name: 'adaptive-icon.png', size: 1024 },
  { name: 'splash-icon.png', size: 1024 },
  { name: 'favicon.png', size: 48 },
];

async function generateIcon(size) {
  const meta = await sharp(SRC).metadata();
  const w = meta.width || 1;
  const h = meta.height || 1;
  const scale = FILL_FRAME
    ? size / Math.min(w, h)
    : Math.min(size / w, size / h);
  const w2 = Math.round(w * scale);
  const h2 = Math.round(h * scale);
  const left = Math.round((w2 - size) / 2);
  const top = Math.round((h2 - size) / 2);

  const resizedLogo = await sharp(SRC)
    .resize(w2, h2)
    .png()
    .toBuffer();

  const extracted = await sharp(resizedLogo)
    .extract({ left: Math.max(0, left), top: Math.max(0, top), width: size, height: size })
    .png()
    .toBuffer();

  const blackBg = await sharp({
    create: { width: size, height: size, channels: 4, background: BG_BLACK },
  })
    .png()
    .toBuffer();

  const composed = await sharp(blackBg)
    .composite([{ input: extracted, left: 0, top: 0 }])
    .flatten({ background: BG_BLACK })
    .png()
    .toBuffer();

  return composed;
}

async function main() {
  if (!existsSync(SRC)) {
    console.error('Logo introuvable:', SRC);
    process.exit(1);
  }
  if (!existsSync(OUT_DIR)) {
    mkdirSync(OUT_DIR, { recursive: true });
  }

  for (const { name, size } of SIZES) {
    const outPath = join(OUT_DIR, name);
    const buffer = await generateIcon(size);
    await sharp(buffer).flatten({ background: BG_BLACK }).png().toFile(outPath);
    console.log('Généré:', name, `${size}x${size} (logo centré, fond noir)`);
  }

  console.log('Terminé. Assets dans mobile/assets/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
