/**
 * Edge- and Node-compatible JWT (HS256), Cookie, and CSRF security helpers.
 * Uses Web Crypto API (crypto.subtle) so middleware.ts and API route handlers
 * share identical cryptographic verification.
 */

export const ACCESS_COOKIE_NAME = 'helpu_session';
export const REFRESH_COOKIE_NAME = 'helpu_refresh';
export const PENDING_AUTH_COOKIE_NAME = 'helpu_pending_auth';
export const OAUTH_STATE_COOKIE_NAME = 'helpu_oauth_state';
export const CSRF_COOKIE_NAME = 'helpu_csrf';

export const ACCESS_TOKEN_TTL_SEC = 15 * 60; // 15 minutes (short-lived JWT)
export const REFRESH_TOKEN_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
export const PENDING_AUTH_TTL_SEC = 15 * 60; // 15 minutes
export const OAUTH_STATE_TTL_SEC = 10 * 60; // 10 minutes
export const CSRF_TTL_SEC = 24 * 60 * 60; // 24 hours

export interface AccessTokenPayload {
  sub: string; // userId
  email: string;
  sid: string; // sessionId
  type: 'access';
  iat: number;
  exp: number;
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  jti: string;
  type: 'refresh';
  iat: number;
  exp: number;
}

export interface PendingAuthPayload {
  sub: string; // userId
  email: string;
  redirect: string;
  type: 'pending_verification';
  iat: number;
  exp: number;
}

export interface OAuthStatePayload {
  state: string;
  nonce: string;
  redirect: string;
  type: 'oauth_state';
  iat: number;
  exp: number;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || secret.trim().length < 16) {
    throw new Error(
      '[Security] JWT_SECRET (or NEXTAUTH_SECRET) must be set in environment variables and be at least 16 characters.'
    );
  }
  return secret;
}

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeString(str: string): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(str));
}

function base64UrlDecodeToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64UrlDecodeToString(input: string): string {
  return new TextDecoder().decode(base64UrlDecodeToBytes(input));
}

async function importHmacKey(): Promise<CryptoKey> {
  const secretBytes = new TextEncoder().encode(getJwtSecret());
  return crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signJwt<T extends Record<string, any>>(
  payload: Omit<T, 'iat' | 'exp'>,
  expiresInSeconds: number
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds,
  };

  const headerEncoded = base64UrlEncodeString(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadEncoded = base64UrlEncodeString(JSON.stringify(fullPayload));
  const signingInput = `${headerEncoded}.${payloadEncoded}`;

  const key = await importHmacKey();
  const sigBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput));
  const sigEncoded = base64UrlEncodeBytes(new Uint8Array(sigBuffer));

  return `${signingInput}.${sigEncoded}`;
}

export async function verifyJwt<T extends { exp?: number; type?: string }>(
  token: string | undefined | null,
  expectedType?: string
): Promise<T | null> {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecodeToString(headerB64));
    if (header.alg !== 'HS256') return null;

    const key = await importHmacKey();
    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const sigBytes = base64UrlDecodeToBytes(sigB64);

    const validSig = await crypto.subtle.verify('HMAC', key, sigBytes as BufferSource, signingInput);
    if (!validSig) return null;

    const payload = JSON.parse(base64UrlDecodeToString(payloadB64)) as T;
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= now) {
      return null;
    }

    if (expectedType && payload.type !== expectedType) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function isRequestHttps(req: Request): boolean {
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return req.url.startsWith('https:') || process.env.NODE_ENV === 'production';
}

/**
 * Safely resolves a full HTTP(S) origin for redirects and OAuth callbacks.
 * Handles Render's `property: host` (which omits `https://`), `RENDER_EXTERNAL_URL`,
 * and reverse-proxy `x-forwarded-host` / `x-forwarded-proto` headers without throwing.
 */
export function normalizeOriginUrl(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  let candidate = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(candidate)) {
    const isLocal = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(candidate);
    candidate = `${isLocal ? 'http' : 'https'}://${candidate}`;
  }
  try {
    return new URL(candidate).origin;
  } catch {
    return null;
  }
}

export function resolvePublicAppOrigin(req?: Request): string {
  const fromEnv =
    normalizeOriginUrl(process.env.NEXT_PUBLIC_APP_URL) ||
    normalizeOriginUrl(process.env.NEXTAUTH_URL) ||
    normalizeOriginUrl(process.env.RENDER_EXTERNAL_URL);

  if (fromEnv) return fromEnv;

  if (req) {
    const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    const host = forwardedHost || req.headers.get('host')?.trim();
    const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();

    if (host && !host.startsWith('0.0.0.0')) {
      const proto = forwardedProto || (isRequestHttps(req) ? 'https' : 'http');
      const resolved = normalizeOriginUrl(`${proto}://${host}`);
      if (resolved) return resolved;
    }

    try {
      const urlOrigin = new URL(req.url).origin;
      if (urlOrigin && !urlOrigin.includes('0.0.0.0')) {
        return urlOrigin;
      }
    } catch {
      // ignore invalid req.url
    }
  }

  return 'http://localhost:3000';
}

export function buildCookie(
  name: string,
  value: string,
  maxAgeSeconds: number,
  options: { httpOnly?: boolean; isHttps: boolean; sameSite?: 'Lax' | 'Strict' } = {
    httpOnly: true,
    isHttps: false,
    sameSite: 'Lax',
  }
): string {
  const httpOnly = options.httpOnly !== false ? '; HttpOnly' : '';
  const sameSite = `; SameSite=${options.sameSite || 'Lax'}`;
  const secure = options.isHttps ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}${httpOnly}${sameSite}${secure}`;
}

export function clearCookie(name: string, isHttps: boolean, httpOnly = true): string {
  const httpOnlyPart = httpOnly ? '; HttpOnly' : '';
  const securePart = isHttps ? '; Secure' : '';
  return `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${httpOnlyPart}; SameSite=Lax${securePart}`;
}

export function parseCookieFromHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      const raw = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

export function generateRandomHexEdge(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function generateSignedCsrfToken(): Promise<string> {
  const nonce = generateRandomHexEdge(24);
  const key = await importHmacKey();
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(nonce));
  const sigHex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${nonce}.${sigHex}`;
}

export async function verifySignedCsrfToken(token: string | null | undefined): Promise<boolean> {
  if (!token || !token.includes('.')) return false;
  const [nonce, sigHex] = token.split('.');
  if (!nonce || !sigHex || nonce.length < 16) return false;
  try {
    const key = await importHmacKey();
    const sigBytes = new Uint8Array(
      (sigHex.match(/.{1,2}/g) || []).map((byte) => parseInt(byte, 16))
    );
    return await crypto.subtle.verify('HMAC', key, sigBytes as BufferSource, new TextEncoder().encode(nonce));
  } catch {
    return false;
  }
}

function constantTimeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Verifies Origin / Referer / Sec-Fetch-Site and optionally double-submit X-CSRF-Token.
 */
export async function verifyCsrfProtection(
  req: Request,
  options: { requireCsrfHeader?: boolean } = {}
): Promise<{ valid: boolean; reason?: string }> {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { valid: true };
  }

  // 1. Sec-Fetch-Site check (modern browsers)
  const secFetchSite = req.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite === 'cross-site') {
    return { valid: false, reason: 'Cross-site requests are not permitted.' };
  }

  // 2. Origin / Referer check against Host
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');

  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return { valid: false, reason: 'Invalid request origin.' };
      }
    } catch {
      return { valid: false, reason: 'Malformed request origin.' };
    }
  } else if (referer && host) {
    try {
      const refererHost = new URL(referer).host;
      if (refererHost !== host) {
        return { valid: false, reason: 'Invalid request referer.' };
      }
    } catch {
      return { valid: false, reason: 'Malformed request referer.' };
    }
  }

  // 3. Double-submit signed CSRF token check when required
  if (options.requireCsrfHeader) {
    const cookieToken = parseCookieFromHeader(req.headers.get('cookie'), CSRF_COOKIE_NAME);
    const headerToken = req.headers.get('x-csrf-token');
    if (!cookieToken || !headerToken || !constantTimeStringEqual(cookieToken, headerToken)) {
      return { valid: false, reason: 'Invalid or missing CSRF token.' };
    }
    const sigOk = await verifySignedCsrfToken(cookieToken);
    if (!sigOk) {
      return { valid: false, reason: 'CSRF token signature verification failed.' };
    }
  }

  return { valid: true };
}
