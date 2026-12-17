import { req, login, t, suite, short, save } from "./lib.mjs";

const admin = await login("admin@example.com", "Test@1234", { admin: true });
const A = (m, p, body) => req(m, p, { cookie: admin.cookie, body });

suite("ADMIN – dashboard & bookings");
await t("AM-01", "Dashboard counts match the database", async () => {
  const r = await A("GET", "/admin/dashboard/counts");
  const u = await A("GET", "/admin/users");
  const s = r.json.stats;
  return [s.totalUsers === u.json.users.length, `counts ${JSON.stringify(s).slice(0, 220)}; users api ${u.json.users.length}`];
});
await t("AM-02", "Bookings list filters by status; invalid status → 400", async () => {
  const a = await A("GET", "/admin/dashboard/bookings?status=CONFIRMED&limit=100");
  const b = await A("GET", "/admin/dashboard/bookings?status=HACKED");
  return [a.json.bookings.every((x) => x.status === "CONFIRMED") && b.status === 400, `${a.json.bookings.length} confirmed; bad ${b.status}`];
});
await t("AM-03", "Bookings pagination: limit is honoured and capped", async () => {
  const a = await A("GET", "/admin/dashboard/bookings?limit=2&page=1");
  const b = await A("GET", "/admin/dashboard/bookings?limit=100000");
  return [a.json.bookings.length === 2 && b.json.pagination.limit <= 500, `limit2 → ${a.json.bookings.length}; huge → limit ${b.json.pagination.limit}`];
});
await t("AM-04", "Booking details for unknown id → 404", async () => {
  const r = await A("GET", "/booking/admin/VDR-NOPE");
  return [r.status === 404, short(r)];
});
await t("AM-05", "Admin cannot mark an UNPAID booking as CONFIRMED", async () => {
  const r = await A("PATCH", "/admin/dashboard/bookings/VDR-SEED-0006/status", { status: "CONFIRMED" });
  const d = await A("GET", "/booking/admin/VDR-SEED-0006");
  const res = [r.status === 400, `${short(r)}; now ${d.json.booking.status}/${d.json.booking.payment_status}`];
  await A("PATCH", "/admin/dashboard/bookings/VDR-SEED-0006/status", { status: "PENDING" });
  return res;
});
await t("AM-06", "Admin cancelling a booking releases its dataset locks", async () => {
  const r = await A("PATCH", "/admin/dashboard/bookings/VDR-SEED-0002/status", { status: "CANCELLED" });
  const d = await A("GET", "/booking/admin/VDR-SEED-0002");
  const active = d.json.booking.datasetLocks.filter((l) => l.status === "ACTIVE").length;
  return [r.status === 200 && active === 0, `${short(r)}; active locks still: ${active}`];
});
await t("AM-07", "Invalid booking status value refused", async () => {
  const r = await A("PATCH", "/admin/dashboard/bookings/VDR-SEED-0001/status", { status: "EXPIRED" });
  return [r.status === 400, short(r)];
});

suite("ADMIN – users");
await t("AU-01", "User list has no password hashes", async () => {
  const r = await A("GET", "/admin/users");
  return [r.status === 200 && !/password|\$2[aby]\$/.test(r.text), `${r.json.users.length} users`];
});
await t("AU-02", "Deactivating a user ends their current session immediately", async () => {
  const u = await login("neha.gupta@example.com");
  const before = await req("GET", "/booking/my-bookings", { cookie: u.cookie });
  await A("PUT", "/admin/users/7/status", { status: "Inactive" });
  const after = await req("GET", "/booking/my-bookings", { cookie: u.cookie });
  const bookAfter = await req("POST", "/booking/preview", { cookie: u.cookie, body: { room_id: 1, start_datetime: "2027-01-05T09:00:00+05:30", end_datetime: "2027-01-06T09:00:00+05:30" } });
  const relog = await login("neha.gupta@example.com");
  await A("PUT", "/admin/users/7/status", { status: "Active" });
  return [after.status === 401 || after.status === 403, `before ${before.status}; after deactivation: my-bookings ${after.status}, preview ${bookAfter.status}; new login ${relog.status}`];
});
await t("AU-03", "Reactivated user can log in again", async () => {
  const r = await login("neha.gupta@example.com");
  return [r.status === 200, short(r)];
});
await t("AU-04", "Admin cannot deactivate their own account", async () => {
  const r = await A("PUT", "/admin/users/1/status", { status: "Inactive" });
  const still = await A("GET", "/admin/dashboard/counts");
  await req("GET", "/"); // no-op
  // restore directly in case it worked
  (await import("child_process")).execSync(`mysql -uroot ndrwebsite -e "UPDATE users SET is_active=1 WHERE id=1"`);
  return [r.status === 400 || r.status === 403, `${short(r)}`];
});
await t("AU-05", "Status update for a non-existent user → 404", async () => {
  const r = await A("PUT", "/admin/users/99999/status", { status: "Active" });
  return [r.status === 404, short(r)];
});
await t("AU-06", "Unknown status value refused (not silently treated as Inactive)", async () => {
  const r = await A("PUT", "/admin/users/6/status", { status: "activ" });
  const u = await A("GET", "/admin/users");
  const emma = u.json.users.find((x) => x.id === 6);
  if (!emma.is_active) await A("PUT", "/admin/users/6/status", { status: "Active" });
  return [r.status === 400, `${short(r)}; emma active after: ${emma.is_active}`];
});

suite("ADMIN – payments, locks, notifications, rooms");
await t("AP-01", "Payments list + date filter", async () => {
  const all = await A("GET", "/admin/dashboard/payments?limit=100");
  const none = await A("GET", "/admin/dashboard/payments?from=2030-01-01");
  const bad = await A("GET", "/admin/dashboard/payments?from=yesterday");
  return [all.json.payments.length > 0 && none.json.payments.length === 0 && bad.status === 400, `${all.json.payments.length} / ${none.json.payments.length} / ${bad.status}`];
});
await t("AP-02", "Payment stats endpoint", async () => {
  const r = await A("GET", "/admin/dashboard/payment-stats");
  return [r.status === 200, JSON.stringify(r.json.stats || r.json).slice(0, 200)];
});
await t("AP-03", "Retry only allowed for FAILED payments", async () => {
  const p = (await A("GET", "/admin/dashboard/payments?status=SUCCESS&limit=1")).json.payments[0];
  const r = await A("POST", `/admin/dashboard/payments/${p.order_id}/retry`);
  return [r.status === 400, short(r)];
});
await t("AL-01", "Dataset locks list + release", async () => {
  const l = await A("GET", "/admin/dashboard/dataset-locks?status=ACTIVE&limit=100");
  const id = l.json.locks?.[0]?.id ?? l.json.datasetLocks?.[0]?.id;
  const r = await A("PATCH", `/admin/dashboard/dataset-locks/${id}/release`);
  const again = await A("PATCH", `/admin/dashboard/dataset-locks/${id}/release`);
  return [r.status === 200 && again.status >= 400, `release ${short(r)}; again ${again.status}`];
});
await t("AN-01", "Notifications: read / unread / delete / read-all", async () => {
  const l = await A("GET", "/admin/dashboard/notifications?limit=50");
  const id = l.json.notifications[0].id;
  const a = await A("PATCH", `/admin/dashboard/notifications/${id}/read`);
  const b = await A("PATCH", `/admin/dashboard/notifications/${id}/unread`);
  const c = await A("PATCH", `/admin/dashboard/notifications/read-all`);
  const d = await A("DELETE", `/admin/dashboard/notifications/${id}`);
  const e = await A("DELETE", `/admin/dashboard/notifications/${id}`);
  return [a.status === 200 && b.status === 200 && c.status === 200 && d.status === 200 && e.status === 404, `${a.status} ${b.status} ${c.status} ${d.status} ${e.status}`];
});
await t("AN-02", "Admin notification feed contains only admin-facing items", async () => {
  const l = await A("GET", "/admin/dashboard/notifications?limit=100");
  const userFacing = l.json.notifications.filter((n) => /^\s*(Your|Welcome|Booking Confirmed|Booking Cancelled\. Your)/i.test(n.message));
  return [userFacing.length === 0, `${userFacing.length} user-facing messages, e.g. "${userFacing[0]?.message?.slice(0, 80)}"`];
});
await t("AR-01", "Rooms admin list includes inactive rooms", async () => {
  const r = await A("GET", "/admin/rooms/all");
  const list = r.json.rooms || r.json.data || [];
  return [list.length === 5, `${r.status} ${list.length}`];
});
await t("AR-02", "Create room with missing/negative price refused", async () => {
  const r = await A("POST", "/admin/rooms/create", { title: "QA Room", capacity: 2, full_day_rate: -5, license_type: "DSG", room_type: "OALP" });
  return [r.status === 400, short(r)];
});
await t("AR-03", "Delete room with future confirmed bookings is refused", async () => {
  const r = await A("DELETE", "/admin/rooms/4");
  const ok = r.status === 400 || r.status === 409;
  if (!ok) (await import("child_process")).execSync(`mysql -uroot ndrwebsite -e "UPDATE rooms SET is_active=1 WHERE id=4"`);
  return [ok, short(r)];
});
await t("AR-04", "User cannot call room admin APIs", async () => {
  const u = await login("priya.nair@example.com");
  const r = await req("DELETE", "/admin/rooms/1", { cookie: u.cookie });
  const r2 = await req("POST", "/rooms", { cookie: u.cookie, body: { title: "x" } });
  return [r.status === 403 && r2.status === 403, `${r.status}/${r2.status}`];
});

save("/private/tmp/claude-501/s/423790366107/scratchpad/qa/res_admin.json");
