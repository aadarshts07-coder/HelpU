import fs from 'fs';
import path from 'path';

export interface AuthEnvStatus {
  envFilesLoaded: string[];
  googleConfigured: boolean;
  missingGoogleVars: string[];
  googleRedirectUri: string;
  jwtConfigured: boolean;
  missingJwtVars: string[];
  smtpConfigured: boolean;
  missingSmtpVars: string[];
  allMissingRequired: string[];
}

function applyNonEmptyEnvFromFile(filePath: string, overrideEmptyOnly: boolean): boolean {
  if (!fs.existsSync(filePath)) return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const dotenv = require('dotenv');
    const parsed = dotenv.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, string>;
    for (const [key, rawVal] of Object.entries(parsed)) {
      const val = (rawVal ?? '').trim();
      if (!val) continue;
      const current = (process.env[key] ?? '').trim();
      if (!overrideEmptyOnly || current === '') {
        process.env[key] = val;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads `.env` and `.env.local` using dotenv when running in Node.js.
 * Never lets an empty placeholder (`""`) overwrite a populated value, and
 * picks up newly added credentials from `.env` / `.env.local`.
 */
export function ensureEnvLoaded(): string[] {
  if (typeof process === 'undefined' || process.env.NEXT_RUNTIME === 'edge') {
    return [];
  }

  const loaded: string[] = [];
  const rootDir = process.cwd();
  const envPath = path.join(rootDir, '.env');
  const envLocalPath = path.join(rootDir, '.env.local');

  // Load .env first, then .env.local (filling any empty/missing values)
  if (applyNonEmptyEnvFromFile(envPath, true)) loaded.push('.env');
  if (applyNonEmptyEnvFromFile(envLocalPath, true)) loaded.push('.env.local');

  return loaded;
}

export function getAuthEnvStatus(): AuthEnvStatus {
  const envFilesLoaded = ensureEnvLoaded();

  const missingGoogleVars: string[] = [];
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_ID.trim()) {
    missingGoogleVars.push('GOOGLE_CLIENT_ID');
  }
  if (!process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_CLIENT_SECRET.trim()) {
    missingGoogleVars.push('GOOGLE_CLIENT_SECRET');
  }

  const rawAppUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    'http://localhost:3000'
  )
    .trim()
    .replace(/\/$/, '');
  const appUrl = /^https?:\/\//i.test(rawAppUrl)
    ? rawAppUrl
    : `${/^(localhost|127\.0\.0\.1)/i.test(rawAppUrl) ? 'http' : 'https'}://${rawAppUrl}`;
  const googleRedirectUri =
    process.env.GOOGLE_REDIRECT_URI?.trim() || `${appUrl}/auth/google/callback`;

  const missingJwtVars: string[] = [];
  const jwtSecret = process.env.JWT_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || '';
  if (jwtSecret.length < 16) {
    missingJwtVars.push('JWT_SECRET');
  }

  const smtpUser = process.env.SMTP_USER?.trim() || process.env.EMAIL_SERVER_USER?.trim() || '';
  const smtpPass = process.env.SMTP_PASS?.trim() || process.env.EMAIL_SERVER_PASSWORD?.trim() || '';
  const missingSmtpVars: string[] = [];
  if (!smtpUser) missingSmtpVars.push('SMTP_USER');
  if (!smtpPass) missingSmtpVars.push('SMTP_PASS');

  return {
    envFilesLoaded,
    googleConfigured: missingGoogleVars.length === 0,
    missingGoogleVars,
    googleRedirectUri,
    jwtConfigured: missingJwtVars.length === 0,
    missingJwtVars,
    smtpConfigured: missingSmtpVars.length === 0,
    missingSmtpVars,
    allMissingRequired: [...missingGoogleVars, ...missingJwtVars],
  };
}

/**
 * Prints a clear startup diagnostic summary to the server console once on boot
 * showing which auth environment variables are present or missing.
 */
export function logAuthEnvStartupCheck(): AuthEnvStatus {
  const status = getAuthEnvStatus();
  const g = globalThis as Record<string, any>;
  if (g.__HELP_U_AUTH_ENV_LOGGED__) {
    return status;
  }
  g.__HELP_U_AUTH_ENV_LOGGED__ = true;

  const smtpHost =
    process.env.SMTP_HOST?.trim() || process.env.EMAIL_SERVER_HOST?.trim() || 'smtp.gmail.com';
  const smtpPort =
    process.env.SMTP_PORT?.trim() || process.env.EMAIL_SERVER_PORT?.trim() || '587';

  console.log('\n==================== HELP U AUTH STARTUP CHECK ====================');
  console.log(
    `[Auth Env] Google OAuth : ${
      status.googleConfigured
        ? 'CONFIGURED'
        : `MISSING (${status.missingGoogleVars.join(', ')})`
    }`
  );
  console.log(`[Auth Env] Redirect URI : ${status.googleRedirectUri}`);
  console.log(
    `[Auth Env] JWT Signing  : ${
      status.jwtConfigured ? 'CONFIGURED' : `MISSING (${status.missingJwtVars.join(', ')})`
    }`
  );
  console.log(
    `[Auth Env] Gmail SMTP   : ${
      status.smtpConfigured
        ? `CONFIGURED (${smtpHost}:${smtpPort})`
        : `NOT CONFIGURED (${status.missingSmtpVars.join(', ')}) — Dev mode logs 6-digit codes to console`
    }`
  );

  if (status.missingGoogleVars.length > 0 || status.missingJwtVars.length > 0) {
    console.warn(
      `[Auth Env WARNING] Add missing variables to .env.local (or .env) and restart the server: ${[
        ...status.missingGoogleVars,
        ...status.missingJwtVars,
      ].join(', ')}`
    );
  }
  console.log('===================================================================\n');

  return status;
}
