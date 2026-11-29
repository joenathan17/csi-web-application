import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, access, rename, unlink } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';

// Only official distribution hosts; verify the complete archive before extracting.
const sources = {
  git: {
    url: 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.1/MinGit-2.56.1-64-bit.zip',
    sha: '4a92850b6e917da4fd010669b614b55dccf5b0ec333a534cc4be4700dfefdafd',
  },
  postgres: {
    url: 'https://get.enterprisedb.com/postgresql/postgresql-18.7-2-windows-x64-binaries.zip',
    sha: '74f3740a2e7844118857f297c2067d226f8f2b0652de96022ce54bb27cd60a79',
  },
};
const source = sources[process.argv[2]];
if (!source) throw new Error('Usage: node scripts/download-runtime.mjs postgres|git');
await mkdir('.tools', { recursive: true });
const destination = path.join('.tools', new URL(source.url).pathname.split('/').at(-1));
async function hash(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
try {
  await access(destination);
  if (await hash(destination) === source.sha) {
    console.log(`Verified existing ${path.basename(destination)}`);
    process.exit(0);
  }
} catch { /* Download when no valid archive is present. */ }
const response = await fetch(source.url, { signal: AbortSignal.timeout(600_000) });
if (!response.ok || !response.body) throw new Error(`Download failed: HTTP ${response.status}`);
const partial = destination + '.partial';
let bytes = 0;
let lastReported = 0;
const total = Number(response.headers.get('content-length'));
const stream = Readable.fromWeb(response.body);
stream.on('data', (chunk) => {
  bytes += chunk.length;
  if (Date.now() - lastReported > 10_000) {
    console.log(`Downloaded ${Math.round(bytes / 1024 / 1024)} MB${total ? ` / ${Math.round(total / 1024 / 1024)} MB` : ''}`);
    lastReported = Date.now();
  }
});
await pipeline(stream, createWriteStream(partial));
if (await hash(partial) !== source.sha) {
  await unlink(partial);
  throw new Error('Runtime archive SHA-256 mismatch');
}
await rename(partial, destination);
console.log(`Downloaded and verified ${path.basename(destination)}`);
