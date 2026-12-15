import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
const outDir = path.resolve(root, 'dist-server');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

const commonOptions = {
  entryPoints: [path.resolve(root, 'server.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  sourcemap: false,
  minify: false,
  logLevel: 'info',
  external: [
    'vite',
    'electron',
    'better-sqlite3',
    'fsevents',
    'node:*',
  ],
  define: {
    'import.meta.url': '""',
  },
};

async function run() {
  // Primary modern bundle (Node 22 / Electron 35+ / Plan C portable)
  await build({
    ...commonOptions,
    target: 'node22',
    outfile: path.join(outDir, 'server.cjs'),
  });

  // Legacy Windows 7 / Electron 22 bundle (Node 16 target + better-sqlite3 fallback)
  await build({
    ...commonOptions,
    target: 'node16',
    outfile: path.join(outDir, 'server-legacy.cjs'),
  });

  console.log('[build-server] Built dist-server/server.cjs (Node 22) and dist-server/server-legacy.cjs (Node 16 / Win7 Legacy).');
}

run().catch((err) => {
  console.error('[build-server] Failed:', err);
  process.exit(1);
});
