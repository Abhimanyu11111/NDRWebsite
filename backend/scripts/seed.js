/**
 * Local / QA test-data seed.
 *
 *   npm run seed            (from backend/)
 *
 * WIPES every application table and refills it with test data, so it refuses
 * to run unless DB_HOST is a local host and NODE_ENV is not "production".
 * Override the host check only for a throwaway QA database:
 *   SEED_ALLOW_REMOTE=yes npm run seed
 *
 * All accounts use @example.com addresses (a reserved domain), so no mail can
 * reach a real person. Every account's password is SEED_PASSWORD below.
 * Dates are relative to "now", so the data stays useful whenever it is run.
 */
import "../src/config/env.js";
import bcrypt from "bcryptjs";
import sequelize from "../src/config/db.js";
import { User, Booking, Room, Payment, DatasetLock, Notification } from "../models/associations.js";
import Slot from "../models/Slot.js";
import RegistrationOtp from "../models/RegistrationOtp.js";
import { ensureUserLocationSchema } from "../src/config/userLocationSchema.js";
import { calculateRoomPrice } from "../utils/bookingDuration.js";
import { countWorkingDays, calcWorkingDaySurcharge } from "../utils/durationMap.js";
import { getHolidaySet } from "../utils/bookingRules.js";

export const SEED_PASSWORD = "Test@1234";

/* ───────────────────────── Safety guard ───────────────────────── */
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed: NODE_ENV is production.");
  process.exit(1);
}
if (!LOCAL_HOSTS.includes(process.env.DB_HOST) && process.env.SEED_ALLOW_REMOTE !== "yes") {
  console.error(`Refusing to seed non-local DB_HOST "${process.env.DB_HOST}". Set SEED_ALLOW_REMOTE=yes only for a throwaway QA database.`);
  process.exit(1);
}

/* ───────────────────────── Date helpers ───────────────────────── */
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = new Date();

// Midnight IST of (today + offset days), as a Date
const istMidnight = (offsetDays) => {
  const ist = new Date(now.getTime() + 5.5 * HOUR);
  const utcMidnightOfIstDay = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  return new Date(utcMidnightOfIstDay - 5.5 * HOUR + offsetDays * DAY);
};
// IST date (today + offset) at a given IST hour
const istAt = (offsetDays, hour) => new Date(istMidnight(offsetDays).getTime() + hour * HOUR);
const dateOnly = (d) => new Date(d.getTime() + 5.5 * HOUR).toISOString().slice(0, 10);
const isWeekendIst = (d) => [0, 6].includes(new Date(d.getTime() + 5.5 * HOUR).getUTCDay());

// First offset >= from whose IST day is a weekday (keeps "no weekend" bookings valid)
const nextWeekday = (from, spanDays = 1) => {
  for (let o = from; o < from + 14; o++) {
    let ok = true;
    for (let i = 0; i < spanDays; i++) if (isWeekendIst(istMidnight(o + i))) ok = false;
    if (ok) return o;
  }
  return from;
};
const nextWeekendDay = (from) => {
  for (let o = from; o < from + 8; o++) if (isWeekendIst(istMidnight(o))) return o;
  return from;
};

/* ───────────────────────── Static data ───────────────────────── */
const USERS = [
  { key: "admin", name: "NDR Test Admin", email: "admin@example.com", role: "ADMIN", phone: "+919800000001", company: "NDR Test Ops", city: "Noida", state: "Uttar Pradesh", pincode: "201301", country: "India" },
  { key: "admin2", name: "Second Test Admin", email: "admin2@example.com", role: "ADMIN", phone: "+919800000002", company: "NDR Test Ops", city: "New Delhi", state: "Delhi", pincode: "110001", country: "India" },
  { key: "rahul", name: "Rahul Verma", email: "rahul.verma@example.com", phone: "+919810000001", company: "Test Exploration Pvt Ltd", address: "12 Sector 62", city: "Noida", state: "Uttar Pradesh", pincode: "201309", country: "India", id_proof_type: "PAN", id_proof_number: "ABCDE1234F" },
  { key: "priya", name: "Priya Nair", email: "priya.nair@example.com", phone: "+919820000002", company: "Sample Energy Ltd", address: "4 Marine Drive", city: "Mumbai", state: "Maharashtra", pincode: "400020", country: "India", id_proof_type: "Passport", id_proof_number: "P1234567" },
  { key: "arjun", name: "Arjun Mehta", email: "arjun.mehta@example.com", phone: "+919830000003", company: "Demo Geoservices LLP", address: "7 Salt Lake", city: "Kolkata", state: "West Bengal", pincode: "700091", country: "India", id_proof_type: "PAN", id_proof_number: "PQRSX6789K" },
  { key: "intl", name: "Emma Clarke", email: "emma.clarke@example.com", phone: "+14155550123", company: "Example Petroleum Inc", address: "500 Test Ave", city: "Houston", state: "Texas", pincode: "77002", country: "United States", id_proof_type: "Passport", id_proof_number: "X98765432" },
  { key: "fresh", name: "Neha Gupta", email: "neha.gupta@example.com", phone: "+919840000004", company: "New Test Co", city: "Jaipur", state: "Rajasthan", pincode: "302001", country: "India" },
  { key: "pending1", name: "Vikram Singh", email: "vikram.singh@example.com", approval_status: "PENDING", is_active: false, phone: "+919850000005", company: "Awaiting Approval Ltd", city: "Pune", state: "Maharashtra", pincode: "411001", country: "India", id_proof_type: "PAN", id_proof_number: "LMNOP4321Q" },
  { key: "pending2", name: "Sara Thomas", email: "sara.thomas@example.com", approval_status: "PENDING", is_active: false, phone: "+447700900123", company: "Example Oil UK", city: "Aberdeen", state: "Scotland", pincode: "AB10 1AA", country: "United Kingdom", id_proof_type: "Passport", id_proof_number: "UK1234567" },
  { key: "rejected", name: "Karan Joshi", email: "karan.joshi@example.com", approval_status: "REJECTED", is_active: false, phone: "+919860000006", company: "Incomplete Docs Pvt Ltd", city: "Ahmedabad", state: "Gujarat", pincode: "380001", country: "India" },
  { key: "blocked", name: "Blocked Test User", email: "blocked.user@example.com", is_active: false, phone: "+919870000007", company: "Suspended Co", city: "Chennai", state: "Tamil Nadu", pincode: "600001", country: "India" },
];

const ROOMS = [
  { key: "A", title: "VDR Room A – (DSG)", description: "Interpretation workstation with Decision Space Geosciences. Seismic 2D/3D and well data.", capacity: 4, hourly_rate: 800, half_day_rate: 3000, full_day_rate: 5000, license_type: "DSG", room_type: "OALP" },
  { key: "B", title: "VDR Room B – (Petrel)", description: "Petrel workstation for DSF bid evaluation.", capacity: 4, hourly_rate: 1000, half_day_rate: 3500, full_day_rate: 6000, license_type: "PETREL", room_type: "DSF" },
  { key: "C", title: "VDR Room C – (Kingdom)", description: "Kingdom suite for CBM block studies.", capacity: 2, hourly_rate: 600, half_day_rate: 2200, full_day_rate: 4000, license_type: "KINGDOM", room_type: "CBM" },
  { key: "D", title: "VDR Room D – (GeoGraphix)", description: "General data room, GeoGraphix licence.", capacity: 6, hourly_rate: 0, half_day_rate: 0, full_day_rate: 4500, license_type: "GEOGRAPHIX", room_type: "GENERAL" },
  { key: "E", title: "VDR Room E – (Hampson-Russell)", description: "Inactive room, for testing that disabled rooms are hidden.", capacity: 2, hourly_rate: 700, half_day_rate: 2500, full_day_rate: 4200, license_type: "HAMPSON_RUSSELL", room_type: "GENERAL", is_active: false },
];

// Sample blocks (fictional codes and operators; basin names are real regions)
const BLOCKS = [
  ["KG-ONHP-2021/1", "OALP", "Krishna-Godavari", "ONLAND", "Alpha Exploration Ltd"],
  ["KG-OSHP-2021/2", "OALP", "Krishna-Godavari", "OFFSHORE", "Beta Energy Ltd"],
  ["CB-ONHP-2020/3", "OALP", "Cambay", "ONLAND", "Gamma Resources"],
  ["MB-OSHP-2022/1", "OALP", "Mumbai Offshore", "OFFSHORE", "Delta Petroleum"],
  ["AA-ONHP-2019/4", "OALP", "Assam-Arakan", "ONLAND", "Epsilon Oil"],
  ["RJ-ONHP-2020/2", "OALP", "Rajasthan", "ONLAND", "Zeta Hydrocarbons"],
  ["CY-DWHP-2022/1", "OALP", "Cauvery", "OFFSHORE", "Alpha Exploration Ltd"],
  ["MN-DWHP-2021/1", "OALP", "Mahanadi", "OFFSHORE", "Theta Energy"],
  ["AN-ULDWHP-2023/1", "OALP", "Andaman", "OFFSHORE", "Beta Energy Ltd"],
  ["KG-ONN-2004/1", "NELP", "Krishna-Godavari", "ONLAND", "Gamma Resources"],
  ["CB-ONN-2005/4", "NELP", "Cambay", "ONLAND", "Delta Petroleum"],
  ["MB-OSN-2005/1", "NELP", "Mumbai Offshore", "OFFSHORE", "Epsilon Oil"],
  ["KK-DWN-2003/2", "NELP", "Kerala-Konkan", "OFFSHORE", "Iota Offshore"],
  ["CB-OS/1", "Pre-NELP", "Cambay", "OFFSHORE", "Kappa Energy"],
  ["RJ-ON/6", "Pre-NELP", "Rajasthan", "ONLAND", "Zeta Hydrocarbons"],
  ["AAP-ON-94/1", "Pre-NELP", "Assam-Arakan", "ONLAND", "Lambda Oil"],
  ["NOM-KG-ON-01", "Nomination", "Krishna-Godavari", "ONLAND", "Mu Petroleum"],
  ["NOM-CB-ON-02", "Nomination", "Cambay", "ONLAND", "Mu Petroleum"],
  ["DSF-KG-ON-2021/1", "DSF", "Krishna-Godavari", "ONLAND", "Nu Small Fields"],
  ["DSF-MB-OS-2021/2", "DSF", "Mumbai Offshore", "OFFSHORE", "Xi Marginal Fields"],
  ["DSF-CY-ON-2018/3", "DSF", "Cauvery", "ONLAND", "Nu Small Fields"],
  ["CBM-JH-ON-2019/1", "CBM", "Damodar Valley", "ONLAND", "Omicron Coal Gas"],
  ["CBM-WB-ON-2019/2", "CBM", "Damodar Valley", "ONLAND", "Pi Methane"],
  ["CBM-MP-ON-2020/1", "CBM", "Son Valley", "ONLAND", "Omicron Coal Gas"],
];

/* ───────────────────────── Builders ───────────────────────── */
let seq = 0;
const bookingId = () => `VDR-SEED-${String(++seq).padStart(4, "0")}`;
const orderId = (b) => `ORD-${b.booking_id}`;

let holidaySet = new Set();
const priceFor = (room, type, start, end) => {
  const durationMinutes = Math.round((end - start) / 60000);
  const roomPrice = calculateRoomPrice({ bookingType: type, durationMinutes, room });
  const workingDays = countWorkingDays(start, end, holidaySet);
  const surcharge = calcWorkingDaySurcharge(workingDays);
  return { durationMinutes, roomPrice, workingDays, surcharge, total: roomPrice + surcharge };
};

const run = async () => {
  await sequelize.authenticate();
  await sequelize.sync();
  await ensureUserLocationSchema(sequelize);
  holidaySet = await getHolidaySet();

  // blocks has no Sequelize model (raw SQL in routes/blockRoutes.js), so sync never creates it
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS blocks (
      id INT AUTO_INCREMENT PRIMARY KEY,
      block_name VARCHAR(100) NOT NULL UNIQUE,
      regime VARCHAR(100) NOT NULL,
      basin_name VARCHAR(100) NOT NULL,
      block_area ENUM('ONLAND','OFFSHORE') NOT NULL,
      operator VARCHAR(150) NULL,
      INDEX (regime), INDEX (basin_name)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  console.log("Wiping existing data…");
  await sequelize.query("SET FOREIGN_KEY_CHECKS = 0");
  for (const t of ["dataset_locks", "payments", "notifications", "bookings", "slots", "rooms", "registration_email_otps", "users", "blocks"]) {
    await sequelize.query(`TRUNCATE TABLE \`${t}\``);
  }
  await sequelize.query("SET FOREIGN_KEY_CHECKS = 1");

  /* Users */
  const hash = await bcrypt.hash(SEED_PASSWORD, 10);
  const users = {};
  for (const { key, ...u } of USERS) {
    users[key] = await User.create({
      role: "USER", approval_status: "APPROVED", is_active: true,
      ...u, password: hash,
      created_at: new Date(now - (30 + Object.keys(users).length * 3) * DAY),
    });
  }

  /* Rooms */
  const rooms = {};
  for (const { key, ...r } of ROOMS) rooms[key] = await Room.create({ is_active: true, ...r });

  /* Blocks */
  await sequelize.query(
    `INSERT INTO blocks (block_name, regime, basin_name, block_area, operator) VALUES ${BLOCKS.map(() => "(?,?,?,?,?)").join(",")}`,
    { replacements: BLOCKS.flat() }
  );

  /* Slots: weekday 09:00–17:00 slots for the bookable window (3–30 days ahead) */
  const slotRows = [];
  for (const r of ["A", "B", "C", "D"]) {
    for (let o = 3; o <= 30; o++) {
      const d = istMidnight(o);
      if (isWeekendIst(d)) continue;
      slotRows.push({ room_id: rooms[r].id, date: dateOnly(d), start_time: "09:00:00", end_time: "17:00:00", status: "available", is_active: true });
    }
  }
  await Slot.bulkCreate(slotRows);

  /* Bookings + payments */
  const bookingSpecs = [];
  const add = (spec) => bookingSpecs.push(spec);

  // Live right now — user can enter the data room (rahul, room A)
  add({ user: "rahul", room: "A", type: "MULTI_DAY", start: istAt(-1, 9), end: istAt(2, 9), status: "CONFIRMED", pay: "SUCCESS", method: "Credit Card", firstAccess: istAt(-1, 10), datasets: [101, 102, 103], block: "KG-ONHP-2021/1, KG-OSHP-2021/2" });
  // Upcoming confirmed (priya, room B, weekdays)
  const pB = nextWeekday(6, 2);
  add({ user: "priya", room: "B", type: "MULTI_DAY", start: istAt(pB, 9), end: istAt(pB + 2, 9), status: "CONFIRMED", pay: "SUCCESS", method: "UPI", datasets: [201], block: "DSF-MB-OS-2021/2" });
  // Upcoming 8-hour (arjun, room C)
  const pC = nextWeekday(8);
  add({ user: "arjun", room: "C", type: "EIGHT_HOUR", start: istAt(pC, 9), end: istAt(pC, 17), status: "CONFIRMED", pay: "SUCCESS", method: "Net Banking", block: "CBM-JH-ON-2019/1" });
  // Upcoming weekend booking with weekend notice (intl user, room D)
  const pW = nextWeekendDay(10);
  add({ user: "intl", room: "D", type: "MULTI_DAY", start: istAt(pW, 9), end: istAt(pW + 1, 9), status: "CONFIRMED", pay: "SUCCESS", method: "Credit Card", weekend: "Team travelling from Houston; weekday access not possible.", block: "MB-OSN-2005/1" });
  // 4-day booking with working-day surcharge (rahul, room D, later)
  const p4 = nextWeekday(20, 4);
  add({ user: "rahul", room: "D", type: "MULTI_DAY", start: istAt(p4, 9), end: istAt(p4 + 4, 9), status: "CONFIRMED", pay: "SUCCESS", method: "Debit Card", block: "RJ-ONHP-2020/2", weekendAuto: true });
  // Pending hold, payment not done (arjun, room A) — cron expires it ~15 min after seeding
  const pP = nextWeekday(15);
  add({ user: "arjun", room: "A", type: "EIGHT_HOUR", start: istAt(pP, 9), end: istAt(pP, 17), status: "PENDING", pay: "PENDING", payInitiated: true, createdAgoMin: 2 });

  // History
  add({ user: "rahul", room: "B", type: "MULTI_DAY", start: istAt(-40, 9), end: istAt(-38, 9), status: "COMPLETED", pay: "SUCCESS", method: "UPI", firstAccess: istAt(-40, 9.5), datasets: [104], block: "CB-ONHP-2020/3", createdAgoDays: 50 });
  add({ user: "priya", room: "A", type: "EIGHT_HOUR", start: istAt(-25, 9), end: istAt(-25, 17), status: "COMPLETED", pay: "SUCCESS", method: "Credit Card", firstAccess: istAt(-25, 9.2), block: "AA-ONHP-2019/4", createdAgoDays: 33 });
  add({ user: "intl", room: "C", type: "MULTI_DAY", start: istAt(-15, 9), end: istAt(-11, 9), status: "COMPLETED", pay: "SUCCESS", method: "Credit Card", firstAccess: istAt(-15, 9), suspended: true, block: "CBM-WB-ON-2019/2", weekendAuto: true, createdAgoDays: 22 });
  add({ user: "arjun", room: "B", type: "MULTI_DAY", start: istAt(-10, 9), end: istAt(-9, 9), status: "EXPIRED", pay: "PENDING", createdAgoDays: 14 });
  add({ user: "priya", room: "C", type: "MULTI_DAY", start: istAt(-5, 9), end: istAt(-4, 9), status: "CANCELLED", pay: "FAILED", method: "Credit Card", createdAgoDays: 9 });
  add({ user: "rahul", room: "C", type: "MULTI_DAY", start: istAt(-20, 9), end: istAt(-18, 9), status: "CANCELLED", pay: "REFUNDED", method: "Net Banking", block: "CY-DWHP-2022/1", createdAgoDays: 28 });
  add({ user: "fresh", room: "D", type: "EIGHT_HOUR", start: istAt(-3, 9), end: istAt(-3, 17), status: "EXPIRED", pay: "FAILED", method: "UPI", createdAgoDays: 6 });
  // Blocked user had a booking before being blocked
  add({ user: "blocked", room: "A", type: "MULTI_DAY", start: istAt(-60, 9), end: istAt(-59, 9), status: "COMPLETED", pay: "SUCCESS", method: "UPI", firstAccess: istAt(-60, 9), createdAgoDays: 65 });

  let bookingCount = 0, paymentCount = 0, lockCount = 0;
  for (const s of bookingSpecs) {
    const room = rooms[s.room];
    const user = users[s.user];
    const p = priceFor(room, s.type, s.start, s.end);
    const createdAt = s.createdAgoMin != null
      ? new Date(now - s.createdAgoMin * 60000)
      : new Date(Math.min(now - (s.createdAgoDays ?? 4) * DAY, s.start - 3 * DAY));
    const hasWeekend = (() => { for (let t = s.start.getTime(); t < s.end.getTime(); t += HOUR) if (isWeekendIst(new Date(t))) return true; return false; })();

    const booking = await Booking.create({
      booking_id: bookingId(),
      user_id: user.id,
      room_id: room.id,
      booking_type: s.type,
      start_datetime: s.start,
      end_datetime: s.end,
      duration_minutes: p.durationMinutes,
      working_days: p.workingDays,
      working_day_surcharge: p.surcharge,
      license_type: room.license_type,
      room_type: room.room_type,
      block_name: s.block || null,
      data_catalogue: s.datasets || [],
      room_price: p.roomPrice,
      data_price: 0,
      discount_amount: 0,
      total_price: p.total,
      weekend_notice: s.weekend || (hasWeekend ? "Weekend access requested for project deadline." : null),
      payment_status: s.pay,
      payment_id: s.pay === "SUCCESS" || s.pay === "REFUNDED" ? `TRK${100000 + seq}` : null,
      dataset_locked: !!s.datasets && ["CONFIRMED", "COMPLETED"].includes(s.status),
      first_accessed_at: s.firstAccess || null,
      access_suspended: !!s.suspended,
      status: s.status,
      created_at: createdAt,
      updated_at: createdAt,
    }, { silent: true });
    bookingCount++;

    if (s.method || s.payInitiated) {
      const status = s.pay === "SUCCESS" || s.pay === "REFUNDED" ? "SUCCESS" : s.pay === "FAILED" ? "FAILED" : "INITIATED";
      await Payment.create({
        order_id: orderId(booking),
        booking_id: booking.booking_id,
        user_id: user.id,
        amount: p.total,
        currency: "INR",
        status,
        transaction_status: status === "SUCCESS" ? "Success" : status === "FAILED" ? "Failure" : null,
        payment_method: s.method || null,
        ccavenue_response: status === "INITIATED" ? null : JSON.stringify({ test_seed: true, order_status: status === "SUCCESS" ? "Success" : "Failure", tracking_id: booking.payment_id }),
        created_at: createdAt,
        updated_at: createdAt,
      }, { silent: true });
      paymentCount++;
    }

    for (const dataset_id of booking.dataset_locked ? s.datasets : []) {
      const active = s.status === "CONFIRMED";
      await DatasetLock.create({
        dataset_id,
        booking_id: booking.booking_id,
        user_id: user.id,
        locked_at: createdAt,
        expires_at: s.end,
        released_at: active ? null : s.end,
        status: active ? "ACTIVE" : "EXPIRED",
      });
      lockCount++;
    }
  }

  /* Notifications (availability alert subscriptions) */
  const notif = [
    { user: "rahul", room: "B", from: 5, to: 9, type: "BOOKING", is_active: true, message: "Notify me when Room B frees up" },
    { user: "priya", room: "A", from: 3, to: 6, type: "BOOKING", is_active: true, is_read: true },
    { user: "fresh", room: "C", from: 12, to: 16, type: "BOOKING", is_active: true },
    { user: "arjun", room: "D", from: -8, to: -6, type: "BOOKING", is_active: false, notified_at: istAt(-9, 11) },
    { user: "intl", room: null, from: null, to: null, type: "SYSTEM", is_active: true, message: "Your account was approved. Welcome to NDR VDR (test)." },
    { user: "rahul", room: null, from: null, to: null, type: "PAYMENT", is_active: true, is_read: true, message: "Payment received for your Room A booking (test)." },
  ];
  for (const n of notif) {
    await Notification.create({
      user_id: users[n.user].id,
      room_id: n.room ? rooms[n.room].id : null,
      message: n.message || `Availability alert for ${rooms[n.room]?.title}`,
      type: n.type,
      is_read: !!n.is_read,
      start_date: n.from == null ? null : dateOnly(istMidnight(n.from)),
      end_date: n.to == null ? null : dateOnly(istMidnight(n.to)),
      user_email: users[n.user].email,
      is_active: n.is_active,
      notified_at: n.notified_at || null,
    });
  }

  console.log(`
Seed done.
  users          ${USERS.length}   (password for all: ${SEED_PASSWORD})
  rooms          ${ROOMS.length}   (Room E inactive)
  blocks         ${BLOCKS.length}
  slots          ${slotRows.length}
  bookings       ${bookingCount}
  payments       ${paymentCount}
  dataset locks  ${lockCount}
  notifications  ${notif.length}
`);
  await sequelize.close();
};

run().catch(async (err) => {
  console.error("Seed failed:", err);
  await sequelize.close().catch(() => {});
  process.exit(1);
});
