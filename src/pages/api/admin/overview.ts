import type { APIRoute } from 'astro';
import { isAdminAuthorized } from '@/lib/adminAuth';
import {
  DEFAULT_RESEND_FROM,
  getAlertRecipients,
  readServerEnv,
} from '@/lib/notifications';

interface SignupRow {
  id: string;
  ref_id: string;
  email: string;
  name: string | null;
  phone: string | null;
  source_form: string;
  source_page: string;
  entry_type: string;
  product_sku: string | null;
  product_name: string | null;
  status: string;
  notes: string | null;
  created_at: string;
}

interface EmailLogRow {
  id: string;
  recipient: string;
  email_type: string;
  subject: string;
  resend_id: string | null;
  status: string;
  error_message: string | null;
  related_id: string | null;
  related_type: string | null;
  created_at: string;
}

interface OrderRow {
  order_id: string;
  channel: string;
  customer_name: string;
  phone: string;
  email: string | null;
  qty_266ml: number;
  qty_500ml: number;
  fulfillment_method: string;
  parish_or_pickup: string;
  subtotal_jmd: number;
  delivery_fee_jmd: number;
  total_jmd: number;
  payment_status: string;
  fulfillment_status: string;
  created_at: string;
}

export const GET: APIRoute = async ({ request, locals, url }) => {
  const env = locals.runtime?.env;
  const authorized = await isAdminAuthorized(request, env);
  if (!authorized) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  const sourceFilter = url.searchParams.get('source')?.trim() || '';
  const emailTypeFilter = url.searchParams.get('emailType')?.trim() || '';
  const emailStatusFilter = url.searchParams.get('emailStatus')?.trim() || '';

  const db = env?.DB;
  let signups: SignupRow[] = [];
  let emailLogs: EmailLogRow[] = [];
  let orders: OrderRow[] = [];
  let dbWarning: string | null = null;

  if (db) {
    try {
      const signupRes = await db
        .prepare(
          `SELECT id, ref_id, email, name, phone, source_form, source_page, entry_type,
                  product_sku, product_name, status, notes, created_at
           FROM notification_signups
           ORDER BY datetime(created_at) DESC
           LIMIT 500`
        )
        .all<SignupRow>();
      signups = signupRes.results || [];

      // Also include any pre-migration legacy waitlist/newsletter signups not yet in notification_signups
      try {
        const seenRefs = new Set(signups.map((s) => s.ref_id));
        const legacyRes = await db
          .prepare(
            `SELECT ref_id, entry_type, name, email, phone_whatsapp, notes, created_at
             FROM intl_quotes_waitlist
             ORDER BY datetime(created_at) DESC
             LIMIT 200`
          )
          .all<{
            ref_id: string;
            entry_type: string;
            name: string | null;
            email: string;
            phone_whatsapp: string | null;
            notes: string | null;
            created_at: string;
          }>();
        for (const row of legacyRes.results || []) {
          if (seenRefs.has(row.ref_id)) continue;
          signups.push({
            id: `LEG-${row.ref_id}`,
            ref_id: row.ref_id,
            email: row.email,
            name: row.name,
            phone: row.phone_whatsapp,
            source_form:
              row.entry_type === 'Newsletter'
                ? 'Fresh Harvest Drop Alerts'
                : row.entry_type === 'GiftBox_Waitlist'
                  ? 'Gift Box Waitlist'
                  : row.entry_type === 'Restock_Alert'
                    ? 'Back-in-Stock Alert'
                    : row.entry_type === 'Intl_Quote'
                      ? 'International Shipping Quote'
                      : row.entry_type === 'Contact_Inquiry'
                        ? 'Contact Inquiry'
                        : row.entry_type,
            source_page: '/',
            entry_type: row.entry_type,
            product_sku: null,
            product_name: null,
            status: 'active',
            notes: row.notes,
            created_at: row.created_at,
          });
        }
      } catch {
        // Ignore if legacy table doesn't exist
      }
    } catch (err) {
      dbWarning =
        err instanceof Error
          ? `Signups table not ready (${err.message}). Run D1 migration 0002.`
          : 'Run D1 migration 0002.';
    }

    try {
      const logRes = await db
        .prepare(
          `SELECT id, recipient, email_type, subject, resend_id, status, error_message,
                  related_id, related_type, created_at
           FROM email_logs
           ORDER BY datetime(created_at) DESC
           LIMIT 300`
        )
        .all<EmailLogRow>();
      emailLogs = logRes.results || [];
    } catch (err) {
      dbWarning =
        dbWarning ||
        (err instanceof Error
          ? `Email logs table not ready (${err.message}). Run D1 migration 0002.`
          : 'Run D1 migration 0002.');
    }

    try {
      const orderRes = await db
        .prepare(
          `SELECT order_id, channel, customer_name, phone, email, qty_266ml, qty_500ml,
                  fulfillment_method, parish_or_pickup, subtotal_jmd, delivery_fee_jmd,
                  total_jmd, payment_status, fulfillment_status, created_at
           FROM orders
           ORDER BY datetime(created_at) DESC
           LIMIT 150`
        )
        .all<OrderRow>();
      orders = orderRes.results || [];
    } catch {
      // Non-fatal
    }
  } else {
    dbWarning = 'Cloudflare D1 binding (DB) is not active in this runtime.';
  }

  const sources = Array.from(new Set(signups.map((s) => s.source_form))).sort();

  const filteredSignups = sourceFilter
    ? signups.filter((s) => s.source_form === sourceFilter || s.product_name === sourceFilter)
    : signups;

  const filteredLogs = emailLogs.filter((l) => {
    if (emailTypeFilter && l.email_type !== emailTypeFilter) return false;
    if (emailStatusFilter && l.status !== emailStatusFilter) return false;
    return true;
  });

  const emailsSent = emailLogs.filter((l) => l.status === 'sent').length;
  const emailsFailed = emailLogs.filter((l) => l.status === 'failed').length;

  return new Response(
    JSON.stringify({
      ok: true,
      dbWarning,
      config: {
        resendConfigured: Boolean(readServerEnv(env, 'RESEND_API_KEY')),
        fromEmail:
          readServerEnv(env, 'RESEND_FROM_EMAIL') ||
          readServerEnv(env, 'ALERT_FROM_EMAIL') ||
          DEFAULT_RESEND_FROM,
        adminRecipients: getAlertRecipients(env),
      },
      stats: {
        totalSignups: signups.length,
        totalOrders: orders.length,
        emailsSent,
        emailsFailed,
      },
      sources,
      signups: filteredSignups,
      emailLogs: filteredLogs,
      orders,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
};
