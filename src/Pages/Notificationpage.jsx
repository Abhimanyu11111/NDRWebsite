import { useCallback, useEffect, useState } from "react";
import { Bell, BellRing, Calendar, CheckCheck, CheckCircle2, CreditCard, Download, Info, RefreshCw, Settings, Trash2, UserPlus, X, XCircle } from "lucide-react";
import api from "../api/axiosClient";
import { AdminLayout, PageHeader, Pagination, SearchBox, Stat } from "../Component/admin/AdminUI";
import s from "../Component/Styles/AdminUI.module.css";
import { downloadCSV, formatDateTime, formatNum, toLabel } from "../Component/admin/adminFormat";

const REFRESH_INTERVAL_MS = 30_000;
const PER_PAGE = 15;
const TYPES = ["REGISTRATION", "BOOKING", "PAYMENT", "SYSTEM", "INFO", "GENERAL"];
const TYPE_ICONS = { REGISTRATION: UserPlus, BOOKING: Calendar, PAYMENT: CreditCard, SYSTEM: Settings, INFO: Info, GENERAL: Bell };
const base = "/admin/dashboard/notifications";

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [readFilter, setReadFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [actionLoading, setActionLoading] = useState({});
  const [selected, setSelected] = useState(new Set());
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState("newest");
  const [confirm, setConfirm] = useState(null); // { ids: [], label }

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const fetchNotifications = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true); else setRefreshing(true);
      setLoadError(null);
      const res = await api.get(`${base}?limit=100`);
      setNotifications(res.data.notifications || []);
      setLastUpdated(new Date());
    } catch (err) {
      const msg = err.response?.data?.message || "Failed to load notifications";
      if (silent) setNotice({ type: "error", text: msg }); else setLoadError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(() => fetchNotifications(true), REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  useEffect(() => { setPage(1); }, [typeFilter, readFilter, search, sortBy]);

  const setRead = async (ids, read) => {
    const key = ids.length === 1 ? ids[0] : "bulk";
    try {
      setActionLoading((p) => ({ ...p, [key]: true }));
      await Promise.all(ids.map((id) => api.patch(`${base}/${id}/${read ? "read" : "unread"}`)));
      setNotifications((prev) => prev.map((n) => (ids.includes(n.id) ? { ...n, is_read: read } : n)));
      if (ids.length > 1) setNotice({ type: "success", text: `${ids.length} notifications marked as ${read ? "read" : "unread"}` });
      setSelected(new Set());
    } catch {
      setNotice({ type: "error", text: "Could not update the notification" });
    } finally {
      setActionLoading((p) => ({ ...p, [key]: false }));
    }
  };

  const markAllRead = async () => {
    try {
      await api.patch(`${base}/read-all`);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setNotice({ type: "success", text: "All notifications marked as read" });
    } catch {
      setNotice({ type: "error", text: "Could not mark all as read" });
    }
  };

  const deleteNotifs = async () => {
    const ids = confirm.ids;
    try {
      setActionLoading((p) => ({ ...p, delete: true }));
      await Promise.all(ids.map((id) => api.delete(`${base}/${id}`)));
      setNotifications((prev) => prev.filter((n) => !ids.includes(n.id)));
      setSelected(new Set());
      setNotice({ type: "success", text: ids.length === 1 ? "Notification deleted" : `${ids.length} notifications deleted` });
    } catch {
      setNotice({ type: "error", text: "Could not delete" });
      fetchNotifications(true);
    } finally {
      setActionLoading((p) => ({ ...p, delete: false }));
      setConfirm(null);
    }
  };

  const toggleSelect = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const q = search.toLowerCase();
  const filtered = notifications
    .filter((n) =>
      (typeFilter === "ALL" || n.type === typeFilter) &&
      (readFilter === "ALL" || (readFilter === "UNREAD" ? !n.is_read : n.is_read)) &&
      (!q || n.message?.toLowerCase().includes(q))
    )
    .sort((a, b) => {
      if (sortBy === "oldest") return new Date(a.created_at) - new Date(b.created_at);
      if (sortBy === "unread" && a.is_read !== b.is_read) return a.is_read ? 1 : -1;
      return new Date(b.created_at) - new Date(a.created_at);
    });
  const pageRows = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const typeCount = (t) => notifications.filter((n) => n.type === t).length;
  const allOnPageSelected = pageRows.length > 0 && pageRows.every((n) => selected.has(n.id));

  const exportRows = () =>
    downloadCSV(
      filtered.map((n) => ({ ID: n.id, Type: n.type, Message: n.message, Status: n.is_read ? "Read" : "Unread", Created: formatDateTime(n.created_at) })),
      `notifications_${new Date().toISOString().slice(0, 10)}.csv`
    );

  const topActions = (
    <>
      {lastUpdated && <span className={s.updated}>Updated {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>}
      <button className={s.iconBtn} onClick={() => fetchNotifications(true)} disabled={refreshing} aria-label="Refresh" title="Refresh">
        <RefreshCw size={18} className={refreshing ? s.spinning : undefined} />
      </button>
    </>
  );

  return (
    <AdminLayout title="Notifications" actions={topActions} loading={loading} loadingText="Loading notifications…" error={loadError} onRetry={() => fetchNotifications()}>
      <PageHeader title="Notifications" subtitle="Alerts about bookings, payments and the system.">
        <button className={s.btn} onClick={exportRows} disabled={!filtered.length}><Download size={16} /> Export CSV</button>
        {unreadCount > 0 && <button className={s.btnPrimary} onClick={markAllRead}><CheckCheck size={16} /> Mark all as read</button>}
      </PageHeader>

      {notice && (
        <div className={`${s.toast} ${notice.type === "success" ? s.toastSuccess : s.toastError}`} role={notice.type === "success" ? "status" : "alert"}>
          {notice.type === "success" ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
          <span>{notice.text}</span>
          <button className={s.clearBtn} onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      <div className={s.statGrid}>
        <Stat icon={Bell} label="Total" value={formatNum(notifications.length)} foot="Latest 100" />
        <Stat icon={BellRing} label="Unread" value={formatNum(unreadCount)} foot={unreadCount ? "Need a look" : "All caught up"} />
        <Stat icon={Calendar} label="Bookings" value={formatNum(typeCount("BOOKING"))} />
        <Stat icon={CreditCard} label="Payments" value={formatNum(typeCount("PAYMENT"))} />
      </div>

      <section className={s.section} aria-labelledby="notif-title">
        <div className={s.panelHeader}>
          <h2 id="notif-title" className={s.panelTitle}>Inbox <span className={s.countPill}>{filtered.length}</span></h2>
        </div>
        <div className={s.toolbar}>
          <div className={s.tabs} role="tablist" aria-label="Filter by read status">
            {[["ALL", "All"], ["UNREAD", `Unread (${unreadCount})`], ["READ", "Read"]].map(([k, label]) => (
              <button key={k} role="tab" aria-selected={readFilter === k} className={`${s.tab} ${readFilter === k ? s.tabActive : ""}`} onClick={() => setReadFilter(k)}>{label}</button>
            ))}
          </div>
          <span className={s.toolbarSpacer} />
          <SearchBox value={search} onChange={setSearch} placeholder="Search messages" />
          <select className={s.field} style={{ width: 150 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by type">
            <option value="ALL">All types</option>
            {TYPES.map((t) => <option key={t} value={t}>{toLabel(t)}</option>)}
          </select>
          <select className={s.field} style={{ width: 150 }} value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="unread">Unread first</option>
          </select>
        </div>

        {selected.size > 0 && (
          <div className={s.selectionBar}>
            <span>{selected.size} selected</span>
            <button className={s.btn} onClick={() => setRead([...selected], true)} disabled={actionLoading.bulk}><CheckCheck size={14} /> Mark as read</button>
            <button className={s.btnOutlineDanger} onClick={() => setConfirm({ ids: [...selected] })}><Trash2 size={14} /> Delete</button>
            <button className={s.btnSubtle} onClick={() => setSelected(new Set())}>Clear selection</button>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className={s.emptyState}>
            {search || typeFilter !== "ALL" || readFilter !== "ALL" ? "No notifications match these filters." : "You're all caught up. New notifications will appear here."}
          </div>
        ) : (
          <>
            <div className={s.toolbar} style={{ paddingBottom: 8 }}>
              <label className={s.resultCount} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  className={s.checkbox}
                  style={{ margin: 0 }}
                  checked={allOnPageSelected}
                  onChange={() =>
                    setSelected((prev) => {
                      const next = new Set(prev);
                      pageRows.forEach((n) => (allOnPageSelected ? next.delete(n.id) : next.add(n.id)));
                      return next;
                    })
                  }
                />
                Select all on this page
              </label>
            </div>
            <ul className={s.notifRows}>
              {pageRows.map((n) => {
                const Icon = TYPE_ICONS[n.type] || Bell;
                const busy = actionLoading[n.id];
                return (
                  <li key={n.id} className={`${s.notifRow} ${n.is_read ? "" : s.notifRowUnread}`}>
                    <input type="checkbox" className={s.checkbox} checked={selected.has(n.id)} onChange={() => toggleSelect(n.id)} aria-label="Select notification" />
                    <span className={s.notifIcon} style={{ marginTop: 2 }}><Icon size={14} aria-hidden="true" /></span>
                    <div className={s.notifRowBody}>
                      <div className={s.notifRowTop}>
                        <span className={s.notifType} style={{ margin: 0 }}>{toLabel(n.type || "GENERAL")}</span>
                        {!n.is_read && <span className={`${s.status} ${s.statusInfo}`}>New</span>}
                        <span className={s.notifTime} style={{ marginLeft: "auto" }}>{formatDateTime(n.created_at)}</span>
                      </div>
                      <p className={s.notifMsg} style={{ margin: 0 }}>{n.message}</p>
                    </div>
                    <div className={s.rowActions} style={{ flex: "none" }}>
                      <button className={s.btn} onClick={() => setRead([n.id], !n.is_read)} disabled={busy}>
                        {busy ? <span className={s.spinner} /> : n.is_read ? "Mark unread" : "Mark read"}
                      </button>
                      <button className={s.iconBtn} onClick={() => setConfirm({ ids: [n.id] })} aria-label="Delete notification" title="Delete">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Pagination page={page} perPage={PER_PAGE} total={filtered.length} onChange={setPage} />
          </>
        )}
      </section>

      {confirm && (
        <div className={s.overlay}>
          <div className={s.dialog} role="alertdialog" aria-modal="true" aria-labelledby="ndel-title">
            <h2 id="ndel-title" className={s.dialogTitle}>
              {confirm.ids.length === 1 ? "Delete this notification?" : `Delete ${confirm.ids.length} notifications?`}
            </h2>
            <p className={s.dialogText}>Deleted notifications can't be recovered.</p>
            <div className={s.dialogActions}>
              <button className={s.btn} onClick={() => setConfirm(null)} autoFocus>Cancel</button>
              <button className={s.btnDanger} onClick={deleteNotifs} disabled={actionLoading.delete}>
                {actionLoading.delete ? <><span className={s.spinner} /> Deleting…</> : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
