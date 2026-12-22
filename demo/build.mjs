// Baut die Browser-Demo als EINE eigenständige HTML-Datei: demo/dist/index.html
// Aufruf: npm run build:demo
//
// Die Demo enthält den echten Server-Code aus src/ und eine SQLite-Datenbank
// als WebAssembly (sql.js). Daten bleiben im localStorage des Browsers.

import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const read = (p) => readFile(path.join(root, p), 'utf8');

// Node-Module und Pakete, die im Browser durch kleine Nachbauten ersetzt werden
const shims = {
  'better-sqlite3': path.join(here, 'shims/better-sqlite3.js'),
  express: path.join(here, 'shims/express.js'),
  'node:fs': path.join(here, 'shims/node.js'),
  'node:path': path.join(here, 'shims/node.js'),
  'node:crypto': path.join(here, 'shims/node.js')
};
const shimPlugin = {
  name: 'demo-shims',
  setup(b) {
    b.onResolve({ filter: /^(better-sqlite3|express|node:fs|node:path|node:crypto)$/ }, (args) => ({ path: shims[args.path] }));
  }
};

const result = await build({
  entryPoints: [path.join(here, 'entry.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['safari15', 'chrome100', 'firefox100'],
  minify: true,
  write: false,
  loader: { '.wasm': 'binary' },
  plugins: [shimPlugin],
  logLevel: 'warning'
});

let js = result.outputFiles[0].text
  .replaceAll('/icons.svg#i-', '#i-') // Icons liegen inline im HTML
  .replaceAll('</script', '<\\/script');

const css = await read('public/styles.css');
const themeInit = await read('public/js/theme-init.js');
const sprite = (await read('public/icons.svg')).replace('<svg ', '<svg aria-hidden="true" width="0" height="0" style="position:absolute" ');
const iconData = `data:image/svg+xml;base64,${Buffer.from(await read('public/icons/icon.svg')).toString('base64')}`;

const demoCss = `
.demo-banner{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;margin:12px auto 0;max-width:1120px;padding:8px 14px;border-radius:12px;background:var(--accent-soft);color:var(--accent-strong);font-size:13px;font-weight:600;text-align:center}
.demo-banner button{border:0;background:none;color:inherit;text-decoration:underline;font-weight:700;padding:4px}
.app{padding-top:0}`;

let html = await read('public/index.html');
html = html
  .replace(/<link rel="manifest"[^>]*>\n?/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\n?/, '')
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${iconData}">`)
  .replace('<link rel="stylesheet" href="/styles.css">', () => `<style>${css}${demoCss}</style>`)
  .replace('<script src="/js/theme-init.js"></script>', () => `<script>${themeInit}</script>`)
  .replace('<title>Hauskontor</title>', '<title>Hauskontor Demo</title>')
  .replaceAll('src="/icons/icon.svg"', `src="${iconData}"`)
  .replaceAll('/icons.svg#i-', '#i-')
  .replace(
    '<body>',
    () => `<body>\n${sprite}\n<div class="demo-banner">Demo-Modus · Beispieldaten, gespeichert nur in diesem Browser <button id="demoReset" type="button">Zurücksetzen</button></div>`
  )
  .replace('<script type="module" src="/js/main.js"></script>', () => `<script>${js}</script>`);

await mkdir(path.join(here, 'dist'), { recursive: true });
await writeFile(path.join(here, 'dist/index.html'), html);
console.log(`demo/dist/index.html – ${(html.length / 1024).toFixed(0)} KB`);
