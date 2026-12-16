import { NextResponse } from 'next/server';
import { getDailyExchangeRates } from '@/lib/exchangeRates';

export const dynamic = 'force-dynamic';

export async function GET() {
  const snapshot = await getDailyExchangeRates();
  if (!snapshot) {
    return NextResponse.json(
      {
        error: 'Exchange rates unavailable right now.',
        base: 'INR',
        inrPerUnit: { INR: 1 },
        rateDate: null,
        isFallback: true,
      },
      { status: 200 }
    );
  }
  return NextResponse.json(snapshot);
}
