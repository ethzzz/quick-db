import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

function getNodeModulePkg(id: string): string | null {
  const normalized = id.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/node_modules/');
  if (idx === -1) return null;
  const sub = normalized.slice(idx + '/node_modules/'.length);
  if (sub.startsWith('@')) {
    const parts = sub.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
  }
  return sub.split('/')[0] || null;
}

export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@renderer': path.resolve(__dirname, 'src/renderer'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const pkg = getNodeModulePkg(id);
          if (!pkg) return undefined;
          if (pkg === 'react' || pkg === 'react-dom' || pkg === 'scheduler' || pkg === 'zustand') {
            return 'vendor-react';
          }
          if (pkg === '@ant-design/icons' || pkg === '@ant-design/icons-svg') {
            return 'vendor-icons';
          }
          if (
            pkg === 'antd' ||
            pkg === '@ant-design/cssinjs' ||
            pkg === '@ant-design/cssinjs-utils' ||
            pkg === '@ant-design/react-slick'
          ) {
            return 'vendor-antd';
          }
          if (pkg.startsWith('rc-') || pkg.startsWith('@rc-component/')) {
            return 'vendor-rc';
          }
          return 'vendor-utils';
        },
      },
    },
  },
});
