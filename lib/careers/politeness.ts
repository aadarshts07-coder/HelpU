export const TRANSPARENT_BOT_USER_AGENT =
  'HelpU-CareerDiscovery/1.0 (+https://helpu.app/bot; polite-cache-30m)';

export const CAREER_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DOMAIN_MIN_GAP_MS = 650;
const ROBOTS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface RobotsCacheEntry {
  fetchedAt: number;
  disallowPaths: string[];
  allowPaths: string[];
}

const domainLastRequest = new Map<string, number>();
const robotsCache = new Map<string, RobotsCacheEntry>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForDomainRateLimit(hostname: string): Promise<void> {
  const key = hostname.toLowerCase();
  const prev = domainLastRequest.get(key) || 0;
  const elapsed = Date.now() - prev;
  if (elapsed < DOMAIN_MIN_GAP_MS) {
    await sleep(DOMAIN_MIN_GAP_MS - elapsed);
  }
  domainLastRequest.set(key, Date.now());
}

function parseRobotsTxt(raw: string): RobotsCacheEntry {
  const lines = raw.split(/\r?\n/);
  const disallowPaths: string[] = [];
  const allowPaths: string[] = [];
  let inStarBlock = false;
  let sawAnyAgent = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) {
      if (sawAnyAgent) inStarBlock = false;
      continue;
    }

    const uaMatch = line.match(/^User-agent:\s*(.+)$/i);
    if (uaMatch) {
      const agent = uaMatch[1].trim();
      sawAnyAgent = true;
      inStarBlock = agent === '*' || agent.toLowerCase().includes('helpu');
      continue;
    }

    if (!inStarBlock) continue;

    const disallowMatch = line.match(/^Disallow:\s*(.*)$/i);
    if (disallowMatch) {
      const p = disallowMatch[1].trim();
      if (p) disallowPaths.push(p);
      continue;
    }

    const allowMatch = line.match(/^Allow:\s*(.*)$/i);
    if (allowMatch) {
      const p = allowMatch[1].trim();
      if (p) allowPaths.push(p);
    }
  }

  return {
    fetchedAt: Date.now(),
    disallowPaths,
    allowPaths,
  };
}

export async function isAllowedByRobots(targetUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(targetUrl);
    const origin = parsed.origin;
    const cached = robotsCache.get(origin);

    let rules: RobotsCacheEntry | undefined = cached;
    if (!rules || Date.now() - rules.fetchedAt > ROBOTS_CACHE_TTL_MS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch(`${origin}/robots.txt`, {
          headers: { 'User-Agent': TRANSPARENT_BOT_USER_AGENT },
          signal: controller.signal,
        });
        if (res.ok) {
          const text = await res.text();
          rules = parseRobotsTxt(text);
        } else {
          rules = { fetchedAt: Date.now(), disallowPaths: [], allowPaths: [] };
        }
      } finally {
        clearTimeout(timer);
      }
      robotsCache.set(origin, rules);
    }

    const pathname = parsed.pathname || '/';
    let longestAllow = -1;
    for (const a of rules.allowPaths) {
      if (pathname.startsWith(a) && a.length > longestAllow) {
        longestAllow = a.length;
      }
    }

    let longestDisallow = -1;
    for (const d of rules.disallowPaths) {
      if (d === '/') {
        if (0 > longestDisallow) longestDisallow = 1;
      } else if (pathname.startsWith(d) && d.length > longestDisallow) {
        longestDisallow = d.length;
      }
    }

    if (longestDisallow === -1) return true;
    return longestAllow >= longestDisallow;
  } catch {
    return true;
  }
}

export async function politeFetch(
  url: string,
  options: RequestInit & { timeoutMs?: number; retries?: number; skipRobotsCheck?: boolean } = {}
): Promise<Response> {
  const { timeoutMs = 9000, retries = 1, skipRobotsCheck = false, headers, ...rest } = options;
  const parsed = new URL(url);

  if (!skipRobotsCheck) {
    const allowed = await isAllowedByRobots(url);
    if (!allowed) {
      throw new Error(`Disallowed by robots.txt for ${parsed.hostname}${parsed.pathname}`);
    }
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await waitForDomainRateLimit(parsed.hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...rest,
        headers: {
          'User-Agent': TRANSPARENT_BOT_USER_AGENT,
          Accept: 'application/json, text/html;q=0.9, */*;q=0.8',
          ...(headers || {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          await sleep(500 * (attempt + 1));
          continue;
        }
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await sleep(400 * (attempt + 1));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Request failed');
}
