// Lumen Ledger — token-radar-01 entry (Node 22, standard library only).
//
// Reads the sealed snapshot, ranks protocols that record no token and are not
// wrapped or staked products, and writes board.json, data.js, the dashboard,
// the screenshots, and dossier.json. No network. No randomness. Two runs
// write the same bytes.
//
//   node main.ts
//   node main.ts --input input/snapshot.json --output .

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string): string | null {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? null : withEquals.slice(name.length + 3);
}

function fail(message: string): never {
  process.stderr.write(`lumen ledger: ${message}\n`);
  process.exit(1);
}

function firstFile(candidates: string[]): string | null {
  for (const c of candidates) {
    const file = c.endsWith('.json') ? c : join(c, 'snapshot.json');
    if (existsSync(file)) return file;
  }
  return null;
}

const inputFile = firstFile([
  arg('input') ?? '',
  process.env.MAKEFUN_INPUT ?? '',
  '/input/snapshot.json',
  '/input',
  join(here, 'input', 'snapshot.json'),
  join(here, 'token-radar-01-kit', 'input', 'snapshot.json'),
].filter((s) => s !== ''));
if (inputFile === null) fail('no snapshot. Pass --input <snapshot.json> or mount /input.');

const out = arg('output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? (existsSync('/output') ? '/output' : here);

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  const same = resolve(from) === resolve(to);
  if (!same) mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    if (!same) copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: need 3, the board, a detail view, and a filtered view`);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

const boardBytes = statSync(join(out, 'board.json')).size;
const dossierBytes = statSync(join(out, 'dossier.json')).size;
process.stdout.write(
  `lumen ledger: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows (${radar.early_size} early, ${radar.set_aside} with a token set aside)\n` +
    `lumen ledger: wrote ${join(out, 'board.json')} (${boardBytes} bytes), ${join(out, 'dossier.json')} (${dossierBytes} bytes), dashboard, ${shots.length} screenshots\n`,
);
