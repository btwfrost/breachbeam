#!/usr/bin/env node
/**
 * Package extension/ into the zips the two stores expect.
 *
 *   node scripts/build-extension.mjs
 *
 * No dependencies and no build step in the extension itself: every file is
 * shipped as written. Entries are deflated with node:zlib, given a fixed DOS
 * timestamp so the same source produces the same bytes, and listed explicitly
 * so screenshots, docs and anything else in extension/ cannot leak into the
 * upload.
 *
 * Two archives come out of the same source tree:
 *
 *   dist/breachbeam-firefox-<version>.zip   manifest.json exactly as written
 *   dist/breachbeam-chrome-<version>.zip    browser_specific_settings removed,
 *                                           minimum_chrome_version added
 *
 * Chrome does not know `browser_specific_settings`, and the Chrome Web Store
 * rejects a package whose manifest it cannot fully parse, so the Chrome archive
 * carries its own manifest instead of the Gecko one.
 */
import { deflateRawSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'extension');
const manifestBytes = readFileSync(join(SOURCE, 'manifest.json'));
const manifest = JSON.parse(manifestBytes.toString('utf8'));

const FILES = [
  'manifest.json',
  'popup.html',
  'popup.css',
  'popup.js',
  'core.js',
  'wordlist.js',
  'icons/icon-48.png',
  'icons/icon-96.png',
  'icons/icon-128.png',
];

/* --------------------------------------------------------------- manifest */

/** The Gecko-only keys Chrome neither reads nor accepts. */
function chromeManifest(source) {
  const { browser_specific_settings: _gecko, ...rest } = source;
  return {
    manifest_version: rest.manifest_version,
    name: rest.name,
    version: rest.version,
    description: rest.description,
    homepage_url: rest.homepage_url,
    minimum_chrome_version: '110',
    icons: rest.icons,
    action: rest.action,
  };
}

const chrome = chromeManifest(manifest);

// Both stores cap the short description; fail here rather than at upload.
if ([...chrome.name].length > 45) console.error(`name is ${[...chrome.name].length} chars, the stores cap it at 45`);
if ([...chrome.description].length > 132)
  console.error(`description is ${[...chrome.description].length} chars, both stores cap it at 132`);

/* ------------------------------------------------------------------ crc */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/* ------------------------------------------------------------------ zip */

// 1980-01-01 00:00, so the archive is byte-identical between runs.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

function localHeader({ name, crc, compressed, size }) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4); // version needed
  header.writeUInt16LE(0x0800, 6); // UTF-8 names
  header.writeUInt16LE(8, 8); // deflate
  header.writeUInt16LE(DOS_TIME, 10);
  header.writeUInt16LE(DOS_DATE, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(compressed.length, 18);
  header.writeUInt32LE(size, 22);
  header.writeUInt16LE(Buffer.byteLength(name), 26);
  header.writeUInt16LE(0, 28);
  return header;
}

function centralHeader(entry, offset) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4); // version made by
  header.writeUInt16LE(20, 6); // version needed
  header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(8, 10);
  header.writeUInt16LE(DOS_TIME, 12);
  header.writeUInt16LE(DOS_DATE, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.compressed.length, 20);
  header.writeUInt32LE(entry.size, 24);
  header.writeUInt16LE(Buffer.byteLength(entry.name), 28);
  header.writeUInt16LE(0, 30); // extra
  header.writeUInt16LE(0, 32); // comment
  header.writeUInt16LE(0, 34); // disk
  header.writeUInt16LE(0, 36); // internal attrs
  header.writeUInt32LE(0, 38); // external attrs
  header.writeUInt32LE(offset, 42);
  return header;
}

function buildZip(files) {
  const parts = [];
  const entries = [];
  let offset = 0;

  for (const { name, data } of files) {
    const compressed = deflateRawSync(data, { level: 9 });
    const entry = { name, size: data.length, compressed, crc: crc32(data) };
    const local = Buffer.concat([localHeader(entry), Buffer.from(name, 'utf8'), compressed]);
    parts.push(local);
    entries.push({ ...entry, offset });
    offset += local.length;
  }

  const central = entries.map((entry) =>
    Buffer.concat([centralHeader(entry, entry.offset), Buffer.from(entry.name, 'utf8')])
  );
  const centralSize = central.reduce((sum, buffer) => sum + buffer.length, 0);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...parts, ...central, end]);
}

/* ----------------------------------------------------------------- main */

for (const file of FILES) {
  if (!existsSync(join(SOURCE, file))) {
    console.error(`missing: extension/${file}`);
    process.exit(1);
  }
}

const files = FILES.map((name) => ({ name, data: readFileSync(join(SOURCE, name)) }));
const target = (browser) => `breachbeam-${browser}-${manifest.version}.zip`;

const outDir = join(ROOT, 'dist');
mkdirSync(outDir, { recursive: true });

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

const builds = [
  {
    label: 'firefox',
    // Shipped byte for byte as written, so the AMO archive stays reproducible.
    files: files.map((file) =>
      file.name === 'manifest.json' ? { name: file.name, data: manifestBytes } : file
    ),
  },
  {
    label: 'chrome',
    files: files.map((file) =>
      file.name === 'manifest.json'
        ? { name: file.name, data: Buffer.from(`${JSON.stringify(chrome, null, 2)}\n`) }
        : file
    ),
  },
];

for (const build of builds) {
  const zip = buildZip(build.files);
  writeFileSync(join(outDir, target(build.label)), zip);
  console.log(`packaged: extension/ → dist/${target(build.label)}`);
  for (const file of build.files) {
    const { size } = statSync(join(SOURCE, file.name));
    console.log(`  ${file.name.padEnd(22)} ${kb(size)}`);
  }
  console.log(`  ${'total'.padEnd(22)} ${build.files.length} files, ${kb(zip.length)}\n`);
}
