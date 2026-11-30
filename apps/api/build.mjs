/** Bundles the API with esbuild. SWC handles decorators, because NestJS reads their metadata. */
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { transform } from '@swc/core';
import esbuild from 'esbuild';

const root = path.resolve(import.meta.dirname, '../..');
const watch = process.argv.includes('--watch');

const swcDecorators = {
  name: 'swc-decorators',
  setup(build) {
    build.onLoad({ filter: /\.ts$/ }, async ({ path: file }) => {
      const source = await readFile(file, 'utf8');
      if (!/^\s*@\w+/m.test(source)) return undefined;
      const { code } = await transform(source, {
        filename: file,
        sourceMaps: 'inline',
        module: { type: 'es6' },
        jsc: {
          target: 'es2022',
          keepClassNames: true,
          parser: { syntax: 'typescript', decorators: true },
          transform: { legacyDecorator: true, decoratorMetadata: true },
        },
      });
      return { contents: code, loader: 'js' };
    });
  },
};

let child;
const restart = {
  name: 'restart',
  setup(build) {
    build.onEnd(({ errors }) => {
      if (errors.length) return;
      child?.kill('SIGTERM');
      child = spawn(
        process.execPath,
        ['--enable-source-maps', '--env-file-if-exists=.env.local', 'apps/api/dist/main.js'],
        { cwd: root, stdio: 'inherit' },
      );
    });
  },
};

const options = {
  absWorkingDir: root,
  entryPoints: [
    'apps/api/src/main.ts',
    'apps/api/src/worker.ts',
    'apps/api/src/generate-schema.ts',
    'libs/db/src/cli.ts',
  ],
  entryNames: '[name]',
  outdir: 'apps/api/dist',
  bundle: true,
  splitting: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  sourcemap: true,
  tsconfig: 'tsconfig.base.json',
  logLevel: 'info',
  plugins: [swcDecorators, ...(watch ? [restart] : [])],
};

if (watch) await (await esbuild.context(options)).watch();
else await esbuild.build(options);
