import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  Mail,
  ShoppingBag,
  RefreshCw,
  Copy,
  Check,
  Download,
  Lock,
  LogOut,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Search,
} from 'lucide-react';
import { formatJmd } from '@/data/brand';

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

interface OverviewPayload {
  ok: boolean;
  dbWarning?: string | null;
  config: {
    resendConfigured: boolean;
    fromEmail: string;
    adminRecipients: string[];
  };
  stats: {
    totalSignups: number;
    totalOrders: number;
    emailsSent: number;
    emailsFailed: number;
  };
  sources: string[];
  signups: SignupRow[];
  emailLogs: EmailLogRow[];
  orders: OrderRow[];
}

function formatEstTime(iso: string): string {
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Jamaica',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d) + ' EST'
  );
}

const EMAIL_TYPE_LABELS: Record<string, string> = {
  customer_signup: 'Customer Signup',
  admin_signup_alert: 'Admin Signup Alert',
  customer_order: 'Customer Order',
  admin_order_alert: 'Admin Order Alert',
};

export default function CommandCenterApp({ initialAuthed }: { initialAuthed: boolean }) {
  const [authed, setAuthed] = useState(initialAuthed);
  const [passcode, setPasscode] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<'signups' | 'emails' | 'orders'>('signups');
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [sourceFilter, setSourceFilter] = useState('');
  const [signupSearch, setSignupSearch] = useState('');
  const [copiedCount, setCopiedCount] = useState<number | null>(null);

  const [emailTypeFilter, setEmailTypeFilter] = useState('');
  const [emailStatusFilter, setEmailStatusFilter] = useState('');
  const [emailSearch, setEmailSearch] = useState('');

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthed(false);
        return;
      }
      const json = (await res.json()) as OverviewPayload & { error?: string };
      if (!res.ok || !json.ok) {
        setLoadError(json.error || 'Could not load Command Center data.');
        return;
      }
      setData(json);
    } catch {
      setLoadError('Network error while loading Command Center.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authed) {
      fetchOverview();
    }
  }, [authed, fetchOverview]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setLoginError(json.error || 'Invalid passcode.');
        return;
      }
      setPasscode('');
      setAuthed(true);
    } catch {
      setLoginError('Network error while signing in.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/admin/auth', { method: 'DELETE' }).catch(() => {});
    setAuthed(false);
    setData(null);
  };

  const filteredSignups = useMemo(() => {
    const rows = data?.signups || [];
    const q = signupSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (sourceFilter && r.source_form !== sourceFilter && r.product_name !== sourceFilter) return false;
      if (!q) return true;
      return (
        r.email.toLowerCase().includes(q) ||
        (r.name || '').toLowerCase().includes(q) ||
        r.source_form.toLowerCase().includes(q) ||
        (r.product_name || '').toLowerCase().includes(q) ||
        r.ref_id.toLowerCase().includes(q)
      );
    });
  }, [data?.signups, sourceFilter, signupSearch]);

  const filteredEmailLogs = useMemo(() => {
    const rows = data?.emailLogs || [];
    const q = emailSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (emailTypeFilter && r.email_type !== emailTypeFilter) return false;
      if (emailStatusFilter && r.status !== emailStatusFilter) return false;
      if (!q) return true;
      return (
        r.recipient.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        (r.related_id || '').toLowerCase().includes(q) ||
        (r.resend_id || '').toLowerCase().includes(q) ||
        (r.error_message || '').toLowerCase().includes(q)
      );
    });
  }, [data?.emailLogs, emailTypeFilter, emailStatusFilter, emailSearch]);

  const handleCopyEmails = async () => {
    const uniqueEmails = Array.from(new Set(filteredSignups.map((s) => s.email.trim().toLowerCase())));
    if (uniqueEmails.length === 0) return;
    try {
      await navigator.clipboard.writeText(uniqueEmails.join(', '));
      setCopiedCount(uniqueEmails.length);
      setTimeout(() => setCopiedCount(null), 2500);
    } catch {
      // Fallback prompt if clipboard unavailable
      window.prompt('Copy email list:', uniqueEmails.join(', '));
    }
  };

  if (!authed) {
    return (
      <div className="mx-auto max-w-md py-12">
        <div className="glass-pearl rounded-3xl p-7 sm:p-9 shadow-lg">
          <div className="flex items-center gap-3 pb-4 border-b border-obsidian/10">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-obsidian text-gold-bright">
              <Lock className="h-5 w-5" />
            </span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-widest text-gold-deep">Hey Hon Jamaica</p>
              <h1 className="font-serif text-2xl font-bold text-ink">Command Center</h1>
            </div>
          </div>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <p className="text-xs leading-relaxed text-ink-muted">
              Enter your Command Center passcode (`ADMIN_DASHBOARD_KEY` or `SHEET_SYNC_SHARED_SECRET`) to view harvest drop signups, Resend email logs, and honey orders.
            </p>

            {loginError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            <div>
              <label htmlFor="cc-passcode" className="mb-1.5 block text-xs font-semibold text-ink">
                Admin Passcode
              </label>
              <input
                id="cc-passcode"
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode..."
                className="w-full rounded-xl border border-obsidian/15 bg-parchment/90 px-4 py-2.5 text-sm text-ink focus:border-gold focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full rounded-full bg-obsidian px-6 py-3 text-sm font-semibold text-ivory hover:bg-gold-deep transition disabled:opacity-50"
            >
              {loggingIn ? 'Unlocking...' : 'Open Command Center'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="velvet-studio-shell px-6 py-6 sm:px-8 text-ivory flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-widest text-gold-bright">
            Hey Hon Jamaica | Internal Operations
          </span>
          <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-bold text-ivory">Command Center</h1>
          {data?.config && (
            <p className="mt-1.5 text-xs text-ivory/75">
              Provider: <strong className="text-gold-bright">Resend</strong> ({data.config.resendConfigured ? 'API Key Active' : 'RESEND_API_KEY Missing'}) · From:{' '}
              <span className="font-mono">{data.config.fromEmail}</span> · Admin Alerts ({data.config.adminRecipients.length}):{' '}
              <span className="font-mono">{data.config.adminRecipients.join(', ')}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={fetchOverview}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-full border border-gold-bright/40 bg-white/8 px-4 py-2 text-xs font-semibold text-ivory hover:bg-gold-bright hover:text-obsidian transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-ivory/80 hover:border-red-400 hover:text-red-200 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {data?.dbWarning && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
          <span>{data.dbWarning}</span>
        </div>
      )}

      {loadError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-3.5 text-xs text-red-700 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{loadError}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-pearl rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Notification Signups</span>
            <Bell className="h-4 w-4 text-gold-deep" />
          </div>
          <div className="mt-2 font-serif text-3xl font-bold text-ink">{data?.stats.totalSignups ?? 0}</div>
        </div>
        <div className="glass-pearl rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Honey Orders</span>
            <ShoppingBag className="h-4 w-4 text-gold-deep" />
          </div>
          <div className="mt-2 font-serif text-3xl font-bold text-ink">{data?.stats.totalOrders ?? 0}</div>
        </div>
        <div className="glass-pearl rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Resend Emails Sent</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 font-serif text-3xl font-bold text-emerald-800">{data?.stats.emailsSent ?? 0}</div>
        </div>
        <div className="glass-pearl rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Resend Emails Failed</span>
            <XCircle className="h-4 w-4 text-red-600" />
          </div>
          <div className="mt-2 font-serif text-3xl font-bold text-red-700">{data?.stats.emailsFailed ?? 0}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('signups')}
          className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold transition ${
            tab === 'signups'
              ? 'bg-obsidian text-ivory shadow-sm'
              : 'border border-obsidian/15 bg-parchment/90 text-ink hover:border-gold'
          }`}
        >
          <Bell className="h-3.5 w-3.5" />
          Notification Signups ({data?.signups.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setTab('emails')}
          className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold transition ${
            tab === 'emails'
              ? 'bg-obsidian text-ivory shadow-sm'
              : 'border border-obsidian/15 bg-parchment/90 text-ink hover:border-gold'
          }`}
        >
          <Mail className="h-3.5 w-3.5" />
          Email Logs ({data?.emailLogs.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold transition ${
            tab === 'orders'
              ? 'bg-obsidian text-ivory shadow-sm'
              : 'border border-obsidian/15 bg-parchment/90 text-ink hover:border-gold'
          }`}
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          Recent Orders ({data?.orders.length ?? 0})
        </button>
      </div>

      {/* Tab 1: Notification Signups */}
      {tab === 'signups' && (
        <div className="glass-pearl rounded-3xl p-5 sm:p-7 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={signupSearch}
                  onChange={(e) => setSignupSearch(e.target.value)}
                  placeholder="Search email, name, ref..."
                  className="rounded-xl border border-obsidian/15 bg-ivory pl-8 pr-3 py-2 text-xs text-ink focus:border-gold focus:outline-none w-56"
                />
              </div>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="rounded-xl border border-obsidian/15 bg-ivory px-3 py-2 text-xs text-ink focus:border-gold focus:outline-none"
              >
                <option value="">All Sources / Products</option>
                {(data?.sources || []).map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyEmails}
                disabled={filteredSignups.length === 0}
                className="inline-flex items-center gap-1.5 rounded-full bg-obsidian px-4 py-2 text-xs font-semibold text-ivory hover:bg-gold-deep transition disabled:opacity-40"
              >
                {copiedCount !== null ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCount !== null ? `Copied ${copiedCount} email${copiedCount === 1 ? '' : 's'}!` : 'Copy Filtered Emails'}
              </button>
              <a
                href={`/api/admin/export-signups${sourceFilter ? `?source=${encodeURIComponent(sourceFilter)}` : ''}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-obsidian/20 bg-ivory px-4 py-2 text-xs font-semibold text-ink hover:border-gold hover:text-gold-deep transition"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-obsidian/12 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                  <th className="py-2.5 pr-4">Date (EST)</th>
                  <th className="py-2.5 pr-4">Email</th>
                  <th className="py-2.5 pr-4">Name</th>
                  <th className="py-2.5 pr-4">Source / Product</th>
                  <th className="py-2.5 pr-4">Page</th>
                  <th className="py-2.5 pr-4">Ref</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian/8">
                {filteredSignups.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-ink-muted">
                      No notification signups match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredSignups.map((row) => (
                    <tr key={row.id} className="hover:bg-sandstone/30">
                      <td className="py-3 pr-4 whitespace-nowrap text-ink-muted">{formatEstTime(row.created_at)}</td>
                      <td className="py-3 pr-4 font-semibold text-ink">{row.email}</td>
                      <td className="py-3 pr-4 text-ink">{row.name || '—'}</td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-ink">{row.source_form}</div>
                        {row.product_name && <div className="text-[11px] text-gold-deep">{row.product_name}</div>}
                        {row.notes && <div className="text-[11px] text-ink-muted max-w-xs truncate">{row.notes}</div>}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-ink-muted">{row.source_page}</td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-ink-muted">{row.ref_id}</td>
                      <td className="py-3">
                        <span className="inline-flex rounded-full bg-nectar/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-gold-deep">
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Email Logs */}
      {tab === 'emails' && (
        <div className="glass-pearl rounded-3xl p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={emailSearch}
                onChange={(e) => setEmailSearch(e.target.value)}
                placeholder="Search recipient, subject, ID..."
                className="rounded-xl border border-obsidian/15 bg-ivory pl-8 pr-3 py-2 text-xs text-ink focus:border-gold focus:outline-none w-60"
              />
            </div>

            <select
              value={emailTypeFilter}
              onChange={(e) => setEmailTypeFilter(e.target.value)}
              className="rounded-xl border border-obsidian/15 bg-ivory px-3 py-2 text-xs text-ink focus:border-gold focus:outline-none"
            >
              <option value="">All Email Types</option>
              <option value="customer_signup">customer_signup</option>
              <option value="admin_signup_alert">admin_signup_alert</option>
              <option value="customer_order">customer_order</option>
              <option value="admin_order_alert">admin_order_alert</option>
            </select>

            <select
              value={emailStatusFilter}
              onChange={(e) => setEmailStatusFilter(e.target.value)}
              className="rounded-xl border border-obsidian/15 bg-ivory px-3 py-2 text-xs text-ink focus:border-gold focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="sent">sent</option>
              <option value="failed">failed</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-obsidian/12 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                  <th className="py-2.5 pr-4">Date (EST)</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Recipient(s)</th>
                  <th className="py-2.5 pr-4">Subject</th>
                  <th className="py-2.5 pr-4">Related ID</th>
                  <th className="py-2.5">Resend ID / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian/8">
                {filteredEmailLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-ink-muted">
                      No email logs found for the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredEmailLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-sandstone/30">
                      <td className="py-3 pr-4 whitespace-nowrap text-ink-muted">{formatEstTime(log.created_at)}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span className="inline-flex rounded-full border border-obsidian/15 bg-ivory px-2.5 py-0.5 text-[10px] font-semibold text-ink">
                          {EMAIL_TYPE_LABELS[log.email_type] || log.email_type}
                        </span>
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {log.status === 'sent' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" /> sent
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-red-800">
                            <XCircle className="h-3 w-3" /> failed
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 max-w-[200px] break-words text-ink">{log.recipient}</td>
                      <td className="py-3 pr-4 max-w-[260px] font-medium text-ink">{log.subject}</td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-ink-muted">{log.related_id || '—'}</td>
                      <td className="py-3 max-w-[240px]">
                        {log.resend_id && (
                          <div className="font-mono text-[11px] text-emerald-800 truncate" title={log.resend_id}>
                            {log.resend_id}
                          </div>
                        )}
                        {log.error_message && (
                          <div className="text-[11px] text-red-700 break-words">{log.error_message}</div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Recent Orders */}
      {tab === 'orders' && (
        <div className="glass-pearl rounded-3xl p-5 sm:p-7">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-obsidian/12 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                  <th className="py-2.5 pr-4">Date (EST)</th>
                  <th className="py-2.5 pr-4">Order ID</th>
                  <th className="py-2.5 pr-4">Customer</th>
                  <th className="py-2.5 pr-4">Jars</th>
                  <th className="py-2.5 pr-4">Total</th>
                  <th className="py-2.5 pr-4">Fulfillment</th>
                  <th className="py-2.5">Payment / Channel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian/8">
                {(data?.orders || []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-ink-muted">
                      No orders recorded yet.
                    </td>
                  </tr>
                ) : (
                  (data?.orders || []).map((o) => (
                    <tr key={o.order_id} className="hover:bg-sandstone/30">
                      <td className="py-3 pr-4 whitespace-nowrap text-ink-muted">{formatEstTime(o.created_at)}</td>
                      <td className="py-3 pr-4 font-mono font-semibold text-gold-deep">{o.order_id}</td>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-ink">{o.customer_name}</div>
                        <div className="text-[11px] text-ink-muted">
                          {o.phone}
                          {o.email ? ` · ${o.email}` : ''}
                        </div>
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-ink">
                        {[o.qty_266ml ? `${o.qty_266ml}x 266ml` : '', o.qty_500ml ? `${o.qty_500ml}x 500ml` : '']
                          .filter(Boolean)
                          .join(', ') || 'See items'}
                      </td>
                      <td className="py-3 pr-4 font-semibold text-ink whitespace-nowrap">{formatJmd(o.total_jmd)}</td>
                      <td className="py-3 pr-4 text-ink-muted">{o.parish_or_pickup}</td>
                      <td className="py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            o.payment_status === 'Paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-nectar text-gold-deep'
                          }`}
                        >
                          {o.payment_status} ({o.channel})
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
