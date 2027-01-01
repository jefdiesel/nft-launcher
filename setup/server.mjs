// SPDX-License-Identifier: MIT OR Apache-2.0
// The setup page, on this computer only: it listens on 127.0.0.1 and wants the key in its address.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../lib/collection.mjs';
import { readParts } from '../lib/parts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FILE = /^[^/\\\u0000-\u001f]{1,120}$/;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const STEPS = ['check', 'create', 'build', 'publish', 'list'];

function body(req, most) {
  return new Promise((ok, fail) => {
    let parts = [], n = 0;
    req.on('data', (d) => { n += d.length; if (n > most) { parts = []; fail(new Error('That file is too large.')); } else parts.push(d); });   // the rest is read and dropped, so the answer arrives
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', fail);
  });
}

const summary = (c) => c.settings.type !== 'generative' ? null
  : readParts(c.dir).layers.map((l) => ({ name: l.name, values: l.values.length }));

export function handler(dir, launch, key) {
  let running = null, last = null;
  const done = () => existsSync(join(dir, 'launched.json')) ? JSON.parse(readFileSync(join(dir, 'launched.json'), 'utf8')) : {};
  const state = () => {
    const c = last = C.load(dir), d = done(), rows = C.readRows(dir);
    return { settings: c.settings, rows, files: c.settings.type === 'generative' ? [] : C.artFiles(dir), parts: summary(c), problems: c.problems, notes: c.notes, fixed: Boolean(d.frozen), config: d.config || '', listed: d.listed || '', running: running !== null };
  };
  return async (req, res) => {
    const send = (code, data, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
    try {
      const url = new URL(req.url, 'http://x');
      // Another site can't reach this: the address must be this computer's and the key must match.
      const given = Buffer.from(String(req.headers['x-key'] || url.searchParams.get('key') || '')), want = Buffer.from(key);
      if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host || '') || given.length !== want.length || !timingSafeEqual(given, want)) return send(403, { error: 'Open the address that launch.mjs printed.' });
      if (req.method === 'GET' && url.pathname === '/') return send(200, readFileSync(join(HERE, 'page.html')), 'text/html; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/state') return send(200, state());
      const piece = /^\/piece\/(\d{1,5})$/.exec(url.pathname);
      if (piece && req.method === 'GET') {
        const p = (last || (last = C.load(dir))).parts, n = Number(piece[1]) - 1;
        if (!p || n < 0 || n >= p.items.length) return send(404, { error: 'No such picture.' });
        return send(200, C.encodePng(p.width, p.height, p.draw(n)), 'image/png');
      }
      const art = /^\/art\/(.+)$/.exec(url.pathname);
      const file = art ? decodeURIComponent(art[1]) : '';
      if (art && (!FILE.test(file) || file.startsWith('.') || !C.PICTURE.test(file))) return send(400, { error: 'Pictures are PNG, JPEG, GIF or WebP files.' });
      if (art && req.method === 'GET') {
        if (!existsSync(join(dir, 'art', file))) return send(404, { error: 'No such picture.' });
        const b = readFileSync(join(dir, 'art', file)), info = C.imageInfo(b);
        return send(200, b, info ? TYPES[info.type] : 'application/octet-stream');
      }
      if (req.headers['x-key'] !== key) return send(403, { error: 'Not allowed.' });
      const part = /^\/part\/([^/]+)\/([^/]+)$/.exec(url.pathname), partOf = part ? part.slice(1).map(decodeURIComponent) : [];
      const all = req.method === 'DELETE' && url.pathname === '/parts', deal = req.method === 'POST' && url.pathname === '/mix';
      if (part && (!partOf.every((f) => FILE.test(f) && !f.startsWith('.')) || !/\.png$/i.test(partOf[1]))) return send(400, { error: 'Parts are PNG pictures, in a folder for each trait.' });
      if (art || part || all || deal || (req.method === 'PUT' && url.pathname === '/state')) {
        if (running) return send(409, { error: 'Wait until the running step is done.' });
        if (done().frozen && (art || part || all || deal)) return send(409, { error: 'The art is fixed once the collection is being made.' });
      }
      if (part && req.method === 'PUT') {
        const b = await body(req, 8 * 1024 * 1024), info = C.imageInfo(b);
        if (!info || info.type !== 'png') return send(400, { error: `${partOf[1]} isn't a PNG picture.` });
        mkdirSync(join(dir, 'parts', partOf[0]), { recursive: true });
        writeFileSync(join(dir, 'parts', ...partOf), b);
        return send(200, {});
      }
      if (all) { rmSync(join(dir, 'parts'), { recursive: true, force: true }); const { icon, ...s } = C.readSettings(dir); C.writeSettings(dir, s, [['file', 'name']]); return send(200, state()); }
      if (deal) { C.mixed(dir, Number(JSON.parse(await body(req, 1000)).copies), randomBytes(6).toString('hex')); return send(200, state()); }
      if (art && req.method === 'PUT') {
        const b = await body(req, 8 * 1024 * 1024);
        if (!C.imageInfo(b)) return send(400, { error: `${file} isn't a picture this can use.` });
        mkdirSync(join(dir, 'art'), { recursive: true });
        writeFileSync(join(dir, 'art', file), b);
        return send(200, state());
      }
      if (art && req.method === 'DELETE') { rmSync(join(dir, 'art', file), { force: true }); return send(200, state()); }
      if (req.method === 'PUT' && url.pathname === '/state') {
        const v = JSON.parse(await body(req, 2 * 1024 * 1024));
        const text = (x) => typeof x === 'string' ? x : '';
        if (!Array.isArray(v.rows) || !v.rows.every((r) => Array.isArray(r) && r.every((x) => typeof x === 'string')) || !v.settings) return send(400, { error: 'Bad request.' });
        const s = { ...C.readSettings(dir) };
        for (const k of ['name', 'description', 'by', 'app', 'version', 'type', 'visibility']) s[k] = text(v.settings[k]);
        s.copies = Number(v.settings.copies) || 0;
        if (Number.isInteger(v.settings.icon) && v.settings.icon > 0) s.icon = v.settings.icon; else delete s.icon;
        C.writeSettings(dir, s, v.rows);
        return send(200, state());
      }
      const step = /^\/run\/(\w+)$/.exec(url.pathname);
      if (step && req.method === 'POST' && STEPS.includes(step[1])) {
        if (running) return send(409, { error: 'A step is running already.' });
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        // The page asked the person already, so the step doesn't ask again.
        running = spawn(process.execPath, [launch, step[1], '--yes'], { env: { ...process.env, NFT_LAUNCHER_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
        running.stdout.on('data', (d) => res.write(d));
        running.stderr.on('data', (d) => res.write(d));
        const end = (code) => { running = null; res.end(code === 0 ? '\n[done]' : '\n[stopped]'); };
        running.on('close', end);
        running.on('error', () => end(1));
        return undefined;
      }
      return send(404, { error: 'Not found.' });
    } catch (e) { if (!res.headersSent) send(400, { error: e.message }); else res.end(); return undefined; }
  };
}

export async function serve(dir, launch) {
  const key = randomBytes(18).toString('hex');
  const server = createServer(handler(dir, launch, key));
  const port = Number(process.env.PORT) || 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT is a number up to 65535.');
  await new Promise((ok, fail) => {
    server.once('error', () => fail(new Error(`The setup page couldn't be opened on this computer: port ${port} is taken, or not allowed.`)));
    server.listen(port, '127.0.0.1', ok);
  });
  const url = `http://127.0.0.1:${server.address().port}/?key=${key}`;
  console.log(`Setup is open on this computer:\n\n  ${url}\n\nPress Ctrl-C here when you are done.`);
  if (!process.env.NO_OPEN) spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
