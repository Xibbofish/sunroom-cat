import { readFile, writeFile } from 'node:fs/promises';

const sourceFiles = ['mesh.js', 'webgl.js', 'fallback.js', 'audio.js', 'main.js'];
const assetNames = ['cat', 'hand', 'room'];
const template = new URL('../src/shell.html', import.meta.url);
const output = new URL('../index.html', import.meta.url);

async function readSource(file) {
  const code = await readFile(new URL('../src/' + file, import.meta.url), 'utf8');
  return code.replace(/\r\n/g, '\n');
}

async function encodeAsset(name) {
  const bytes = await readFile(new URL('../assets/' + name + '.webp', import.meta.url));
  return [name, 'data:image/webp;base64,' + bytes.toString('base64')];
}

const [shell, sources, encodedAssets] = await Promise.all([
  readSource('shell.html'),
  Promise.all(sourceFiles.map(readSource)),
  Promise.all(assetNames.map(encodeAsset))
]);
const codeMarker = '/*__SIMULATOR_SOURCE__*/';
const assetMarker = '__EMBEDDED_TEXTURES__';
if (!shell.includes(codeMarker) || !shell.includes(assetMarker)) {
  throw new Error('The HTML template must contain both bundle markers.');
}

const code = sources.map(source => source.trim()).join('\n\n');
const assets = JSON.stringify(Object.fromEntries(encodedAssets));
const html = shell.replace(codeMarker, () => code).replace(assetMarker, () => assets);
await writeFile(output, html, 'utf8');
console.log('Built index.html (' + Buffer.byteLength(html).toLocaleString('en-US') + ' bytes)');
