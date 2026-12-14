-- Hey Hon Jamaica: Command Center Notification Signups & Resend Email Logs

CREATE TABLE IF NOT EXISTS notification_signups (
  id TEXT PRIMARY KEY,
  ref_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  phone TEXT,
  source_form TEXT NOT NULL,
  source_page TEXT NOT NULL DEFAULT '/',
  entry_type TEXT NOT NULL DEFAULT 'Newsletter', -- Newsletter | GiftBox_Waitlist | Restock_Alert | Intl_Quote | Wholesale_Lead | Contact_Inquiry
  product_sku TEXT,
  product_name TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active | notified | unsubscribed
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notification_signups_created_at
  ON notification_signups (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_signups_source_form
  ON notification_signups (source_form);

CREATE INDEX IF NOT EXISTS idx_notification_signups_email
  ON notification_signups (email);

CREATE TABLE IF NOT EXISTS email_logs (
  id TEXT PRIMARY KEY,
  recipient TEXT NOT NULL,
  email_type TEXT NOT NULL, -- customer_signup | admin_signup_alert | customer_order | admin_order_alert
  subject TEXT NOT NULL,
  resend_id TEXT,
  status TEXT NOT NULL, -- sent | failed
  error_message TEXT,
  related_id TEXT,
  related_type TEXT, -- signup | order
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_email_logs_created_at
  ON email_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_logs_email_type
  ON email_logs (email_type);

CREATE INDEX IF NOT EXISTS idx_email_logs_status
  ON email_logs (status);

CREATE INDEX IF NOT EXISTS idx_email_logs_related_id
  ON email_logs (related_id);
