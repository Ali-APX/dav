import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDirectory = path.join(projectRoot, 'node_modules', 'vazir-font', 'dist');
const destinationDirectory = path.join(projectRoot, 'public', 'fonts');

const requiredFonts = [
  'Vazir-Regular.woff2',
  'Vazir-Medium.woff2',
  'Vazir-Bold.woff2',
  'Vazir-Black.woff2'
];

if (!fs.existsSync(sourceDirectory)) {
  console.error('Vazir font package was not found. Run npm install and try again.');
  process.exit(1);
}

fs.mkdirSync(destinationDirectory, { recursive: true });
const availableFonts = new Set(fs.readdirSync(sourceDirectory));
const copied = [];

for (const fontName of requiredFonts) {
  if (!availableFonts.has(fontName)) continue;
  fs.copyFileSync(path.join(sourceDirectory, fontName), path.join(destinationDirectory, fontName));
  copied.push(fontName);
}

if (!availableFonts.has('Vazir-Regular.woff2') || !availableFonts.has('Vazir-Bold.woff2')) {
  console.error('The installed Vazir package is missing its regular or bold WOFF2 font file.');
  process.exit(1);
}

const licenseCandidates = ['OFL.txt', 'LICENSE'];
for (const licenseName of licenseCandidates) {
  const licensePath = path.join(projectRoot, 'node_modules', 'vazir-font', licenseName);
  if (fs.existsSync(licensePath)) {
    fs.copyFileSync(licensePath, path.join(destinationDirectory, 'LICENSE.txt'));
    break;
  }
}

console.log(`Copied ${copied.length} Vazir font files into public/fonts.`);
