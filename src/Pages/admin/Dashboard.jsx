import { useEffect, useState, useCallback, useRef } from "react";
import {
  Users, Hotel, Calendar, Clock, Building2, ArrowRight, CheckCircle2, AlertCircle,
  Bell, XCircle, RefreshCw, CreditCard, Lock, Eye, Filter, ChevronDown, BarChart3,
  X, Check, LogOut, ChevronLeft, ChevronRight, Search, Download, Settings,
  CheckCircle, RotateCcw, UserPlus, Phone, Mail, Building, IndianRupee,
} from "lucide-react";
import AdminNavbar from "/src/Component/AdminNavbar";
import api from "../../api/axiosClient";
import s from "../../Component/Styles/AdminUI.module.css";

const REFRESH_INTERVAL_MS = 30_000;
const BOOKINGS_PER_PAGE = 10;
const PAYMENTS_PER_PAGE = 5;
const AUTO_LOGOUT_TIME_MS = 10 * 60 * 1000;

export default function AdminDashboard() {
  const [stats, setStats] = useState({
    totalUsers: 0, activeUsers: 0,
    totalRooms: 0, activeRooms: 0,
    totalBookings: 0, confirmedBookings: 0,
    pendingBookings: 0, cancelledBookings: 0,
    totalRevenue: 0, pendingPayments: 0,
    failedPayments: 0, todayRevenue: 0,
    activeDatasetLocks: 0,
    pendingRegistrations: 0,
  });
  const [recentBookings, setRecentBookings] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [paymentAlerts, setPaymentAlerts] = useState([]);
  const [revenueData, setRevenueData] = useState([]);
  const [pendingRegistrations, setPendingRegistrations] = useState([]);
  const [regCountryFilter, setRegCountryFilter] = useState("");
  const [approvingRegId, setApprovingRegId] = useState(null);
  const [rejectingRegId, setRejectingRegId] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [showRejectModal, setShowRejectModal] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [bookingFilter, setBookingFilter] = useState("ALL");
  const [bookingPage, setBookingPage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);
  const [pauseRefresh, setPauseRefresh] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [showUserMenu, setShowUserMenu] = useState(false);

  const [filterYear, setFilterYear] = useState("");
  const [filterMonthFrom, setFilterMonthFrom] = useState("");
  const [filterMonthTo, setFilterMonthTo] = useState("");
  const [filterLicenseType, setFilterLicenseType] = useState("");
  const [filterRoomType, setFilterRoomType] = useState("");
  const [filterBlockName, setFilterBlockName] = useState("");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [showLogoutWarning, setShowLogoutWarning] = useState(false);
  const [logoutCountdown, setLogoutCountdown] = useState(60);

  const notifPanelRef = useRef(null);
  const userMenuRef = useRef(null);
  const inactivityTimerRef = useRef(null);
  const warningTimerRef = useRef(null);
  const countdownIntervalRef = useRef(null);
  const lastActivityRef = useRef(Date.now());

  const resetInactivityTimer = useCallback(() => {
    lastActivityRef.current = Date.now();
    setShowLogoutWarning(false);
    if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
    if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    inactivityTimerRef.current = setTimeout(() => {
      setShowLogoutWarning(true);
      setLogoutCountdown(60);
      let count = 60;
      countdownIntervalRef.current = setInterval(() => {
        count--;
        setLogoutCountdown(count);
        if (count <= 0) {
          clearInterval(countdownIntervalRef.current);
          clearTimeout(warningTimerRef.current);
          handleAutoLogout();
        }
      }, 1000);
      warningTimerRef.current = setTimeout(() => {
        clearInterval(countdownIntervalRef.current);
        handleAutoLogout();
      }, 60000);
    }, AUTO_LOGOUT_TIME_MS - 60000);
  }, []);

  const handleAutoLogout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Continue client-side logout even if the session is already expired.
    }
    localStorage.removeItem("token");
    localStorage.removeItem("refreshToken");
    localStorage.removeItem("admin");
    sessionStorage.clear();
    window.location.replace("/admin/login?reason=inactivity");
  }, []);

  const handleLogout = useCallback(async () => {
    if (confirm("Are you sure you want to logout?")) {
      try {
        await api.post("/auth/logout");
      } catch {
        // Continue client-side logout even if the session is already expired.
      }
      localStorage.removeItem("token");
      localStorage.removeItem("refreshToken");
      localStorage.removeItem("admin");
      sessionStorage.clear();
      window.location.replace("/admin/login");
    }
  }, []);

  const handleStayLoggedIn = useCallback(() => {
    resetInactivityTimer();
  }, [resetInactivityTimer]);

  useEffect(() => {
    const activityEvents = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart', 'click'];
    const handleActivity = () => { resetInactivityTimer(); };
    activityEvents.forEach(event => { document.addEventListener(event, handleActivity, { passive: true }); });
    resetInactivityTimer();
    return () => {
      activityEvents.forEach(event => { document.removeEventListener(event, handleActivity); });
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
      if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    };
  }, [resetInactivityTimer]);

  useEffect(() => {
    if (successMsg) {
      const t = setTimeout(() => setSuccessMsg(null), 5000);
      return () => clearTimeout(t);
    }
  }, [successMsg]);

  useEffect(() => {
    if (error) {
      const t = setTimeout(() => setError(null), 8000);
      return () => clearTimeout(t);
    }
  }, [error]);

  const fetchAll = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);
      const [dashRes, notifRes, approvalsRes, paymentsRes, regRes] = await Promise.allSettled([
        api.get("/admin/dashboard/counts"),
        api.get("/admin/dashboard/notifications?limit=20"),
        api.get("/admin/dashboard/bookings?status=CONFIRMED&payment_status=SUCCESS&limit=10"),
        api.get("/admin/dashboard/payments?status=FAILED&limit=10"),
        api.get("/admin/dashboard/registrations?status=PENDING&limit=50"),
      ]);
      if (dashRes.status === "fulfilled" && dashRes.value.data.success) {
        setStats(dashRes.value.data.stats);
        setRecentBookings(dashRes.value.data.recentBookings || []);
        setRevenueData(dashRes.value.data.revenueChart || []);
      } else if (dashRes.status === "rejected") {
        throw new Error(dashRes.reason?.response?.data?.message || "Failed to load dashboard data");
      }
      if (notifRes.status === "fulfilled" && notifRes.value.data.success) {
        setNotifications(notifRes.value.data.notifications || []);
      }
      if (approvalsRes.status === "fulfilled" && approvalsRes.value.data.success) {
        setPendingApprovals(approvalsRes.value.data.bookings || []);
      }
      if (paymentsRes.status === "fulfilled" && paymentsRes.value.data.success) {
        setPaymentAlerts(paymentsRes.value.data.payments || []);
      }
      if (regRes.status === "fulfilled" && regRes.value.data.success) {
        setPendingRegistrations(regRes.value.data.registrations || []);
      }
      setLastUpdated(new Date());
    } catch (err) {
      setError(err.message || "Failed to load dashboard data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
    if (pauseRefresh) return;
    const interval = setInterval(() => {
      if (!pauseRefresh) fetchAll(true);
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [fetchAll, pauseRefresh]);

  const handleApproveRegistration = async (userId, userName) => {
    try {
      setApprovingRegId(userId);
      setPauseRefresh(true);
      await api.patch(`/admin/dashboard/registrations/${userId}/approve`);
      setPendingRegistrations((prev) => prev.filter((u) => u.id !== userId));
      setStats((prev) => ({ ...prev, pendingRegistrations: Math.max(0, prev.pendingRegistrations - 1) }));
      setSuccessMsg(`${userName}'s account has been approved! The applicant will be notified by email.`);
      fetchAll(true);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to approve registration");
    } finally {
      setApprovingRegId(null);
      setPauseRefresh(false);
    }
  };

  const handleRejectRegistration = async (userId, userName) => {
    try {
      setRejectingRegId(userId);
      setPauseRefresh(true);
      const res = await api.patch(`/admin/dashboard/registrations/${userId}/reject`, {
        reason: rejectReason || undefined,
      });
      setPendingRegistrations((prev) => prev.filter((u) => u.id !== userId));
      setStats((prev) => ({ ...prev, pendingRegistrations: Math.max(0, prev.pendingRegistrations - 1) }));
      setSuccessMsg(res.data?.message || `${userName}'s registration has been rejected.`);
      setShowRejectModal(null);
      setRejectReason("");
      fetchAll(true);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to reject registration");
    } finally {
      setRejectingRegId(null);
      setPauseRefresh(false);
    }
  };

  const handleViewCertificate = async (userId) => {
    const certificateWindow = window.open("", "_blank");
    if (!certificateWindow) {
      setError("Please allow pop-ups to view the identity certificate");
      return;
    }
    certificateWindow.opener = null;
    try {
      const response = await api.get(`/admin/dashboard/registrations/${userId}/certificate`, {
        responseType: "blob",
      });
      const fileUrl = URL.createObjectURL(response.data);
      certificateWindow.location.href = fileUrl;
      setTimeout(() => URL.revokeObjectURL(fileUrl), 60_000);
    } catch {
      certificateWindow.close();
      setError("Failed to open identity certificate");
    }
  };

  const markRead = async (notifId) => {
    try {
      await api.patch(`/admin/dashboard/notifications/${notifId}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n)));
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
    }
  };

  const markAllRead = async () => {
    try {
      await api.patch("/admin/dashboard/notifications/read-all");
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setSuccessMsg("All notifications marked as read");
    } catch {
      setError("Failed to mark all notifications as read");
    }
  };

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notifPanelRef.current && !notifPanelRef.current.contains(e.target)) setNotifOpen(false);
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setShowUserMenu(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === "Escape") {
        setNotifOpen(false);
        setShowUserMenu(false);
        setShowRejectModal(null);
        setShowLogoutWarning(false);
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, []);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  // Registrations from before the country field existed are Indian
  const registrationCountries = [...new Set(pendingRegistrations.map((u) => u.country || "India"))].sort();
  // Ignore a filter whose country has no pending registrations left
  const activeRegCountry = registrationCountries.includes(regCountryFilter) ? regCountryFilter : "";
  const visibleRegistrations = activeRegCountry
    ? pendingRegistrations.filter((u) => (u.country || "India") === activeRegCountry)
    : pendingRegistrations;

  const filteredBookings = recentBookings.filter((b) => {
    if (bookingFilter !== "ALL" && b.status !== bookingFilter) return false;
    if (filterLicenseType && b.license_type !== filterLicenseType) return false;
    if (filterRoomType && b.room_type !== filterRoomType) return false;
    if (filterBlockName && !(b.block_name || "").toLowerCase().includes(filterBlockName.toLowerCase())) return false;
    const date = new Date(b.start_datetime);
    const bYear = date.getFullYear();
    const bMonth = date.getMonth() + 1;
    if (filterYear && bYear !== Number(filterYear)) return false;
    if (filterMonthFrom && filterMonthTo) {
      const from = Number(filterMonthFrom), to = Number(filterMonthTo);
      if (from <= to) { if (bMonth < from || bMonth > to) return false; }
      else { if (bMonth < from && bMonth > to) return false; }
    } else if (filterMonthFrom && bMonth < Number(filterMonthFrom)) return false;
    else if (filterMonthTo && bMonth > Number(filterMonthTo)) return false;
    return true;
  });

  const searchedBookings = searchTerm
    ? filteredBookings.filter((b) =>
        b.booking_id.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.userName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.userEmail.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.roomTitle.toLowerCase().includes(searchTerm.toLowerCase())
      )
    : filteredBookings;

  const monthRangeCount = (filterMonthFrom || filterMonthTo || filterYear) ? filteredBookings.length : null;
  const activeAdvancedFilterCount = [filterYear, filterMonthFrom, filterMonthTo, filterLicenseType, filterRoomType, filterBlockName].filter(Boolean).length;
  const clearAdvancedFilters = () => {
    setFilterYear(""); setFilterMonthFrom(""); setFilterMonthTo("");
    setFilterLicenseType(""); setFilterRoomType(""); setFilterBlockName("");
  };
  const availableYears = [...new Set(recentBookings.map(b => new Date(b.start_datetime).getFullYear()))].sort((a, b) => b - a);
  const totalBookingPages = Math.ceil(searchedBookings.length / BOOKINGS_PER_PAGE);
  const paginatedBookings = searchedBookings.slice((bookingPage - 1) * BOOKINGS_PER_PAGE, bookingPage * BOOKINGS_PER_PAGE);
  const totalPaymentPages = Math.ceil(paymentAlerts.length / PAYMENTS_PER_PAGE);
  const paginatedPayments = paymentAlerts.slice((paymentPage - 1) * PAYMENTS_PER_PAGE, paymentPage * PAYMENTS_PER_PAGE);


  const failedCount = paymentAlerts.length;
  const pendingRegCount = pendingRegistrations.length;
  const weekRevenue = revenueData.reduce((sum, d) => sum + (Number(d.revenue) || 0), 0);
  const inactiveUsers = Math.max(0, (stats.totalUsers || 0) - (stats.activeUsers || 0));

  const scrollToSection = (id) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const retryPayment = async (orderId) => {
    try {
      await api.post(`/admin/dashboard/payments/${orderId}/retry`);
      setSuccessMsg(`Payment retry initiated for ${orderId}`);
      setTimeout(() => fetchAll(true), 1500);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to retry payment");
    }
  };

  const closeRejectModal = () => {
    setShowRejectModal(null);
    setRejectReason("");
  };

  if (loading) return (
    <div className={s.shell}>
      <AdminNavbar />
      <div className={s.loading} role="status">
        <div className={s.loadingRing} />
        <p>Loading dashboard…</p>
      </div>
    </div>
  );

  // Items for the "Needs attention" panel. A count above zero is what makes a row stand out.
  const attentionItems = [
    {
      key: "registrations", label: "Registration requests", hint: "Waiting for approval",
      count: stats.pendingRegistrations || 0, icon: UserPlus, tone: "warn",
      onClick: pendingRegCount > 0 ? () => scrollToSection("pending-registrations") : null,
    },
    {
      key: "failed", label: "Failed payments", hint: "Retry or contact the user",
      count: stats.failedPayments || 0, icon: CreditCard, tone: "hot",
      onClick: failedCount > 0 ? () => scrollToSection("failed-payments") : null,
    },
    {
      key: "pending", label: "Pending bookings", hint: "Payment not completed yet",
      count: stats.pendingBookings || 0, icon: Clock, tone: "warn",
      href: "/admin/managebookings",
    },
    {
      key: "locks", label: "Active dataset locks", hint: "Datasets held by a booking",
      count: stats.activeDatasetLocks || 0, icon: Lock, tone: null,
      href: "/admin/datasets",
    },
    {
      key: "cancelled", label: "Cancelled bookings", hint: "All time",
      count: stats.cancelledBookings || 0, icon: XCircle, tone: null,
      href: "/admin/managebookings",
    },
  ];

  return (
    <div className={s.shell}>
      <AdminNavbar />

      <div className={s.main}>

        {/* AUTO LOGOUT WARNING */}
        {showLogoutWarning && (
          <div className={s.overlay}>
            <div className={s.dialog} role="alertdialog" aria-modal="true" aria-labelledby="logout-title">
              <h2 id="logout-title" className={s.dialogTitle}>Are you still there?</h2>
              <p className={s.dialogText}>
                You've been inactive for a while. For security you'll be signed out in{" "}
                <strong>{logoutCountdown} seconds</strong>.
              </p>
              <div className={s.progress}>
                <div className={s.progressBar} style={{ width: `${(logoutCountdown / 60) * 100}%` }} />
              </div>
              <div className={s.dialogActions}>
                <button className={s.btn} onClick={handleAutoLogout}><LogOut size={16} /> Sign out now</button>
                <button className={s.btnPrimary} onClick={handleStayLoggedIn} autoFocus>Stay signed in</button>
              </div>
            </div>
          </div>
        )}

        {/* TOASTS */}
        {successMsg && (
          <div className={`${s.toast} ${s.toastSuccess}`} role="status">
            <CheckCircle2 size={20} /><span>{successMsg}</span>
            <button className={s.clearBtn} onClick={() => setSuccessMsg(null)} aria-label="Dismiss"><X size={14} /></button>
          </div>
        )}
        {error && (
          <div className={`${s.toast} ${s.toastError}`} role="alert">
            <AlertCircle size={20} /><span>{error}</span>
            <button className={s.clearBtn} onClick={() => setError(null)} aria-label="Dismiss"><X size={14} /></button>
          </div>
        )}

        {/* REJECT DIALOG */}
        {showRejectModal && (
          <div className={s.overlay}>
            <div className={s.dialog} role="dialog" aria-modal="true" aria-labelledby="reject-title">
              <h2 id="reject-title" className={s.dialogTitle}>Reject registration?</h2>
              <p className={s.dialogText}>
                <strong>{showRejectModal.name}</strong> ({showRejectModal.email}) will be emailed and the application
                removed, so they can register again with corrected details. Any reason you add below is included in the email.
              </p>
              <label className={s.fieldLabel} htmlFor="reject-reason">Reason (optional)</label>
              <textarea
                id="reject-reason"
                className={s.textarea}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. The identity certificate is not readable"
                rows={3}
                maxLength={500}
              />
              <div className={s.dialogActions}>
                <button className={s.btn} onClick={closeRejectModal}>Cancel</button>
                <button
                  className={s.btnDanger}
                  onClick={() => handleRejectRegistration(showRejectModal.id, showRejectModal.name)}
                  disabled={rejectingRegId === showRejectModal.id}
                >
                  {rejectingRegId === showRejectModal.id ? <><span className={s.spinner} /> Rejecting…</> : "Reject"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TOP BAR */}
        <header className={s.topBar}>
          <nav className={s.breadcrumb} aria-label="Breadcrumb">
            <span>Admin</span>
            <ChevronRight size={14} aria-hidden="true" />
            <strong aria-current="page">Dashboard</strong>
          </nav>

          {lastUpdated && (
            <span className={s.updated}>
              Updated {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}
            </span>
          )}
          <button className={s.iconBtn} onClick={() => fetchAll(true)} disabled={refreshing} aria-label="Refresh data" title="Refresh">
            <RefreshCw size={18} className={refreshing ? s.spinning : undefined} />
          </button>

          {/* Notifications */}
          <div className={s.anchor} ref={notifPanelRef}>
            <button
              className={s.iconBtn}
              onClick={() => setNotifOpen((o) => !o)}
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
              aria-expanded={notifOpen}
              title="Notifications"
            >
              <Bell size={18} />
              {unreadCount > 0 && <span className={s.countDot}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
            </button>
            {notifOpen && (
              <div className={`${s.flyout} ${s.notifFlyout}`} role="dialog" aria-label="Notifications">
                <div className={s.flyoutHeader}>
                  <span className={s.flyoutTitle}>Notifications</span>
                  <div className={s.panelActions}>
                    {unreadCount > 0 && (
                      <button className={s.btnSubtle} onClick={markAllRead}><CheckCircle size={14} /> Mark all read</button>
                    )}
                    <button className={s.clearBtn} onClick={() => setNotifOpen(false)} aria-label="Close"><X size={16} /></button>
                  </div>
                </div>
                <div className={s.notifList}>
                  {notifications.length === 0 ? (
                    <p className={s.notifEmpty}>You're all caught up.</p>
                  ) : (
                    notifications.map((n) => {
                      const NIcon = NOTIF_ICONS[n.type] || Bell;
                      return (
                        <button
                          key={n.id}
                          type="button"
                          className={`${s.notifItem} ${n.is_read ? "" : s.notifUnread}`}
                          onClick={() => !n.is_read && markRead(n.id)}
                        >
                          <span className={s.notifIcon}><NIcon size={14} /></span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span className={s.notifType}>{toLabel(n.type || "GENERAL")}</span>
                            <span className={s.notifMsg} style={{ display: "block" }}>{n.message}</span>
                            {n.type === "REGISTRATION" && n.user && (n.user.phone || n.user.company) && (
                              <span className={s.notifMeta}>
                                {n.user.phone && <span><Phone size={10} /> {n.user.phone}</span>}
                                {n.user.company && <span><Building size={10} /> {n.user.company}</span>}
                              </span>
                            )}
                            <span className={s.notifTime}>
                              {new Date(n.created_at).toLocaleString("en-IN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </span>
                          {!n.is_read && <span className={s.unreadDot} aria-label="Unread" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* User menu */}
          <div className={s.anchor} ref={userMenuRef}>
            <button className={s.userBtn} onClick={() => setShowUserMenu((o) => !o)} aria-expanded={showUserMenu} aria-haspopup="menu">
              <span className={s.avatar} aria-hidden="true">A</span>
              <span className={s.userText}>
                <span className={s.userName} style={{ display: "block" }}>Admin</span>
                <span className={s.userRole}>Administrator</span>
              </span>
              <ChevronDown size={14} color="#616161" />
            </button>
            {showUserMenu && (
              <div className={`${s.flyout} ${s.menuFlyout}`} role="menu">
                <div className={s.menuHeader}>
                  <div className={s.userName}>Admin</div>
                  <div className={s.userRole}>Administrator</div>
                </div>
                <button className={s.menuItem} onClick={handleLogout} role="menuitem">
                  <LogOut size={16} /> Sign out
                </button>
              </div>
            )}
          </div>
        </header>

        <main className={s.content}>

          {/* PAGE HEADER */}
          <div className={s.pageHeader}>
            <div>
              <h1 className={s.pageTitle}>Dashboard</h1>
              <p className={s.pageSub}>
                Overview of users, bookings and revenue ·{" "}
                {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
              </p>
            </div>
          </div>

          {/* MESSAGE BARS */}
          {(pendingRegCount > 0 || failedCount > 0) && (
            <div className={s.messageBars}>
              {failedCount > 0 && (
                <div className={`${s.messageBar} ${s.messageBarDanger}`} role="alert">
                  <XCircle size={16} />
                  <span><strong>{failedCount} failed payment{failedCount > 1 ? "s" : ""}</strong> need attention.</span>
                  <button className={s.btnSubtle} onClick={() => scrollToSection("failed-payments")}>Review</button>
                </div>
              )}
              {pendingRegCount > 0 && (
                <div className={`${s.messageBar} ${s.messageBarInfo}`} role="status">
                  <UserPlus size={16} />
                  <span><strong>{pendingRegCount} registration request{pendingRegCount > 1 ? "s" : ""}</strong> waiting for approval.</span>
                  <button className={s.btnSubtle} onClick={() => scrollToSection("pending-registrations")}>Review</button>
                </div>
              )}
            </div>
          )}

          {/* KPI CARDS */}
          <div className={s.kpiGrid}>
            <KpiCard
              label="Users" icon={Users} href="/admin/manageusers" linkText="Manage users"
              value={formatNum(stats.totalUsers)}
              foot={`${formatNum(stats.activeUsers)} active · ${formatNum(inactiveUsers)} inactive`}
            />
            <KpiCard
              label="Bookings" icon={Calendar} href="/admin/managebookings" linkText="Manage bookings"
              value={formatNum(stats.totalBookings)}
              foot={`${formatNum(stats.confirmedBookings)} confirmed · ${formatNum(stats.pendingBookings)} pending · ${formatNum(stats.cancelledBookings)} cancelled`}
            />
            <KpiCard
              label="Revenue" icon={IndianRupee} href="/admin/payments" linkText="View payments"
              value={formatINR(stats.totalRevenue)}
              foot={`${formatINR(stats.todayRevenue)} today · ${formatINR(weekRevenue)} in the last 7 days`}
            />
            <KpiCard
              label="Rooms" icon={Building2} href="/admin/managedata" linkText="Manage rooms"
              value={formatNum(stats.totalRooms)}
              foot={`${formatNum(stats.activeRooms)} open for booking`}
            />
          </div>

          {/* CHART + NEEDS ATTENTION */}
          <div className={s.overviewGrid}>
            <section className={s.panel} aria-labelledby="revenue-title">
              <div className={s.panelHeader}>
                <div>
                  <h2 id="revenue-title" className={s.panelTitle}>Revenue</h2>
                  <p className={s.panelSub}>Successful payments, last 7 days</p>
                </div>
                <span className={s.chartTotal}>{formatINR(weekRevenue)}</span>
              </div>
              {revenueData.length > 0 ? (
                <RevenueChart data={revenueData} />
              ) : (
                <p className={s.emptyState}>No revenue data yet.</p>
              )}
            </section>

            <section className={s.panel} aria-labelledby="attention-title">
              <div className={s.panelHeader}>
                <div>
                  <h2 id="attention-title" className={s.panelTitle}>Needs attention</h2>
                  <p className={s.panelSub}>Items an admin should look at</p>
                </div>
              </div>
              <ul className={s.attentionList}>
                {attentionItems.map((item) => {
                  const Icon = item.icon;
                  const toneClass = item.count > 0 ? (item.tone === "hot" ? s.attentionHot : item.tone === "warn" ? s.attentionWarn : "") : "";
                  const inner = (
                    <>
                      <span className={s.attentionIcon}><Icon size={16} /></span>
                      <span className={s.attentionText}>
                        <span className={s.attentionLabel}>{item.label}</span>
                        <span className={s.attentionHint}>{item.hint}</span>
                      </span>
                      <span className={s.attentionCount}>{formatNum(item.count)}</span>
                      <ChevronRight size={16} className={s.attentionChevron} aria-hidden="true" />
                    </>
                  );
                  return (
                    <li key={item.key} className={toneClass}>
                      {item.href ? (
                        <a className={s.attentionItem} href={item.href}>{inner}</a>
                      ) : item.onClick ? (
                        <button type="button" className={s.attentionItem} onClick={item.onClick}>{inner}</button>
                      ) : (
                        <div className={s.attentionItem} style={{ cursor: "default" }}>{inner}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          {/* PENDING REGISTRATIONS */}
          {pendingRegCount > 0 && (
            <section id="pending-registrations" className={s.section} aria-labelledby="reg-title">
              <div className={s.panelHeader}>
                <div>
                  <h2 id="reg-title" className={s.panelTitle}>
                    Registration requests <span className={s.countPill}>{pendingRegCount}</span>
                  </h2>
                  <p className={s.panelSub}>Check the details and certificate, then accept or reject.</p>
                </div>
                {registrationCountries.length > 1 && (
                  <select
                    className={s.field}
                    style={{ width: 200 }}
                    value={activeRegCountry}
                    onChange={(e) => setRegCountryFilter(e.target.value)}
                    aria-label="Filter registrations by country"
                  >
                    <option value="">All countries</option>
                    {registrationCountries.map((c) => (
                      <option key={c} value={c}>{c} ({pendingRegistrations.filter((u) => (u.country || "India") === c).length})</option>
                    ))}
                  </select>
                )}
              </div>
              <div className={s.tableScroll}>
                <table className={s.table} style={{ minWidth: 1180 }}>
                  <thead>
                    <tr>
                      <th>Applicant</th>
                      <th>Contact</th>
                      <th>Organisation</th>
                      <th>Address</th>
                      <th>Verification</th>
                      <th>Submitted</th>
                      <th className={s.alignRight}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRegistrations.map((u) => {
                      const busy = approvingRegId === u.id || rejectingRegId === u.id;
                      return (
                        <tr key={u.id}>
                          <td>
                            <div className={s.person}>
                              <span className={s.personAvatar} aria-hidden="true">{(u.name || "U").charAt(0).toUpperCase()}</span>
                              <div>
                                <span className={s.cellPrimary}>{u.name || "—"}</span>
                                <span className={s.cellSecondary}>User ID {u.id}</span>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className={s.cellStack}>
                              <span className={s.cellIcon}><Mail size={13} />{u.email || "—"}</span>
                              <span className={s.cellIcon}><Phone size={13} />{u.phone || "—"}</span>
                            </div>
                          </td>
                          <td>
                            <span className={s.cellPrimary}>{u.company || "—"}</span>
                            <span className={s.cellSecondary}>{u.id_proof_type || "Organisation type not provided"}</span>
                          </td>
                          <td style={{ maxWidth: 240 }}>
                            <span className={s.cellPrimary} style={{ fontWeight: 400 }}>{u.address || "—"}</span>
                            <span className={s.cellSecondary}>
                              {[u.city, u.state, u.pincode].filter(Boolean).join(", ") || "Location not provided"} · {u.country || "India"}
                            </span>
                          </td>
                          <td>
                            <span className={s.cellPrimary} style={{ fontWeight: 400 }}>ID {u.id_proof_number || "—"}</span>
                            {u.certificate_available ? (
                              <button className={s.linkBtn} onClick={() => handleViewCertificate(u.id)}><Eye size={13} /> View certificate</button>
                            ) : <span className={s.cellSecondary}>No certificate</span>}
                          </td>
                          <td className={s.nowrap}>
                            {new Date(u.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                          </td>
                          <td>
                            <div className={s.rowActions}>
                              <button className={s.btnOutlineDanger} onClick={() => setShowRejectModal(u)} disabled={busy}>Reject</button>
                              <button className={s.btnPrimary} onClick={() => handleApproveRegistration(u.id, u.name)} disabled={busy}>
                                {approvingRegId === u.id ? <><span className={s.spinner} /> Accepting…</> : <><Check size={14} /> Accept</>}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* FAILED PAYMENTS */}
          {failedCount > 0 && (
            <section id="failed-payments" className={s.section} aria-labelledby="failed-title">
              <div className={s.panelHeader}>
                <div>
                  <h2 id="failed-title" className={s.panelTitle}>
                    Failed payments <span className={s.countPill}>{failedCount}</span>
                  </h2>
                  <p className={s.panelSub}>Payments that did not go through. Retry once the user confirms.</p>
                </div>
                <button className={s.btn} onClick={() => exportCSV(paymentAlerts, "failed-payments")}>
                  <Download size={14} /> Export CSV
                </button>
              </div>
              <div className={s.tableScroll}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th>Order ID</th>
                      <th>Booking</th>
                      <th>User</th>
                      <th className={s.alignRight}>Amount</th>
                      <th>Attempts</th>
                      <th>Date</th>
                      <th className={s.alignRight}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedPayments.map((p) => (
                      <tr key={p.order_id}>
                        <td><span className={s.mono}>{p.order_id}</span></td>
                        <td><span className={s.mono}>{p.booking_id}</span></td>
                        <td>{p.userName || "—"}</td>
                        <td className={`${s.alignRight} ${s.num}`}>{formatINR(p.amount)}</td>
                        <td><span className={`${s.status} ${s.statusDanger}`}>{p.fail_count || 1} failed</span></td>
                        <td className={s.nowrap}>{new Date(p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</td>
                        <td>
                          <div className={s.rowActions}>
                            <button className={s.btn} onClick={() => retryPayment(p.order_id)}><RotateCcw size={14} /> Retry</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {totalPaymentPages > 1 && (
                <Pagination currentPage={paymentPage} totalPages={totalPaymentPages} onPageChange={setPaymentPage} total={paymentAlerts.length} perPage={PAYMENTS_PER_PAGE} />
              )}
            </section>
          )}

          {/* RECENT BOOKINGS */}
          <section id="recent-bookings" className={s.section} aria-labelledby="bookings-title">
            <div className={s.panelHeader}>
              <div>
                <h2 id="bookings-title" className={s.panelTitle}>Recent bookings</h2>
                <p className={s.panelSub}>The latest bookings across all rooms.</p>
              </div>
              <div className={s.panelActions}>
                <div className={s.searchBox}>
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Search ID, user or room"
                    aria-label="Search bookings"
                    value={searchTerm}
                    onChange={(e) => { setSearchTerm(e.target.value); setBookingPage(1); }}
                  />
                  {searchTerm && <button className={s.clearBtn} onClick={() => setSearchTerm("")} aria-label="Clear search"><X size={14} /></button>}
                </div>
                <button className={s.btn} onClick={() => exportBookingsCSV(searchedBookings)}>
                  <Download size={14} /> Export CSV
                </button>
              </div>
            </div>

            <div className={s.toolbar}>
              <div className={s.tabs} role="tablist" aria-label="Filter by status">
                {["ALL", "CONFIRMED", "PENDING", "CANCELLED", "COMPLETED", "EXPIRED"].map((f) => (
                  <button
                    key={f}
                    role="tab"
                    aria-selected={bookingFilter === f}
                    className={`${s.tab} ${bookingFilter === f ? s.tabActive : ""}`}
                    onClick={() => { setBookingFilter(f); setBookingPage(1); }}
                  >
                    {f === "ALL" ? "All" : toLabel(f)}
                  </button>
                ))}
              </div>
              <span className={s.toolbarSpacer} />
              {activeAdvancedFilterCount > 0 && (
                <button className={s.btnSubtle} onClick={clearAdvancedFilters}><X size={14} /> Clear filters</button>
              )}
              <button className={s.btn} onClick={() => setShowAdvancedFilters((v) => !v)} aria-expanded={showAdvancedFilters}>
                <Filter size={14} /> Filters
                {activeAdvancedFilterCount > 0 && <span className={s.badgeCount}>{activeAdvancedFilterCount}</span>}
              </button>
            </div>

            {showAdvancedFilters && (
              <div className={s.filterPanel}>
                <div>
                  <label className={s.fieldLabel} htmlFor="f-year">Year</label>
                  <select id="f-year" className={s.field} value={filterYear} onChange={(e) => { setFilterYear(e.target.value); setBookingPage(1); }}>
                    <option value="">All years</option>
                    {availableYears.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className={s.fieldLabel} htmlFor="f-from">From month</label>
                  <select id="f-from" className={s.field} value={filterMonthFrom} onChange={(e) => { setFilterMonthFrom(e.target.value); setBookingPage(1); }}>
                    <option value="">Any</option>
                    {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className={s.fieldLabel} htmlFor="f-to">To month</label>
                  <select id="f-to" className={s.field} value={filterMonthTo} onChange={(e) => { setFilterMonthTo(e.target.value); setBookingPage(1); }}>
                    <option value="">Any</option>
                    {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className={s.fieldLabel} htmlFor="f-license">Licence</label>
                  <select id="f-license" className={s.field} value={filterLicenseType} onChange={(e) => { setFilterLicenseType(e.target.value); setBookingPage(1); }}>
                    <option value="">All licences</option>
                    {["DSG", "PETREL", "KINGDOM", "GEOGRAPHIX", "HAMPSON_RUSSELL", "OTHER"].map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label className={s.fieldLabel} htmlFor="f-roomtype">Data room type</label>
                  <select id="f-roomtype" className={s.field} value={filterRoomType} onChange={(e) => { setFilterRoomType(e.target.value); setBookingPage(1); }}>
                    <option value="">All types</option>
                    {[["OALP", "OALP"], ["DSF", "DSF"], ["CBM", "CBM"], ["GENERAL", "General"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label className={s.fieldLabel} htmlFor="f-block">Block name</label>
                  <input id="f-block" type="text" className={s.field} placeholder="e.g. KG-ONHP" value={filterBlockName} onChange={(e) => { setFilterBlockName(e.target.value); setBookingPage(1); }} />
                </div>
                {monthRangeCount !== null && (
                  <div className={s.filterResult}>
                    <BarChart3 size={16} aria-hidden="true" />
                    {monthRangeCount} booking{monthRangeCount !== 1 ? "s" : ""} match these filters
                  </div>
                )}
              </div>
            )}

            {paginatedBookings.length === 0 ? (
              <div className={s.emptyState}>
                {searchTerm ? `No bookings match "${searchTerm}".` : "No bookings for this filter."}
              </div>
            ) : (
              <>
                <div className={s.tableScroll}>
                  <table className={s.table} style={{ minWidth: 960 }}>
                    <thead>
                      <tr>
                        <th>Booking ID</th>
                        <th>User</th>
                        <th>Room</th>
                        <th>Type</th>
                        <th>Period</th>
                        <th className={s.alignRight}>Amount</th>
                        <th className={s.alignRight} title="Working days">Days</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedBookings.map((b) => (
                        <tr key={b.id}>
                          <td><span className={s.mono}>{b.booking_id}</span></td>
                          <td>
                            <span className={s.cellPrimary}>{b.userName}</span>
                            <span className={s.cellSecondary}>{b.userEmail}</span>
                          </td>
                          <td className={s.nowrap}>{b.roomTitle}</td>
                          <td><span className={s.typeTag}>{toLabel(b.booking_type || "")}</span></td>
                          <td className={s.nowrap}>
                            <span style={{ display: "block" }}>{formatDateTime(b.start_datetime)}</span>
                            <span className={s.cellSecondary}>to {formatDateTime(b.end_datetime)}</span>
                          </td>
                          <td className={`${s.alignRight} ${s.num}`}>
                            {formatINR(b.total_price)}
                            {b.working_day_surcharge > 0 && <span className={s.surcharge}>incl. {formatINR(b.working_day_surcharge)} surcharge</span>}
                          </td>
                          <td className={`${s.alignRight} ${s.num}`}>{b.working_days || "—"}</td>
                          <td><StatusBadge status={b.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {totalBookingPages > 1 && (
                  <Pagination currentPage={bookingPage} totalPages={totalBookingPages} onPageChange={setBookingPage} total={searchedBookings.length} perPage={BOOKINGS_PER_PAGE} />
                )}
              </>
            )}
          </section>

          {/* RECENTLY CONFIRMED (paid) BOOKINGS */}
          {pendingApprovals.length > 0 && (
            <section className={s.section} aria-labelledby="paid-title">
              <div className={s.panelHeader}>
                <div>
                  <h2 id="paid-title" className={s.panelTitle}>Recently paid bookings</h2>
                  <p className={s.panelSub}>Confirmed bookings with a successful payment.</p>
                </div>
              </div>
              <div className={s.tableScroll}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th>Booking ID</th>
                      <th>User</th>
                      <th>Room</th>
                      <th>Period</th>
                      <th className={s.alignRight}>Amount</th>
                      <th>Payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingApprovals.map((b) => (
                      <tr key={b.booking_id}>
                        <td><span className={s.mono}>{b.booking_id}</span></td>
                        <td>
                          <span className={s.cellPrimary}>{b.userName}</span>
                          <span className={s.cellSecondary}>{b.userEmail}</span>
                        </td>
                        <td className={s.nowrap}>{b.roomTitle}</td>
                        <td className={s.nowrap}>
                          <span style={{ display: "block" }}>{formatDateTime(b.start_datetime)}</span>
                          <span className={s.cellSecondary}>to {formatDateTime(b.end_datetime)}</span>
                        </td>
                        <td className={`${s.alignRight} ${s.num}`}>{formatINR(b.total_price)}</td>
                        <td><span className={`${s.status} ${s.statusSuccess}`}>Paid</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* QUICK LINKS */}
          <section className={s.section} aria-labelledby="links-title">
            <div className={s.panelHeader}>
              <h2 id="links-title" className={s.panelTitle}>Quick links</h2>
            </div>
            <div className={s.linkGrid}>
              <QuickLink label="Manage users" href="/admin/manageusers" icon={Users} desc="View and manage user accounts" />
              <QuickLink label="Manage rooms & data" href="/admin/managedata" icon={Hotel} desc="Rooms, pricing and datasets" />
              <QuickLink label="All bookings" href="/admin/managebookings" icon={Calendar} desc="Track and manage reservations" />
              <QuickLink label="Payment logs" href="/admin/payments" icon={CreditCard} desc="Transactions and failed payments" />
              <QuickLink label="Dataset access" href="/admin/datasets" icon={Lock} desc="Dataset locks and access logs" />
              <QuickLink label="Notifications" href="/admin/notifications" icon={Bell} desc="System notifications" />
            </div>
          </section>

        </main>
      </div>
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const NOTIF_ICONS = { REGISTRATION: UserPlus, BOOKING: Calendar, PAYMENT: CreditCard, SYSTEM: Settings };

function formatINR(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}

function formatNum(value) {
  return Number(value || 0).toLocaleString("en-IN");
}

function formatDateTime(value) {
  return new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

// "HAMPSON_RUSSELL" -> "Hampson russell", "CONFIRMED" -> "Confirmed"
function toLabel(value) {
  const str = String(value).replace(/_/g, " ").toLowerCase();
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function csvCell(val) {
  const str = String(val == null ? "" : val);
  return str.includes(",") || str.includes('"') || str.includes("\n") ? `"${str.replace(/"/g, '""')}"` : str;
}
function exportCSV(data, filename) {
  const csv = [
    ["Order ID", "Booking ID", "User", "Amount", "Attempts", "Date"],
    ...data.map((p) => [p.order_id, p.booking_id, p.userName || "—", p.amount, p.fail_count || 1, new Date(p.created_at).toLocaleDateString("en-IN")]),
  ].map((r) => r.map(csvCell).join(",")).join("\n");
  downloadCSV(csv, filename);
}
function exportBookingsCSV(data) {
  const csv = [
    ["Booking ID", "Guest", "Email", "Room", "Type", "Check-in", "Check-out", "Amount", "Status"],
    ...data.map((b) => [b.booking_id, b.userName, b.userEmail, b.roomTitle, b.booking_type,
      new Date(b.start_datetime).toLocaleDateString("en-IN"),
      new Date(b.end_datetime).toLocaleDateString("en-IN"),
      b.total_price, b.status]),
  ].map((r) => r.map(csvCell).join(",")).join("\n");
  downloadCSV(csv, "bookings");
}
function downloadCSV(csv, filename) {
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}-${new Date().toISOString().split("T")[0]}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── RevenueChart (daily columns) ─────────────────────────────────────────────
// Rendered at the container's real pixel width, so text never scales with the SVG.

function niceMax(value) {
  if (value <= 0) return 1000;
  const mag = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * mag * 4 >= value) * mag;
  return step * 4;
}

function formatAxis(value) {
  if (value >= 100000) return `₹${(value / 100000).toFixed(value % 100000 ? 1 : 0)}L`;
  if (value >= 1000) return `₹${(value / 1000).toFixed(value % 1000 ? 1 : 0)}k`;
  return `₹${value}`;
}

function RevenueChart({ data }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = 240;
  const pad = { top: 12, right: 4, bottom: 28, left: 52 };
  const cW = Math.max(0, width - pad.left - pad.right);
  const cH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(...data.map((d) => d.revenue), 0));
  const ticks = [0, 1, 2, 3, 4].map((i) => (max * i) / 4);
  const slot = data.length ? cW / data.length : 0;
  const barW = Math.min(48, slot * 0.56);
  const yOf = (v) => pad.top + cH - (v / max) * cH;

  return (
    <div className={s.chartWrap} ref={wrapRef}>
      {width > 0 && (
        <svg className={s.chartSvg} width={width} height={H} role="img" aria-label="Daily revenue for the last 7 days">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={yOf(t)} y2={yOf(t)} stroke={t === 0 ? "#d1d1d1" : "#f0f0f0"} />
              <text x={pad.left - 10} y={yOf(t) + 4} textAnchor="end" fontSize={12} fill="#616161">{formatAxis(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.left + slot * i + slot / 2;
            const h = Math.max(0, (d.revenue / max) * cH);
            const y = pad.top + cH - h;
            const r = Math.min(4, h / 2, barW / 2);
            const path = h > 0
              ? `M${cx - barW / 2},${pad.top + cH} V${y + r} Q${cx - barW / 2},${y} ${cx - barW / 2 + r},${y} H${cx + barW / 2 - r} Q${cx + barW / 2},${y} ${cx + barW / 2},${y + r} V${pad.top + cH} Z`
              : null;
            const active = hovered === i;
            return (
              <g key={d.date || i} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)}>
                {/* hit target: the whole column, not just the bar */}
                <rect x={cx - slot / 2} y={pad.top} width={slot} height={cH} fill={active ? "#f5f5f5" : "transparent"} />
                {path && <path d={path} fill={active ? "#0d47a1" : "#1565c0"} />}
                <text x={cx} y={H - 8} textAnchor="middle" fontSize={12} fill={active ? "#242424" : "#616161"} fontWeight={active ? 600 : 400}>
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {hovered !== null && data[hovered] && (
        <div
          className={s.chartTooltip}
          style={{
            left: 20 + pad.left + slot * hovered + slot / 2,
            top: 4 + yOf(data[hovered].revenue),
          }}
        >
          {new Date(data[hovered].date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}
          <strong>{formatINR(data[hovered].revenue)}</strong>
        </div>
      )}
      <table className={s.srOnly}>
        <caption>Daily revenue, last 7 days</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.date}><th scope="row">{d.date}</th><td>{formatINR(d.revenue)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Pagination ───────────────────────────────────────────────────────────────

function Pagination({ currentPage, totalPages, onPageChange, total, perPage }) {
  const pages = [];
  if (totalPages > 7) {
    if (currentPage <= 4) {
      for (let i = 1; i <= 5; i++) pages.push(i);
      pages.push("..."); pages.push(totalPages);
    } else if (currentPage >= totalPages - 3) {
      pages.push(1); pages.push("...");
      for (let i = totalPages - 4; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1); pages.push("...");
      for (let i = currentPage - 1; i <= currentPage + 1; i++) pages.push(i);
      pages.push("..."); pages.push(totalPages);
    }
  } else {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  }
  const from = (currentPage - 1) * perPage + 1;
  const to = Math.min(currentPage * perPage, total);
  return (
    <nav className={s.pagination} aria-label="Pagination">
      <span className={s.pageInfo}>{from}–{to} of {total}</span>
      <button className={s.pageBtn} onClick={() => onPageChange(currentPage - 1)} disabled={currentPage === 1} aria-label="Previous page"><ChevronLeft size={16} /></button>
      {pages.map((page, idx) =>
        page === "..." ? (
          <span key={`e-${idx}`} className={s.pageBtn} aria-hidden="true">…</span>
        ) : (
          <button
            key={page}
            className={`${s.pageBtn} ${currentPage === page ? s.pageBtnActive : ""}`}
            onClick={() => onPageChange(page)}
            aria-current={currentPage === page ? "page" : undefined}
          >
            {page}
          </button>
        )
      )}
      <button className={s.pageBtn} onClick={() => onPageChange(currentPage + 1)} disabled={currentPage === totalPages} aria-label="Next page"><ChevronRight size={16} /></button>
    </nav>
  );
}

// ─── Small pieces ─────────────────────────────────────────────────────────────

function KpiCard({ label, value, foot, icon, href, linkText }) {
  const Icon = icon;
  return (
    <a className={s.kpi} href={href}>
      <p className={s.kpiLabel}><Icon size={16} aria-hidden="true" /> {label}</p>
      <p className={s.kpiValue}>{value}</p>
      <p className={s.kpiFoot}>{foot}</p>
      <span className={s.kpiLink}>{linkText} <ArrowRight size={14} aria-hidden="true" /></span>
    </a>
  );
}

function QuickLink({ label, href, icon, desc }) {
  const Icon = icon;
  return (
    <a className={s.quickLink} href={href}>
      <span className={s.quickIcon}><Icon size={18} aria-hidden="true" /></span>
      <span style={{ flex: 1 }}>
        <span className={s.cellPrimary}>{label}</span>
        <span className={s.cellSecondary}>{desc}</span>
      </span>
      <ChevronRight size={16} color="#8a8a8a" aria-hidden="true" />
    </a>
  );
}

const STATUS_TONE = {
  CONFIRMED: "statusSuccess",
  COMPLETED: "statusInfo",
  PENDING: "statusWarning",
  CANCELLED: "statusDanger",
  EXPIRED: "statusNeutral",
};

function StatusBadge({ status }) {
  return <span className={`${s.status} ${s[STATUS_TONE[status] || "statusNeutral"]}`}>{toLabel(status || "Unknown")}</span>;
}
