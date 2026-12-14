import type { APIRoute } from 'astro';
import { PRODUCTS } from '@/data/products';
import { verifyHandyPayWebhookSignature } from '@/lib/handypay';
import { commitOrderStockDeduction, type CartLine } from '@/lib/inventory';
import { pushToGoogleSheet } from '@/lib/sheets';
import { sendOrderEmails, type OrderAlertLineItem } from '@/lib/notifications';

interface StoredOrderRow {
  order_id: string;
  channel: string;
  customer_name: string;
  phone: string;
  email: string | null;
  items_json: string;
  qty_266ml: number;
  qty_500ml: number;
  fulfillment_method: string;
  parish_or_pickup: string;
  knutsford_station: string | null;
  subtotal_jmd: number;
  delivery_fee_jmd: number;
  total_jmd: number;
  gift_note: string | null;
  hide_price: number;
  is_diaspora_gift: number;
  payment_status: string;
}

function hydrateLineItems(itemsJson: string | undefined, qty266ml: number, qty500ml: number): OrderAlertLineItem[] {
  if (itemsJson) {
    try {
      const parsed = JSON.parse(itemsJson) as CartLine[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((line) => {
          const product = PRODUCTS.find((p) => p.sku === line.sku);
          return {
            sku: line.sku,
            productName: product?.name || line.sku,
            jarSize: product?.sizeLabel || 'Standard Jar',
            quantity: line.qty,
            lineTotalJmd: product ? product.priceJmd * line.qty : undefined,
          };
        });
      }
    } catch {
      // Fall through to physical jar summary
    }
  }

  const fallback: OrderAlertLineItem[] = [];
  if (qty266ml > 0) {
    fallback.push({
      sku: 'HH-RAW-266',
      productName: 'Raw St. Mary Wildflower Honey: 266ml',
      jarSize: '266ml Glass Jar',
      quantity: qty266ml,
      lineTotalJmd: qty266ml * 2200,
    });
  }
  if (qty500ml > 0) {
    fallback.push({
      sku: 'HH-RAW-500',
      productName: 'Raw St. Mary Wildflower Honey: 500ml',
      jarSize: '500ml Glass Jar',
      quantity: qty500ml,
      lineTotalJmd: qty500ml * 3200,
    });
  }
  return fallback.length
    ? fallback
    : [{ productName: 'Hey Hon Raw Honey Order', jarSize: 'See Order Details', quantity: 1 }];
}

/**
 * HandyPay Webhook Receiver
 * Verifies HMAC-SHA256 signature, atomically finalizes inventory deduction in Cloudflare D1,
 * sends the confirmed purchase alert email, and updates the Google Sheet automatically.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;
  const rawBody = await request.text();
  const signature =
    request.headers.get('x-handypay-signature') ||
    request.headers.get('x-webhook-signature') ||
    request.headers.get('signature');

  const isValid = await verifyHandyPayWebhookSignature(rawBody, signature, env?.HANDYPAY_WEBHOOK_SECRET);
  if (!isValid) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid webhook signature' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const payload = JSON.parse(rawBody) as {
      event?: string;
      type?: string;
      data?: {
        id?: string;
        reference?: string;
        amount?: number;
        customer?: { name?: string; email?: string; phone?: string };
        metadata?: {
          order_id?: string;
          qty_266ml?: string;
          qty_500ml?: string;
          delivery_address?: string;
          recipient_name?: string;
          recipient_phone?: string;
          notes?: string;
        };
      };
    };

    const eventType = payload.event || payload.type || '';
    const orderId = payload.data?.metadata?.order_id || payload.data?.reference;
    const txId = payload.data?.id || '';

    if (
      orderId &&
      (eventType === 'payment.success' ||
        eventType === 'payment.succeeded' ||
        eventType === 'checkout.session.completed')
    ) {
      let existingOrder: StoredOrderRow | null = null;
      if (env?.DB) {
        try {
          existingOrder = await env.DB.prepare(
            `SELECT order_id, channel, customer_name, phone, email, items_json, qty_266ml, qty_500ml,
                    fulfillment_method, parish_or_pickup, knutsford_station, subtotal_jmd, delivery_fee_jmd,
                    total_jmd, gift_note, hide_price, is_diaspora_gift, payment_status
             FROM orders WHERE order_id = ?`
          )
            .bind(orderId)
            .first<StoredOrderRow>();
        } catch {
          existingOrder = null;
        }
      }

      const alreadyPaid = existingOrder?.payment_status === 'Paid';

      await commitOrderStockDeduction(env, orderId, txId);

      const qty266ml = existingOrder?.qty_266ml ?? Number(payload.data?.metadata?.qty_266ml || 0);
      const qty500ml = existingOrder?.qty_500ml ?? Number(payload.data?.metadata?.qty_500ml || 0);

      let alertSent = alreadyPaid;
      if (!alreadyPaid) {
        const amountFromPayloadJmd =
          typeof payload.data?.amount === 'number' ? Math.round(payload.data.amount / 100) : 0;
        const totalJmd = existingOrder?.total_jmd ?? amountFromPayloadJmd;
        const subtotalJmd = existingOrder?.subtotal_jmd ?? totalJmd;
        const deliveryFeeJmd = existingOrder?.delivery_fee_jmd ?? 0;

        const emailResults = await sendOrderEmails(env, {
          orderId,
          customerName: existingOrder?.customer_name || payload.data?.customer?.name || 'HandyPay Customer',
          customerEmail: existingOrder?.email || payload.data?.customer?.email || undefined,
          customerPhone: existingOrder?.phone || payload.data?.customer?.phone || 'Not provided',
          items: hydrateLineItems(existingOrder?.items_json, qty266ml, qty500ml),
          qty266ml,
          qty500ml,
          subtotalJmd,
          deliveryFeeJmd,
          totalJmd,
          fulfillmentMethod: existingOrder?.fulfillment_method || 'delivery',
          parishOrPickup: existingOrder?.parish_or_pickup || 'See Order Sheet',
          knutsfordStation: existingOrder?.knutsford_station || undefined,
          deliveryAddress: payload.data?.metadata?.delivery_address || undefined,
          isDiasporaGift: Boolean(existingOrder?.is_diaspora_gift),
          recipientName: payload.data?.metadata?.recipient_name || undefined,
          recipientPhone: payload.data?.metadata?.recipient_phone || undefined,
          giftNote: existingOrder?.gift_note || undefined,
          hidePrice: Boolean(existingOrder?.hide_price),
          paymentStatus: 'Paid',
          paymentMethod: 'HandyPay Online Card',
          handyPayTxId: txId || undefined,
          notes: payload.data?.metadata?.notes || undefined,
        });
        alertSent = emailResults.admin.ok;
      }

      await pushToGoogleSheet(
        env,
        {
          action: 'decrement_stock',
          orderId,
          qty266ml,
          qty500ml,
          handyPayTxId: txId,
        },
        { skipEmail: alertSent }
      );
    }

    return new Response(JSON.stringify({ ok: true, received: eventType }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Malformed payload' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
