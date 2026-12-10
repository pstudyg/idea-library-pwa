import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    ok: true,
    app: 'idea-library-pwa',
    level: 'L1-true-pwa-l2-ready',
    privateConfigured: Boolean(process.env.OWNER_PASSCODE && process.env.APPS_SCRIPT_PRIVATE_URL),
  });
}
