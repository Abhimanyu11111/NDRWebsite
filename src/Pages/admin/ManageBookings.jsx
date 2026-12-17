import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Calendar, CheckCircle2, Clock, Download, FileSpreadsheet, FileText, SlidersHorizontal, XCircle } from "lucide-react";
import api from "../../api/axiosClient";
import { AdminLayout, PageHeader, Pagination, SearchBox, Stat, StatusBadge } from "../../Component/admin/AdminUI";
import s from "../../Component/Styles/AdminUI.module.css";
import { bookingDays, downloadCSV, formatDate, formatINR, formatNum, licenceLabel, toLabel } from "../../Component/admin/adminFormat";

const PER_PAGE = 15;
const STATUS_TABS = ["All", "CONFIRMED", "PENDING", "COMPLETED", "EXPIRED", "CANCELLED"];
const ROOM_TYPES = ["OALP", "DSF", "CBM", "GENERAL"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function ManageBookings() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [yearFilter, setYearFilter] = useState("All");
  const [monthFilter, setMonthFilter] = useState("All");
  const [roomTypeFilter, setRoomTypeFilter] = useState("All");
  const [licenseTypeFilter, setLicenseTypeFilter] = useState("All");
  const [priceSort, setPriceSort] = useState("None");
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);

  const fetchBookings = async () => {
    try {
      setLoading(true);
      setFetchError(null);
      const res = await api.get("/admin/dashboard/bookings");
      const data = res.data;
      if (Array.isArray(data)) setBookings(data);
      else if (Array.isArray(data?.bookings)) setBookings(data.bookings);
      else setBookings([]);
    } catch (err) {
      setFetchError(err.response?.data?.message || "Failed to load bookings.");
      setBookings([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchBookings(); }, []);

  const availableYears = useMemo(() => {
    const years = new Set(bookings.map((b) => (b.start_datetime ? new Date(b.start_datetime).getFullYear() : null)).filter(Boolean));
    return Array.from(years).sort((a, b) => b - a);
  }, [bookings]);

  const availableLicenseTypes = useMemo(
    () => Array.from(new Set(bookings.map((b) => b.license_type).filter(Boolean))).sort(),
    [bookings]
  );

  const statusCounts = useMemo(() => {
    const counts = { All: bookings.length };
    bookings.forEach((b) => { counts[b.status] = (counts[b.status] || 0) + 1; });
    return counts;
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    const q = searchTerm.toLowerCase();
    let result = bookings.filter((b) => {
      const matchesSearch =
        !q ||
        b.userName?.toLowerCase().includes(q) ||
        b.userEmail?.toLowerCase().includes(q) ||
        b.userPhone?.includes(searchTerm) ||
        b.booking_id?.toLowerCase().includes(q);
      const start = b.start_datetime ? new Date(b.start_datetime) : null;
      return (
        matchesSearch &&
        (statusFilter === "All" || b.status === statusFilter) &&
        (yearFilter === "All" || String(start?.getFullYear()) === yearFilter) &&
        (monthFilter === "All" || String(start ? start.getMonth() + 1 : "") === monthFilter) &&
        (roomTypeFilter === "All" || b.room_type === roomTypeFilter) &&
        (licenseTypeFilter === "All" || b.license_type === licenseTypeFilter)
      );
    });
    if (priceSort === "Low") result = [...result].sort((a, b) => Number(a.total_price || 0) - Number(b.total_price || 0));
    if (priceSort === "High") result = [...result].sort((a, b) => Number(b.total_price || 0) - Number(a.total_price || 0));
    return result;
  }, [bookings, searchTerm, statusFilter, yearFilter, monthFilter, roomTypeFilter, licenseTypeFilter, priceSort]);

  useEffect(() => { setPage(1); }, [searchTerm, statusFilter, yearFilter, monthFilter, roomTypeFilter, licenseTypeFilter, priceSort]);

  const panelFilterCount = [yearFilter, monthFilter, roomTypeFilter, licenseTypeFilter].filter((v) => v !== "All").length + (priceSort !== "None" ? 1 : 0);
  const anyFilter = Boolean(searchTerm) || statusFilter !== "All" || panelFilterCount > 0;

  const clearFilters = () => {
    setSearchTerm(""); setStatusFilter("All"); setYearFilter("All"); setMonthFilter("All");
    setRoomTypeFilter("All"); setLicenseTypeFilter("All"); setPriceSort("None");
  };

  const getExportRows = () =>
    filteredBookings.map((b) => ({
      "Booking ID": b.booking_id || "",
      "Customer Name": b.userName || "",
      Email: b.userEmail || "",
      Phone: b.userPhone || "",
      Room: b.roomTitle || "",
      "Room Type": b.room_type || "",
      "Booking Type": b.booking_type || "",
      "License Type": b.license_type || "",
      "Check-in": formatDate(b.start_datetime),
      "Check-out": formatDate(b.end_datetime),
      Days: bookingDays(b.start_datetime, b.end_datetime) ?? "",
      "Amount (₹)": Number(b.total_price || 0),
      "Surcharge (₹)": Number(b.working_day_surcharge || 0),
      Status: b.status || "",
    }));

  const exportCSV = () => downloadCSV(getExportRows(), `bookings_${new Date().toISOString().slice(0, 10)}.csv`);

  const exportExcel = async () => {
    const rows = getExportRows();
    if (!rows.length) return;
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Bookings");
    XLSX.writeFile(wb, `bookings_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const exportPDF = async () => {
    const rows = getExportRows();
    if (!rows.length) return;
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(14);
    doc.text("National Data Repository – Bookings report", 14, 15);
    doc.setFontSize(10);
    doc.text(`Exported on ${new Date().toLocaleString("en-IN")}  |  ${rows.length} records`, 14, 22);
    const columns = Object.keys(rows[0]);
    autoTable(doc, {
      startY: 28,
      head: [columns],
      body: rows.map((r) => columns.map((c) => r[c])),
      styles: { fontSize: 7, cellPadding: 2 },
      headStyles: { fillColor: [21, 101, 192], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [245, 246, 248] },
    });
    doc.save(`bookings_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const pageRows = filteredBookings.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const confirmedRevenue = bookings.filter((b) => b.status === "CONFIRMED" || b.status === "COMPLETED").reduce((n, b) => n + Number(b.total_price || 0), 0);

  return (
    <AdminLayout title="Bookings" loading={loading} loadingText="Loading bookings…" error={fetchError} onRetry={fetchBookings}>
      <PageHeader title="Bookings" subtitle="Every data room booking, with its customer, period, amount and status.">
        <button className={s.btn} onClick={exportCSV} disabled={!filteredBookings.length}><Download size={16} /> CSV</button>
        <button className={s.btn} onClick={exportExcel} disabled={!filteredBookings.length}><FileSpreadsheet size={16} /> Excel</button>
        <button className={s.btn} onClick={exportPDF} disabled={!filteredBookings.length}><FileText size={16} /> PDF</button>
      </PageHeader>

      <div className={s.statGrid}>
        <Stat icon={Calendar} label="Total bookings" value={formatNum(bookings.length)} foot="All time" />
        <Stat icon={CheckCircle2} label="Confirmed" value={formatNum(statusCounts.CONFIRMED || 0)} foot={`${formatINR(confirmedRevenue)} booked value`} />
        <Stat icon={Clock} label="Pending" value={formatNum(statusCounts.PENDING || 0)} foot="Payment not completed" />
        <Stat icon={XCircle} label="Cancelled" value={formatNum(statusCounts.CANCELLED || 0)} foot="All time" />
      </div>

      <section className={s.section} aria-labelledby="bookings-title">
        <div className={s.panelHeader}>
          <h2 id="bookings-title" className={s.panelTitle}>All bookings <span className={s.countPill}>{filteredBookings.length}</span></h2>
        </div>

        <div className={s.toolbar}>
          <div className={s.tabs} role="tablist" aria-label="Filter by status">
            {STATUS_TABS.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={statusFilter === t}
                className={`${s.tab} ${statusFilter === t ? s.tabActive : ""}`}
                onClick={() => setStatusFilter(t)}
              >
                {t === "All" ? "All" : toLabel(t)} ({statusCounts[t] || 0})
              </button>
            ))}
          </div>
          <span className={s.toolbarSpacer} />
          <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder="Search name, email, phone or ID" width={280} />
          <button className={s.btn} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
            <SlidersHorizontal size={16} /> Filters {panelFilterCount > 0 && <span className={s.badgeCount}>{panelFilterCount}</span>}
          </button>
        </div>

        {showFilters && (
          <div className={s.filterPanel}>
            <div>
              <label className={s.fieldLabel} htmlFor="b-roomtype">Room type</label>
              <select id="b-roomtype" className={s.field} value={roomTypeFilter} onChange={(e) => setRoomTypeFilter(e.target.value)}>
                <option value="All">All room types</option>
                {ROOM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className={s.fieldLabel} htmlFor="b-license">Licence</label>
              <select id="b-license" className={s.field} value={licenseTypeFilter} onChange={(e) => setLicenseTypeFilter(e.target.value)}>
                <option value="All">All licences</option>
                {availableLicenseTypes.map((lt) => <option key={lt} value={lt}>{licenceLabel(lt)}</option>)}
              </select>
            </div>
            <div>
              <label className={s.fieldLabel} htmlFor="b-year">Year</label>
              <select id="b-year" className={s.field} value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
                <option value="All">All years</option>
                {availableYears.map((y) => <option key={y} value={String(y)}>{y}</option>)}
              </select>
            </div>
            <div>
              <label className={s.fieldLabel} htmlFor="b-month">Month</label>
              <select id="b-month" className={s.field} value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}>
                <option value="All">All months</option>
                {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className={s.fieldLabel} htmlFor="b-sort">Sort by amount</label>
              <select id="b-sort" className={s.field} value={priceSort} onChange={(e) => setPriceSort(e.target.value)}>
                <option value="None">Default order</option>
                <option value="Low">Lowest first</option>
                <option value="High">Highest first</option>
              </select>
            </div>
            {anyFilter && (
              <div className={s.filterResult}>
                {filteredBookings.length} of {bookings.length} bookings match
                <button className={s.btnSubtle} onClick={clearFilters}>Clear all filters</button>
              </div>
            )}
          </div>
        )}

        {filteredBookings.length === 0 ? (
          <div className={s.emptyState}>
            <p style={{ margin: "0 0 12px" }}>{anyFilter ? "No bookings match these filters." : "No bookings have been made yet."}</p>
            {anyFilter && <button className={s.btn} onClick={clearFilters}>Clear all filters</button>}
          </div>
        ) : (
          <>
            <div className={s.tableScroll}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Booking ID</th>
                    <th>Customer</th>
                    <th>Room</th>
                    <th>Type</th>
                    <th>Period</th>
                    <th className={s.alignRight}>Days</th>
                    <th className={s.alignRight}>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((b) => {
                    const days = bookingDays(b.start_datetime, b.end_datetime);
                    return (
                      <tr key={b.booking_id || b.id}>
                        <td><Link className={`${s.linkBtn} ${s.mono}`} style={{ color: "#1565c0" }} to={`/admin/bookingdetails/${b.booking_id}`}>{b.booking_id}</Link></td>
                        <td>
                          <span className={s.cellPrimary}>{b.userName || "—"}</span>
                          <span className={s.cellSecondary}>{b.userEmail || ""}</span>
                        </td>
                        <td className={s.nowrap}>{b.roomTitle || "—"}</td>
                        <td><span className={s.typeTag}>{b.booking_type === "EIGHT_HOUR" ? "8 hours" : toLabel(b.booking_type) || "—"}</span></td>
                        <td className={s.nowrap}>
                          {formatDate(b.start_datetime) || "—"}
                          {b.end_datetime && <span className={s.cellSecondary}>to {formatDate(b.end_datetime)}</span>}
                        </td>
                        <td className={`${s.num} ${s.alignRight}`}>{days ?? "—"}</td>
                        <td className={`${s.num} ${s.alignRight}`}>
                          {formatINR(b.total_price)}
                          {Number(b.working_day_surcharge) > 0 && <span className={s.surcharge}>incl. {formatINR(b.working_day_surcharge)} surcharge</span>}
                        </td>
                        <td><StatusBadge status={b.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} perPage={PER_PAGE} total={filteredBookings.length} onChange={setPage} />
          </>
        )}
      </section>
    </AdminLayout>
  );
}
