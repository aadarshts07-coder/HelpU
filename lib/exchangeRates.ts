import fs from 'fs';
import path from 'path';

export interface ExchangeRateSnapshot {
  base: 'INR';
  /** Number of INR per 1 unit of foreign currency (e.g. rates.USD ~= 84.5 means 1 USD = 84.5 INR) */
  inrPerUnit: Record<string, number>;
  rateDate: string; // YYYY-MM-DD
  fetchedAt: string; // ISO timestamp
  source: string;
  isFallback: boolean;
}

const DATA_DIR = process.env.VERCEL ? path.join('/tmp', 'data') : path.join(process.cwd(), 'data');
const RATES_CACHE_FILE = path.join(DATA_DIR, 'exchange-rates.json');
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

let inMemorySnapshot: ExchangeRateSnapshot | null = null;
let inflightFetch: Promise<ExchangeRateSnapshot> | null = null;

function readSavedSnapshot(): ExchangeRateSnapshot | null {
  try {
    if (fs.existsSync(RATES_CACHE_FILE)) {
      const raw = fs.readFileSync(RATES_CACHE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as ExchangeRateSnapshot;
      if (parsed && parsed.inrPerUnit && typeof parsed.inrPerUnit.USD === 'number' && parsed.rateDate) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[exchangeRates] Failed to read saved exchange-rates.json:', err);
  }
  return null;
}

function writeSavedSnapshot(snapshot: ExchangeRateSnapshot): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(RATES_CACHE_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
  } catch (err) {
    console.warn('[exchangeRates] Failed to persist exchange-rates.json:', err);
  }
}

async function fetchFromOpenErApi(): Promise<ExchangeRateSnapshot | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/INR', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.result !== 'success' || !data?.rates || typeof data.rates !== 'object') {
      return null;
    }

    // open.er-api with base=INR returns foreign units per 1 INR (e.g. USD: 0.0118).
    // Invert cleanly to store INR per 1 foreign currency unit.
    const inrPerUnit: Record<string, number> = { INR: 1 };
    for (const [code, perInr] of Object.entries(data.rates)) {
      const n = Number(perInr);
      if (Number.isFinite(n) && n > 0) {
        inrPerUnit[code.toUpperCase()] = Number((1 / n).toFixed(6));
      }
    }
    inrPerUnit.INR = 1;

    const rateDate = data.time_last_update_utc
      ? new Date(data.time_last_update_utc).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    return {
      base: 'INR',
      inrPerUnit,
      rateDate,
      fetchedAt: new Date().toISOString(),
      source: 'ExchangeRate-API (open.er-api.com)',
      isFallback: false,
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchFromFrankfurter(): Promise<ExchangeRateSnapshot | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://api.frankfurter.dev/v1/latest?base=INR', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.rates || typeof data.rates !== 'object') return null;

    const inrPerUnit: Record<string, number> = { INR: 1 };
    for (const [code, perInr] of Object.entries(data.rates)) {
      const n = Number(perInr);
      if (Number.isFinite(n) && n > 0) {
        inrPerUnit[code.toUpperCase()] = Number((1 / n).toFixed(6));
      }
    }
    inrPerUnit.INR = 1;

    return {
      base: 'INR',
      inrPerUnit,
      rateDate: typeof data.date === 'string' ? data.date : new Date().toISOString().slice(0, 10),
      fetchedAt: new Date().toISOString(),
      source: 'Frankfurter ECB API',
      isFallback: false,
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

/**
 * Returns daily cached INR exchange rates.
 * Refreshes once per 24h from free public FX endpoints; on network failure returns
 * the last persisted rate snapshot and preserves its saved date.
 */
export async function getDailyExchangeRates(): Promise<ExchangeRateSnapshot | null> {
  const now = Date.now();

  if (inMemorySnapshot && now - new Date(inMemorySnapshot.fetchedAt).getTime() < ONE_DAY_MS) {
    return inMemorySnapshot;
  }

  const diskSnapshot = readSavedSnapshot();
  if (diskSnapshot && now - new Date(diskSnapshot.fetchedAt).getTime() < ONE_DAY_MS) {
    inMemorySnapshot = diskSnapshot;
    return diskSnapshot;
  }

  if (!inflightFetch) {
    inflightFetch = (async () => {
      const live = (await fetchFromOpenErApi()) || (await fetchFromFrankfurter());
      if (live) {
        inMemorySnapshot = live;
        writeSavedSnapshot(live);
        return live;
      }

      // Network failed — gracefully reuse last saved rates with isFallback = true and original rateDate
      if (diskSnapshot) {
        const fallback = { ...diskSnapshot, isFallback: true };
        inMemorySnapshot = fallback;
        return fallback;
      }

      if (inMemorySnapshot) {
        return { ...inMemorySnapshot, isFallback: true };
      }

      return {
        base: 'INR' as const,
        inrPerUnit: { INR: 1 },
        rateDate: '',
        fetchedAt: '',
        source: 'Unavailable',
        isFallback: true,
      };
    })().finally(() => {
      inflightFetch = null;
    });
  }

  const result = await inflightFetch;
  if (!result || Object.keys(result.inrPerUnit).length <= 1) {
    return result?.rateDate ? result : null;
  }
  return result;
}
