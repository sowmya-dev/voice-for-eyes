// Sets up a fake browser (happy-dom) with the real page skeleton, and loads the React UI into it.
// Import this first in a component test: React and Testing Library need `document` before they load.
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { build } from 'esbuild';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

GlobalRegistrator.register();
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

export const strings = JSON.parse(readFileSync(new URL(import.meta.resolve('voai-core/strings.json')), 'utf8'));

// The page's own body, so the regions the UI mounts into and the live regions are the real ones.
export const resetPage = () => {
  const body = readFileSync(path.join(root, 'index.html'), 'utf8').match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
  document.body.innerHTML = body;
};

// Inside node_modules so the bundle can find the real packages; it is ignored by git.
const out = path.join(root, 'node_modules/.cache/voai-ui-test');
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [path.join(root, 'test/fixtures/ui-entry.js')], outfile: path.join(out, 'ui.mjs'), bundle: true, format: 'esm', platform: 'node',
  jsx: 'automatic', charset: 'utf8', logLevel: 'silent', define: { 'process.env.NODE_ENV': '"development"' },
  // Real Node packages stay outside so there is one copy of React; the app's own files are bundled.
  packages: 'external',
});
export const ui = await import(pathToFileURL(path.join(out, 'ui.mjs')).href);
export const { render, screen, cleanup, act, fireEvent } = await import('@testing-library/react');

// A View with the screen's fields, from the contract's blank one.
export const { blankView } = await import('voai-core/contract.js');
export const viewOf = (fields) => ({ ...blankView('en'), ...fields });
export const uiOf = (fields = {}) => ({
  settings: { speechRate: 1, cloudHelp: false, alwaysListening: true, torchAtStart: false },
  panel: 'answer', muted: false, torchOn: false, partial: '', keyNotSet: false, notices: [], cameraState: 'off', banner: null, health: {}, ...fields,
});
