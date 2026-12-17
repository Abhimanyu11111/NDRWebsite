import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, Database, FileText, IndianRupee, Mail, MapPin, Phone, StickyNote, User } from "lucide-react";
import api from "../../api/axiosClient";
import { AdminLayout, Field, StatusBadge } from "../../Component/admin/AdminUI";
import s from "../../Component/Styles/AdminUI.module.css";
import { formatDateTime, formatINR, licenceLabel, toLabel } from "../../Component/admin/adminFormat";

const yesNo = (v) => (v ? "Yes" : "No");

function parseCatalogue(value) {
  let list = value;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { list = []; }
  }
  return Array.isArray(list) ? list : [];
}

function Panel({ icon, title, subtitle, children }) {
  const Icon = icon;
  return (
    <section className={s.panel}>
      <div className={s.panelHeader}>
        <div>
          <h2 className={s.panelTitle}><Icon size={18} color="#1565c0" aria-hidden="true" /> {title}</h2>
          {subtitle && <p className={s.panelSub}>{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export default function BookingDetails() {
  const { id } = useParams();
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchBooking = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const res = await api.get(`/booking/admin/${id}`);
      if (!res.data.booking) throw new Error("Booking data could not be loaded.");
      setBooking(res.data.booking);
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Failed to load booking details");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { fetchBooking(); }, [fetchBooking]);

  const b = booking || {};
  const catalogue = parseCatalogue(b.data_catalogue);
  const duration = b.booking_type === "EIGHT_HOUR" ? "8 hours" : b.duration_minutes ? `${Math.ceil(Number(b.duration_minutes) / 1440)} day(s)` : "";

  return (
    <AdminLayout
      title={id}
      crumbs={[{ label: "Bookings", to: "/admin/managebookings" }]}
      loading={loading}
      loadingText="Loading booking…"
      error={error}
      onRetry={fetchBooking}
    >
      <Link to="/admin/managebookings" className={s.backLink}><ArrowLeft size={14} /> All bookings</Link>

      <div className={s.pageHeader}>
        <div>
          <div className={s.titleRow}>
            <h1 className={s.pageTitle} style={{ margin: 0 }}>{b.booking_id}</h1>
            <StatusBadge status={b.status} />
            <StatusBadge status={b.payment_status} label={`Payment: ${toLabel(b.payment_status) || "unknown"}`} />
          </div>
          <p className={s.pageSub} style={{ marginTop: 4 }}>
            {b.room?.title || "Room not available"} · {formatDateTime(b.start_datetime)} to {formatDateTime(b.end_datetime)}
          </p>
        </div>
        <div className={s.pageActions}>
          {b.user?.email && <a className={s.btn} href={`mailto:${b.user.email}`}><Mail size={16} /> Email user</a>}
          {b.user?.phone && <a className={s.btn} href={`tel:${b.user.phone}`}><Phone size={16} /> Call user</a>}
        </div>
      </div>

      <div className={s.detailLayout}>
        <div className={s.detailColumn}>
          <Panel icon={CalendarDays} title="Booking" subtitle="Schedule, duration and access window">
            <dl className={s.dl}>
              <Field label="Booking type">{b.booking_type === "EIGHT_HOUR" ? "8 hours" : toLabel(b.booking_type)}</Field>
              <Field label="Duration">{duration}</Field>
              <Field label="Starts">{formatDateTime(b.start_datetime)}</Field>
              <Field label="Ends">{formatDateTime(b.end_datetime)}</Field>
              <Field label="Working days">{b.working_days}</Field>
              <Field label="First accessed">{formatDateTime(b.first_accessed_at)}</Field>
              <Field label="Access suspended">{yesNo(b.access_suspended)}</Field>
              <Field label="Created">{formatDateTime(b.created_at)}</Field>
            </dl>
          </Panel>

          <Panel icon={IndianRupee} title="Payment" subtitle="Price breakdown and payment attempts">
            <dl className={`${s.dl} ${s.dlSingle}`}>
              <Field row label="Room">{formatINR(b.room_price)}</Field>
              <Field row label="Data">{formatINR(b.data_price)}</Field>
              <Field row label="Working-day surcharge">{formatINR(b.working_day_surcharge)}</Field>
              <Field row label="Discount">{Number(b.discount_amount) > 0 ? `− ${formatINR(b.discount_amount)}` : formatINR(0)}</Field>
            </dl>
            <div className={s.totalRow}><span>Total</span><strong>{formatINR(b.total_price)}</strong></div>

            <h3 className={s.subHeading}>Payment history</h3>
            {b.payments?.length ? (
              <div className={s.tableScroll}>
                <table className={s.table}>
                  <thead>
                    <tr><th>Order ID</th><th>Status</th><th className={s.alignRight}>Amount</th><th>Date</th></tr>
                  </thead>
                  <tbody>
                    {b.payments.map((p) => (
                      <tr key={p.id}>
                        <td><span className={s.mono}>{p.order_id}</span></td>
                        <td><StatusBadge status={p.status} /></td>
                        <td className={`${s.num} ${s.alignRight}`}>{formatINR(p.amount)}</td>
                        <td className={s.nowrap}>{formatDateTime(p.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={s.bodyText}>No payment records for this booking.</p>
            )}
          </Panel>

          <Panel icon={Database} title="Data access" subtitle="Requested datasets and their locks">
            <dl className={s.dl}>
              <Field label="Block">{b.block_name}</Field>
              <Field label="Data category">{b.data_category}</Field>
              <Field label="Subcategory">{b.data_subcategory}</Field>
              <Field label="Datasets locked">{yesNo(b.dataset_locked)}</Field>
            </dl>
            <h3 className={s.subHeading}>Selected datasets</h3>
            {catalogue.length ? (
              <div className={s.tagList}>{catalogue.map((item) => <span key={item} className={s.typeTag}>{item}</span>)}</div>
            ) : (
              <p className={s.bodyText}>No datasets selected.</p>
            )}
            {b.data_requirements && (
              <>
                <h3 className={s.subHeading}>Requirements</h3>
                <p className={s.bodyText}>{b.data_requirements}</p>
              </>
            )}
            <h3 className={s.subHeading}>Dataset locks</h3>
            {b.datasetLocks?.length ? (
              <div className={s.tableScroll}>
                <table className={s.table}>
                  <thead>
                    <tr><th>Dataset</th><th>Status</th><th>Locked</th><th>Expires</th></tr>
                  </thead>
                  <tbody>
                    {b.datasetLocks.map((lock) => (
                      <tr key={lock.id}>
                        <td><span className={s.mono}>{lock.dataset_id}</span></td>
                        <td><StatusBadge status={lock.status} /></td>
                        <td className={s.nowrap}>{formatDateTime(lock.locked_at)}</td>
                        <td className={s.nowrap}>{formatDateTime(lock.expires_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={s.bodyText}>No dataset locks for this booking.</p>
            )}
          </Panel>
        </div>

        <div className={s.detailColumn}>
          <Panel icon={User} title="Customer">
            <dl className={`${s.dl} ${s.dlSingle}`}>
              <Field label="Name">{b.user?.name}</Field>
              <Field label="Email">{b.user?.email}</Field>
              <Field label="Phone">{b.user?.phone}</Field>
              <Field label="Company">{b.user?.company}</Field>
              <Field label="Account">
                {b.user ? <StatusBadge status={b.user.is_active ? "ACTIVE" : "INACTIVE"} /> : null}
              </Field>
            </dl>
          </Panel>

          <Panel icon={MapPin} title="Room">
            <dl className={`${s.dl} ${s.dlSingle}`}>
              <Field label="Room">{b.room?.title}</Field>
              <Field label="Room type">{b.room?.room_type || b.room_type}</Field>
              <Field label="Licence">{licenceLabel(b.room?.license_type || b.license_type)}</Field>
              <Field label="Capacity">{b.room?.capacity ? `${b.room.capacity} people` : ""}</Field>
            </dl>
            {b.room?.description && <p className={s.bodyText}>{b.room.description}</p>}
          </Panel>

          <Panel icon={StickyNote} title="Notes">
            <p className={s.bodyText}>{b.weekend_notice || "No weekend notice for this booking."}</p>
            <div className={s.linkList}>
              <Link className={s.quickLink} to="/admin/managebookings">
                <span className={s.quickIcon}><FileText size={16} /></span>
                <span className={s.cellPrimary}>View all bookings</span>
              </Link>
            </div>
          </Panel>
        </div>
      </div>
    </AdminLayout>
  );
}
