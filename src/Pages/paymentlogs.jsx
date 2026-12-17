import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Clock, Download, IndianRupee, RefreshCw, RotateCcw, X, XCircle } from "lucide-react";
import api from "../api/axiosClient";
import { AdminLayout, PageHeader, Pagination, SearchBox, Stat, StatusBadge } from "../Component/admin/AdminUI";
import s from "../Component/Styles/AdminUI.module.css";
import { downloadCSV, formatDateTime, formatINR, formatNum } from "../Component/admin/adminFormat";

const REFRESH_INTERVAL_MS = 30_000;
const PER_PAGE = 20;
// Payment records use INITIATED for an attempt that has not finished; it is shown as "Pending".
const STATUS_TABS = [
  { key: "ALL", label: "All" },
  { key: "SUCCESS", label: "Successful" },
  { key: "FAILED", label: "Failed" },
  { key: "INITIATED", label: "Pending" },
];

export default function PaymentLogs() {
  const [payments, setPayments] = useState([]);
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [retrying, setRetrying] = useState(null);
  const [page, setPage] = useState(1);

  const fetchPayments = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true); else setRefreshing(true);
      setError(null);
      const params = new URLSearchParams({ limit: "100" });
      if (statusFilter !== "ALL") params.append("status", statusFilter);
      if (dateFrom) params.append("from", dateFrom);
      if (dateTo) params.append("to", dateTo);

      const [payRes, statsRes] = await Promise.all([
        api.get(`/admin/dashboard/payments?${params}`),
        api.get("/admin/dashboard/payment-stats"),
      ]);
      setPayments(payRes.data.payments || []);
      setStats(statsRes.data.stats || {});
      setLastUpdated(new Date());
    } catch (err) {
      const msg = err.response?.data?.message || "Failed to load payments";
      if (silent) setNotice({ type: "error", text: msg }); else setError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [statusFilter, dateFrom, dateTo]);

  // Only the first load replaces the page with a spinner; filter changes refresh in place.
  const loadedOnce = useRef(false);
  useEffect(() => {
    fetchPayments(loadedOnce.current);
    loadedOnce.current = true;
    const interval = setInterval(() => fetchPayments(true), REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [fetchPayments]);

  useEffect(() => { setPage(1); }, [statusFilter, dateFrom, dateTo, search]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const retryPayment = async (orderId) => {
    try {
      setRetrying(orderId);
      const res = await api.post(`/admin/dashboard/payments/${orderId}/retry`);
      setNotice({ type: "success", text: res.data.message || "Payment reopened" });
      fetchPayments(true);
    } catch (err) {
      setNotice({ type: "error", text: err.response?.data?.message || "Could not reopen the payment" });
    } finally {
      setRetrying(null);
    }
  };

  const clearFilters = () => { setStatusFilter("ALL"); setDateFrom(""); setDateTo(""); setSearch(""); };
  const anyFilter = statusFilter !== "ALL" || dateFrom || dateTo || search;

  const q = search.toLowerCase();
  const filtered = payments.filter(
    (p) =>
      !q ||
      p.order_id?.toLowerCase().includes(q) ||
      p.booking_id?.toLowerCase().includes(q) ||
      p.userName?.toLowerCase().includes(q) ||
      p.userEmail?.toLowerCase().includes(q)
  );
  const pageRows = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  const exportRows = () =>
    downloadCSV(
      filtered.map((p) => ({
        "Order ID": p.order_id, "Booking ID": p.booking_id || "", User: p.userName, Email: p.userEmail,
        "Amount (₹)": Number(p.amount || 0), Status: p.status === "INITIATED" ? "PENDING" : p.status,
        "Failed attempts": p.fail_count || 0, Date: formatDateTime(p.created_at),
      })),
      `payments_${new Date().toISOString().slice(0, 10)}.csv`
    );

  const refreshAction = (
    <>
      {lastUpdated && <span className={s.updated}>Updated {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>}
      <button className={s.iconBtn} onClick={() => fetchPayments(true)} disabled={refreshing} aria-label="Refresh" title="Refresh">
        <RefreshCw size={18} className={refreshing ? s.spinning : undefined} />
      </button>
    </>
  );

  return (
    <AdminLayout title="Payments" actions={refreshAction} loading={loading} loadingText="Loading payments…" error={error} onRetry={() => fetchPayments()}>
      <PageHeader title="Payments" subtitle="Every payment attempt made through CCAvenue.">
        <button className={s.btn} onClick={exportRows} disabled={!filtered.length}><Download size={16} /> Export CSV</button>
      </PageHeader>

      {notice && (
        <div className={`${s.toast} ${notice.type === "success" ? s.toastSuccess : s.toastError}`} role={notice.type === "success" ? "status" : "alert"}>
          {notice.type === "success" ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
          <span>{notice.text}</span>
          <button className={s.clearBtn} onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      <div className={s.statGrid}>
        <Stat icon={IndianRupee} label="Revenue collected" value={formatINR(stats.totalRevenue)} foot={`${formatNum(stats.success)} successful payments`} />
        <Stat icon={XCircle} label="Failed" value={formatNum(stats.failed)} foot={`${formatINR(stats.failedAmount)} not collected`} />
        <Stat icon={Clock} label="Pending" value={formatNum(stats.pending)} foot="Started, not finished" />
        <Stat icon={CheckCircle2} label="All attempts" value={formatNum(stats.total)} foot={stats.total ? `${Math.round(((stats.success || 0) / stats.total) * 100)}% success rate` : "No payments yet"} />
      </div>

      <section className={s.section} aria-labelledby="pay-title">
        <div className={s.panelHeader}>
          <h2 id="pay-title" className={s.panelTitle}>Transactions <span className={s.countPill}>{filtered.length}</span></h2>
        </div>
        <div className={s.toolbar}>
          <div className={s.tabs} role="tablist" aria-label="Filter by status">
            {STATUS_TABS.map((t) => (
              <button key={t.key} role="tab" aria-selected={statusFilter === t.key} className={`${s.tab} ${statusFilter === t.key ? s.tabActive : ""}`} onClick={() => setStatusFilter(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
          <span className={s.toolbarSpacer} />
          <label className={s.srOnly} htmlFor="p-from">From date</label>
          <input id="p-from" type="date" className={s.field} style={{ width: 150 }} value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} />
          <span className={s.resultCount}>to</span>
          <label className={s.srOnly} htmlFor="p-to">To date</label>
          <input id="p-to" type="date" className={s.field} style={{ width: 150 }} value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} />
          <SearchBox value={search} onChange={setSearch} placeholder="Search order, booking or user" />
          {anyFilter && <button className={s.btnSubtle} onClick={clearFilters}>Clear</button>}
        </div>

        {filtered.length === 0 ? (
          <div className={s.emptyState}>{anyFilter ? "No payments match these filters." : "No payments yet."}</div>
        ) : (
          <>
            <div className={s.tableScroll}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Order ID</th>
                    <th>Booking</th>
                    <th>User</th>
                    <th className={s.alignRight}>Amount</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th><span className={s.srOnly}>Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((p) => (
                    <tr key={p.order_id}>
                      <td><span className={s.mono}>{p.order_id}</span></td>
                      <td>
                        {p.booking_id ? <Link className={s.linkBtn} to={`/admin/bookingdetails/${p.booking_id}`}>{p.booking_id}</Link> : "—"}
                      </td>
                      <td>
                        <span className={s.cellPrimary}>{p.userName || "—"}</span>
                        <span className={s.cellSecondary}>{p.userEmail || ""}</span>
                      </td>
                      <td className={`${s.num} ${s.alignRight}`}>{formatINR(p.amount)}</td>
                      <td>
                        <div className={s.cellStack}>
                          <StatusBadge status={p.status} />
                          {p.fail_count > 1 && <span className={s.cellSecondary}>{p.fail_count} failed attempts</span>}
                        </div>
                      </td>
                      <td className={s.nowrap}>{formatDateTime(p.created_at)}</td>
                      <td className={s.alignRight}>
                        {p.status === "FAILED" && (
                          <button className={s.btn} onClick={() => retryPayment(p.order_id)} disabled={retrying === p.order_id} title="Let the user pay again from their account">
                            {retrying === p.order_id ? <span className={s.spinner} /> : <RotateCcw size={14} />} Allow retry
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} perPage={PER_PAGE} total={filtered.length} onChange={setPage} />
          </>
        )}
      </section>
    </AdminLayout>
  );
}
