#!/usr/bin/env node
// SPDX-License-Identifier: MIT OR Apache-2.0
// Your NFT collection as a Logos app:
//
//   node launch.mjs setup      choose, add art, set traits (opens a page on this computer)
//   node launch.mjs mix        generative only: deals out the traits, into traits.csv
//   node launch.mjs check      what will be made, and what it costs; sends nothing
//   node launch.mjs create     stores the art and makes the collection on the LEZ testnet
//   node launch.mjs build      makes the app, dist/<app>-<version>.lgx (Mac and Linux in one)
//   node launch.mjs publish    puts the code and the app on your GitHub
//   node launch.mjs list       lists the app on the LEZ Program Registry
//   node launch.mjs status     what is done and what is next
//
// create, publish and list ask first. --yes answers for you.
import { createInterface } from 'node:readline/promises';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from './lib/collection.mjs';
import { NET, balance, collection, mintOf } from './lib/chain.mjs';
import { iconOf } from './lib/icon.mjs';
import { pack, readTree, sha256 } from './lib/lgx.mjs';
import { HOME, bin, help, helperFor, install, payNew, run, wallet } from './lib/tools.mjs';
import { STORAGE, storage } from './lib/storage.mjs';
import { PIONEERS_LIST } from './template/qml/logic.mjs';

const CODE = dirname(fileURLToPath(import.meta.url));
const DIR = process.env.NFT_LAUNCHER_DIR || CODE;
const at = (...p) => join(DIR, ...p);
const say = (t = '') => console.log(t);
const num = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const yes = process.argv.includes('--yes');
class Stop extends Error {}
const stop = (m) => { throw new Stop(m); };

// What was sent, in launched.json: public facts only, safe to commit.
const readDone = () => existsSync(at('launched.json')) ? JSON.parse(readFileSync(at('launched.json'), 'utf8')) : {};
function saveDone(d) {
  writeFileSync(at('launched.json.tmp'), JSON.stringify(d, null, 2) + '\n');
  renameSync(at('launched.json.tmp'), at('launched.json'));
}
/// What the person types, or '' when the input ends first.
export function answer(question, input = process.stdin, output = process.stdout) {
  const io = createInterface({ input, output });
  return new Promise((ok) => { io.once('close', () => ok('')); io.question(question).then((a) => { ok(a); io.close(); }, () => ok('')); });
}
async function agree(question) {
  if (yes) return;
  if (!process.stdin.isTTY) stop(`${question}\nNothing was done. Run it again with --yes to agree.`);
  if ((await answer(`${question} Type yes: `)).trim().toLowerCase() !== 'yes') stop('Stopped. Nothing was done.');
}
function ready() {
  const c = C.load(DIR);
  if (c.problems.length) stop('Fix this first:\n' + c.problems.map((p) => `  - ${p}`).join('\n'));
  const d = readDone();
  if (d.frozen && d.frozen !== C.frozen(c)) stop('The name, description, type, copies, pictures and traits are fixed once "create" has started. Put them back as they were, or start a new collection in a new clone.');
  helperFor(c.settings.type);
  return { c, d };
}

// ── Cost: measured on the testnet, rounded up ───────────────────────────────
export const COST = { file: 160_000n, byte: 23n, create: 3_000_000n, list: 3_000_000n, update: 2_000_000n, lane: 1_500_000n };
/// A picture takes two blocks, about two minutes, so several wallets store them side by side.
/// Paying a wallet takes a block too, so few pictures use few.
export const lanesFor = (n) => n < 6 ? 1 : Math.min(8, Math.round(Math.sqrt(2 * n)));
const minutes = (n) => { const k = lanesFor(n); return Math.ceil(n / k) * 2 + (k - 1) + 4; };
const fileCost = (bytes) => COST.file + BigInt(bytes) * COST.byte;
function costLeft(c, d) {
  const up = d.uploads || {};
  let n = d.config ? 0n : COST.create;
  const left = c.stored.filter((i) => !up[i.sha256]);
  for (const i of left) n += fileCost(i.bytes.length);
  n += BigInt(lanesFor(left.length) - 1) * COST.lane;
  if (c.settings.type === 'series' && !d.uri) n += fileCost(25 + 64 * c.items.length);
  return n;
}

const made = (s, c) => s.type === 'series' ? `A series: ${num(c.items.length)} pictures, one copy of each.`
  : c.parts ? `Generative: ${num(s.copies)} pictures put together from ${num(c.parts.layers.reduce((n, l) => n + l.values.length, 0))} parts, one copy of each.`
    : `Editions: ${num(s.copies)} copies of one picture.`;
function describe(c, d) {
  const s = c.settings;
  say(`${s.name}, by ${s.by}`);
  say(made(s, c));
  say('Public, free to claim, open to anyone. LEZ testnet.');
  if (c.kinds.length) say(`Traits: ${c.kinds.join(', ')}.`);
  say(`App icon: ${s.icon ? `the picture of copy ${s.icon}` : existsSync(at('art', 'icon.png')) ? 'art/icon.png' : 'the first picture'}.`);
  c.notes.forEach((n) => say(`Note: ${n}`));
  if (!d.config) {
    say(`Cost: about ${num(costLeft(c, d))} test LEZ for ${num(Math.ceil(c.total / 1024))} KB of ${c.parts ? 'parts and traits' : 'pictures'} and the collection. What isn't used stays in the launch wallet.`);
    const wait = minutes(c.stored.filter((i) => !(d.uploads || {})[i.sha256]).length);
    say(`Time: about ${wait < 90 ? `${wait} minutes` : `${Math.ceil(wait / 60)} hours`}, more when the testnet is slow.`);
    if (c.stored.length > 100 || c.total > 5 * 1024 * 1024) say('The launch faucet pays for 100 pictures and 5 MB of art at most. For the rest, "create" stops and shows where to send test LEZ.');
    if (s.type === 'series') say('Copies are given out in the order of traits.csv, and that order is public.');
    if (s.type === 'generative') say('Each copy gets its line of traits.csv at random, drawn after it is minted, so nobody can know it beforehand. No line comes up twice. Near the end people can work out which ones are left.');
  }
}

function mixCopies() {
  if (readDone().frozen) stop('The traits are fixed once "create" has started.');
  const s = C.readSettings(DIR);
  if (C.readRows(DIR).length > 1 && !yes) stop('traits.csv has copies in it already. To deal them out again, run: node launch.mjs mix --yes');
  const at = process.argv.indexOf('--seed'), seed = at > 0 ? process.argv[at + 1] : randomBytes(6).toString('hex');
  if (!seed || seed.startsWith('--')) stop('--seed needs a word after it.');
  try { C.mixed(DIR, s.copies, seed); } catch (e) { stop(e.message); }
  say(`${num(s.copies)} copies, no two alike, in traits.csv (seed ${seed}).\nNext: node launch.mjs check`);
}

const NOT_YET = 'Generative collections can\'t be made yet: the mint program that draws them isn\'t on the testnet. Nothing was sent or paid.';
async function check() {
  const { c, d } = ready();
  describe(c, d);
  if (!d.config && !mintOf(c.settings.type).ready) return say(`\nThe collection is ready. ${NOT_YET}`);
  say('\nEverything is ready. Next: node launch.mjs ' + (d.config ? 'build' : 'create'));
}

// ── create ──────────────────────────────────────────────────────────────────
const artOf = (c) => ({ pictures: c.stored.length, bytes: c.total });
async function post(url, body, seconds) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(seconds * 1000) });
    return await r.json().catch(() => ({ error: `it answered ${r.status}` }));
  } catch (e) { return { error: e.message }; }
}
const arrived = async (account, minutes) => { for (let i = 0; i < minutes * 6; i++) { if (await balance(account) > 0n) return true; await pause(10); } return false; };
/// A new account can only be paid through its first key, which wallets don't send to. Both
/// faucets do, and after that its address works everywhere.
async function faucets(a, art) {
  say('Asking the launch faucet for test LEZ…');
  const ask = () => post(NET.faucet, { account: a.public_initial_key, pictures: art.pictures, bytes: art.bytes }, 110);
  let f = await ask();
  for (let i = 0; i < 2 && !f.tx && f.busy; i++) { say('  It is busy. Trying again in a minute…'); await pause(60); f = await ask(); }
  if (f.tx) say(`  It sent ${num(f.amount)}. Waiting for it to arrive…`);
  if (f.tx && await arrived(a.public, 8)) return '';
  say(`  ${f.error || 'It has not arrived.'}\nAsking the second faucet. This can take a few minutes…`);
  const g = await post(NET.faucet2, { jsonrpc: '2.0', id: 1, method: 'bridge_faucet', params: [a.public_initial_key, a.public, a.public] }, 400);
  const v = g.result || g;
  // It gives up before a slow block does, and what it sent still arrives.
  if (await arrived(a.public, 5)) return '';
  const why = v.error && v.error.message ? v.error.message : v.error;
  return typeof why === 'string' ? why : 'nothing arrived';
}
async function fund(w, need, art) {
  const a = await help(w, ['ensure-wallet', '--wallet-dir', w.env.LEE_WALLET_HOME_DIR]);
  let have = await balance(a.public);
  if (have === 0n) {
    const why = await faucets(a, art);
    have = await balance(a.public);
    if (have === 0n) stop(`No faucet could pay right now (${why}).
Try again tomorrow, or send ${num(need)} test LEZ or more yourself.
A new wallet's first payment has to go to its initial key, for example from Names Wallet:

  ${a.public_initial_key}

Its address, for every payment after that:

  ${a.public}

Then run this again. It goes on where it stopped.`);
    say(`${num(have)} test LEZ arrived.`);
  }
  if (have >= need) return a.public;
  stop(`The launch wallet has ${num(have)} test LEZ and needs ${num(need)}.\nSend ${num(need - have)} or more from Names Wallet, or any LEZ wallet, to:\n\n  ${a.public}\n\nThen run this again. It goes on where it stopped.`);
}
const pause = (s) => new Promise((ok) => setTimeout(ok, s * 1000));

async function upload(w, d, key, file, label, list) {
  d.uploads = d.uploads || {};
  if (d.uploads[key]) return d.uploads[key];
  mkdirSync(w.progress, { recursive: true, mode: 0o700 });
  for (let i = 1; ; i++) {
    try {
      const r = await help(w, ['chunk-upload', '--wallet-dir', w.env.LEE_WALLET_HOME_DIR, '--file', file, '--progress-file', join(w.progress, key + '.json'), ...(list ? ['--art-list'] : [])]);
      d.uploads[key] = r.uri; saveDone(d);
      say(`${label}: stored.`);
      return r.uri;
    } catch (e) {
      if (i >= 4) throw e;
      say(`  ${e.message.split('\n')[0]}\n  Trying again in 30 seconds…`);
      await pause(30);
    }
  }
}

/// Stores every picture that isn't yet, several at a time.
async function storeAll(w, d, c, payer) {
  mkdirSync(at('dist', 'art'), { recursive: true });
  // The same picture twice is stored once.
  const queue = [...new Map(c.stored.filter((i) => !(d.uploads || {})[i.sha256]).map((i) => [i.sha256, i])).values()];
  if (!queue.length) return;
  const lanes = lanesFor(queue.length);
  const share = queue.reduce((n, i) => n + fileCost(i.bytes.length), 0n) / BigInt(lanes) + COST.lane * 2n / 3n;
  if (!c.parts) say(`Storing ${num(queue.length)} pictures${lanes > 1 ? `, ${lanes} at a time` : ''}…`);
  const work = async (one) => {
    while (queue.length) {
      const i = queue.shift(), file = at('dist', 'art', `${String(i.number).padStart(4, '0')}.${i.type}`);
      writeFileSync(file, i.bytes);
      try { await upload(one, d, i.sha256, file, c.parts ? 'The parts and traits' : `Picture ${i.number} of ${c.stored.length}`); } catch (e) { queue.push(i); throw e; }
    }
  };
  const busy = [];
  for (let k = 1; k < lanes && queue.length; k++) {
    const lane = wallet(c.settings.app, k);
    try {
      const a = await help(lane, ['ensure-wallet', '--wallet-dir', lane.env.LEE_WALLET_HOME_DIR]);
      const have = await balance(a.public);
      if (have === 0n) await payNew(w, payer, a.public_initial_key, share);
      else if (have < share) await help(w, ['transfer', '--wallet-dir', w.env.LEE_WALLET_HOME_DIR, '--to', a.public, '--amount', String(share - have)]);
      busy.push(work(lane).catch(() => {}));
    } catch (e) { say(`  An extra wallet couldn't be paid (${e.message.split('\n')[0]}). Going on without it.`); }
  }
  // Whatever an extra wallet couldn't store, the launch wallet does.
  await work(w);
  await Promise.all(busy);
  await work(w);
}

async function create() {
  const { c, d } = ready();
  if (d.config) return say(`The collection is on chain already: ${d.config}\nNext: node launch.mjs build`);
  const mint = mintOf(c.settings.type);
  if (!mint.ready) stop(NOT_YET);
  describe(c, d);
  await agree('\nStore the art and make this collection? It can\'t be changed after.');
  await install(say);
  const w = wallet(c.settings.app);
  d.frozen = C.frozen(c); saveDone(d);
  const payer = await fund(w, costLeft(c, d), artOf(c));

  await storeAll(w, d, c, payer);
  const uris = c.stored.map((i) => d.uploads[i.sha256]);
  if (!d.uri) {
    if (c.settings.type === 'series') {
      const text = 'pioneers-art-list/v1\n' + uris.join('\n') + '\n';
      const file = at('dist', 'art', 'list.txt');
      writeFileSync(file, text);
      d.uri = await upload(w, d, sha256(text), file, 'The list of pictures', true);
    } else d.uri = uris[0];
    saveDone(d);
  }
  // The collection's address is fixed before it is sent, so a rerun finds one that landed.
  if (!d.salt) {
    const a = await help(w, ['new-public-account', '--wallet-dir', w.env.LEE_WALLET_HOME_DIR]);
    d.staging = a.account; d.salt = randomBytes(32).toString('hex'); saveDone(d);
  }
  const pdas = await help(w, ['mint', 'pdas', '--mint-program', mint.id, '--salt', d.salt, '--staging', d.staging]);
  const pda = (k) => { const m = new RegExp(`${k}[^\\n]*?([1-9A-HJ-NP-Za-km-z]{32,44})`).exec(pdas); if (!m) stop('The collection\'s address couldn\'t be worked out.'); return m[1]; };
  const config = pda('config_pda');
  let live = await collection(config, c.settings.type);
  for (let i = 1; !live; i++) {
    say('Making the collection…');
    try {
      await help(w, [mint.init, '--wallet-dir', w.env.LEE_WALLET_HOME_DIR, '--mint-program', mint.id, '--nft-program', NET.nft,
        `--name=${c.settings.name}`, '--copies', String(c.settings.copies), '--uri', d.uri, '--staging', d.staging, '--salt', d.salt, `--description=${c.settings.description}`, ...mint.more]);
    } catch (e) { if (i >= 3) throw e; say(`  ${e.message.split('\n')[0]}\n  Looking again in 60 seconds…`); await pause(60); }
    live = await collection(config, c.settings.type);
  }
  if (live.name !== c.settings.name || live.uri !== d.uri || live.copies !== c.settings.copies) stop(`The collection on chain (${config}) isn't the one described here. Don't publish it.`);
  Object.assign(d, { network: 'LEZ testnet 0.4.1', mint: mint.id, config, definition: pda('definition_pda'), creator: payer }); saveDone(d);
  say(`\n${c.settings.name} is on chain.\nCollection: ${config}\nNext: node launch.mjs build`);
}

// ── build ───────────────────────────────────────────────────────────────────
// "sample": true says so wherever people meet the collection. The name and description on chain stay as they are.
export const title = (s) => s.sample ? `${s.name} (sample)` : s.name;
export const about = (s) => [s.sample ? 'A sample collection, made to show what NFT Launcher does.' : '', s.description].filter(Boolean).join(' ');
const author = (s) => s.lns ? `lns:${s.lns}` : s.by;
const metadata = (s) => ({
  name: s.app, display_name: title(s), author: author(s), version: s.version, type: 'ui_qml', category: 'art',
  description: about(s) || `${s.name}: an NFT collection by ${s.by}`,
  view: 'qml/Main.qml', icon: 'src/icons/icon.png', dependencies: [], optional_dependencies: ['logos_pioneers', 'logos_pioneers_core'],
  uses: [{ intent: 'lez.nft.mint' }, { intent: 'somewhere.compose' }],
});
export function buildApp(c, d) {
  const s = c.settings;
  const tree = Object.fromEntries(Object.entries(readTree(join(CODE, 'template', 'qml'))).map(([p, b]) => ['qml/' + p, b]));
  const items = c.parts ? [] : c.items.map((i) => ({ name: i.name, picture: `art/${String(i.number).padStart(4, '0')}.${i.type}`, width: i.width, height: i.height, traits: Object.entries(i.traits) }));
  items.forEach((i, n) => { tree['qml/' + i.picture] = c.items[n].bytes; });
  // A generative collection's app holds the parts and puts them together on screen.
  const parts = c.parts && { ...c.parts.recipe, layers: c.parts.layers.map((l, n) => ({ name: l.name, values: l.values, pictures: l.pictures.map((p, i) => {
    const path = `art/${n + 1}-${i + 1}.png`;
    tree['qml/' + path] = p.bytes;
    return [p.value, p.when, path];
  }) })) };
  // JSON inside a script: these two characters end a line in older engines.
  const js = (v, space = 1) => JSON.stringify(v, null, space).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  tree['qml/data.mjs'] = Buffer.from(`// Made by launch.mjs from collection.json, traits.csv and launched.json.\nexport var COLLECTION = ${js({ name: s.name, description: about(s), by: s.by, type: s.type, copies: s.copies, config: d.config, link: s.page || s.repo || '' })}\nexport var ITEMS = ${js(items)}\nexport var PARTS = ${parts ? js(parts, 0) : 'null'}\n`);
  const icon = (c.icon && iconOf(c.icon)) || readFileSync(join(CODE, 'template', 'icon.png'));
  tree['src/icons/icon.png'] = icon;
  const meta = metadata(s);
  tree['metadata.json'] = Buffer.from(JSON.stringify(meta, null, 2) + '\n');
  return { ...pack(meta, tree, { 'icon.png': icon }), icon, tree };
}
async function build() {
  const { c, d } = ready();
  if (!d.config) stop('Make the collection first: node launch.mjs create');
  const live = await collection(d.config, c.settings.type);
  if (!live || live.name !== c.settings.name || live.uri !== d.uri) stop('The collection in launched.json isn\'t on chain as described here.');
  const { bytes } = buildApp(c, d);
  mkdirSync(at('dist'), { recursive: true });
  const file = `${c.settings.app}-${c.settings.version}.lgx`;
  writeFileSync(at('dist', file), bytes);
  say(`dist/${file}  ${num(Math.ceil(bytes.length / 1024))} KB  sha256 ${sha256(bytes)}`);
  say('Try it: Basecamp → Package Manager → Install Local Package.\nNext: node launch.mjs publish');
}

// ── publish ─────────────────────────────────────────────────────────────────
async function sh(cmd, args, what) {
  const r = await run(cmd, args, { cwd: DIR });
  if (r.code !== 0) stop(`${what}:\n${(r.err || r.out).trim().split('\n').slice(-5).join('\n')}`);
  return r.out.trim();
}
function repoOf(c, remote) {
  const m = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(c.settings.repo || remote || '');
  return m ? m[1] : null;
}
const TEMPLATE = 'jefdiesel/nft-launcher';
const LAUNCHER = '# NFT Launcher for Logos';
const plain = (t) => t.replace(/[\\`*_[\]<>#|!]/g, '\\$&');
export const readme = (s, list) => `# ${plain(title(s))}

${about(s) ? plain(about(s)) + '\n\n' : ''}An NFT collection by ${plain(s.by)} for Logos Basecamp: ${s.type === 'series' ? `${num(s.copies)} pictures, one copy of each` : s.type === 'generative' ? `${num(s.copies)} pictures put together from parts, one copy of each` : `${num(s.copies)} copies of one picture`}. Free to mint, on the LEZ testnet.

## Install

In Basecamp open Package Manager, then Manage Repositories, and add these two addresses. The first has Logos Pioneers, which does the minting; the second has ${plain(s.name)}.

\`\`\`
${PIONEERS_LIST}
\`\`\`

\`\`\`
${list}
\`\`\`

Then install Logos Pioneers and ${plain(s.name)} from Applications.

Made with [NFT Launcher](https://github.com/${TEMPLATE}); [how it works](docs/LAUNCHER.md).
`;
async function publish() {
  const { c, d } = ready();
  const s = c.settings;
  if (!d.config) stop('Make the collection first: node launch.mjs create');
  if ((await run('gh', ['auth', 'status']).catch(() => ({ code: 1 }))).code !== 0) stop('Publishing uses GitHub\'s own tool. Install it from https://cli.github.com, run "gh auth login", then run this again.');
  let remote = (await run('git', ['remote', 'get-url', 'origin'], { cwd: DIR })).out.trim();
  if (repoOf({ settings: {} }, remote) === TEMPLATE) { await sh('git', ['remote', 'rename', 'origin', 'template'], 'git'); remote = ''; }
  const me = await sh('gh', ['api', 'user', '--jq', '.login'], 'GitHub');
  const repo = repoOf(c, remote) || `${me}/${s.app.replace(/_/g, '-')}`;
  if (repo === TEMPLATE) stop('"repo" in collection.json is the launcher itself. Name a repository of your own.');
  const tag = `v${s.version}`, file = `${s.app}-${s.version}.lgx`;
  const url = `https://github.com/${repo}`;
  if ((await run('gh', ['release', 'view', tag, '-R', repo])).code === 0) stop(`${url} already has ${tag}. Raise "version" in collection.json to publish a new one.`);
  await agree(`Put this folder and ${file} on ${url}, for everyone to see?`);

  s.repo = url;
  C.writeSettings(DIR, { ...C.readSettings(DIR), repo: url }, C.readRows(DIR));
  const { bytes, manifest, icon } = buildApp(c, d);
  mkdirSync(at('dist'), { recursive: true });
  writeFileSync(at('dist', file), bytes);
  writeFileSync(at('dist', 'SHA256SUMS'), `${sha256(bytes)}  ${file}\n`);
  // The files Basecamp and the Registry read from the repository.
  const raw = `https://raw.githubusercontent.com/${repo}/main/basecamp`;
  const link = `${url}/releases/download/${tag}/${file}`;
  const iconName = `${sha256(icon)}.png`;
  rmSync(at('basecamp'), { recursive: true, force: true });
  mkdirSync(at('basecamp'));
  writeFileSync(at('basecamp', iconName), icon);
  writeFileSync(at('basecamp', 'logos-repo.json'), JSON.stringify({ schemaVersion: 1, name: s.app.replace(/_/g, '-'), displayName: title(s), description: metadata(s).description, homepage: url, indexUrl: `${raw}/index.json`, trustedSigners: [] }, null, 2) + '\n');
  writeFileSync(at('basecamp', 'index.json'), JSON.stringify({ schemaVersion: 2, repositoryName: s.app.replace(/_/g, '-'), generatedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), packages: [{ name: s.app, versions: [{
    releasedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), publisherRef: tag, url: link, urls: [link], size: bytes.length,
    sha256: sha256(bytes), rootHash: manifest.hashes.root, manifest, icon: { path: iconName, sha256: sha256(icon), size: icon.length },
  }] }] }, null, 1) + '\n');
  writeFileSync(at('metadata.json'), JSON.stringify({ ...metadata(s), repository: url }, null, 2) + '\n');

  // The launcher's own README makes way for one about this collection.
  if (existsSync(at('README.md')) && readFileSync(at('README.md'), 'utf8').startsWith(LAUNCHER)) {
    mkdirSync(at('docs'), { recursive: true });
    writeFileSync(at('docs', 'LAUNCHER.md'), readFileSync(at('README.md'), 'utf8').replace('](docs/', '](').replace('](AGENTS.md)', '](../AGENTS.md)'));
    writeFileSync(at('README.md'), readme(s, `${raw}/logos-repo.json`));
  }
  // Only the collection's own files go public. Anything else in the folder stays here.
  await sh('git', ['add', '-u'], 'git');
  const own = ['collection.json', 'traits.csv', 'launched.json', 'metadata.json', 'README.md', 'docs/LAUNCHER.md', ...(c.parts ? c.parts.files : c.items.map((i) => `art/${i.file}`))].filter((f) => existsSync(at(f)));
  await sh('git', ['add', '--', ...new Set(own), 'basecamp'], 'git');
  const rest = (await run('git', ['ls-files', '--others', '--exclude-standard'], { cwd: DIR })).out.trim();
  if (rest) say(`Not published, because they aren't part of the collection:\n${rest.split('\n').slice(0, 10).map((f) => `  ${f}`).join('\n')}\nTo include one, run "git add" on it and publish a new version.`);
  if ((await run('git', ['diff', '--cached', '--quiet'], { cwd: DIR })).code !== 0) await sh('git', ['commit', '-q', '-m', `${s.name} ${s.version}`], 'git couldn\'t save the files');
  await sh('git', ['branch', '-M', 'main'], 'git');
  if ((await run('gh', ['repo', 'view', repo])).code !== 0) await sh('gh', ['repo', 'create', repo, '--public', '--description', metadata(s).description.slice(0, 300)], 'GitHub couldn\'t make the repository');
  if (!remote) await sh('git', ['remote', 'add', 'origin', `${url}.git`], 'git');
  await sh('git', ['-c', 'credential.https://github.com.helper=', '-c', 'credential.https://github.com.helper=!gh auth git-credential', 'push', '-q', '-u', 'origin', 'main'], 'GitHub refused the push');
  await sh('gh', ['release', 'create', tag, at('dist', file), at('dist', 'SHA256SUMS'), '-R', repo, '--target', 'main', '--title', `${title(s)} ${s.version}`,
    '--notes', `${metadata(s).description}\n\nInstall: in Basecamp open Package Manager → Manage Repositories, add both addresses, then install Logos Pioneers (it does the minting) and ${title(s)}:\n\n${PIONEERS_LIST}\n\n${raw}/logos-repo.json`], 'GitHub couldn\'t make the release');
  say(`\nPublished: ${url}/releases/tag/${tag}\nPeople install it in Basecamp: Package Manager → Manage Repositories → add both\n${PIONEERS_LIST}\n${raw}/logos-repo.json\nNext: node launch.mjs list`);
}

// ── list ────────────────────────────────────────────────────────────────────
/// The Registry's own form, filled in as far as GitHub allows. GitHub adds the label it needs only when a person sends it there.
export function formLink(s) {
  const q = new URLSearchParams({ template: 'claim-app.yml', title: `App: ${title(s)}`, module: s.app, release: `${s.repo}/releases/tag/v${s.version}` });
  return `https://github.com/jefdiesel/lez-program-registry/issues/new?${q}`;
}
/// The file people download, checked against the index: the Registry's tool takes its version and hashes from it.
async function released(s) {
  const v = JSON.parse(readFileSync(at('basecamp', 'index.json'), 'utf8')).packages[0].versions.find((x) => x.publisherRef === `v${s.version}`);
  if (!v) stop(`Version ${s.version} isn't published yet: node launch.mjs publish`);
  const r = await fetch(v.url, { signal: AbortSignal.timeout(60000) });
  const bytes = Buffer.from(await r.arrayBuffer());
  if (!r.ok || sha256(bytes) !== v.sha256) stop(`The file at ${v.url} isn't the one that was published here.`);
  mkdirSync(at('dist'), { recursive: true });
  const file = at('dist', `${s.app}-${s.version}.lgx`);
  writeFileSync(file, bytes);
  return file;
}
async function commitOf(s) {
  const line = await sh('git', ['ls-remote', `${s.repo}.git`, `refs/tags/v${s.version}`], 'GitHub');
  if (!/^[0-9a-f]{40}\s/.test(line)) stop(`${s.repo} has no v${s.version}. Run: node launch.mjs publish`);
  return line.slice(0, 40);
}
// The Registry app gets the listing's file from this copy and has no Install button before it is there.
export async function copied(sha, { every = 30, tries = 100, look = fetch, tell = say } = {}) {
  if (!/^[0-9a-f]{64}$/.test(sha || '')) return false;
  for (let i = 0; i < tries; i++) {
    try { if ((await look(`https://registry.nameswallet.app/blob/${sha}`, { method: 'HEAD', signal: AbortSignal.timeout(15000) })).status === 200) return true; } catch { /* asked again below */ }
    if (i === 0) tell('Waiting until the Registry has copied the listing\'s file from this computer. Usually 15 to 45 minutes. Keep the computer on.');
    else if ((i * every) % 300 === 0) tell(`  Still waiting, ${(i * every) / 60} min so far…`);
    if (i + 1 < tries) await pause(every);
  }
  return false;
}
async function list() {
  const { c, d } = ready();
  const s = c.settings;
  if (!d.config || !s.repo) stop('Publish the app first: node launch.mjs publish');
  const w = wallet(s.app);
  const env = { ...w.env, LEZREG_CONFIG_DIR: join(w.dir, 'lezreg'), LEZREG_STORAGE_API: STORAGE };
  const lezreg = (args) => run(join(bin, 'lezreg'), ['--network', 'testnet', ...args], { env });
  const tail = (r) => (r.err.trim() || r.out).trim().split('\n').slice(-5).join('\n');
  const ask = (why) => say(`You can't list it from here right now: ${why}.\n\nAsk the Registry to list it instead. Open this form:\n${formLink(s)}\n\nTwo things to fill in there:\n  What do you want?   List my app\n  Your repository     ${s.repo}\nThen press Create.\n\nA person approves each request; they are read once a day. The app works without a listing.`);
  await install(say);
  if ((await run(join(bin, 'lezreg'), ['--version'])).code !== 0) return ask('the Registry\'s tool doesn\'t run on this processor');
  const account = (await help(w, ['ensure-wallet', '--wallet-dir', w.env.LEE_WALLET_HOME_DIR])).public;
  // The chain says whether it is listed; the tool can give up before a slow block does.
  const onChain = async () => {
    try { const r = await lezreg(['show', s.app, '--json']); return JSON.parse(r.out).entries.find((e) => e.entry.registrant === account); } catch { return undefined; }
  };
  const current = (e) => e && e.entry.version === s.version;
  const done = async (e) => {
    d.listed = s.version; saveDone(d);
    say(`${s.name} ${s.version} is on the Registry.`);
    say(await copied(e.entry.idl?.sha256) ? `The Registry app can install it now, for people who added your app list:\n  https://raw.githubusercontent.com/${repoOf(c)}/main/basecamp/logos-repo.json\n\nIts page: https://registry.nameswallet.app/e/${e.address}/`
      : 'The Registry hasn\'t copied the listing\'s file yet, so its app shows no Install button. Keep this computer on and run this again later. It costs nothing.');
  };
  const old = await onChain();
  if (d.listed === s.version && !old) return say(`${s.name} ${s.version} is on the Registry already.`);
  const why = await storage(say);
  if (current(old)) return done(old);
  if (why) return ask(why);
  await fund(w, old ? COST.update : COST.list, artOf(c)); // An update sets aside about 1.42 million.
  const commit = await commitOf(s);
  let args = ['add', s.repo, '--module', s.app, '--publisher', `Public/${account}`, '--payer', `Public/${account}`, '--developer', s.by,
    '--catalog', `https://raw.githubusercontent.com/${repoOf(c)}/main/basecamp/logos-repo.json`, '--lgx', await released(s), '--commit', commit,
    '--title', title(s), '--description', metadata(s).description, '--tag', 'nft', ...(s.sample ? ['--tag', 'sample'] : []),
    '--name', s.lns || '']; // Without --name the tool makes a name up.
  if (old) {
    // Listed before: the same entry gets the new version.
    const made = await lezreg([...args, '--dry-run', '--json']);
    if (made.code !== 0) stop(`The Registry's check refused it:\n${tail(made)}`);
    const file = join(w.dir, 'listing.json');
    writeFileSync(file, JSON.stringify(JSON.parse(made.out).descriptor));
    args = ['update', '--entry', old.address, '--version', s.version, '--commit', commit, '--description', metadata(s).description, '--idl-cid', 'push', '--idl-file', file, '--payer', account];
    say(`${s.name} is listed as ${old.entry.version}. This changes it to ${s.version}.`);
  }
  const dry = await lezreg([...args, '--dry-run']);
  const plan = old ? [] : /plan sha256\s+([0-9a-f]{64})/.exec(dry.out);
  if (dry.code !== 0 || !plan) stop(`The Registry's check refused it:\n${tail(dry)}`);
  say(dry.out.split('\n').filter((l) => !/^dry-run/.test(l) && (s.lns || !/does not yet declare "author"/.test(l))).join('\n').trim());
  await agree(old ? '\nUpdate it on the LEZ Program Registry?' : '\nList this app on the LEZ Program Registry?');
  const sent = await lezreg([...args, '--yes', ...(old ? [] : ['--plan-sha256', plan[1]])]);
  if (sent.code === 0) say(sent.out.trim().split('\n').slice(-4).join('\n') + '\n');
  else say('Checking whether it arrived. This can take 5 minutes…');
  for (let i = 0; i < 20; i++) { const now = await onChain(); if (current(now)) return done(now); await pause(15); }
  stop(sent.code === 0 ? 'It was sent but isn\'t on the Registry yet. Run this again in a few minutes.' : `It wasn't listed:\n${tail(sent)}`);
}

function status() {
  const c = C.load(DIR), d = readDone(), s = c.settings;
  const line = (ok, t) => say(`${ok ? '✓' : '·'} ${t}`);
  line(c.problems.length === 0, c.problems.length ? `Settings: ${c.problems.length} to fix (node launch.mjs check)` : `Settings: ${s.name}, ${s.type}, ${num(s.copies)} copies`);
  line(d.config, d.config ? `Collection: ${d.config}` : `Collection: not made yet, ${Object.keys(d.uploads || {}).length} files stored`);
  line(existsSync(at('dist', `${s.app}-${s.version}.lgx`)), existsSync(at('dist', `${s.app}-${s.version}.lgx`)) ? `App: ${s.app}-${s.version}.lgx` : 'App: not built yet');
  line(s.repo && existsSync(at('basecamp', 'index.json')), `GitHub: ${s.repo || 'not published yet'}`);
  line(d.listed === s.version, `Registry: ${d.listed ? `listed as ${d.listed}` : 'not listed yet'}`);
}
async function setup() { const m = await import('./setup/server.mjs'); try { await m.serve(DIR, join(CODE, 'launch.mjs')); } catch (e) { stop(e.message); } }

const steps = { setup, mix: mixCopies, check, create, build, publish, list, status };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const step = steps[process.argv[2]];
  if (!step) { const top = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(2); say(top.slice(0, top.findIndex((l) => !l.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(process.argv[2] ? 2 : 0); }
  try { await step(); } catch (e) { console.error('\n' + (e instanceof Stop ? e.message : `Something went wrong: ${e.message}`)); process.exitCode = 1; }
}
