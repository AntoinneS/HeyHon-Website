import type { APIRoute } from 'astro';
import {
  ADMIN_COOKIE_NAME,
  getAdminSecret,
  signAdminSessionToken,
  verifyAdminPasscode,
} from '@/lib/adminAuth';

export const POST: APIRoute = async ({ request, locals, url }) => {
  try {
    const env = locals.runtime?.env;
    const secret = getAdminSecret(env);
    if (!secret) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'ADMIN_DASHBOARD_KEY is not configured yet in Cloudflare Workers.',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const body = (await request.json().catch(() => ({}))) as { passcode?: string };
    const valid = await verifyAdminPasscode(body.passcode || '', env);
    if (!valid) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid Command Center passcode.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const token = await signAdminSessionToken(secret);
    const isSecure = url.protocol === 'https:';
    const cookie = `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${
      isSecure ? '; Secure' : ''
    }`;

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': cookie,
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Login failed.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const DELETE: APIRoute = async ({ url }) => {
  const isSecure = url.protocol === 'https:';
  const cookie = `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${
    isSecure ? '; Secure' : ''
  }`;
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': cookie,
    },
  });
};
