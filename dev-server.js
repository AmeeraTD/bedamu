// For local testing only: node dev-server.js, then open http://localhost:5173
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const FILES = ['index.html', 'style.css', 'app.js', 'core.js', 'store.js', 'sw.js', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'preview.png', 'manifest.webmanifest'];
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

createServer(async (req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (!FILES.includes(name)) return res.writeHead(404).end('Not found');
  res.writeHead(200, { 'Content-Type': TYPES[extname(name)], 'Cache-Control': 'no-store' });
  res.end(await readFile(new URL(name, import.meta.url)));
}).listen(5173, '127.0.0.1', () => console.log('http://localhost:5173'));
