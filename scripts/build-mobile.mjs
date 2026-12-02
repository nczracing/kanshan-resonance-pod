import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.join(root, 'mobile-dist');
const scratch = path.join(root, '.mobile-build');
const seed = path.join(scratch, 'demo-seed.json');
const assets = path.join(root, 'public/assets/kanshan');
const gifs = (await readdir(assets)).filter((name) => /^(greeting|idle|sleepy|confused|typing|dribbling)\.gif$/.test(name));
const placeholders = (await readdir(path.join(assets, 'placeholders')))
  .filter((name) => name.endsWith('.svg')).map((name) => `placeholders/${name}`);

function runNode(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`构建步骤失败（${result.status}）：${script}`);
}

await mkdir(scratch, { recursive: true });
await mkdir(out, { recursive: true });
runNode('node_modules/tsx/dist/cli.mjs', ['scripts/export-mobile-demo.ts', seed]);
const cssPath = path.join(scratch, 'app.css');
runNode('node_modules/tailwindcss/lib/cli.js', ['-i', 'src/app/globals.css', '-o', cssPath, '--minify']);
const options = {
  absWorkingDir: root,
  entryPoints: ['src/mobile/entry.tsx'],
  outdir: out,
  bundle: true,
  minify: true,
  target: ['chrome89', 'safari15'],
  legalComments: 'linked',
  define: {
    'process.env.NODE_ENV': '"production"',
    KANSHAN_BUNDLED_GIFS: JSON.stringify(gifs),
    KANSHAN_INLINE_ASSETS: '{}',
  },
  plugins: [{
    name: 'mobile-demo-seed',
    setup(build) {
      build.onResolve({ filter: /^virtual:kanshan-demo-seed$/ }, () => ({ path: seed }));
    },
  }],
};
const bundle = await build({ ...options, format: 'esm', splitting: true, write: false });
// Remove generated chunks from earlier builds before copying the new package.
const previous = await readdir(out, { withFileTypes: true });
await Promise.all(previous.filter((file) => file.isFile() && /\.js(?:\.LEGAL\.txt)?$/.test(file.name))
  .map((file) => unlink(path.join(out, file.name))));
await Promise.all(bundle.outputFiles.map((file) => writeFile(file.path, file.contents)));
const bundledAssets = path.join(out, 'assets/kanshan');
const files = [...placeholders, ...gifs];
await mkdir(path.join(bundledAssets, 'placeholders'), { recursive: true });
const oldAssets = await readdir(bundledAssets, { withFileTypes: true });
await Promise.all(oldAssets.filter((file) => file.isFile() && file.name.endsWith('.gif') && !gifs.includes(file.name))
  .map((file) => unlink(path.join(bundledAssets, file.name))));
await Promise.all(files.map((name) => copyFile(path.join(assets, name), path.join(bundledAssets, name))));
const htmlPath = path.join(root, 'src/mobile/index.html');
await Promise.all([
  copyFile(htmlPath, path.join(out, 'index.html')),
  copyFile(cssPath, path.join(out, 'app.css')),
]);
console.log(`移动版 Web 构建完成：${out}`);

if (process.argv.includes('--html')) {
  const inlineAssets = Object.fromEntries(await Promise.all(files.map(async (name) => {
    const mime = name.endsWith('.gif') ? 'image/gif' : 'image/svg+xml';
    const data = await readFile(path.join(assets, name));
    return [`/assets/kanshan/${name}`, `data:${mime};base64,${data.toString('base64')}`];
  })));
  const inlineBundle = await build({
    ...options, format: 'iife', write: false, legalComments: 'eof',
    define: { ...options.define, KANSHAN_INLINE_ASSETS: JSON.stringify(inlineAssets) },
  });
  const [html, css] = await Promise.all([readFile(htmlPath, 'utf8'), readFile(cssPath, 'utf8')]);
  const preview = html
    .replace('./assets/kanshan/placeholders/idle.svg', () => inlineAssets['/assets/kanshan/placeholders/idle.svg'])
    .replace('<link rel="stylesheet" href="./app.css">', () => `<style>${css}</style>`)
    .replace('<script type="module" src="./entry.js"></script>', () =>
      `<script>${inlineBundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
  await writeFile(path.join(root, 'mobile-preview.html'), preview);
}
