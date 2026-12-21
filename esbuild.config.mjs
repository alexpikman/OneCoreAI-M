import { build } from 'esbuild';

await build({
  entryPoints: {
    'index': 'core/index.ts',
    'servers/all': 'servers/all.ts',
    'servers/hub/index': 'servers/hub/index.ts',
    'servers/main/index': 'servers/main/index.ts',
    'servers/builder/index': 'servers/builder/index.ts',
    'servers/runtime/index': 'servers/runtime/index.ts',
    'servers/preview-proxy/index': 'servers/preview-proxy/index.ts',
  },
  bundle: true,
  splitting: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outdir: 'dist',
  sourcemap: true,
});
