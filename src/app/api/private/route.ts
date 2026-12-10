import { NextRequest, NextResponse } from 'next/server';

/**
 * Level 1 Private Mode Serverless Proxy.
 * Validates the owner's Bearer passcode against server-only env vars,
 * then forwards to the private Apps Script JSON endpoint (never exposed to browser).
 * In Level 2, replace the forwarding target with Supabase Postgres queries — frontend unchanged.
 */
export async function POST(req: NextRequest) {
  const ownerPasscode = process.env.OWNER_PASSCODE;
  const upstreamUrl = process.env.APPS_SCRIPT_PRIVATE_URL;
  const proxySecret = process.env.APPS_SCRIPT_PROXY_SECRET || '';

  if (!ownerPasscode) {
    return NextResponse.json(
      { error: 'OWNER_PRIVATE_MODE_NOT_CONFIGURED (請先喺 Vercel 設定 OWNER_PASSCODE 及 APPS_SCRIPT_PRIVATE_URL)' },
      { status: 503 }
    );
  }

  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token || token !== ownerPasscode) {
    return NextResponse.json({ error: 'UNAUTHORIZED: 私人解鎖密鑰不正確' }, { status: 401 });
  }

  if (!upstreamUrl) {
    return NextResponse.json(
      { error: 'UPSTREAM_NOT_CONFIGURED (尚未設定 APPS_SCRIPT_PRIVATE_URL)' },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const upstreamRes = await fetch(upstreamUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, secret: proxySecret }),
      redirect: 'follow',
    });
    const text = await upstreamRes.text();
    try {
      const parsed = JSON.parse(text);
      if (parsed && parsed.ok === false && parsed.error) {
        const status = String(parsed.error).includes('UNAUTHORIZED') ? 401 : 400;
        return NextResponse.json(parsed, { status });
      }
      return NextResponse.json(parsed, { status: upstreamRes.ok ? 200 : upstreamRes.status });
    } catch {
      return NextResponse.json(
        { error: 'UPSTREAM_INVALID_JSON', detail: text.slice(0, 200) },
        { status: 502 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'PROXY_ERROR' },
      { status: 500 }
    );
  }
}
