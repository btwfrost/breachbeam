#!/usr/bin/env node
/**
 * Package extension/ into the zip AMO expects.
 *
 *   node scripts/build-extension.mjs
 *
 * No dependencies and no build step in the extension itself: every file is
 * shipped as written. Entries are deflated with node:zlib, given a fixed DOS
 * timestamp so the same source produces the same bytes, and listed explicitly
 * so screenshots, docs and anything else in extension/ cannot leak into the
 * upload.
 *
 * The output is only what Firefox needs; `web-ext lint` is the check to run
 * against extension/ before uploading.
 */
import { deflateRawSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'extension');
const manifest = JSON.parse(readFileSync(join(SOURCE, 'manifest.json'), 'utf8'));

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
const zip = buildZip(files);

const outDir = join(ROOT, 'dist');
mkdirSync(outDir, { recursive: true });
const target = join(outDir, `breachbeam-firefox-${manifest.version}.zip`);
writeFileSync(target, zip);

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
console.log(`packaged: extension/ → dist/${target.split(/[\\/]/).pop()}`);
for (const file of files) {
  const { size } = statSync(join(SOURCE, file.name));
  console.log(`  ${file.name.padEnd(22)} ${kb(size)}`);
}
console.log(`total: ${files.length} files, ${kb(zip.length)}`);
