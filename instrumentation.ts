export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const fs = await import('fs');
    const path = await import('path');
    const dotenv = await import('dotenv');

    const rootDir = process.cwd();
    const envPath = path.join(rootDir, '.env');
    const envLocalPath = path.join(rootDir, '.env.local');

    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: false });
    }
    if (fs.existsSync(envLocalPath)) {
      dotenv.config({ path: envLocalPath, override: false });
    }

    const { logAuthEnvStartupCheck } = await import('./lib/env');
    logAuthEnvStartupCheck();

    const { prewarmCareerPortalCache } = await import('./lib/careers/aggregator');
    prewarmCareerPortalCache();
  }
}
