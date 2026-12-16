import { GET as googleStart } from '@/app/api/auth/google/start/route';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return googleStart(req);
}
