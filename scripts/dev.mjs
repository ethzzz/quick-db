import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildElectron } from './build-electron.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

async function startDev() {
  await buildElectron();

  const viteServer = await createServer({
    root,
    configFile: path.resolve(root, 'vite.config.ts'),
  });
  await viteServer.listen();
  const address = viteServer.resolvedUrls?.local?.[0] ?? 'http://localhost:5173/';
  console.log(`[vite] renderer ready at ${address}`);

  const electronBinary = require('electron');

  const child = spawn(String(electronBinary), ['.'], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: address,
    },
  });

  child.on('exit', async (code) => {
    await viteServer.close();
    process.exit(code ?? 0);
  });
}

startDev().catch((err) => {
  console.error(err);
  process.exit(1);
});
