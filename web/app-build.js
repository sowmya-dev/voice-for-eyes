// Bundles the app's own JavaScript (React screens included) into minified files and measures the first load.
// The first load is the entry plus the files it imports at start-up, gzipped at level 1, which is what nginx's `gzip on` uses. Later-loaded files are not counted.
import { build } from 'esbuild';
import { cp, mkdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

export async function buildApp(outdir) {
  const { metafile } = await build({
    entryPoints: ['js/app.js'], outdir, bundle: true, minify: true, splitting: true, format: 'esm', target: 'esnext', platform: 'browser',
    jsx: 'automatic', charset: 'utf8', metafile: true, legalComments: 'none', logLevel: 'warning',
    define: { 'process.env.NODE_ENV': '"production"' },
    // The OCR bundle and the workers are built separately and loaded from the server at run time.
    external: ['/vendor/*'],
  });
  // Loaded by a fixed path in the audio thread (io/stt.js), so it is copied as it is, not bundled.
  await mkdir(`${outdir}/io`, { recursive: true });
  await cp('js/io/pcm-worklet.js', `${outdir}/io/pcm-worklet.js`);
  const outputs = Object.keys(metafile.outputs);
  const entry = outputs.find((file) => metafile.outputs[file].entryPoint === 'js/app.js');
  const closure = new Set();
  const visit = (file) => {
    if (closure.has(file)) return;
    closure.add(file);
    for (const dep of metafile.outputs[file].imports) if (dep.kind === 'import-statement' && !dep.external) visit(dep.path);
  };
  visit(entry);
  let firstLoadGzipBytes = 0;
  for (const file of closure) firstLoadGzipBytes += gzipSync(await readFile(path.resolve(file)), { level: 1 }).length;
  return { firstLoadGzipBytes, files: outputs.length };
}

export async function checkBudget(measured) {
  const { firstLoadGzipBytes: budget } = JSON.parse(await readFile(new URL('./size-budget.json', import.meta.url)));
  if (measured > budget) throw new Error(`First-load JavaScript is ${measured} bytes gzipped; the budget is ${budget} (${measured - budget} over)`);
  return budget;
}
