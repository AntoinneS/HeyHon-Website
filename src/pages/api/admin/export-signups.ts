import type { APIRoute } from 'astro';
import { isAdminAuthorized } from '@/lib/adminAuth';

function csvEscape(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const GET: APIRoute = async ({ request, locals, url }) => {
  const env = locals.runtime?.env;
  const authorized = await isAdminAuthorized(request, env);
  if (!authorized) {
    return new Response('Unauthorized', { status: 401 });
  }

  const sourceFilter = url.searchParams.get('source')?.trim() || '';
  const db = env?.DB;
  if (!db) {
    return new Response('Database unavailable', { status: 503 });
  }

  type ExportRow = {
    ref_id: string;
    email: string;
    name: string | null;
    phone: string | null;
    source_form: string;
    source_page: string;
    product_name: string | null;
    status: string;
    notes: string | null;
    created_at: string;
  };

  const rows: ExportRow[] = [];
  const seenRefs = new Set<string>();

  try {
    const res = await db
      .prepare(
        `SELECT ref_id, email, name, phone, source_form, source_page, product_name, status, notes, created_at
         FROM notification_signups
         ORDER BY datetime(created_at) DESC
         LIMIT 2000`
      )
      .all<ExportRow>();
    for (const r of res.results || []) {
      seenRefs.add(r.ref_id);
      if (sourceFilter && r.source_form !== sourceFilter && r.product_name !== sourceFilter) continue;
      rows.push(r);
    }

    // Merge pre-migration legacy signups not yet in notification_signups so CSV matches /admin view
    try {
      const legacyRes = await db
        .prepare(
          `SELECT ref_id, entry_type, name, email, phone_whatsapp, notes, created_at
           FROM intl_quotes_waitlist
           ORDER BY datetime(created_at) DESC
           LIMIT 500`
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
      for (const l of legacyRes.results || []) {
        if (seenRefs.has(l.ref_id)) continue;
        const sourceForm =
          l.entry_type === 'Newsletter'
            ? 'Fresh Harvest Drop Alerts'
            : l.entry_type === 'GiftBox_Waitlist'
              ? 'Gift Box Waitlist'
              : l.entry_type === 'Restock_Alert'
                ? 'Back-in-Stock Alert'
                : l.entry_type === 'Intl_Quote'
                  ? 'International Shipping Quote'
                  : l.entry_type === 'Contact_Inquiry'
                    ? 'Contact Inquiry'
                    : l.entry_type;
        if (sourceFilter && sourceForm !== sourceFilter) continue;
        rows.push({
          ref_id: l.ref_id,
          email: l.email,
          name: l.name,
          phone: l.phone_whatsapp,
          source_form: sourceForm,
          source_page: '/',
          product_name: null,
          status: 'active',
          notes: l.notes,
          created_at: l.created_at,
        });
      }
    } catch {
      // Non-fatal if legacy table unavailable
    }
  } catch {
    return new Response('Notification signups table not migrated yet', { status: 500 });
  }

  const header = [
    'Ref ID',
    'Email',
    'Name',
    'Phone',
    'Source / Form',
    'Product',
    'Page',
    'Status',
    'Notes',
    'Created At (UTC)',
  ];

  const lines = [
    header.map(csvEscape).join(','),
    ...rows.map((r) =>
      [
        r.ref_id,
        r.email,
        r.name || '',
        r.phone || '',
        r.source_form,
        r.product_name || '',
        r.source_page,
        r.status,
        r.notes || '',
        r.created_at,
      ]
        .map(csvEscape)
        .join(',')
    ),
  ];

  return new Response(lines.join('\r\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="hey-hon-notification-signups.csv"',
      'Cache-Control': 'no-store',
    },
  });
};
