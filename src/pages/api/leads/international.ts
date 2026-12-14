import type { APIRoute } from 'astro';
import { pushToGoogleSheet } from '@/lib/sheets';
import {
  isHoneypotTripped,
  isValidEmail,
  recordNotificationSignup,
  sendSignupEmails,
} from '@/lib/notifications';

function resolveSignupFormName(
  entryType: string,
  productName?: string
): string {
  switch (entryType) {
    case 'GiftBox_Waitlist':
      return productName ? `Gift Box Waitlist (${productName})` : 'Gift Box Waitlist';
    case 'Restock_Alert':
      return productName ? `Back-in-Stock Alert (${productName})` : 'Back-in-Stock Alert';
    case 'Intl_Quote':
      return 'International Shipping Quote';
    case 'Newsletter':
    default:
      return 'Fresh Harvest Drop Alerts';
  }
}

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const env = locals.runtime?.env;
    const body = (await request.json()) as {
      entryType: 'Intl_Quote' | 'GiftBox_Waitlist' | 'Restock_Alert' | 'Newsletter';
      name?: string;
      email: string;
      phoneWhatsapp?: string;
      country?: string;
      stateProvince?: string;
      postalCode?: string;
      qty266ml?: number;
      qty500ml?: number;
      estWeightKg?: number;
      estCarrierBandUsd?: string;
      notes?: string;
      sourcePage?: string;
      productName?: string;
      productSku?: string;
      website?: string;
    };

    // Silently accept and drop obvious bot submissions filling the hidden honeypot
    if (isHoneypotTripped(body.website)) {
      return new Response(JSON.stringify({ ok: true, refId: 'SUB-OK' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!isValidEmail(body.email)) {
      return new Response(JSON.stringify({ ok: false, error: 'Please enter a valid email address.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const entryType = body.entryType || 'Intl_Quote';
    const prefix =
      entryType === 'Intl_Quote'
        ? 'INT'
        : entryType === 'GiftBox_Waitlist'
          ? 'GBX'
          : entryType === 'Restock_Alert'
            ? 'RST'
            : 'SUB';
    const refId = `${prefix}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const timestamp = new Date().toISOString();
    const cleanEmail = body.email.trim();
    const sourcePage =
      body.sourcePage?.trim() ||
      (entryType === 'Newsletter'
        ? '/'
        : entryType === 'Intl_Quote'
          ? '/international'
          : '/shop');

    if (env?.DB) {
      try {
        await env.DB.prepare(
          `INSERT INTO intl_quotes_waitlist
            (ref_id, entry_type, name, email, phone_whatsapp, country, state_province, postal_code,
             qty_266ml, qty_500ml, est_weight_kg, est_carrier_band_usd, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            refId,
            entryType,
            body.name?.trim() || null,
            cleanEmail,
            body.phoneWhatsapp?.trim() || null,
            body.country || null,
            body.stateProvince?.trim() || null,
            body.postalCode?.trim() || null,
            body.qty266ml ?? 0,
            body.qty500ml ?? 0,
            body.estWeightKg ?? 0,
            body.estCarrierBandUsd || null,
            body.notes?.trim() || null
          )
          .run();
      } catch {
        // Non-fatal in local preview
      }
    }

    const productLabel = [body.productName?.trim(), body.productSku?.trim() ? `(${body.productSku.trim()})` : '']
      .filter(Boolean)
      .join(' ');
    const destination = [body.country, body.stateProvince?.trim(), body.postalCode?.trim()]
      .filter(Boolean)
      .join(', ');
    const requestedJars =
      (body.qty266ml || 0) + (body.qty500ml || 0) > 0
        ? `${body.qty266ml ?? 0}× 266ml, ${body.qty500ml ?? 0}× 500ml`
        : undefined;

    const formName = resolveSignupFormName(entryType, body.productName?.trim());

    await recordNotificationSignup(env, {
      refId,
      email: cleanEmail,
      name: body.name?.trim(),
      phone: body.phoneWhatsapp?.trim(),
      sourceForm: formName,
      sourcePage,
      entryType,
      productSku: body.productSku?.trim(),
      productName: body.productName?.trim(),
      notes: body.notes?.trim(),
      createdAt: timestamp,
    });

    // Non-blocking customer confirmation + 3-recipient team alert via Resend
    const emailResults = await sendSignupEmails(env, {
      formName,
      alertLabel: formName,
      customerEmail: cleanEmail,
      customerName: body.name?.trim(),
      sourcePage,
      productLabel: productLabel || undefined,
      refId,
      phone: body.phoneWhatsapp?.trim(),
      details: {
        'Signup Type': entryType,
        Destination: destination || undefined,
        'Jars Requested': requestedJars,
        'Packed Weight': body.estWeightKg ? `${body.estWeightKg} kg` : undefined,
        'Estimated Shipping': body.estCarrierBandUsd || undefined,
        Notes: body.notes?.trim() || undefined,
      },
      timestamp,
    });

    await pushToGoogleSheet(
      env,
      {
        action: 'append_intl_or_waitlist',
        entry: {
          refId,
          timestamp,
          entryType,
          sourcePage,
          name: body.name?.trim() || '',
          email: cleanEmail,
          phoneWhatsapp: body.phoneWhatsapp?.trim() || '',
          country: body.country || '',
          stateProvince: body.stateProvince?.trim() || '',
          postalCode: body.postalCode?.trim() || '',
          qty266ml: body.qty266ml ?? 0,
          qty500ml: body.qty500ml ?? 0,
          estWeightKg: body.estWeightKg ?? 0,
          estCarrierBandUsd: body.estCarrierBandUsd || '',
          status: 'New',
          notes: body.notes?.trim() || '',
        },
      },
      { skipEmail: emailResults.admin.ok }
    );

    return new Response(JSON.stringify({ ok: true, refId }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Unable to save request.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
