import { req, login, t, suite, short, mailCount, waitMail, save, BASE, ccaEncrypt, ccaDecrypt } from "./lib.mjs";
import qs from "querystring";

const PHASE = process.argv[2] || "booking"; // "booking" | "payment"
const ist = (d, h = 9) => `${d}T${String(h).padStart(2, "0")}:00:00+05:30`;
const rahul = await login("rahul.verma@example.com");
const priya = await login("priya.nair@example.com");
const admin = await login("admin@example.com", "Test@1234", { admin: true });
const book = (who, body) => req("POST", "/booking/create", { cookie: who.cookie, body });
const preview = (who, body) => req("POST", "/booking/preview", { cookie: who.cookie, body });

if (PHASE === "booking") {
suite("ROOMS & CALENDAR (public / user)");
await t("RM-01", "Public room list shows only active rooms", async () => {
  const r = await req("GET", "/rooms");
  const list = r.json?.rooms || r.json?.data || [];
  return [r.status === 200 && list.length === 4 && !list.some((x) => x.id === 5), `${r.status}, ${list.length} rooms`];
});
await t("RM-02", "Inactive room not available by id", async () => {
  const r = await req("GET", "/rooms/5");
  return [r.status === 404, short(r)];
});
await t("RM-03", "Holidays endpoint needs login", async () => {
  const a = await req("GET", "/booking/holidays"); const b = await req("GET", "/booking/holidays", { cookie: rahul.cookie });
  return [a.status === 401 && b.status === 200, `${a.status}/${b.status}`];
});
await t("RM-04", "Holiday list covers the whole 90-day booking window (today 17 Dec 2026 → 17 Mar 2027)", async () => {
  const r = await req("GET", "/booking/holidays", { cookie: rahul.cookie });
  const last = r.json.holidays.map((h) => h.date).sort().pop();
  return [last >= "2027-03-17", `last holiday in list: ${last}`];
});
await t("RM-05", "Calendar returns slots without any user details", async () => {
  const r = await req("GET", "/booking/calendar?room_id=1", { cookie: rahul.cookie });
  return [r.status === 200 && !/email|user_id|name/.test(r.text), `${r.status} ${r.json?.bookings?.length} bookings`];
});

suite("BOOKING – pricing preview");
await t("BK-01", "Preview 1 day Room C = ₹4,000", async () => {
  const r = await preview(rahul, { room_id: 3, bookingType: "MULTI_DAY", start_datetime: ist("2026-12-28"), end_datetime: ist("2026-12-29") });
  return [r.json?.preview?.pricing?.estimatedTotal === "4000.00", `${r.status} ${JSON.stringify(r.json?.preview?.pricing)}`];
});
await t("BK-02", "Preview 8 hours Room A = 800 × 8 = ₹6,400", async () => {
  const r = await preview(rahul, { room_id: 1, bookingType: "EIGHT_HOUR", start_datetime: ist("2026-12-22", 9), end_datetime: ist("2026-12-22", 17) });
  return [r.json?.preview?.pricing?.estimatedTotal === "6400.00", `${r.status} ${JSON.stringify(r.json?.preview?.pricing)}`];
});
await t("BK-03", "Preview 8 hours Room D (no hourly rate) = 4500 / 3 = ₹1,500", async () => {
  const r = await preview(rahul, { room_id: 4, bookingType: "EIGHT_HOUR", start_datetime: ist("2027-01-05", 9), end_datetime: ist("2027-01-05", 17) });
  return [r.json?.preview?.pricing?.estimatedTotal === "1500.00", `${r.status} ${JSON.stringify(r.json?.preview?.pricing)}`];
});
await t("BK-04", "Preview 4 full days (96 h, Mon–Fri 09:00) counts 4 working days, not 5", async () => {
  const r = await preview(rahul, { room_id: 2, bookingType: "MULTI_DAY", start_datetime: ist("2027-01-04"), end_datetime: ist("2027-01-08") });
  const p = r.json?.preview;
  return [p?.workingDays === 4, `workingDays=${p?.workingDays}, surcharge=${p?.pricing?.workingDaySurcharge}, total=${p?.pricing?.estimatedTotal}`];
});

suite("BOOKING – rules");
const C = (s, e, extra = {}) => ({ room_id: 3, bookingType: "MULTI_DAY", start_datetime: s, end_datetime: e, license_type: "KINGDOM", room_type: "OALP", ...extra });
await t("BR-01", "Less than 3 days in advance refused", async () => {
  const r = await book(rahul, C(ist("2026-12-18"), ist("2026-12-19")));
  return [r.status === 400 && /3 days/.test(r.json?.message), short(r)];
});
await t("BR-02", "More than 90 days ahead refused", async () => {
  const r = await book(rahul, C(ist("2027-04-05"), ist("2027-04-06")));
  return [r.status === 400 && /90 days/.test(r.json?.message), short(r)];
});
await t("BR-03", "Gazetted holiday (25 Dec 2026) refused", async () => {
  const r = await book(rahul, C(ist("2026-12-25"), ist("2026-12-26")));
  return [r.status === 400 && /holiday/i.test(r.json?.message), short(r)];
});
await t("BR-04", "Republic Day 26 Jan 2027 refused", async () => {
  const r = await book(rahul, C(ist("2027-01-26"), ist("2027-01-27")));
  if (r.status === 201) await req("PUT", `/booking/cancel/${r.json.booking_id}`, { cookie: rahul.cookie });
  return [r.status === 400, short(r)];
});
await t("BR-05", "Weekend without notice refused", async () => {
  const r = await book(rahul, C(ist("2027-01-02"), ist("2027-01-03")));
  return [r.status === 400 && /Weekend/i.test(r.json?.message), short(r)];
});
await t("BR-06", "Longer than 4 days refused", async () => {
  const r = await book(rahul, C(ist("2027-01-04"), ist("2027-01-09")));
  return [r.status === 400 && /4 days/.test(r.json?.message), short(r)];
});
await t("BR-07", "8-hour booking that is not exactly 8 h refused", async () => {
  const r = await book(rahul, { ...C(ist("2027-01-05", 9), ist("2027-01-05", 15)), bookingType: "EIGHT_HOUR" });
  return [r.status === 400, short(r)];
});
await t("BR-08", "Less than 24 h multi-day refused", async () => {
  const r = await book(rahul, C(ist("2027-01-05", 9), ist("2027-01-05", 20)));
  return [r.status === 400, short(r)];
});
await t("BR-09", "End before start refused", async () => {
  const r = await book(rahul, C(ist("2027-01-06"), ist("2027-01-05")));
  return [r.status === 400, short(r)];
});
await t("BR-10", "Unknown booking type refused", async () => {
  const r = await book(rahul, { ...C(ist("2027-01-05"), ist("2027-01-06")), bookingType: "HOURLY" });
  return [r.status === 400, short(r)];
});
await t("BR-11", "Invalid room id refused", async () => {
  const a = await book(rahul, { ...C(ist("2027-01-05"), ist("2027-01-06")), room_id: "abc" });
  const b = await book(rahul, { ...C(ist("2027-01-05"), ist("2027-01-06")), room_id: 999 });
  return [a.status === 400 && b.status === 404, `${a.status}/${b.status}`];
});
await t("BR-12", "Inactive room (Room E) cannot be booked", async () => {
  const r = await book(rahul, { ...C(ist("2027-01-12"), ist("2027-01-13")), room_id: 5 });
  if (r.status === 201) await req("PUT", `/booking/cancel/${r.json.booking_id}`, { cookie: rahul.cookie });
  return [r.status === 400 || r.status === 404, short(r)];
});
await t("BR-13", "Invalid dataCatalogue refused", async () => {
  const r = await book(rahul, C(ist("2027-01-05"), ist("2027-01-06"), { dataCatalogue: ["1; DROP"] }));
  return [r.status === 400, short(r)];
});

suite("BOOKING – create, conflict, cancel");
let b1, b2;
await t("BC-01", "Create valid booking → 201 PENDING with server price", async () => {
  const n = mailCount();
  const r = await book(rahul, C(ist("2026-12-28"), ist("2026-12-29"), { dataCatalogue: [301, 302], total_price: 1 }));
  b1 = r.json?.booking_id;
  const m = await waitMail(n, (x) => x.subject.includes(b1 || "zz"));
  return [r.status === 201 && r.json.status === "PENDING" && r.json.totalPrice === 4000 && !!m, `${short(r)} price ${r.json?.totalPrice}; mail: ${m?.subject}`];
});
await t("BC-02", "Another user cannot book an overlapping slot (409)", async () => {
  const r = await book(priya, C(ist("2026-12-28", 15), ist("2026-12-29", 15)));
  return [r.status === 409, short(r)];
});
await t("BC-03", "Back-to-back booking (starts when previous ends) allowed", async () => {
  const r = await book(priya, C(ist("2026-12-29"), ist("2026-12-30")));
  b2 = r.json?.booking_id;
  return [r.status === 201, short(r)];
});
await t("BC-04", "Same user re-booking same slot replaces own unpaid hold", async () => {
  const r = await book(rahul, C(ist("2026-12-28"), ist("2026-12-29"), { dataCatalogue: [301, 302] }));
  const mine = await req("GET", "/booking/my-bookings", { cookie: rahul.cookie });
  const old = mine.json.bookings.find((x) => x.booking_id === b1);
  const ok = r.status === 201 && old?.status === "CANCELLED";
  b1 = r.json?.booking_id || b1;
  return [ok, `${short(r)}; old hold now ${old?.status}`];
});
await t("BC-05", "Calendar shows the new hold", async () => {
  const r = await req("GET", "/booking/calendar?room_id=3", { cookie: priya.cookie });
  return [r.json.bookings.some((x) => x.start_datetime.startsWith("2026-12-28")), `${r.json.bookings.length} entries`];
});
await t("BC-06", "My bookings shows only my own bookings", async () => {
  const r = await req("GET", "/booking/my-bookings", { cookie: rahul.cookie });
  return [r.status === 200 && r.json.bookings.every((x) => x.user_id === 3), `${r.json.bookings.length} bookings, users: ${[...new Set(r.json.bookings.map((x) => x.user_id))]}`];
});
await t("BC-07", "User cannot cancel someone else's booking", async () => {
  const r = await req("PUT", `/booking/cancel/${b2}`, { cookie: rahul.cookie });
  return [r.status === 403, short(r)];
});
await t("BC-08", "User cannot pay for someone else's booking", async () => {
  const r = await req("POST", "/payment/initiate", { cookie: rahul.cookie, body: { booking_id: b2 } });
  return [r.status === 404, short(r)];
});
await t("BC-09", "Owner can cancel; cancelling twice gives 409", async () => {
  const a = await req("PUT", `/booking/cancel/${b2}`, { cookie: priya.cookie });
  const b = await req("PUT", `/booking/cancel/${b2}`, { cookie: priya.cookie });
  return [a.status === 200 && b.status === 409, `${a.status}/${b.status}`];
});
await t("BC-10", "Cancel sends the user a cancellation email", async () => {
  const n = mailCount();
  const r = await book(priya, C(ist("2026-12-30"), ist("2026-12-31")));
  const n2 = mailCount();
  await req("PUT", `/booking/cancel/${r.json?.booking_id}`, { cookie: priya.cookie });
  const m = await waitMail(n2, (x) => /cancel/i.test(x.subject), 2500);
  return [!!m, `create ${r.status}; cancellation mail: ${m?.subject || "none sent"}`];
});
await t("BC-11", "Weekend booking with notice is accepted", async () => {
  const r = await book(priya, C(ist("2027-01-02"), ist("2027-01-03"), { weekendNotice: "Team works on Saturday" }));
  if (r.status === 201) await req("PUT", `/booking/cancel/${r.json.booking_id}`, { cookie: priya.cookie });
  return [r.status === 201, short(r)];
});
await t("BC-12", "Payment initiate on own pending booking (CCAvenue config)", async () => {
  const r = await req("POST", "/payment/initiate", { cookie: rahul.cookie, body: { booking_id: b1 } });
  return [r.status === 200 && !!r.json?.encRequest && !!r.json?.accessCode, short(r)];
});
await t("BC-13", "Admin can view booking details; user cannot", async () => {
  const a = await req("GET", `/booking/admin/${b1}`, { cookie: admin.cookie });
  const u = await req("GET", `/booking/admin/${b1}`, { cookie: rahul.cookie });
  return [a.status === 200 && a.json.booking.user.email === "rahul.verma@example.com" && u.status === 403, `${a.status}/${u.status}`];
});
await t("BC-14", "Invoice files are not downloadable without login", async () => {
  const r = await req("GET", `${BASE}/invoices/invoice_VDR-SEED-0001.pdf`);
  return [r.status === 401 || r.status === 403 || r.status === 404, `${r.status}`];
});
}

if (PHASE === "payment") {
suite("PAYMENT – CCAvenue initiate + callback (simulated gateway)");
const mk = async (who, date) => (await book(who, C2(date))).json?.booking_id;
function C2(d) { return { room_id: 1, bookingType: "MULTI_DAY", start_datetime: ist(d), end_datetime: ist(d.replace(/\d\d$/, (x) => String(+x + 1).padStart(2, "0"))), dataCatalogue: [501, 502] }; }
const initiate = (who, id) => req("POST", "/payment/initiate", { cookie: who.cookie, body: { booking_id: id } });
const callback = (params) => req("POST", "/payment/callback", { raw: new URLSearchParams({ encResp: ccaEncrypt(qs.stringify(params)) }).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://test.ccavenue.com" } });
let id, req1, order;
await t("PY-01", "Initiate returns encrypted request with server amount and correct callback URL", async () => {
  id = await mk(rahul, "2027-01-19");
  const r = await initiate(rahul, id);
  req1 = r.json?.encRequest ? qs.parse(ccaDecrypt(r.json.encRequest)) : {};
  order = req1.order_id;
  return [r.status === 200 && req1.amount === "5000.00" && /\/api\/payment\/callback$/.test(req1.redirect_url) && !!req1.merchant_id, `${r.status} amount=${req1.amount} redirect=${req1.redirect_url} cancel=${req1.cancel_url}`];
});
await t("PY-02", "Redirect/cancel URLs point at the running backend/frontend", async () => {
  return [/:5001\//.test(req1.redirect_url || "") && /payment-fail/.test(req1.cancel_url || ""), `redirect=${req1.redirect_url}, cancel=${req1.cancel_url}`];
});
await t("PY-03", "Callback with tampered amount is refused", async () => {
  const r = await callback({ order_id: order, order_status: "Success", amount: "1.00", merchant_param1: id, tracking_id: "T1" });
  const loc = r.headers.get("location") || "";
  return [r.status === 302 && /amount_mismatch/.test(loc), `${r.status} → ${loc}`];
});
await t("PY-04", "Callback with garbage encResp does not crash (redirects to failure)", async () => {
  const r = await req("POST", "/payment/callback", { raw: "encResp=zzzz", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  return [r.status === 302 && /payment-failure/.test(r.headers.get("location") || ""), `${r.status} → ${r.headers.get("location")}`];
});
await t("PY-05", "Successful payment confirms booking, locks datasets, emails user, notifies admin", async () => {
  const n = mailCount();
  const r = await callback({ order_id: order, order_status: "Success", amount: "5000.00", merchant_param1: id, tracking_id: "TRK123", payment_mode: "Net Banking" });
  const d = await req("GET", `/booking/admin/${id}`, { cookie: admin.cookie });
  const b = d.json?.booking;
  const m = await waitMail(n, (x) => x.subject.includes(id));
  const notif = await req("GET", "/admin/dashboard/notifications?limit=10", { cookie: admin.cookie });
  const hasNotif = notif.json?.notifications?.some((x) => x.message.includes(id));
  return [/payment-success/.test(r.headers.get("location") || "") && b?.status === "CONFIRMED" && b?.payment_status === "SUCCESS" && b?.datasetLocks?.length === 2 && !!m && hasNotif,
    `redirect ${r.headers.get("location")}; booking ${b?.status}/${b?.payment_status}; locks ${b?.datasetLocks?.length}; mail "${m?.subject}"; admin notif ${hasNotif}`];
});
await t("PY-06", "Duplicate callback is idempotent (no double processing)", async () => {
  const n = mailCount();
  const r = await callback({ order_id: order, order_status: "Success", amount: "5000.00", merchant_param1: id, tracking_id: "TRK123" });
  const m = await waitMail(n, () => true, 1500);
  return [/payment-success/.test(r.headers.get("location") || "") && !m, `${r.headers.get("location")}; extra mail: ${!!m}`];
});
await t("PY-07", "Paid booking cannot be paid again", async () => {
  const r = await initiate(rahul, id);
  return [r.status === 400 && /already paid/.test(r.json?.message), short(r)];
});
await t("PY-08", "Invoice PDF generated after payment", async () => {
  await new Promise((r) => setTimeout(r, 800));
  const fs = await import("fs");
  return [fs.existsSync(`/Users/anupamshukla/Downloads/NDRWebsite/backend/invoices/invoice_${id}.pdf`), id];
});
await t("PY-09", "User sees payment in their payment history", async () => {
  const r = await req("GET", "/user/payments", { cookie: rahul.cookie });
  return [r.json?.payments?.some((p) => p.order_id === order && p.status === "SUCCESS"), `${r.status} ${r.json?.payments?.length}`];
});
let id2;
await t("PY-10", "User abort is not counted as a failure; booking stays payable", async () => {
  id2 = await mk(priya, "2027-01-20");
  const a = await initiate(priya, id2);
  const o = qs.parse(ccaDecrypt(a.json.encRequest)).order_id;
  const r = await callback({ order_id: o, order_status: "Aborted", amount: "5000.00", merchant_param1: id2 });
  const again = await initiate(priya, id2);
  return [/can_retry=true/.test(r.headers.get("location") || "") && again.status === 200, `${r.headers.get("location")}; retry initiate ${again.status}`];
});
await t("PY-11", "3 real failures cancel the booking and block further payment", async () => {
  let loc = "";
  for (let i = 0; i < 3; i++) {
    const a = await initiate(priya, id2);
    if (a.status !== 200) return [false, `initiate #${i + 1}: ${short(a)}`];
    const o = qs.parse(ccaDecrypt(a.json.encRequest)).order_id;
    const r = await callback({ order_id: o, order_status: "Failure", amount: "5000.00", merchant_param1: id2, failure_message: "Bank declined" });
    loc = r.headers.get("location") || "";
  }
  const d = await req("GET", `/booking/admin/${id2}`, { cookie: admin.cookie });
  const again = await initiate(priya, id2);
  return [/retries_exhausted=1/.test(loc) && d.json.booking.status === "CANCELLED" && again.status === 400, `last redirect ${loc}; booking ${d.json.booking.status}; initiate ${short(again)}`];
});
await t("PY-12", "Admin payment stats reflect the new success and failures", async () => {
  const r = await req("GET", "/admin/dashboard/payment-stats", { cookie: admin.cookie });
  return [r.status === 200 && r.json.stats?.success >= 11, JSON.stringify(r.json.stats || r.json)];
});
await t("PY-13", "Admin 'Allow retry' reopens a failed payment and user can pay again", async () => {
  const id3 = await mk(rahul, "2027-01-21");
  const a = await initiate(rahul, id3);
  const o = qs.parse(ccaDecrypt(a.json.encRequest)).order_id;
  await callback({ order_id: o, order_status: "Failure", amount: "5000.00", merchant_param1: id3 });
  const rr = await req("POST", `/admin/dashboard/payments/${o}/retry`, { cookie: admin.cookie });
  const again = await initiate(rahul, id3);
  return [rr.status === 200 && again.status === 200, `retry ${short(rr)}; initiate ${again.status}`];
});
await t("PY-14", "Payment success after the hold expired and slot was taken → refund flagged, user told", async () => {
  const id4 = await mk(rahul, "2027-01-27");
  const a = await initiate(rahul, id4);
  const o = qs.parse(ccaDecrypt(a.json.encRequest)).order_id;
  // simulate expiry + someone else booking the slot
  const mysql = (await import("child_process")).execSync;
  mysql(`mysql -uroot ndrwebsite -e "UPDATE bookings SET status='EXPIRED' WHERE booking_id='${id4}'"`);
  const other = await book(priya, C2("2027-01-27"));
  const r = await callback({ order_id: o, order_status: "Success", amount: "5000.00", merchant_param1: id4, tracking_id: "TRK9" });
  const loc = r.headers.get("location") || "";
  if (other.json?.booking_id) await req("PUT", `/booking/cancel/${other.json.booking_id}`, { cookie: priya.cookie });
  return [other.status === 201 && /refund=1/.test(loc), `other booking ${other.status}; redirect ${loc}`];
});
}

save(`/private/tmp/claude-501/s/423790366107/scratchpad/qa/res_${PHASE}.json`);
