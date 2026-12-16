import crypto from 'crypto';
import { ensureEnvLoaded } from './env';

export interface GoogleTokenClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string | null;
}

export class GoogleOAuthError extends Error {
  code: string;
  redirectUri?: string;

  constructor(code: string, message: string, redirectUri?: string) {
    super(message);
    this.name = 'GoogleOAuthError';
    this.code = code;
    this.redirectUri = redirectUri;
  }
}

interface GoogleJwk {
  kid: string;
  kty: string;
  alg: string;
  use: string;
  n: string;
  e: string;
}

let cachedJwks: { keys: GoogleJwk[]; expiresAt: number } | null = null;

function getGoogleClientConfig(): { clientId: string; clientSecret: string } {
  ensureEnvLoaded();
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';

  const missing: string[] = [];
  if (!clientId) missing.push('GOOGLE_CLIENT_ID');
  if (!clientSecret) missing.push('GOOGLE_CLIENT_SECRET');

  if (missing.length > 0) {
    throw new GoogleOAuthError(
      'missing_env',
      `Missing required Google OAuth environment variables: ${missing.join(', ')}`
    );
  }

  return { clientId, clientSecret };
}

export function isGoogleOAuthConfigured(): boolean {
  ensureEnvLoaded();
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function getGoogleRedirectUri(req: Request): string {
  ensureEnvLoaded();
  if (process.env.GOOGLE_REDIRECT_URI?.trim()) {
    return process.env.GOOGLE_REDIRECT_URI.trim();
  }
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl) {
    return `${appUrl.replace(/\/$/, '')}/auth/google/callback`;
  }
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000';
  const proto =
    req.headers.get('x-forwarded-proto')?.split(',')[0].trim() ||
    (req.url.startsWith('https:') ? 'https' : 'http');
  return `${proto}://${host}/auth/google/callback`;
}

export function buildGoogleAuthUrl(params: {
  req: Request;
  state: string;
  nonce: string;
}): string {
  const { clientId } = getGoogleClientConfig();
  const redirectUri = getGoogleRedirectUri(params.req);

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', params.state);
  url.searchParams.set('nonce', params.nonce);
  url.searchParams.set('prompt', 'select_account');
  url.searchParams.set('access_type', 'online');

  return url.toString();
}

export async function exchangeGoogleAuthCode(
  code: string,
  req: Request
): Promise<{ idToken: string; redirectUri: string }> {
  const { clientId, clientSecret } = getGoogleClientConfig();
  const redirectUri = getGoogleRedirectUri(req);

  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    cache: 'no-store',
  });

  const data = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !data.id_token) {
    const errCode = String(data.error || 'token_exchange_failed');
    console.error(
      `[Google OAuth] Token exchange failed (${errCode}):`,
      data.error_description || tokenRes.status,
      '| redirect_uri:',
      redirectUri
    );

    if (errCode === 'redirect_uri_mismatch') {
      throw new GoogleOAuthError(
        'redirect_uri_mismatch',
        `Google OAuth redirect_uri_mismatch for ${redirectUri}`,
        redirectUri
      );
    }
    if (errCode === 'invalid_client' || errCode === 'unauthorized_client') {
      throw new GoogleOAuthError(
        'invalid_client',
        'Invalid GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.'
      );
    }
    throw new GoogleOAuthError(
      'google_auth_failed',
      data.error_description || 'Failed to verify Google authorization code.'
    );
  }

  return { idToken: data.id_token as string, redirectUri };
}

async function fetchGoogleJwks(): Promise<GoogleJwk[]> {
  if (cachedJwks && cachedJwks.expiresAt > Date.now()) {
    return cachedJwks.keys;
  }

  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new GoogleOAuthError('google_auth_failed', 'Unable to fetch Google signing certificates.');
  }

  const json = await res.json();
  const keys = Array.isArray(json.keys) ? (json.keys as GoogleJwk[]) : [];
  if (keys.length === 0) {
    throw new GoogleOAuthError('google_auth_failed', 'Google returned empty JWKS.');
  }

  let ttlMs = 3600 * 1000;
  const cacheControl = res.headers.get('cache-control');
  const maxAgeMatch = cacheControl?.match(/max-age=(\d+)/i);
  if (maxAgeMatch) {
    ttlMs = Math.min(24 * 3600 * 1000, Math.max(60 * 1000, Number(maxAgeMatch[1]) * 1000));
  }

  cachedJwks = { keys, expiresAt: Date.now() + ttlMs };
  return keys;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((segment.length + 3) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
}

/**
 * Cryptographically validates a Google ID Token on the server side using Google's RS256 JWKS.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  expectedNonce?: string
): Promise<GoogleTokenClaims> {
  const { clientId } = getGoogleClientConfig();

  if (!idToken || typeof idToken !== 'string') {
    throw new GoogleOAuthError('google_auth_failed', 'Missing Google ID token.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new GoogleOAuthError('google_auth_failed', 'Malformed Google ID token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string; typ?: string }>(headerB64);
  const payload = decodeBase64UrlJson<Record<string, any>>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new GoogleOAuthError('google_auth_failed', 'Unsupported Google token signing algorithm.');
  }

  let keys = await fetchGoogleJwks();
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    cachedJwks = null;
    keys = await fetchGoogleJwks();
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new GoogleOAuthError('google_auth_failed', 'Matching Google signing key not found.');
  }

  const publicKey = crypto.createPublicKey({ key: jwk as any, format: 'jwk' });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signatureBytes = Buffer.from(
    signatureB64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((signatureB64.length + 3) % 4),
    'base64'
  );

  const signatureValid = crypto.verify('RSA-SHA256', signingInput, publicKey, signatureBytes);
  if (!signatureValid) {
    throw new GoogleOAuthError('google_auth_failed', 'Google ID token signature verification failed.');
  }

  const validIssuers = new Set(['https://accounts.google.com', 'accounts.google.com']);
  if (!validIssuers.has(String(payload.iss || ''))) {
    throw new GoogleOAuthError('google_auth_failed', 'Invalid Google token issuer.');
  }

  if (String(payload.aud || '') !== clientId) {
    throw new GoogleOAuthError('invalid_client', 'Google token audience mismatch.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new GoogleOAuthError('google_auth_failed', 'Google ID token has expired.');
  }

  if (expectedNonce) {
    const tokenNonce = String(payload.nonce || '');
    const a = Buffer.from(tokenNonce, 'utf8');
    const b = Buffer.from(expectedNonce, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new GoogleOAuthError('oauth_state_mismatch', 'Google token nonce verification failed.');
    }
  }

  if (payload.email_verified !== true || typeof payload.email !== 'string') {
    throw new GoogleOAuthError('google_auth_failed', 'Your Google account email must be verified.');
  }

  const email = payload.email.toLowerCase().trim();
  return {
    sub: String(payload.sub),
    email,
    emailVerified: true,
    name: String(payload.name || email.split('@')[0] || 'User').trim(),
    picture: typeof payload.picture === 'string' ? payload.picture : null,
  };
}
