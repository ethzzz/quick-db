import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const sharedOptions = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  external: [
    'electron',
    'node:sqlite',
    'mysql2',
    'mysql2/promise',
    'ioredis',
    'pg',
    'ssh2',
    'electron-updater',
  ],
  alias: {
    '@shared': path.resolve(root, 'src/shared'),
    '@main': path.resolve(root, 'src/main'),
  },
};

export async function buildElectron() {
  await Promise.all([
    build({
      ...sharedOptions,
      entryPoints: [path.resolve(root, 'src/main/index.ts')],
      outfile: path.resolve(root, 'dist-electron/main/index.cjs'),
    }),
    build({
      ...sharedOptions,
      entryPoints: [path.resolve(root, 'src/preload/index.ts')],
      outfile: path.resolve(root, 'dist-electron/preload/index.cjs'),
    }),
  ]);
  console.log('[electron] built main and preload bundles');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildElectron().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
