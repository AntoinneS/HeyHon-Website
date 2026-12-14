import type { CloudflareEnv } from '@/env';
import { DEFAULT_ADMIN_ALERT_EMAILS, getAlertRecipients, readServerEnv } from '@/lib/notifications';

export type SheetSyncEvent =
  | {
      action: 'append_order';
      order: {
        orderId: string;
        timestamp: string;
        channel: string;
        customerName: string;
        phone: string;
        email: string;
        itemsSummary: string;
        qty266ml: number;
        qty500ml: number;
        fulfillmentMethod: string;
        parishOrPickup: string;
        subtotalJmd: number;
        deliveryFeeJmd: number;
        totalJmd: number;
        giftNote: string;
        hidePrice: boolean;
        paymentStatus: string;
        fulfillmentStatus: string;
        handyPayTxId: string;
        notes: string;
      };
    }
  | {
      action: 'decrement_stock';
      orderId: string;
      qty266ml: number;
      qty500ml: number;
      handyPayTxId?: string;
    }
  | {
      action: 'append_wholesale';
      lead: Record<string, string | number>;
    }
  | {
      action: 'append_intl_or_waitlist';
      entry: Record<string, string | number>;
    }
  | {
      action: 'append_contact';
      inquiry: Record<string, string | number>;
    };

export const DEFAULT_ADMIN_EMAIL = DEFAULT_ADMIN_ALERT_EMAILS.join(', ');

/**
 * Pushes structured events from Cloudflare Workers to the Hey Hon Command Center Google Sheet
 * via the companion Google Apps Script Web App (`google-apps-script/HeyHonSheetSync.gs`).
 */
export async function pushToGoogleSheet(
  env: CloudflareEnv | undefined,
  event: SheetSyncEvent,
  options?: { skipEmail?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const url = readServerEnv(env, 'GOOGLE_APPS_SCRIPT_SYNC_URL');
  if (!url) {
    return { ok: false, skipped: true, error: 'GOOGLE_APPS_SCRIPT_SYNC_URL not configured' };
  }

  const secret = readServerEnv(env, 'SHEET_SYNC_SHARED_SECRET') || '';
  const adminEmail = getAlertRecipients(env).join(', ');

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(secret ? { 'X-HeyHon-Secret': secret } : {}),
      },
      body: JSON.stringify({
        secret,
        adminEmail,
        skipEmail: Boolean(options?.skipEmail),
        ...event,
      }),
    });
    return { ok: res.ok };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Sheet sync failed' };
  }
}
