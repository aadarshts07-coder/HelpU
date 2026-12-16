import { handleGoogleCallback } from '@/lib/googleCallbackHandler';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handleGoogleCallback(req);
}
