// Lumen Ledger model. Implied value comes only from the sealed snapshot:
// category comparables (median mcap/TVL of token-bearing peers), seven-day TVL
// change, and how long the protocol has been listed with no token on record.
// No protocol name is special-cased. The same function scores every row.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'ledger-2';
export const GROWTH_FLOOR = -50;
export const GROWTH_CAP = 100;
export const GROWTH_WEIGHT = 0.4;
export const MIN_SAMPLE = 4;
export const MULT_FLOOR = 0.08;
export const MULT_CAP = 8;
export const VALUE_CAP = 100_000_000_000_000;

/** Wrapped, staked, bridged, or exchange products are not a launch of their own. */
export const WRAPPER_CATEGORIES = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'];

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPER_WORD = /(^|[^A-Za-z])(wrapped|staked|staking)([^A-Za-z]|$)/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const DAY_MS = 86_400_000;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export interface Comparable {
  sample: number;
  median: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  multiple: number;
  growth_factor: number;
  tenure_factor: number;
  sample: number;
  blended: boolean;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  ratio: number;
}

export interface RadarData {
  as_of: string;
  floor_usd: number;
  model_version: string;
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  min_sample: number;
  mult_floor: number;
  mult_cap: number;
  global_median: number;
  comparable_count: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  set_aside: number;
  comparables: Record<string, Comparable>;
  rows: BoardRow[];
  live: LiveRow[];
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

export function isWrapper(p: SnapshotProtocol): boolean {
  if (p.category !== null && WRAPPER_CATEGORIES.includes(p.category)) return true;
  if (VERSIONED.test(p.name)) return true;
  if (WRAPPER_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIX.test(p.name)) return true;
  return false;
}

/** Days listed with no token on record. Unreported age stays at 1, not a guessed age. */
export function tenureFactor(age: number | null): number {
  if (age === null) return 1;
  if (age < 90) return 0.82;
  if (age < 180) return 0.94;
  if (age < 365) return 1;
  if (age < 730) return 1.08;
  if (age < 1460) return 1.02;
  return 0.9;
}

export function growthFactor(change: number | null): number {
  const raw = change ?? 0;
  const g = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, raw));
  return Math.round((1 + (g / 100) * GROWTH_WEIGHT) * 1e4) / 1e4;
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  const raw = s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
  return Math.round(raw * 1e6) / 1e6;
}

export function clampMultiple(x: number): number {
  const c = Math.min(MULT_CAP, Math.max(MULT_FLOOR, x));
  return Math.round(c * 1e6) / 1e6;
}

export function buildComparables(protocols: SnapshotProtocol[]): { byCategory: Map<string, Comparable>; globalMedian: number; count: number } {
  const buckets = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (!(p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)) continue;
    if (p.category !== null && WRAPPER_CATEGORIES.includes(p.category)) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const key = p.category ?? 'Uncategorized';
    const list = buckets.get(key);
    if (list === undefined) buckets.set(key, [ratio]);
    else list.push(ratio);
    all.push(ratio);
  }
  const byCategory = new Map<string, Comparable>();
  for (const [key, ratios] of buckets) byCategory.set(key, { sample: ratios.length, median: median(ratios) });
  const globalMedian = all.length > 0 ? median(all) : 0.25;
  return { byCategory, globalMedian, count: all.length };
}

export function categoryMultiple(category: string | null, comps: Map<string, Comparable>, globalMedian: number): { multiple: number; sample: number; blended: boolean } {
  const rec = comps.get(category ?? 'Uncategorized');
  const sample = rec?.sample ?? 0;
  const catMedian = rec?.median ?? globalMedian;
  if (sample >= MIN_SAMPLE) return { multiple: clampMultiple(catMedian), sample, blended: false };
  if (sample === 0) return { multiple: clampMultiple(globalMedian), sample, blended: true };
  const blended = (sample * catMedian + (MIN_SAMPLE - sample) * globalMedian) / MIN_SAMPLE;
  return { multiple: clampMultiple(blended), sample, blended: true };
}

export function impliedValue(tvl: number, multiple: number, growth: number, tenure: number): number {
  const raw = Math.round(tvl * multiple * growth * tenure);
  if (!Number.isFinite(raw)) return 1;
  return Math.min(VALUE_CAP, Math.max(1, raw));
}


const CHAIN_GAS: Record<string, number> = {
  Ethereum: 6.5, Bitcoin: 4, Solana: 0.02, Base: 0.15, Arbitrum: 0.35, Optimism: 0.22,
  Polygon: 0.05, Avalanche: 0.18, BSC: 0.08, Binance: 0.08, Gnosis: 0.04, Scroll: 0.2,
  Linea: 0.18, 'zkSync Era': 0.2, Mantle: 0.08, Blast: 0.12, Manta: 0.1, Mode: 0.12,
  Fraxtal: 0.15, Sonic: 0.05, Sui: 0.03, Aptos: 0.04, Ton: 0.08, Tron: 0.8, Near: 0.05,
  Starknet: 0.25, Metis: 0.1, Celo: 0.04, Moonbeam: 0.08, Kava: 0.06, Cronos: 0.1,
  Fantom: 0.08, Harmony: 0.02, Aurora: 0.12, Filecoin: 0.1, Sei: 0.04, Injective: 0.06,
  Osmosis: 0.03, Cosmos: 0.04, Hyperliquid: 0.05, Berachain: 0.12, Unichain: 0.15,
  'World Chain': 0.12, Ink: 0.12, Abstract: 0.1, Soneium: 0.12, opBNB: 0.06, Core: 0.08,
  'Polygon zkEVM': 0.12, Boba: 0.1, Klaytn: 0.06, Pulse: 0.1, Cardano: 0.3, ICP: 0.04,
};

export function money(n: number): string {
  const cents = Math.round(n * 100);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const body = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (rem === 0) return `${sign}$${body}`;
  return `${sign}$${body}.${String(rem).padStart(2, '0')}`;
}

export function pct(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(2)}%`;
}

export function gasFor(chain: string): number {
  return CHAIN_GAS[chain] ?? 0.4;
}

export function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 400;
  if (tvl >= 250_000_000) return 250;
  if (tvl >= 50_000_000) return 150;
  if (tvl >= 10_000_000) return 80;
  return 40;
}

export function capitalBand(tvl: number): string {
  if (tvl >= 1_000_000_000) return 'TVL is at least $1B';
  if (tvl >= 250_000_000) return 'TVL is $250M to $1B';
  if (tvl >= 50_000_000) return 'TVL is $50M to $250M';
  if (tvl >= 10_000_000) return 'TVL is $10M to $50M';
  return 'TVL is under $10M';
}

export function holdDays(age: number | null): number {
  if (age === null) return 45;
  if (age < 120) return 75;
  if (age < 400) return 45;
  return 30;
}

export function kindOf(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('uncollateral')) return 'uncollateral';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lend';
  if (c.includes('dex') || c.includes('amm')) return 'dex';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option') || c.includes('synthetic')) return 'perp';
  if (c.includes('prediction')) return 'predict';
  if (c.includes('yield') || c.includes('farm') || c.includes('aggregator')) return 'yield';
  if (c.includes('curator') || c.includes('allocator') || c.includes('liquidity manager') || c.includes('risk')) return 'vault';
  if (c.includes('rwa') || c.includes('real world')) return 'rwa';
  if (c.includes('stable')) return 'stable';
  if (c.includes('insur')) return 'insure';
  if (c.includes('launch')) return 'launch';
  if (c.includes('nft')) return 'nft';
  if (c.includes('payment') || c.includes('onramp')) return 'pay';
  if (c.includes('oracle')) return 'oracle';
  if (c.includes('privacy')) return 'privacy';
  if (c.includes('index')) return 'index';
  if (c.includes('basis')) return 'basis';
  if (c.includes('leverag')) return 'lev';
  return 'generic';
}

function pack(text: string, cost: string, time: string): string {
  const suffix = ` Cost: ${cost}. Time: ${time}.`;
  let s = `${text}${suffix}`;
  if (s.length > 600) {
    const room = Math.max(20, 600 - suffix.length - 1);
    s = `${text.slice(0, room).trimEnd()}.${suffix}`;
  }
  s = s.trim();
  if (s.length < 20) s = `${s} Keep a written log of the position.`.slice(0, 600);
  if (s.length > 600) s = s.slice(0, 600).trim();
  return s;
}


function entryText(kind: string, name: string, chain: string, cap: string): string {
  if (kind === 'lend') return `Supply ${cap} of USDC to ${name} on ${chain}, then borrow 20% of that value in the protocol's own stable so the wallet has both a supply and a borrow.`;
  if (kind === 'uncollateral') return `Deposit ${cap} into ${name} on ${chain} only if its own page shows a credit line you already qualify for. Otherwise supply the minimum it accepts and stop.`;
  if (kind === 'dex') return `Add ${cap} as balanced liquidity to the deepest stable-to-stable pool of ${name} on ${chain}. Do not use a one-sided volatile pool.`;
  if (kind === 'perp') return `Deposit ${cap} as margin on ${name} on ${chain} and open one hedge at 1x, sized to the deposit, then leave it. No directional bet.`;
  if (kind === 'predict') return `Fund ${cap} on ${name} and buy one share in its most liquid open market, at the odds the app itself shows.`;
  if (kind === 'yield') return `Deposit ${cap} into the largest vault ${name} lists on ${chain}. Do not compound more than once a week.`;
  if (kind === 'vault') return `Deposit ${cap} into one curator vault of ${name} on ${chain} and keep the share token in the same wallet.`;
  if (kind === 'rwa') return `Subscribe ${cap} of the yield asset ${name} mints on ${chain} and hold the receipt in the farm wallet.`;
  if (kind === 'stable') return `Mint ${cap} of the stable asset through ${name} on ${chain}, against the collateral the app lists first.`;
  if (kind === 'insure') return `Buy ${cap} of cover for 30 days from ${name} on ${chain} and keep the policy token in the farm wallet.`;
  if (kind === 'launch') return `Lock ${cap} in ${name}'s own participation pool on ${chain}. Do not send it to a third-party presale.`;
  if (kind === 'nft') return `Place one bid with ${cap} of buying power on ${name} on ${chain}, and do not cancel it before day 7.`;
  if (kind === 'pay') return `Route one ${cap} transfer through ${name} on ${chain} and keep the receipt in the farm wallet.`;
  if (kind === 'oracle') return `If ${name} accepts a deposit on ${chain}, stake ${cap}. If it does not, use the app once to request data and keep that transaction.`;
  if (kind === 'privacy') return `Shield ${cap} in ${name} on ${chain} and keep the note. Do not route it through a mixer the app does not ship.`;
  if (kind === 'index') return `Buy ${cap} of the index token ${name} mints on ${chain} and hold it in the farm wallet.`;
  if (kind === 'basis') return `Open ${name}'s basis or funding position with ${cap} of margin on ${chain}, delta-neutral if the app offers that preset.`;
  if (kind === 'lev') return `Deposit ${cap} into ${name}'s leveraged vault on ${chain} at the lowest leverage the app offers, 1x if it has it.`;
  return `Deposit ${cap} of USDC into ${name} on ${chain} through the app's own deposit button and keep the receipt.`;
}

function followText(kind: string, name: string, chain: string, cap: string): string {
  if (kind === 'lend' || kind === 'uncollateral') return `Repay a tenth of the borrow on ${name}, or if you did not borrow, supply another small top-up under the ${cap} cap.`;
  if (kind === 'dex') return `Make one small swap in ${name}'s pool on ${chain}, then return the output to the same pool so the inventory is unchanged.`;
  if (kind === 'perp') return `Place one reduce-only order on ${name} that does not increase the 1x hedge, so the account shows a second action.`;
  if (kind === 'predict') return `Sell or add a few shares in the same ${name} market so the position is touched, without opening a second market.`;
  if (kind === 'yield' || kind === 'vault' || kind === 'rwa') return `Claim nothing yet. Open ${name}'s position page on ${chain} and confirm the share balance matches the deposit.`;
  if (kind === 'stable') return `Redeem and remint a tenth of the ${name} stable on ${chain} so the mint path is used twice.`;
  if (kind === 'insure') return `Open the ${name} policy on ${chain} and extend it by seven days, or buy the smallest extra cover the app allows.`;
  if (kind === 'launch' || kind === 'nft' || kind === 'pay') return `Make one more small action in ${name} on ${chain} under the ${cap} cap, then stop for the week.`;
  return `Make one small follow-up action in ${name} on ${chain} (a swap, a vote, or a second deposit under the ${cap} cap).`;
}


export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains[0] ?? 'its primary chain';
  const second = p.chains[1];
  const gas = gasFor(p.chains[0] ?? '');
  const gasText = money(gas);
  const exitGas = money(Math.round(gas * 2 * 100) / 100);
  const capital = capitalFor(p.tvl_usd);
  const capText = money(capital);
  const half = money(capital / 2);
  const hold = holdDays(age);
  const kind = kindOf(p.category);
  const name = p.name;
  const known = p.chains.length > 0 && CHAIN_GAS[p.chains[0]!] !== undefined;
  const gasNote = known ? `${gasText} on ${chain}` : `${gasText} (unlisted chain, flat estimate)`;
  let risk: string;
  if (p.change_7d === null) {
    risk = 'No seven-day TVL change is on record. On day 7, if TVL has fallen more than 15% from your entry, withdraw half.';
  } else if (p.change_7d < -10) {
    risk = `TVL is ${pct(p.change_7d)} over seven days. Start at half size (${half}) and add the rest only if the decline stops.`;
  } else if (p.change_7d > 20) {
    risk = `TVL is ${pct(p.change_7d)} over seven days. Keep the full ${capText} and do not add more while inflows are this fast.`;
  } else {
    risk = `TVL changed ${pct(p.change_7d)} over seven days. Keep the position unless TVL falls more than 15% from your entry day.`;
  }
  const chainStep = second
    ? `After the ${chain} position is open, repeat the same deposit size on ${second} only. Do not bridge the first position out to fund it.`
    : `Stay on ${chain} for the whole hold. A bridge in the middle splits the activity across two histories.`;
  return [
    pack(`Do not buy a token for ${name}: the snapshot records none (no symbol and no CoinGecko id). Use a fresh wallet and keep the seed phrase offline.`, `${gasNote} to fund the wallet`, '10 minutes'),
    pack(`Size the position at ${capText} because ${capitalBand(p.tvl_usd)} (${money(p.tvl_usd)} on record). Do not exceed that.`, `${capText} of capital set aside, nothing spent yet`, '5 minutes'),
    pack(entryText(kind, name, chain, capText), `${capText} of capital and about ${exitGas} of gas`, '20 minutes'),
    pack(followText(kind, name, chain, capText), `about ${gasText} of gas, no added capital`, '15 minutes'),
    pack(`Once a week, make one action on ${name} (a small swap, a repay, or a vote) so the wallet stays active across weekly snapshots.`, `about ${gasText} of gas each week`, '8 minutes a week'),
    pack(`Leave the ${capText} position open for ${hold} days. A shorter stay is often missing from the next snapshot.`, `${capText} stays in the position, no extra fee`, `${hold} days`),
    pack(risk, `${gasText} of gas if you resize, otherwise nothing`, '10 minutes on day 7'),
    pack(`${chainStep} Unwind only in ${name}'s own interface and write the wallet, dates, and transaction ids in a farm log before you leave.`, `about ${exitGas} of gas to exit`, '15 minutes'),
  ];
}


function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

function cmpSlug(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Watchlist first, then every other pre-token protocol that is not a wrapper. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const watch = new Set(snapshot.watchlist);
  const { byCategory, globalMedian } = buildComparables(snapshot.protocols);
  const chosen: SnapshotProtocol[] = [];
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.push(p);
  }
  const early = snapshot.protocols.filter((p) => !watch.has(p.slug) && recordsNoToken(p) && !isWrapper(p));
  early.sort((a, b) => b.tvl_usd - a.tvl_usd || cmpSlug(a.slug, b.slug));
  for (const p of early) chosen.push(p);

  const scored = chosen.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const comp = categoryMultiple(p.category, byCategory, globalMedian);
    const growth = growthFactor(p.change_7d);
    const tenure = tenureFactor(age);
    return { p, age, comp, growth, tenure, implied: impliedValue(p.tvl_usd, comp.multiple, growth, tenure) };
  });
  scored.sort((a, b) => b.implied - a.implied || cmpSlug(a.p.slug, b.p.slug));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    on_watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    multiple: s.comp.multiple,
    growth_factor: s.growth,
    tenure_factor: s.tenure,
    sample: s.comp.sample,
    blended: s.comp.blended,
    farm_steps: farmSteps(s.p, s.age),
  }));
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || cmpSlug(a.slug, b.slug))
    .slice(0, 36)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd ?? 0,
      change_7d: p.change_7d,
      ratio: p.tvl_usd > 0 ? Math.round(((p.mcap_usd ?? 0) / p.tvl_usd) * 1e4) / 1e4 : 0,
    }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const { byCategory, globalMedian, count } = buildComparables(snapshot.protocols);
  const comparables: Record<string, Comparable> = {};
  for (const [key, rec] of [...byCategory.entries()].sort((a, b) => cmpSlug(a[0], b[0]))) comparables[key] = rec;
  const setAside = snapshot.protocols.filter((p) => !recordsNoToken(p)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    growth_floor: GROWTH_FLOOR,
    growth_cap: GROWTH_CAP,
    growth_weight: GROWTH_WEIGHT,
    min_sample: MIN_SAMPLE,
    mult_floor: MULT_FLOOR,
    mult_cap: MULT_CAP,
    global_median: globalMedian,
    comparable_count: count,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.on_watchlist).length,
    live_size: live.length,
    set_aside: setAside,
    comparables,
    rows: board,
    live,
  };
  return { board, radar };
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}


export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`protocol ${i} lacks a slug, a name, or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: typeof o.source === 'string' ? o.source : '', floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug is repeated';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not in the snapshot`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `missing watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is missing`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i}`;
  }
  if (board.length >= 2 && board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) return 'every implied value is the same';
  for (const r of board) {
    if (r.name.trim() === '') return `${r.slug} has an empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > VALUE_CAP) return `${r.slug} implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const step of r.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) return `${r.slug} has a farm step of ${n} characters`;
    }
  }
  return null;
}

