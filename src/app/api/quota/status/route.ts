import { NextRequest, NextResponse } from 'next/server';
import {
  attachGuestQuotaCookie,
  getQuotaStatusForRequest,
} from '@/lib/quota';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { quota, identity } = await getQuotaStatusForRequest(req);
    const res = NextResponse.json(quota, {
      headers: {
        'Cache-Control': 'no-store',
      },
    });
    attachGuestQuotaCookie(res, identity);
    return res;
  } catch {
    return NextResponse.json(
      { error: 'Gagal memuat status kuota harian.' },
      { status: 500 }
    );
  }
}
