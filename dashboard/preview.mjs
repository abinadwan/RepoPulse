import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/feed.json', ['feed.json', 'application/json; charset=utf-8']],
  ['/traffic-analytics.mjs', ['traffic-analytics.mjs', 'text/javascript; charset=utf-8']],
]);
const port = Number(process.argv[2] ?? 4173);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new RangeError('Invalid preview port');
createServer(async (request, response) => {
  const file = files.get(request.url);
  if (request.method !== 'GET' || !file) { response.writeHead(404).end(); return; }
  try {
    const bytes = await readFile(new URL(file[0], import.meta.url));
    response.writeHead(200, { 'Content-Type': file[1], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).end(bytes);
  } catch { response.writeHead(500).end(); }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
