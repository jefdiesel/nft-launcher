#!/usr/bin/env node
// SPDX-License-Identifier: MIT OR Apache-2.0
// node tests/run.mjs    No packages, no network, nothing sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { PassThrough } from 'node:stream';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../lib/collection.mjs';
import { drawer, unpack } from '../lib/parts.mjs';
import { decodePng, iconOf } from '../lib/icon.mjs';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { hashes, pack, readTree, sha256, tar } from '../lib/lgx.mjs';
import * as L from '../template/qml/logic.mjs';
import * as D from '../template/qml/draws.mjs';
import * as Sh from '../template/qml/share.mjs';
import * as V6 from '../lib/v6.mjs';
import { NET, mintOf } from '../lib/chain.mjs';
import { deal, randomness, roundOf } from './draw.mjs';
import { about, answer, buildApp, copied, formLink, readme, title } from '../launch.mjs';
import { nodesIn, unzip } from '../lib/storage.mjs';
import { handler } from '../setup/server.mjs';
import { example, lantern } from './example.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = [];
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'nftl-')); tmp.push(d); return d; };
test.after(() => tmp.forEach((d) => rmSync(d, { recursive: true, force: true })));
const made = (type, count, extra) => { const d = folder(); example(d, type, count, extra); return d; };

test('a series and editions load', () => {
  const s = C.load(made('series'));
  assert.deepEqual(s.problems, []);
  assert.equal(s.settings.copies, 12);
  assert.deepEqual(s.items[0].traits, { Glass: 'Amber', Night: 'Dusk', Flame: 'Low' });
  assert.equal(s.items[4].name, 'Lanterns #5');
  const e = C.load(made('editions'));
  assert.deepEqual(e.problems, []);
  assert.equal(e.settings.copies, 25);
  assert.equal(e.items[0].name, 'Lanterns');
});
/// A small generative collection: 4 x 4 pixels, hats that differ on gold, and half-clear mist.
const generative = (extra = {}) => {
  const d = folder(), px = (c, spots) => { const b = new Uint8Array(64); for (const n of spots) b.set(c, n * 4); return C.encodePng(4, 4, b); };
  const all = [...Array(16).keys()], put = (f, p, b) => { mkdirSync(join(d, 'parts', f), { recursive: true }); writeFileSync(join(d, 'parts', f, p), b); };
  put('1 Sky', 'Red.png', px([200, 0, 0, 255], all)); put('1 Sky', 'Blue.png', px([0, 0, 200, 255], all));
  put('2 Bone', 'Ivory.png', px([240, 230, 200, 255], [5, 6])); put('2 Bone', 'Gold#3.png', px([250, 200, 0, 255], [5, 6]));
  put('10 Hat', 'Cap.png', px([10, 20, 30, 255], [1, 2])); put('10 Hat', 'Cap (Gold).png', px([99, 98, 97, 255], [1, 2])); put('10 Hat', 'None#5.png', px([0, 0, 0, 0], []));
  put('11 Mist', 'Thin.png', px([255, 255, 255, 51], [0])); put('11 Mist', 'None.png', px([0, 0, 0, 0], []));
  C.writeSettings(d, { name: 'Bits', description: '', by: 'me', app: 'bits', version: '1.0.0', type: 'generative', copies: 12, visibility: 'public', ...extra }, [['file', 'name']]);
  return d;
};
test('generative: parts are put together, and what goes on chain draws the same', () => {
  const d = generative();
  assert.match(C.load(d).problems.join('\n'), /launch\.mjs mix/);
  C.writeSettings(d, C.readSettings(d), [['file', 'name', 'Hat', 'Sky', 'Bone', 'Mist'], ['', '', 'Cap', 'Red', 'Ivory', ''], ['', 'Rich', 'Cap', 'Blue', 'Gold', 'Thin'], ['', '', '', 'Blue', 'Ivory', '']]);
  const c = C.load(d);
  assert.deepEqual(c.problems, []);
  assert.deepEqual(c.parts.layers.map((l) => l.name), ['Sky', 'Bone', 'Hat', 'Mist']);
  assert.deepEqual(c.items.map((i) => i.name), ['Bits #1', 'Rich', 'Bits #3']);
  assert.equal(c.stored.length, 1);
  const back = unpack(c.stored[0].bytes), draw = drawer(back), at = (n, p) => [...draw(n).subarray(p * 4, p * 4 + 4)];
  assert.deepEqual(back, c.parts.recipe);
  assert.deepEqual([at(0, 1), at(0, 5), at(0, 0)], [[10, 20, 30, 255], [240, 230, 200, 255], [200, 0, 0, 255]]);
  assert.deepEqual([at(1, 1), at(1, 0), at(2, 1)], [[99, 98, 97, 255], [51, 51, 211, 255], [0, 0, 200, 255]]);
  // How version 1 draws is fixed for good: collections on chain depend on it.
  assert.equal(sha256(Buffer.concat([draw(0), draw(1), draw(2)])), '17ff19cfd85026f4a9b94bc9dfb9faae329739075280b898ad2e3e3b0e3c195d');
  const { tree } = buildApp(c, { config: 'x' }), data = tree['qml/data.mjs'].toString();
  const P = JSON.parse(/PARTS = (.*)/.exec(data)[1]);
  assert.ok(L.pieces(P).every((p) => p.pictures.every((f) => tree[`qml/${f}`])));
  assert.deepEqual(L.pieces(P)[1].traits, [['Sky', 'Blue'], ['Bone', 'Gold'], ['Hat', 'Cap'], ['Mist', 'Thin']]);
});
test('generative: mixing keeps the rules, repeats with a seed and never repeats a copy', () => {
  const d = generative({ never: [['Bone: Gold', 'Hat: Cap']] }), rows = () => C.readRows(d).slice(1);
  C.mixed(d, 12, 'one'); const a = rows();
  C.mixed(d, 12, 'one'); assert.deepEqual(rows(), a);
  assert.equal(new Set(a.map(String)).size, 12);
  assert.ok(a.every((r) => !(r.includes('Gold') && r.includes('Cap'))));
  assert.deepEqual(C.load(d).problems, []);
  assert.throws(() => C.mixed(d, 13, 'one'), /different copies came out/);
  C.writeSettings(d, { ...C.readSettings(d), never: [['Bone: Gold', 'Hat: Crown']] }, [['file', 'name']]);
  assert.throws(() => C.mixed(d, 2, 'one'), /"never"/);
});
test('generative: what is wrong with the parts is said in words', () => {
  const d = generative(), says = (words) => assert.match(C.load(d).problems.join('\n'), words);
  C.writeSettings(d, C.readSettings(d), [['file', 'name', 'Sky', 'Bone', 'Hat', 'Mist'], ['', '', 'Green', 'Ivory', '', '']]);
  says(/line 2: there is no parts\/1 Sky\/Green\.png/);
  C.writeSettings(d, C.readSettings(d), [['file', 'name', 'Sky'], ['', '', 'Red']]);
  says(/must be the same. Look at: Bone, Hat, Mist/);
  writeFileSync(join(d, 'parts', '1 Sky', 'Wide.png'), C.encodePng(5, 4, new Uint8Array(80)));
  says(/Every part is a whole picture of the same size/);
  rmSync(join(d, 'parts', '1 Sky', 'Wide.png'));
});
test('the draw in docs/PARTS.md gives the mint program\'s own rows', () => {
  const v = JSON.parse(readFileSync(join(ROOT, 'tests', 'draw-v1.json'), 'utf8')), hex = (h) => Buffer.from(h, 'hex');
  for (const r of v.rounds) assert.equal(roundOf(r.timestamp_ms), r.round);
  assert.ok(v.cases.length > 1);
  for (const c of v.cases) {
    const claims = c.blocks.flatMap((b) => {
      assert.equal(roundOf(b.timestamp_ms), b.round); assert.equal(randomness(hex(b.signature)).toString('hex'), b.randomness);
      return Array(b.claims).fill({ hash: hex(b.hash), randomness: hex(b.randomness) });
    });
    assert.deepEqual(deal(hex(c.config), c.copies, claims), c.rows, c.name);
  }
});
test('generative: what Logos Pioneers says about the draw', () => {
  const draws = (o) => D.drawsOf({ ok: true, copies: 4, minted: 3, drawn: 2, rows: [2, 0], state: 'drawing', ...o }, 4);
  assert.deepEqual(draws(), { minted: 3, taken: [true, false, true, false], newest: [0, 2], order: [2, 0], sure: true, reading: false });
  assert.equal(draws({ state: 'reading' }).sure, false);
  // Before anything is read, both counts are 0: that isn't "0 claimed".
  assert.deepEqual(draws({ copies: 0, minted: 0, rows: [], state: 'reading' }), { reading: true });
  assert.equal(draws({ copies: 0, minted: 0, rows: [], state: 'unreachable' }), null);
  assert.equal(D.drawsOf({ ok: false, error: 'no' }, 4), null); assert.equal(D.drawsOf(null, 4), null);
  // Row 0 is a piece; null is not drawn yet.
  const row = (o) => D.drawnRow({ ok: true, number: 1, row: 0, state: 'drawn', ...o }, 4);
  assert.equal(row(), 0); assert.equal(row({ row: 3 }), 3);
  assert.equal(row({ row: null, state: 'drawing' }), -1); assert.equal(row({ row: null }), -1); assert.equal(row({ row: 4 }), -1); assert.equal(row({ row: '1' }), -1);
  const landed = (r) => D.rowOf(L.mintAnswer({ ok: true, state: 'landed', number: 7, row: r, data: { state: 'landed', number: 7, row: r } }).row, 4);
  assert.equal(landed(0), 0); assert.equal(landed(null), -1); assert.equal(landed(undefined), -1);
  assert.deepEqual(D.request('c'), { version: '1', config: 'c' });
});
test('the app shows what is claimed and nothing else, newest first', () => {
  assert.deepEqual(L.shownPieces([0, 2], 2, true, [], 4), [0, 2]);
  assert.deepEqual(L.shownPieces([0, 2], 2, true, [3], 4), [3, 0, 2]);      // claimed here, not read yet
  assert.deepEqual(L.shownPieces([0, 3, 2], 3, true, [3], 4), [0, 3, 2]);   // read since
  assert.deepEqual(L.shownPieces([], 0, true, [], 4), []);
  assert.deepEqual(L.shownPieces([], 2, false, [], 4), [1, 0]);             // a series goes out in order
  assert.deepEqual(L.shownPieces([], 2, false, [1], 4), [1, 0]);
  assert.deepEqual(L.shownPieces([], -1, false, [], 4), []); assert.deepEqual(L.shownPieces([], 9, false, [], 2), [1, 0]);
});
test('a replaced block: the claim is shown as it was drawn again', () => {
  // Seen on the testnet on 2027-01-01: claim 3 was told as row 958, then its block was replaced.
  assert.deepEqual(D.redrawn([[3, 958]], [879, 939, 48]), { claims: [[3, 48]], was: 958, now: 48 });
  assert.deepEqual(D.redrawn([[2, 939], [3, 48]], [879, 939, 48]), { claims: [[2, 939], [3, 48]], was: -1, now: -1 });
  assert.equal(D.redrawn([[3, 958]], [879, 939]).now, -1);          // not drawn again yet
  assert.equal(D.redrawn([[3, 958]], [879, 939, -1]).now, -1);      // an odd answer changes nothing
  assert.equal(D.redrawn([[0, 5]], [1, 2]).now, -1);                // number not known
});
test('download and share: what is said, and what comes back', () => {
  const c = { copies: 1111, link: 'https://example.com/a' };
  assert.equal(Sh.words('Skulls #940', 939, c, true), 'I got Skulls #940 of 1,111, on Logos. https://example.com/a');
  assert.equal(Sh.words('Skulls #940', 939, { copies: 1111, link: '' }, false), 'Skulls #940 of 1,111, on Logos.');
  assert.equal(Sh.words('Bone King', 939, c, true), 'I got Bone King, 940 of 1,111, on Logos. https://example.com/a');
  assert.ok(Sh.words('x'.repeat(48), 0, { copies: 11111, link: 'https://' + 'a'.repeat(99) + '.com/' + 'b'.repeat(28) }, true).length <= 400);
  assert.deepEqual(Sh.said({ ok: true, file: 'skulls-940.png' }, Sh.saved), { ok: true, text: 'In your Downloads folder: skulls-940.png' });
  assert.equal(Sh.said({ ok: false, state: 'drawing', error: 'It is being drawn.' }).text, 'It is being drawn.');
  for (const none of [undefined, null, '', 'x', { ok: false }, { error: 'no such method' }]) assert.match(Sh.said(none).text, /0\.12\.1 or newer/);   // an older Logos Pioneers
  const png = 'A'.repeat(130000), cut = Sh.parts(png);
  assert.equal(cut.length, 3); assert.equal(cut.join(''), png); assert.ok(cut.every((p) => p.length <= 60000));
  for (const bad of ['', null, 5, 'A'.repeat(409604)]) assert.equal(Sh.parts(bad), null);
  assert.equal(Sh.parts('A'.repeat(409600)).length, 7);
  assert.match(Sh.somewhere({ ok: true, data: {} }).text, /is open.*share again/); assert.match(Sh.somewhere(false, null, 'unavailable').text, /newest Somewhere/);
  assert.match(Sh.somewhere({ ok: false, error: 'cancelled' }).text, /Cancelled/); assert.match(Sh.somewhere({ ok: false, error: 'timeout' }).text, /Look there/); assert.match(Sh.somewhere({ ok: false, error: 'bad_request' }).text, /Nothing was shared/);
  const app = buildApp(C.load(made('series', undefined, { page: 'https://example.com/lamps' })), { config: 'x' });
  assert.match(app.tree['qml/data.mjs'].toString(), /"link": "https:\/\/example.com\/lamps"/); assert.match(app.tree['metadata.json'].toString(), /somewhere\.compose/);
  for (const page of ['http://example.com', 'https://x', 'javascript:alert(1)', 'https://example.com/a b', 'https://example.com/"']) assert.match(C.load(made('series', undefined, { page })).problems.join(), /"page" is the address/);
});
test('generative is made with mint v6, and nothing is sent while that is missing', () => {
  for (const t of ['series', 'editions']) assert.deepEqual([mintOf(t).id, mintOf(t).init, mintOf(t).ready], [NET.mint, 'collection-init', true]);
  assert.equal(mintOf('generative').id, V6.PROGRAM); assert.notEqual(V6.PROGRAM, NET.mint);
  const d = generative(), go = (...a) => spawnSync(process.execPath, [join(ROOT, 'launch.mjs'), ...a], { env: { ...process.env, NFT_LAUNCHER_DIR: d, NFT_LAUNCHER_HOME: join(d, 'home') }, encoding: 'utf8' });
  C.mixed(d, 12, 'one');
  const said = go('check').stdout;
  assert.match(said, /at random, drawn after it is minted/); assert.doesNotMatch(said, /in the order of traits\.csv/);
  if (mintOf('generative').ready) return;
  const r = go('create', '--yes');
  assert.equal(r.status, 1); assert.match(r.stderr, /can't be made yet/);
  assert.ok(!readdirSync(d).includes('launched.json') && !readdirSync(d).includes('home'));
});
test('what can\'t be launched is refused in words', () => {
  const refuses = (extra, type, words) => assert.match(C.load(made(type || 'series', undefined, extra)).problems.join('\n'), words);
  refuses({ visibility: 'private' }, '', /later version/);
  refuses({ price: 5 }, '', /isn't possible yet/);
  refuses({ allowlist: ['x'] }, '', /isn't possible yet/);
  refuses({ name: '' }, '', /a name/);
  refuses({ name: 'x'.repeat(65) }, '', /a name/);
  refuses({ name: 'a\nb' }, '', /hidden character/);
  refuses({ app: 'Bad-Name' }, '', /app/);
  refuses({ app: 'class' }, '', /app/);
  refuses({ copies: 0 }, 'editions', /copies/);
  refuses({ copies: 11112 }, 'editions', /copies/);
  refuses({ copies: '5' }, 'editions', /copies/);
  refuses({ repo: 'https://evil.example/x/y' }, '', /GitHub/);
  const d = made('series');
  writeFileSync(join(d, 'art', 'lantern-3.png'), 'not a picture');
  assert.match(C.load(d).problems.join(), /lantern-3\.png isn't/);
  writeFileSync(join(d, 'traits.csv'), 'file,name\n../collection.json,x\nlantern-1.png,a\nlantern-1.png,b\n');
  const p = C.load(d).problems.join('\n');
  assert.match(p, /there is no picture/); assert.match(p, /listed twice/);
  assert.match(C.load(made('editions', 2)).problems.join(), /exactly one picture/);
});
test('traits.csv keeps commas, quotes and other scripts', () => {
  const rows = [['file', 'name', 'A'], ['a.png', 'x, "y"', 'été'], ['b.png', '', '']];
  assert.deepEqual(C.parseCsv(C.toCsv(rows)), rows);
  assert.deepEqual(C.parseCsv('\uFEFFfile,name\r\na.png,b\r\n'), [['file', 'name'], ['a.png', 'b']]);
  assert.throws(() => C.parseCsv('a,"b'));
});
test('traits are written inside the PNG, which stays a good PNG', () => {
  const png = lantern(3).png, info = { name: 'Été', traits: { Glass: 'Ice' } }, out = C.pngWithTraits(png, info);
  assert.deepEqual(C.traitsInPng(out), info);
  assert.equal(C.traitsInPng(png), null);
  assert.deepEqual(C.imageInfo(out), { type: 'png', width: 32, height: 32 });
  let at = 8; const kinds = [];
  while (at < out.length) { const n = out.readUInt32BE(at); assert.equal(C.crc32(out.subarray(at + 4, at + 8 + n)), out.readUInt32BE(at + 8 + n)); kinds.push(out.toString('latin1', at + 4, at + 8)); at += 12 + n; }
  assert.deepEqual(kinds, ['IHDR', 'iTXt', 'IDAT', 'IEND']);
});
test('a change after create is noticed', () => {
  const d = made('series'), before = C.frozen(C.load(d));
  assert.equal(C.frozen(C.load(d)), before);
  const rows = C.readRows(d); rows[1][2] = 'Other';
  C.writeSettings(d, C.readSettings(d), rows);
  assert.notEqual(C.frozen(C.load(d)), before);
  C.writeSettings(d, { ...C.readSettings(d), version: '1.0.1' }, (rows[1][2] = 'Amber', rows));
  assert.equal(C.frozen(C.load(d)), before);
});

test('the package hashes have not changed', () => {
  // Values this packer gave on the day it rebuilt a released package (Zombies 0.4.1) with every
  // hash and the manifest identical. They guard against a change; they are not Logos's own output.
  const v = JSON.parse(readFileSync(join(ROOT, 'tests', 'lgx-vector.json')));
  assert.deepEqual(hashes(Object.fromEntries(Object.entries(v.assets).map(([p, b]) => [p, Buffer.from(b)])), { 'darwin-arm64': { 'qml/a.qml': Buffer.from('a') }, 'linux-amd64': { 'qml/a.qml': Buffer.from('a') } }), v.hashes);
});
const app = (d) => buildApp(C.load(d), { config: '8BarYWtk4qp7bnenJspmy6vKbXTeNaf5PFpRuFQArvx8' });
test('the app: same bytes each time, both systems, every picture, its data', async () => {
  const d = made('series', 3, { description: 'Quotes " and \u2028 \\ stay.' }), a = app(d);
  assert.equal(sha256(a.bytes), sha256(app(d).bytes));
  assert.equal(a.manifest.hashes['variants/darwin-arm64'], a.manifest.hashes['variants/linux-amd64']);
  const dir = folder();
  writeFileSync(join(dir, 'a.lgx'), a.bytes);
  execFileSync('tar', ['xzf', 'a.lgx'], { cwd: dir });
  const tree = readTree(join(dir, 'variants', 'linux-amd64'));
  assert.equal(Object.keys(tree).filter((f) => f.startsWith('qml/art/')).length, 3);
  assert.equal(JSON.parse(tree['metadata.json']).name, 'lanterns_example');
  writeFileSync(join(dir, 'data.mjs'), tree['qml/data.mjs']);
  const data = await import(join(dir, 'data.mjs'));
  assert.equal(data.COLLECTION.description, 'Quotes " and \u2028 \\ stay.');
  assert.deepEqual(data.ITEMS[1].traits, [['Glass', 'Rose'], ['Night', 'Dusk'], ['Flame', 'Tall']]);
});
test('the icon is always a 256 x 256 PNG, whatever the art', () => {
  const size = (b) => { const i = C.imageInfo(b); return [i.type, i.width, i.height].join(); };
  for (const [w, h] of [[32, 32], [256, 256], [700, 300], [1, 9]]) assert.equal(size(iconOf(C.encodePng(w, h, Buffer.alloc(w * h * 4, 200)))), 'png,256,256');
  // Pixel art stays sharp and keeps its colours; a tall picture is centred on nothing.
  const two = decodePng(iconOf(C.encodePng(2, 1, Buffer.from([255, 0, 0, 255, 0, 0, 255, 255]))));
  const at = (x, y) => [...two.rgba.subarray((y * 256 + x) * 4, (y * 256 + x) * 4 + 4)].join();
  assert.equal(at(127, 128), '255,0,0,255'); assert.equal(at(128, 128), '0,0,255,255'); assert.equal(at(5, 5), '0,0,0,0');
  // A palette picture, four colours, two bits a pixel.
  const head = Buffer.from([0, 0, 0, 4, 0, 0, 0, 1, 2, 3, 0, 0, 0]);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), C.pngChunk('IHDR', head), C.pngChunk('PLTE', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])),
    C.pngChunk('tRNS', Buffer.from([255, 0])), C.pngChunk('IDAT', deflateSync(Buffer.from([0, 0b00011011]))), C.pngChunk('IEND', Buffer.alloc(0))]);
  assert.equal([...decodePng(png).rgba].join(), '1,2,3,255,4,5,6,0,7,8,9,255,10,11,12,255');
  assert.equal(iconOf(Buffer.from('not a picture, but long enough to look for a header in it')), null);
  const app = buildApp(C.load(made('series')), { config: 'x' });
  assert.equal(size(app.icon), 'png,256,256');
});
test('"icon" names the copy whose picture is the app icon', () => {
  const same = (x, y) => Buffer.compare(decodePng(x).rgba, decodePng(y).rgba) === 0;
  const d = generative({ icon: 5 }); C.mixed(d, 12, 'moon');
  const c = C.load(d); assert.deepEqual(c.problems, []);
  assert.ok(same(c.icon, C.encodePng(c.parts.width, c.parts.height, c.parts.draw(4))));
  const s = C.readSettings(d), plain = { ...s }; delete plain.icon;
  C.writeSettings(d, plain, C.readRows(d)); const first = C.load(d);
  assert.ok(same(first.icon, C.encodePng(c.parts.width, c.parts.height, c.parts.draw(0))));
  assert.equal(C.frozen(c), C.frozen(first));   // it can change after the collection is made
  for (const icon of [0, 13, 1.5, '5', null]) { C.writeSettings(d, { ...s, icon }, C.readRows(d)); assert.match(C.load(d).problems.join(), /"icon" is the number/); }
  const e = made('series'), rows = C.readRows(e); C.writeSettings(e, { ...C.readSettings(e), icon: 2 }, rows);
  const two = C.load(e); assert.deepEqual(two.problems, []); assert.ok(two.icon === two.items[1].bytes);
});
test('a long file name goes in the tar\'s prefix, or is refused', () => {
  assert.doesNotThrow(() => tar({ ['a'.repeat(90) + '/' + 'b'.repeat(90)]: Buffer.from('x') }));
  assert.throws(() => tar({ ['a'.repeat(200)]: Buffer.from('x') }));
});

test('the collection account is read as it is on chain', () => {
  const raw = [...Buffer.from(readFileSync(join(ROOT, 'tests', 'zombies-config.hex'), 'utf8').trim(), 'hex')];
  const got = L.decodeMint(raw);
  assert.equal(got.name, 'Zombies'); assert.equal(got.copies, 10000);
  assert.equal(got.uri, 'cid://zz3MgqSM4z6K4Zy4bhjTiBm2LRTYtN77KeSBaZQrayhEprfS29we1');
  assert.ok(got.minted >= 2555 && got.free && got.open);
  for (const n of [0, 1, 150, 199, 210]) assert.equal(L.decodeMint(raw.slice(0, n)), null);
  assert.equal(L.decodeMint([1, ...raw.slice(1)]), null);
});
test('a mint v6 record is read: list, limit and price', () => {
  const v5 = [...Buffer.from(readFileSync(join(ROOT, 'tests', 'zombies-config.hex'), 'utf8').trim(), 'hex')];
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return [...b]; }, text = (t) => [...u32(Buffer.byteLength(t)), ...Buffer.from(t)];
  const u128 = (n) => [...u32(n), ...Array(12).fill(0)];
  const v6 = ({ price = 0, list = [0], limit = 0 } = {}) => [6, ...v5.slice(1, 129), ...u128(price), ...Array(32).fill(0), ...text('Skulls'), ...text('cid://x' + 'y'.repeat(50)), ...u128(1112), ...u32(42), 0, 0, 0, 0, ...text('Été'), ...list, ...u32(limit)];
  assert.deepEqual(L.decodeMint(v6()), { name: 'Skulls', uri: 'cid://x' + 'y'.repeat(50), copies: 1111, minted: 42, free: true, open: true });
  assert.equal(L.decodeMint(v6({ limit: 2 })).open, false); assert.equal(L.decodeMint(v6({ list: [1, ...Array(32).fill(9)] })).open, false);
  assert.equal(L.decodeMint(v6({ price: 5 })).free, false);
  for (const cut of [1, 4, 5, 12]) assert.equal(L.decodeMint(v6().slice(0, -cut)), null);
});
test('every claim has words of its own that the mint program takes', () => {
  const words = (p) => p.toLowerCase().replace(/3d/g, 'threed').replace(/['’]/g, '').replace(/[^a-z]+/g, ' ').trim();
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const p = L.claimText('Été Nº 9 '.repeat(20), Math.random);
    assert.match(p, /^[\x20-\x7e]{1,120}$/); seen.add(words(p));
  }
  assert.equal(seen.size, 2000);
  assert.match(L.claimText('夜', Math.random), /^claim [a-z]{8} [a-z]{8}$/);
});
test('claims are remembered with the piece they have now, and only while they are held', () => {
  const kept = [[2, 'a'], [3, 'b'], [9, 'c'], [0, 'd']], order = [879, 939, 48, -1];
  assert.deepEqual(D.withKept([[3, 48]], kept, order), [[3, 48], [2, 939]]);
  assert.deepEqual(D.withKept([], [[4, 'x']], order), []);           // not drawn yet
  const view = (b) => ({ ok: true, result: { data: { actor_states: b ? { [L.NFT_PROGRAM]: b } : {} } } });
  const copy = (owned) => [2, ...Array(32).fill(7), owned];
  assert.equal(L.stillHeld(view(copy(1))), true);
  assert.equal(L.stillHeld(view(copy(0))), false);
  assert.equal(L.stillHeld(view(null)), false);
  for (const lost of [null, { ok: false }, { ok: true }, { ok: true, result: {} }]) assert.equal(L.stillHeld(lost), null);
  assert.equal(L.mintAnswer({ ok: true, data: { state: 'landed', number: 7, holding: 'H' } }).holding, 'H');
});
test('pictures in the grid keep whole pixels', () => {
  const art = { width: 32, height: 32 };
  assert.equal(L.thumbSize(120, art, 1), 96);
  assert.equal(L.thumbSize(120, art, 2), 112);
  assert.equal(L.thumbSize(20, art, 1), 32);                         // never less than one pixel each
  assert.equal(L.thumbSize(120.7, { width: 800, height: 600 }, 2), 120);
  assert.equal(L.thumbSize(120, null, 1), 120);
});
test('what Logos Pioneers answers becomes a state', () => {
  const st = (a, b, c) => L.mintAnswer(a, b, c).state;
  assert.deepEqual(L.mintAnswer({ ok: true, data: { state: 'landed', number: 7 } }), { state: 'landed', number: 7, message: 'It’s yours: number 7.' });
  assert.equal(st({ ok: true, data: '{"state":"working"}' }), 'working');
  assert.equal(st({ ok: false, data: { state: 'cancelled' } }), 'cancelled');
  assert.equal(st({ ok: false, data: { state: 'taken' } }), 'taken');
  assert.equal(st({ ok: false, error: 'unavailable' }), 'missing');
  assert.equal(st({ ok: false, error: 'timeout' }), 'working');
  assert.equal(st(false, null, 'cancelled'), 'cancelled');
  // Nothing usable came back: the claim may have been sent, so it must not say that nothing changed.
  for (const lost of [undefined, { ok: false, error: 'bad_response' }, { ok: false, data: null }]) { assert.equal(st(lost), 'unclear'); assert.match(L.mintAnswer(lost).message, /before you mint again/); }
  assert.equal(st({ ok: false, data: { state: 'no', message: 'Too little test LEZ.' } }), 'no');
});
test('the app\'s code runs in Basecamp\'s Qt 6.9', () => {
  const dir = join(ROOT, 'template', 'qml');
  for (const f of readdirSync(dir)) {
    const code = readFileSync(join(dir, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
    for (const [rule, name] of [[/\?\./, '?.'], [/\?\?/, '??'], [/=>/, '=>'], [/\.\.\./, '...'], [/\basync\b|\bawait\b|\byield\b|\bBigInt\b|\b\d+n\b/, 'async, generators or BigInt'], [/\.sort\(/, 'sort'], [/\bdelete\b/, 'delete']]) assert.ok(!rule.test(code), `${f} uses ${name}`);
  }
});

test('the setup page only answers its own address and key', async () => {
  const d = made('series', 2), key = 'k'.repeat(36);
  const server = createServer(handler(d, join(ROOT, 'launch.mjs'), key));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ask = (path, opt = {}) => fetch(base + path, { ...opt, headers: { 'x-key': key, ...opt.headers } });
  try {
    assert.equal((await fetch(base + '/state')).status, 403);
    assert.equal((await fetch(base + '/state?key=' + key, { method: 'PUT', body: '{}' })).status, 403);
    assert.equal((await fetch(`http://localhost:${server.address().port}/state?key=${key}`)).status, 403);
    assert.match(await (await fetch(base + '/?key=' + key)).text(), /Launch an NFT collection/);
    for (const bad of ['..%2Fcollection.json', '%2e%2e%2fx.png', '.x.png', 'x.svg']) assert.equal((await ask('/art/' + bad, { method: 'PUT', body: lantern(1).png })).status, 400);
    assert.equal((await ask('/art/x.png', { method: 'PUT', body: '<svg>' })).status, 400);
    const st = await (await ask('/art/new.png', { method: 'PUT', body: lantern(5).png })).json();
    assert.ok(st.files.includes('new.png'));
    assert.equal((await ask('/run/setup', { method: 'POST' })).status, 404);
    assert.match(await (await ask('/run/check', { method: 'POST' })).text(), /A series: 3 pictures[\s\S]*\[done\]/);
    writeFileSync(join(d, 'launched.json'), '{"frozen":"x"}');
    assert.equal((await ask('/art/new.png', { method: 'DELETE' })).status, 409);
  } finally { server.close(); }
});
test('a published collection gets a README of its own', () => {
  const text = readme(C.load(made('series')).settings, 'https://raw.githubusercontent.com/a/b/main/basecamp/logos-repo.json');
  assert.match(text, /^# Lanterns\n/); assert.match(text, /logos-repo\.json/); assert.match(text, /docs\/LAUNCHER\.md/);
  assert.match(readFileSync(join(ROOT, 'README.md'), 'utf8'), /^# /);
  assert.match(readme({ ...C.DEFAULTS, name: '<img src=x>', by: '[a](b)', copies: 1 }, 'x'), /^# \\<img src=x\\>/);
});
test('a sample says so, and what is on chain stays the same', () => {
  const s = { name: 'Lamps', description: 'Small lights.', by: 'me', type: 'editions', copies: 5 };
  assert.equal(title(s), 'Lamps');
  assert.equal(about(s), 'Small lights.');
  assert.equal(title({ ...s, sample: true }), 'Lamps (sample)');
  assert.match(about({ ...s, sample: true }), /^A sample collection.* Small lights\.$/);
  assert.match(readme({ ...s, sample: true }, 'x'), /^# Lamps \(sample\)\n\nA sample collection/);
  assert.equal(C.frozen({ settings: s, stored: [] }), C.frozen({ settings: { ...s, sample: true }, stored: [] }));
});
test('launch.mjs: nothing is sent without a yes, and problems stop it', () => {
  const go = (d, ...a) => spawnSync(process.execPath, [join(ROOT, 'launch.mjs'), ...a], { env: { ...process.env, NFT_LAUNCHER_DIR: d, NFT_LAUNCHER_HOME: join(d, 'home') }, encoding: 'utf8' });
  const d = made('series', 2);
  let r = go(d, 'create');
  assert.equal(r.status, 1); assert.match(r.stderr, /--yes/);
  assert.ok(!readdirSync(d).includes('launched.json') && !readdirSync(d).includes('home'));
  r = go(d, 'build'); assert.equal(r.status, 1); assert.match(r.stderr, /collection first/);
  writeFileSync(join(d, 'collection.json'), '{}'); r = go(d, 'check'); assert.equal(r.status, 1); assert.match(r.stderr, /Fix this first/);
  assert.equal(go(d, 'nonsense').status, 2);
});
const launch = (d, a, env = {}) => spawnSync(process.execPath, [join(ROOT, 'launch.mjs'), ...a], { env: { ...process.env, NFT_LAUNCHER_DIR: d, NFT_LAUNCHER_HOME: join(d, 'home'), NO_OPEN: '1', ...env }, encoding: 'utf8', timeout: 20000 });
test('the help is the help, without the code under it', () => {
  for (const a of [[], ['nonsense']]) assert.match(launch(folder(), a).stdout, /^Your NFT collection[\s\S]*--yes answers for you\.\n$/);
});
test('mix --seed wants a word', () => {
  const d = generative(), before = C.readRows(d);
  for (const a of [['mix', '--seed'], ['mix', '--seed', '--yes']]) { const r = launch(d, a); assert.equal(r.status, 1); assert.match(r.stderr, /--seed/); assert.doesNotMatch(r.stderr, /went wrong/); }
  assert.deepEqual(C.readRows(d), before);
  assert.match(launch(d, ['mix', '--seed', 'one']).stdout, /seed one/);
});

test('when the input ends at a question, that is no answer', async () => {
  const ask = (text) => { const i = new PassThrough(), o = new PassThrough(); const a = answer('Go on? ', i, o); i.end(text); return a; };
  assert.equal(await ask(''), ''); assert.equal(await ask('yes\n'), 'yes'); assert.equal(await ask('no\n'), 'no');
});

test('setup says so when its port is taken or a file is too large', async () => {
  const other = createServer(() => {}); await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  const r = launch(made('series', 1), ['setup'], { PORT: String(other.address().port) }); other.close();
  assert.equal(r.status, 1); assert.match(r.stderr, /^\nThe setup page couldn't be opened on this computer: port \d+ is taken, or not allowed\.\n$/);
  assert.match(launch(made('series', 1), ['setup'], { PORT: '70000' }).stderr, /PORT is a number up to 65535/);
  const d = made('series', 1), key = 'k'.repeat(36), server = createServer(handler(d, 'x', key)); await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const got = await new Promise((ok, fail) => {
    const q = request({ port: server.address().port, host: '127.0.0.1', method: 'PUT', path: '/art/big.png', headers: { 'x-key': key } }, (a) => { let t = ''; a.on('data', (x) => { t += x; }); a.on('end', () => ok([a.statusCode, JSON.parse(t).error])); });
    q.on('error', fail); const sent = new Promise((done) => q.on('finish', done)); q.end(Buffer.alloc(20 * 1024 * 1024)); const answer = ok; ok = (v) => sent.then(() => answer(v));
  });
  assert.deepEqual(got, [400, 'That file is too large.']); assert.ok(!readdirSync(join(d, 'art')).includes('big.png'));
  server.close(); server.closeAllConnections();
});

test('removing all parts also forgets which copy was the app icon', async () => {
  const d = generative({ icon: 3 }), key = 'k'.repeat(36), server = createServer(handler(d, 'x', key)); C.mixed(d, 12, 'one'); await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const st = await (await fetch(`http://127.0.0.1:${server.address().port}/parts`, { method: 'DELETE', headers: { 'x-key': key } })).json(); server.close(); server.closeAllConnections();
  assert.equal(st.settings.icon, undefined); assert.ok(!('icon' in C.readSettings(d))); assert.doesNotMatch(st.problems.join(), /"icon"/);
});

test('the storage node: its zip is read, and only real addresses are used', () => {
  const body = Buffer.from('node '.repeat(50)), packed = deflateRawSync(body), name = Buffer.from('logos-storage');
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(packed.length, 20); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + packed.length, 16);
  const zip = Buffer.concat([local, name, packed, central, name, end]);
  assert.deepEqual(unzip(zip, 'logos-storage'), body);
  assert.throws(() => unzip(zip, 'other'), /no other/);
  assert.throws(() => unzip(Buffer.from('no'), 'x'), /zip/);
  const good = 'spr:' + 'Ab-_9'.repeat(20);
  assert.deepEqual(nodesIn([{ spr: good }, { spr: '--nat=x' }, { spr: good + ' --x' }, null, {}]), [good]);
  assert.deepEqual(nodesIn({ error: 1 }), []);
});
test('a listing is done when the Registry has its file', async () => {
  const sha = 'a'.repeat(64), said = []; let n = 0;
  const look = (codes) => async (url) => { assert.ok(url.endsWith('/blob/' + sha)); const c = codes[n++]; if (!c) throw new Error('offline'); return { status: c }; };
  assert.equal(await copied(sha, { every: 0, look: look([404, 0, 200]), tell: (t) => said.push(t) }), true); assert.equal(n, 3); assert.match(said[0], /Keep the computer on/);
  n = 0; assert.equal(await copied(sha, { every: 0, tries: 2, look: look([404, 404, 200]), tell: () => {} }), false); assert.equal(n, 2);
  assert.equal(await copied('../x', { look: () => assert.fail('asked') }), false);
});
test('the Registry form link carries the app, whatever is in its name', () => {
  const u = new URL(formLink({ name: 'Cats & Dogs #1', app: 'cats_dogs', version: '1.0.0', repo: 'https://github.com/me/cats-dogs' }));
  assert.equal(u.pathname, '/jefdiesel/lez-program-registry/issues/new');
  assert.equal(u.searchParams.get('title'), 'App: Cats & Dogs #1');
  assert.equal(u.searchParams.get('module'), 'cats_dogs');
  assert.equal(u.searchParams.get('release'), 'https://github.com/me/cats-dogs/releases/tag/v1.0.0');
});

test('publish puts only the collection on GitHub, never stray files', () => {
  const base = folder(), d = join(base, 'c'), git = (...a) => execFileSync('git', a, { cwd: d, encoding: 'utf8', env });
  const env = { ...process.env, PATH: `${join(base, 'bin')}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: join(base, 'gitconfig'), NFT_LAUNCHER_DIR: d, NFT_LAUNCHER_HOME: join(base, 'home') };
  execFileSync('mkdir', ['-p', d, join(base, 'bin')]);
  execFileSync('git', ['init', '-q', '--bare', join(base, 'remote.git')]);
  writeFileSync(join(base, 'gitconfig'), `[user]\n name = t\n email = t@example.com\n[url "${join(base, 'remote.git')}"]\n insteadOf = https://github.com/tester/lanterns.git\n`);
  writeFileSync(join(base, 'bin', 'gh'), '#!/bin/sh\ncase "$1 $2" in "api user") echo tester;; "release view"|"repo view") exit 1;; esac\nexit 0\n', { mode: 0o755 });
  example(d, 'series', 3);
  writeFileSync(join(d, 'collection.json'), JSON.stringify({ ...C.readSettings(d), app: 'lanterns' }));
  git('init', '-q', '-b', 'main');
  writeFileSync(join(d, '.gitignore'), 'dist/\n');
  const c = C.load(d);
  writeFileSync(join(d, 'launched.json'), JSON.stringify({ frozen: C.frozen(c), config: 'Jurd7NmEWAmia8jBYkJeL9mE3yJNHgKDiawSmThRvra' }));
  for (const f of ['core.123', 'notes.txt', 'art/unused.psd']) writeFileSync(join(d, f), 'secret');
  const r = spawnSync(process.execPath, [join(ROOT, 'launch.mjs'), 'publish', '--yes'], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  // Basecamp shows nothing, without a word, when the index has another shape.
  const index = JSON.parse(readFileSync(join(d, 'basecamp', 'index.json'), 'utf8'));
  assert.equal(index.schemaVersion, 2); assert.equal(index.repositoryName, 'lanterns');
  assert.equal(index.packages[0].name, 'lanterns'); assert.match(index.packages[0].versions[0].sha256, /^[0-9a-f]{64}$/);
  const sent = execFileSync('git', ['-C', join(base, 'remote.git'), 'ls-tree', '-r', '--name-only', 'main'], { encoding: 'utf8' }).trim().split('\n');
  for (const f of ['core.123', 'notes.txt', 'art/unused.psd']) { assert.ok(!sent.includes(f), f); assert.match(r.stdout, new RegExp(f.replace('.', '\\.'))); }
  for (const f of ['collection.json', 'traits.csv', 'launched.json', 'metadata.json', 'basecamp/index.json', ...c.items.map((i) => `art/${i.file}`)]) assert.ok(sent.includes(f), `${f} is missing`);
});
