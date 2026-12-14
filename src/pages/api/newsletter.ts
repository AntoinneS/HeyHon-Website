import type { APIRoute } from 'astro';
import { pushToGoogleSheet } from '@/lib/sheets';
import {
  isHoneypotTripped,
  isValidEmail,
  recordNotificationSignup,
  sendSignupEmails,
} from '@/lib/notifications';

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const env = locals.runtime?.env;
    const body = (await request.json()) as {
      email: string;
      name?: string;
      sourcePage?: string;
      notes?: string;
      website?: string;
    };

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

    const refId = `SUB-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const timestamp = new Date().toISOString();
    const cleanEmail = body.email.trim();
    const sourcePage = body.sourcePage?.trim() || '/';

    if (env?.DB) {
      try {
        await env.DB.prepare(
          `INSERT INTO intl_quotes_waitlist
            (ref_id, entry_type, name, email, notes)
           VALUES (?, 'Newsletter', ?, ?, ?)`
        )
          .bind(
            refId,
            body.name?.trim() || null,
            cleanEmail,
            body.notes?.trim() || `Email signup from ${sourcePage}`
          )
          .run();
      } catch {
        // Non-fatal in local preview
      }
    }

    await recordNotificationSignup(env, {
      refId,
      email: cleanEmail,
      name: body.name?.trim(),
      sourceForm: 'Fresh Harvest Drop Alerts',
      sourcePage,
      entryType: 'Newsletter',
      notes: body.notes?.trim() || 'Newsletter / harvest drop signup',
      createdAt: timestamp,
    });

    const emailResults = await sendSignupEmails(env, {
      formName: 'Fresh Harvest Drop Alerts',
      alertLabel: 'Fresh Harvest Drop Alerts',
      customerEmail: cleanEmail,
      customerName: body.name?.trim(),
      sourcePage,
      refId,
      details: {
        'Signup Type': 'Newsletter',
        Notes: body.notes?.trim() || 'Newsletter / harvest drop signup',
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
          entryType: 'Newsletter',
          sourcePage,
          name: body.name?.trim() || '',
          email: cleanEmail,
          phoneWhatsapp: '',
          country: '',
          stateProvince: '',
          postalCode: '',
          qty266ml: 0,
          qty500ml: 0,
          estWeightKg: 0,
          estCarrierBandUsd: '',
          status: 'New',
          notes: body.notes?.trim() || 'Newsletter email signup',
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
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Unable to save signup.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
