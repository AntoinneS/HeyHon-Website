import type { CloudflareEnv } from '@/env';
import { readServerEnv } from '@/lib/notifications';

export const ADMIN_COOKIE_NAME = 'heyhon_admin_session';

export function getAdminSecret(env: CloudflareEnv | undefined): string | undefined {
  return readServerEnv(env, 'ADMIN_DASHBOARD_KEY') || readServerEnv(env, 'SHEET_SYNC_SHARED_SECRET');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signAdminSessionToken(secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode('heyhon-command-center-v1'));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function isAdminAuthorized(request: Request, env: CloudflareEnv | undefined): Promise<boolean> {
  const secret = getAdminSecret(env);
  if (!secret) return false;

  const headerKey =
    request.headers.get('x-admin-key')?.trim() ||
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ||
    '';
  if (headerKey && timingSafeEqual(headerKey, secret)) {
    return true;
  }

  const cookieToken = readCookie(request.headers.get('cookie'), ADMIN_COOKIE_NAME);
  if (!cookieToken) return false;

  const expectedToken = await signAdminSessionToken(secret);
  return timingSafeEqual(cookieToken, expectedToken);
}

export async function verifyAdminPasscode(passcode: string, env: CloudflareEnv | undefined): Promise<boolean> {
  const secret = getAdminSecret(env);
  if (!secret || !passcode) return false;
  return timingSafeEqual(passcode.trim(), secret);
}
