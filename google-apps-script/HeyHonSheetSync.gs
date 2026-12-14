/**
 * Hey Hon Command Center: Two-Way Google Sheets <-> Cloudflare Workers Sync
 * Sheet ID: 1kVxhtemSDtAVdAZj9w3npNVIenHG2uCHB_8FSwTYMPQ
 *
 * SETUP (2 minutes):
 * 1. Open your "Hey Hon Command Center" Google Sheet -> Extensions -> Apps Script.
 * 2. Paste this entire file and save.
 * 3. Set Script Properties (Project Settings -> Script Properties):
 *    - CLOUDFLARE_SYNC_URL = https://heyhonjamaica.com/api/sync/sheet-webhook
 *    - SHARED_SECRET       = <same secret you set in Cloudflare as SHEET_SYNC_SHARED_SECRET>
 *    - ADMIN_EMAIL         = <optional comma-separated override; defaults to heyhonjamaica@gmail.com, antoinnestewart@yahoo.com, jhanelledouglas@yahoo.com>
 * 4. Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).
 *    Copy the Web App URL and save it in Cloudflare as GOOGLE_APPS_SCRIPT_SYNC_URL.
 * 5. Triggers -> Add Trigger -> `onInventoryEdit` -> Event source: From spreadsheet -> Event type: On edit.
 */

var DEFAULT_ADMIN_EMAIL = 'heyhonjamaica@gmail.com, antoinnestewart@yahoo.com, jhanelledouglas@yahoo.com';

function getConfig_() {
  const props = PropertiesService.getScriptProperties();
  return {
    syncUrl: props.getProperty('CLOUDFLARE_SYNC_URL') || 'https://heyhonjamaica.com/api/sync/sheet-webhook',
    secret: props.getProperty('SHARED_SECRET') || '',
    notifyEmail:
      props.getProperty('ADMIN_EMAIL') ||
      props.getProperty('ADMIN_NOTIFY_EMAIL') ||
      DEFAULT_ADMIN_EMAIL,
  };
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Hey Hon')
    .addItem('Sync Inventory to Website Now', 'manualSyncInventory')
    .addToUi();
}

function manualSyncInventory() {
  const result = pushInventoryToCloudflare_();
  SpreadsheetApp.getActiveSpreadsheet().toast(
    result.ok ? 'Website inventory synced!' : 'Sync failed: ' + result.message,
    'Hey Hon Sync',
    5
  );
}

function notifyAdmin_(subject, body, replyTo, recipientsOverride) {
  try {
    const cfg = getConfig_();
    const toAddress = String(recipientsOverride || cfg.notifyEmail || DEFAULT_ADMIN_EMAIL).trim();
    if (!toAddress) return;
    const fullSubject = subject.indexOf('[Hey Hon') === 0 ? subject : '[Hey Hon] ' + subject;
    const mailOpts = {
      to: toAddress,
      subject: fullSubject,
      body: body,
    };
    if (replyTo && String(replyTo).trim()) {
      mailOpts.replyTo = String(replyTo).trim();
    }
    MailApp.sendEmail(mailOpts);
  } catch (err) {
    // Non-fatal if MailApp quota or permission is not enabled yet
  }
}

/**
 * Website -> Google Sheet (Called by Cloudflare Workers on checkout, HandyPay webhook, wholesale, waitlist, newsletter, contact)
 */
function doPost(e) {
  const cfg = getConfig_();
  const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');

  if (cfg.secret && payload.secret !== cfg.secret) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' })).setMimeType(
      ContentService.MimeType.JSON
    );
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const adminRecipients = payload.adminEmail || cfg.notifyEmail || DEFAULT_ADMIN_EMAIL;
  // Cloudflare Workers now sends DMARC-authenticated alerts directly via mail.heyhonjamaica.com.
  // Skip Apps Script MailApp by default unless explicitly opted in, to avoid Yahoo DMARC 554 5.7.9 bounces.
  const allowAppsScriptMail =
    PropertiesService.getScriptProperties().getProperty('ENABLE_APPS_SCRIPT_EMAIL') === 'true' &&
    !Boolean(payload.skipEmail);
  const skipEmail = !allowAppsScriptMail;

  if (payload.action === 'append_order' && payload.order) {
    const o = payload.order;
    const sheet = ss.getSheetByName('Orders');
    sheet.appendRow([
      o.orderId, o.timestamp, o.channel, o.customerName, o.phone, o.email,
      o.itemsSummary, o.qty266ml, o.qty500ml, o.fulfillmentMethod, o.parishOrPickup,
      o.subtotalJmd, o.deliveryFeeJmd, o.totalJmd, o.giftNote, o.hidePrice ? 'TRUE' : 'FALSE',
      o.paymentStatus, o.fulfillmentStatus, o.handyPayTxId, o.notes,
    ]);
    if (!skipEmail) {
      notifyAdmin_(
        '[Hey Hon Order] New Honey Purchase - JMD $' + o.totalJmd + ' (' + (o.customerName || o.orderId) + ')',
        'Source Page/Form: Harvest Bag Checkout (' + (o.channel || 'WhatsApp') + ')\n' +
          'Timestamp: ' + (o.timestamp || new Date().toISOString()) + '\n' +
          'Order ID: ' + o.orderId + '\n' +
          'Payment Status/Method: ' + (o.paymentStatus || 'Pending') + ' (' + (o.channel || 'WhatsApp') + ')\n' +
          'Name: ' + (o.customerName || 'N/A') + '\n' +
          'Email: ' + (o.email || 'Not provided') + '\n' +
          'Phone/WhatsApp: ' + (o.phone || 'N/A') + '\n' +
          'Delivery/Location: ' + (o.parishOrPickup || 'N/A') + ' (' + (o.fulfillmentMethod || 'delivery') + ')\n' +
          'Items/Order: ' + (o.itemsSummary || 'N/A') + '\n' +
          'Subtotal: JMD $' + o.subtotalJmd + ' | Delivery: JMD $' + o.deliveryFeeJmd + ' | Total: JMD $' + o.totalJmd + '\n' +
          'Gift Note: ' + (o.giftNote || 'None') + '\n' +
          'Notes: ' + (o.notes || 'None'),
        o.email,
        adminRecipients
      );
    }
  }

  if (payload.action === 'decrement_stock') {
    const inv = ss.getSheetByName('Inventory');
    const values = inv.getDataRange().getValues();
    for (let r = 1; r < values.length; r++) {
      const sku = values[r][0];
      const current = Number(values[r][7] || 0);
      if (sku === 'HH-RAW-266' && payload.qty266ml > 0) {
        inv.getRange(r + 1, 8).setValue(Math.max(0, current - Number(payload.qty266ml)));
      }
      if (sku === 'HH-RAW-500' && payload.qty500ml > 0) {
        inv.getRange(r + 1, 8).setValue(Math.max(0, current - Number(payload.qty500ml)));
      }
    }

    // Mark matching Order row Paid
    if (payload.orderId) {
      const orders = ss.getSheetByName('Orders');
      const oVals = orders.getDataRange().getValues();
      for (let r = 1; r < oVals.length; r++) {
        if (oVals[r][0] === payload.orderId) {
          orders.getRange(r + 1, 17).setValue('Paid');
          if (payload.handyPayTxId) orders.getRange(r + 1, 19).setValue(payload.handyPayTxId);
          if (!skipEmail) {
            notifyAdmin_(
              '[Hey Hon Order] New Honey Purchase - JMD $' + oVals[r][13] + ' (' + (oVals[r][3] || payload.orderId) + ')',
              'Order ID: ' + payload.orderId + '\n' +
                'Payment Status/Method: Paid (HandyPay Online Card, Tx: ' + (payload.handyPayTxId || 'N/A') + ')\n' +
                'Customer Name: ' + (oVals[r][3] || 'N/A') + '\n' +
                'Phone: ' + (oVals[r][4] || 'N/A') + '\n' +
                'Email: ' + (oVals[r][5] || 'Not provided') + '\n' +
                'Items: ' + (oVals[r][6] || 'N/A') + '\n' +
                'Delivery/Pickup: ' + (oVals[r][10] || 'N/A') + ' (' + (oVals[r][9] || 'delivery') + ')\n' +
                'Total: JMD $' + oVals[r][13] + '\n' +
                'Notes: ' + (oVals[r][19] || 'None'),
              oVals[r][5],
              adminRecipients
            );
          }
          break;
        }
      }
    }
  }

  if (payload.action === 'append_wholesale' && payload.lead) {
    const l = payload.lead;
    const sheet = ss.getSheetByName('Wholesale_Leads');
    sheet.appendRow([
      l.leadId, l.timestamp, l.businessOrName, l.category, l.email, l.phone,
      l.preferredSize, l.estQuantity, l.volumeTier, l.customLabeling, l.targetDate, l.status, l.notes,
    ]);
    if (!skipEmail) {
      notifyAdmin_(
        '[Hey Hon Alert] New Notification Signup - Wholesale & Event Favors Inquiry',
        'Source Page/Form: ' + (l.sourcePage || '/wholesale') + ' (Wholesale & Event Favors)\n' +
          'Timestamp: ' + (l.timestamp || new Date().toISOString()) + '\n' +
          'Name/Business: ' + (l.businessOrName || 'N/A') + ' (' + (l.category || 'N/A') + ')\n' +
          'Email: ' + (l.email || 'N/A') + '\n' +
          'Phone/WhatsApp: ' + (l.phone || 'Not provided') + '\n' +
          'Delivery/Location: Target Date ' + (l.targetDate || 'Flexible') + '\n' +
          'Items/Order: ' + l.estQuantity + 'x ' + l.preferredSize + ' (' + l.volumeTier + '), Labeling: ' + (l.customLabeling || 'Standard') + '\n' +
          'Notes: ' + (l.notes || 'None'),
        l.email,
        adminRecipients
      );
    }
  }

  if (payload.action === 'append_intl_or_waitlist' && payload.entry) {
    const q = payload.entry;
    const sheet = ss.getSheetByName('Intl_Quotes_Waitlist');
    sheet.appendRow([
      q.refId, q.timestamp, q.entryType, q.name, q.email, q.phoneWhatsapp,
      q.country, q.stateProvince, q.postalCode, q.qty266ml, q.qty500ml,
      q.estWeightKg, q.estCarrierBandUsd, q.status, q.notes,
    ]);
    if (!skipEmail) {
      const locationStr = [q.country, q.stateProvince, q.postalCode].filter(Boolean).join(', ') || 'N/A';
      notifyAdmin_(
        '[Hey Hon Alert] New Notification Signup - ' + (q.entryType || 'Website Signup'),
        'Source Page/Form: ' + (q.sourcePage || '/') + ' (' + (q.entryType || 'Lead') + ')\n' +
          'Timestamp: ' + (q.timestamp || new Date().toISOString()) + '\n' +
          'Name: ' + (q.name || 'Not provided') + '\n' +
          'Email: ' + (q.email || 'N/A') + '\n' +
          'Phone/WhatsApp: ' + (q.phoneWhatsapp || 'Not provided') + '\n' +
          'Delivery/Location: ' + locationStr + '\n' +
          'Items/Order: ' + (q.qty266ml || 0) + 'x 266ml, ' + (q.qty500ml || 0) + 'x 500ml | Est: ' + (q.estCarrierBandUsd || 'N/A') + '\n' +
          'Notes: ' + (q.notes || 'None'),
        q.email,
        adminRecipients
      );
    }
  }

  if (payload.action === 'append_contact' && payload.inquiry) {
    const c = payload.inquiry;
    const sheet = ss.getSheetByName('Intl_Quotes_Waitlist');
    sheet.appendRow([
      c.refId, c.timestamp, 'Contact_Inquiry', c.name || '', c.email, c.phone || '',
      '', '', '', 0, 0, 0, '', 'New',
      (c.subject ? 'Topic: ' + c.subject + ' | ' : '') + (c.message || ''),
    ]);
    if (!skipEmail) {
      notifyAdmin_(
        '[Hey Hon Alert] New Notification Signup - Contact Inquiry (' + (c.subject || 'General Inquiry') + ')',
        'Source Page/Form: ' + (c.sourcePage || '/contact') + ' (Contact Inquiry)\n' +
          'Timestamp: ' + (c.timestamp || new Date().toISOString()) + '\n' +
          'Name: ' + (c.name || 'Not provided') + '\n' +
          'Email: ' + (c.email || 'N/A') + '\n' +
          'Phone/WhatsApp: ' + (c.phone || 'Not provided') + '\n' +
          'Delivery/Location: N/A\n' +
          'Items/Order: Topic - ' + (c.subject || 'General Inquiry') + '\n' +
          'Message/Notes: ' + (c.message || 'None'),
        c.email,
        adminRecipients
      );
    }
  }

  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Google Sheet -> Website (Installable onEdit Trigger)
 * Whenever you update Stock_Available or Status_Override on the Inventory tab from your phone,
 * this pushes the live count straight to Cloudflare D1 in <1 second.
 */
function onInventoryEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== 'Inventory') return;
  pushInventoryToCloudflare_();
}

function pushInventoryToCloudflare_() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const inv = ss.getSheetByName('Inventory');
  const rows = inv.getDataRange().getValues();
  const items = [];

  for (let r = 1; r < rows.length; r++) {
    const sku = String(rows[r][0] || '').trim();
    if (!sku) continue;
    items.push({
      sku: sku,
      stockAvailable: Number(rows[r][7] || 0),
      statusOverride: String(rows[r][9] || 'auto').trim(),
      activeBatchId: String(rows[r][10] || 'BATCH-2026-NOV').trim(),
    });
  }

  const res = UrlFetchApp.fetch(cfg.syncUrl, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-heyhon-secret': cfg.secret },
    payload: JSON.stringify({ items: items }),
    muteHttpExceptions: true,
  });

  const code = res.getResponseCode();
  return { ok: code >= 200 && code < 300, message: 'HTTP ' + code };
}
