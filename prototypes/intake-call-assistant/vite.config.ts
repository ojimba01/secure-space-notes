// The intake call assistant prototype, over a made-up call. Nothing reaches
// the database: the prototype never imports the database client.
//   npx vite --config prototypes/intake-call-assistant/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';

const repo = path.resolve(__dirname, '../..');

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  resolve: { alias: [{ find: '@', replacement: path.join(repo, 'src') }] },
  css: { postcss: repo },
  server: { port: 5199, strictPort: true, fs: { allow: [repo] } },
});
