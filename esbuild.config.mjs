import { build } from 'esbuild';
await build({ entryPoints: ['core/index.ts'], bundle: true, platform: 'node', target: 'node22', format: 'esm', outfile: 'dist/index.js', sourcemap: true });
