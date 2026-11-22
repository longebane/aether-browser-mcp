import { readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = resolve(__dirname, '..');

const pkg = JSON.parse(readFileSync(resolve(projectRoot, 'package.json'), 'utf-8'));
const version = pkg.version;

if (!version) {
  console.error('Could not read version from package.json');
  process.exit(1);
}

for (const relPath of ['extension/manifest.json', 'extension/manifest.firefox.json']) {
  const fullPath = resolve(projectRoot, relPath);
  const manifest = JSON.parse(readFileSync(fullPath, 'utf-8'));
  manifest.version = version;
  writeFileSync(fullPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
  console.log(`Synced ${relPath} -> v${version}`);
}
