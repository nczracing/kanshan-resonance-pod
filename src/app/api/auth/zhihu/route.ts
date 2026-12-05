import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getZhihuSessionUser, ZHIHU_AUTH_COOKIE_NAME } from '@/lib/auth';

interface ZhihuUserProfile {
  uid: string | null;
  name: string | null;
  headline: string | null;
}

function extractZhihuUserProfile(payload: unknown): ZhihuUserProfile {
  if (!payload || typeof payload !== 'object') {
    return { uid: null, name: null, headline: null };
  }
  const root = payload as Record<string, unknown>;
  const source =
    (root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : null) ||
    (root.Data && typeof root.Data === 'object' ? (root.Data as Record<string, unknown>) : null) ||
    (root.user && typeof root.user === 'object' ? (root.user as Record<string, unknown>) : null) ||
    root;

  const rawUid = source.uid ?? source.id ?? source.url_token ?? source.UrlToken;
  const rawName = source.fullname ?? source.Fullname ?? source.name;
  const rawHeadline = source.headline ?? source.Headline;

  return {
    uid: rawUid !== undefined && rawUid !== null && String(rawUid).trim() ? String(rawUid).trim() : null,
    name: typeof rawName === 'string' && rawName.trim() ? rawName.trim() : null,
    headline: typeof rawHeadline === 'string' && rawHeadline.trim() ? rawHeadline.trim() : null,
  };
}

async function fetchZhihuUserProfile(
  headers: Record<string, string>
): Promise<ZhihuUserProfile> {
  try {
    const res = await fetch('https://openapi.zhihu.com/user', {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { uid: null, name: null, headline: null };
    return extractZhihuUserProfile(await res.json());
  } catch {
    return { uid: null, name: null, headline: null };
  }
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const action = sp.get('action') || 'status';
  // Official Zhihu OAuth実測 callback uses `authorization_code`, fallback to `code`
  const authCode = sp.get('authorization_code') || sp.get('code');

  const appId =
    process.env.ZHIHU_OAUTH_APP_ID?.trim() || process.env.ZHIHU_CLIENT_ID?.trim();
  const appKey =
    process.env.ZHIHU_OAUTH_APP_KEY?.trim() || process.env.ZHIHU_CLIENT_SECRET?.trim();
  const redirectUri =
    process.env.ZHIHU_OAUTH_REDIRECT_URI?.trim() || 'http://localhost:3000/api/auth/zhihu';
  const oauthConfigured = Boolean(appId && appKey);

  if (action === 'logout') {
    const res = NextResponse.json({ ok: true, authenticated: false });
    res.cookies.delete(ZHIHU_AUTH_COOKIE_NAME);
    return res;
  }

  if (action === 'demo_login') {
    const userPayload = {
      uid: 'demo',
      name: '看山体验官',
      badge: '评审测试账号',
      isDemo: true,
    };
    const res = NextResponse.json({
      ok: true,
      authenticated: true,
      user: userPayload,
      oauthConfigured,
    });
    // Session cookie: cleared automatically when the user closes/exits the browser
    res.cookies.set(ZHIHU_AUTH_COOKIE_NAME, JSON.stringify(userPayload), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    });
    return res;
  }

  if (action === 'login') {
    if (!oauthConfigured) {
      return NextResponse.json(
        {
          error:
            '未配置知乎 OAuth 凭证（ZHIHU_OAUTH_APP_ID / ZHIHU_OAUTH_APP_KEY），请在 .env.local 填写后重试。',
          oauthConfigured: false,
        },
        { status: 400 }
      );
    }

    const authorizeUrl = new URL('https://openapi.zhihu.com/authorize');
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('app_id', appId!);
    authorizeUrl.searchParams.set('response_type', 'code');
    return NextResponse.redirect(authorizeUrl.toString());
  }

  if (authCode) {
    if (!oauthConfigured) {
      return NextResponse.json(
        {
          error: '收到授权码但未配置 ZHIHU_OAUTH_APP_ID / ZHIHU_OAUTH_APP_KEY，无法换取令牌。',
          oauthConfigured: false,
        },
        { status: 400 }
      );
    }

    try {
      const formBody = new URLSearchParams({
        app_id: appId!,
        app_key: appKey!,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code: authCode,
      });

      const tokenRes = await fetch('https://openapi.zhihu.com/access_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString(),
        signal: AbortSignal.timeout(6000),
      });

      if (!tokenRes.ok) {
        return NextResponse.json(
          { error: `知乎 OAuth 换取令牌失败（HTTP ${tokenRes.status}）` },
          { status: 502 }
        );
      }

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        data?: { access_token?: string };
        Data?: { access_token?: string };
        code?: number;
      };
      const accessToken =
        tokenJson.access_token ||
        tokenJson.data?.access_token ||
        tokenJson.Data?.access_token;
      if (!accessToken) {
        return NextResponse.json(
          { error: '知乎 OAuth 响应缺少 access_token' },
          { status: 502 }
        );
      }

      const accessSecret =
        process.env.ZHIHU_ACCESS_SECRET?.trim() || process.env.ZHIHU_API_KEY?.trim();

      let profile: ZhihuUserProfile = { uid: null, name: null, headline: null };
      if (accessSecret) {
        profile = await fetchZhihuUserProfile({
          Authorization: `Bearer ${accessSecret}`,
          'X-OAuth-Token': accessToken,
          'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
          'Content-Type': 'application/json',
        });
      }
      if (!profile.name && !profile.uid) {
        profile = await fetchZhihuUserProfile({
          Authorization: `Bearer ${accessToken}`,
        });
      }

      const fallbackUid = `zhihu_${createHash('sha256').update(accessToken).digest('hex').slice(0, 12)}`;
      const userPayload = {
        uid: profile.uid || profile.name || fallbackUid,
        name: profile.name || '知乎授权用户',
        badge: profile.headline || '已通过知乎 OAuth 授权',
        isDemo: false,
      };

      const res = NextResponse.redirect(new URL('/', redirectUri));
      res.cookies.set(ZHIHU_AUTH_COOKIE_NAME, JSON.stringify(userPayload), {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 7,
      });
      return res;
    } catch (err) {
      return NextResponse.json(
        {
          error: `知乎 OAuth 回调处理失败：${err instanceof Error ? err.message : '网络错误'}`,
        },
        { status: 502 }
      );
    }
  }

  // Default: action === 'status'
  const user = getZhihuSessionUser(req);

  return NextResponse.json({
    authenticated: Boolean(user),
    user,
    oauthConfigured,
  });
}
