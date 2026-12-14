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
      name?: string;
      email: string;
      phone?: string;
      subject?: string;
      message: string;
      sourcePage?: string;
      website?: string;
    };

    if (isHoneypotTripped(body.website)) {
      return new Response(JSON.stringify({ ok: true, refId: 'INQ-OK' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!isValidEmail(body.email) || !body.message?.trim()) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Please include a valid email address and message.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const refId = `INQ-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const timestamp = new Date().toISOString();
    const cleanEmail = body.email.trim();
    const topic = body.subject?.trim() || 'General Inquiry';
    const sourcePage = body.sourcePage?.trim() || '/contact';

    if (env?.DB) {
      try {
        await env.DB.prepare(
          `INSERT INTO intl_quotes_waitlist
            (ref_id, entry_type, name, email, phone_whatsapp, notes)
           VALUES (?, 'Contact_Inquiry', ?, ?, ?, ?)`
        )
          .bind(
            refId,
            body.name?.trim() || null,
            cleanEmail,
            body.phone?.trim() || null,
            [topic ? `Topic: ${topic}` : '', body.message.trim()].filter(Boolean).join(' | ')
          )
          .run();
      } catch {
        // Non-fatal in local preview
      }
    }

    const formName = `Contact Inquiry (${topic})`;

    await recordNotificationSignup(env, {
      refId,
      email: cleanEmail,
      name: body.name?.trim(),
      phone: body.phone?.trim(),
      sourceForm: formName,
      sourcePage,
      entryType: 'Contact_Inquiry',
      notes: [topic ? `Topic: ${topic}` : '', body.message.trim()].filter(Boolean).join(' | '),
      createdAt: timestamp,
    });

    const emailResults = await sendSignupEmails(env, {
      formName,
      alertLabel: formName,
      customerEmail: cleanEmail,
      customerName: body.name?.trim(),
      sourcePage,
      refId,
      phone: body.phone?.trim(),
      details: {
        Topic: topic,
        Message: body.message.trim(),
      },
      timestamp,
    });

    await pushToGoogleSheet(
      env,
      {
        action: 'append_contact',
        inquiry: {
          refId,
          timestamp,
          sourcePage,
          name: body.name?.trim() || '',
          email: cleanEmail,
          phone: body.phone?.trim() || '',
          subject: topic,
          message: body.message.trim(),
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
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Unable to send inquiry.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
