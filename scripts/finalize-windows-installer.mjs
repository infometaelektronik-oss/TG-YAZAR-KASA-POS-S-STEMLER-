import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = (process.env.TG_POS_APP_VERSION || pkg.version || '1.0.0').replace(/^v/i, '');
const releaseDir = path.join(root, 'release');
const installerDistDir = path.join(root, 'installer', 'dist');
const setupFilename = `TG-POS-${version}-win-x64-setup.exe`;
const distSetupPath = path.join(installerDistDir, setupFilename);
const setupPath = path.join(releaseDir, setupFilename);
const latestYmlPath = path.join(releaseDir, 'latest.yml');

fs.mkdirSync(releaseDir, { recursive: true });
if (fs.existsSync(distSetupPath)) {
  fs.copyFileSync(distSetupPath, setupPath);
}

if (!fs.existsSync(setupPath)) {
  console.warn(`[finalize-installer] ${setupFilename} not found; leaving latest.yml unchanged.`);
  process.exit(0);
}

const bytes = fs.readFileSync(setupPath);
const sha512 = crypto.createHash('sha512').update(bytes).digest('base64');
const size = bytes.length;
const releaseDate = new Date().toISOString();

const latestYml = [
  `version: ${version}`,
  `files:`,
  `  - url: ${setupFilename}`,
  `    sha512: ${sha512}`,
  `    size: ${size}`,
  `path: ${setupFilename}`,
  `sha512: ${sha512}`,
  `releaseDate: '${releaseDate}'`,
  '',
].join('\n');

fs.writeFileSync(latestYmlPath, latestYml, 'utf8');
console.log(`[finalize-installer] Updated release/latest.yml for ${setupFilename} (${(size / (1024 * 1024)).toFixed(2)} MB).`);
