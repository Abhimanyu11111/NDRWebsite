import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Clock, Lock, RefreshCw, Unlock, Users, X, XCircle } from "lucide-react";
import api from "../api/axiosClient";
import { AdminLayout, PageHeader, Pagination, SearchBox, Stat, StatusBadge } from "../Component/admin/AdminUI";
import s from "../Component/Styles/AdminUI.module.css";
import { formatDateTime, formatNum } from "../Component/admin/adminFormat";

const REFRESH_INTERVAL_MS = 30_000;
const PER_PAGE = 20;
const TABS = [
  { key: "ACTIVE", label: "Active" },
  { key: "RELEASED", label: "Released" },
  { key: "EXPIRED", label: "Expired" },
];
const DAY_MS = 24 * 60 * 60 * 1000;

export default function DatasetAccessPage() {
  const [locks, setLocks] = useState([]);
  const [activeTotal, setActiveTotal] = useState(0);
  const [tab, setTab] = useState("ACTIVE");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [search, setSearch] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [confirmRelease, setConfirmRelease] = useState(null);
  const [releasing, setReleasing] = useState(false);
  const [page, setPage] = useState(1);

  const fetchData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true); else setRefreshing(true);
      setError(null);
      const res = await api.get(`/admin/dashboard/dataset-locks?status=${tab}&limit=100`);
      setLocks(res.data.locks || []);
      if (tab === "ACTIVE") setActiveTotal(res.data.pagination?.total ?? (res.data.locks || []).length);
      setLastUpdated(new Date());
    } catch (err) {
      const msg = err.response?.data?.message || "Failed to load dataset locks";
      if (silent) setNotice({ type: "error", text: msg }); else setError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tab]);

  // Only the first load replaces the page with a spinner; filter changes refresh in place.
  const loadedOnce = useRef(false);
  useEffect(() => {
    fetchData(loadedOnce.current);
    loadedOnce.current = true;
    const interval = setInterval(() => fetchData(true), REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [fetchData]);

  useEffect(() => { setPage(1); }, [tab, search]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const releaseLock = async () => {
    try {
      setReleasing(true);
      await api.patch(`/admin/dashboard/dataset-locks/${confirmRelease.id}/release`);
      setNotice({ type: "success", text: `Dataset ${confirmRelease.dataset_id} released` });
      setConfirmRelease(null);
      fetchData(true);
    } catch (err) {
      setNotice({ type: "error", text: err.response?.data?.message || "Could not release the lock" });
      setConfirmRelease(null);
    } finally {
      setReleasing(false);
    }
  };

  const q = search.toLowerCase();
  const filtered = locks.filter(
    (l) =>
      !q ||
      String(l.dataset_id).toLowerCase().includes(q) ||
      l.booking_id?.toLowerCase().includes(q) ||
      l.userName?.toLowerCase().includes(q) ||
      l.userEmail?.toLowerCase().includes(q)
  );
  const pageRows = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  const now = Date.now();
  const expiringSoon = tab === "ACTIVE" ? locks.filter((l) => l.expires_at && new Date(l.expires_at) - now < DAY_MS).length : null;
  const uniqueUsers = new Set(locks.map((l) => l.user_id)).size;

  const topActions = (
    <>
      {lastUpdated && <span className={s.updated}>Updated {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>}
      <button className={s.iconBtn} onClick={() => fetchData(true)} disabled={refreshing} aria-label="Refresh" title="Refresh">
        <RefreshCw size={18} className={refreshing ? s.spinning : undefined} />
      </button>
    </>
  );

  return (
    <AdminLayout title="Dataset locks" actions={topActions} loading={loading} loadingText="Loading dataset locks…" error={error} onRetry={() => fetchData()}>
      <PageHeader title="Dataset locks" subtitle="A dataset is locked to one booking while that booking is running, so no one else can use it." />

      {notice && (
        <div className={`${s.toast} ${notice.type === "success" ? s.toastSuccess : s.toastError}`} role={notice.type === "success" ? "status" : "alert"}>
          {notice.type === "success" ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
          <span>{notice.text}</span>
          <button className={s.clearBtn} onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      <div className={s.statGrid}>
        <Stat icon={Lock} label="Active locks" value={formatNum(activeTotal)} foot="Datasets in use right now" />
        {tab === "ACTIVE" && <Stat icon={Clock} label="Expiring within 24 h" value={formatNum(expiringSoon)} foot="Released automatically" />}
        <Stat icon={Users} label="Users" value={formatNum(uniqueUsers)} foot={`With ${TABS.find((t) => t.key === tab).label.toLowerCase()} locks`} />
      </div>

      <section className={s.section} aria-labelledby="locks-title">
        <div className={s.panelHeader}>
          <h2 id="locks-title" className={s.panelTitle}>Locks <span className={s.countPill}>{filtered.length}</span></h2>
        </div>
        <div className={s.toolbar}>
          <div className={s.tabs} role="tablist" aria-label="Filter by status">
            {TABS.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} className={`${s.tab} ${tab === t.key ? s.tabActive : ""}`} onClick={() => setTab(t.key)}>{t.label}</button>
            ))}
          </div>
          <span className={s.toolbarSpacer} />
          <SearchBox value={search} onChange={setSearch} placeholder="Search dataset, booking or user" />
        </div>

        {filtered.length === 0 ? (
          <div className={s.emptyState}>
            {search ? "No locks match your search." : tab === "ACTIVE" ? "No datasets are locked right now." : `No ${tab.toLowerCase()} locks.`}
          </div>
        ) : (
          <>
            <div className={s.tableScroll}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Dataset</th>
                    <th>Booking</th>
                    <th>Held by</th>
                    <th>Locked</th>
                    <th>Expires</th>
                    <th>Status</th>
                    <th><span className={s.srOnly}>Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((l) => (
                    <tr key={l.id}>
                      <td><span className={s.mono}>{l.dataset_id}</span></td>
                      <td>{l.booking_id ? <Link className={s.linkBtn} to={`/admin/bookingdetails/${l.booking_id}`}>{l.booking_id}</Link> : "—"}</td>
                      <td>
                        <span className={s.cellPrimary}>{l.userName || "—"}</span>
                        <span className={s.cellSecondary}>{l.userEmail || ""}</span>
                      </td>
                      <td className={s.nowrap}>{formatDateTime(l.locked_at) || "—"}</td>
                      <td className={s.nowrap}>{formatDateTime(l.expires_at) || "—"}</td>
                      <td><StatusBadge status={l.status} /></td>
                      <td className={s.alignRight}>
                        {l.status === "ACTIVE" && (
                          <button className={s.btnOutlineDanger} onClick={() => setConfirmRelease(l)}><Unlock size={14} /> Release</button>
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

      {confirmRelease && (
        <div className={s.overlay}>
          <div className={s.dialog} role="alertdialog" aria-modal="true" aria-labelledby="rel-title">
            <h2 id="rel-title" className={s.dialogTitle}>Release this dataset?</h2>
            <p className={s.dialogText}>
              Dataset <strong>{confirmRelease.dataset_id}</strong> is held by booking <strong>{confirmRelease.booking_id}</strong>
              {confirmRelease.userName ? <> ({confirmRelease.userName})</> : null}. Releasing it lets other bookings use it straight away.
            </p>
            <div className={s.dialogActions}>
              <button className={s.btn} onClick={() => setConfirmRelease(null)} autoFocus>Cancel</button>
              <button className={s.btnDanger} onClick={releaseLock} disabled={releasing}>
                {releasing ? <><span className={s.spinner} /> Releasing…</> : "Release"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
