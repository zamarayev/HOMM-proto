import { cpSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

for (const entry of ['index.html', 'manifest.json', 'sw.js', 'icons', 'src']) {
  cpSync(path.join(rootDir, entry), path.join(distDir, entry), { recursive: true });
}

cpSync(path.join(rootDir, 'public', 'assets'), path.join(distDir, 'assets'), { recursive: true });
