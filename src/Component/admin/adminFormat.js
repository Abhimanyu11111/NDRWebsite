// Formatting helpers shared by the admin pages.

export const formatINR = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;

export const formatNum = (value) => Number(value || 0).toLocaleString("en-IN");

const toDate = (value) => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** "17 Dec 2026, 10:32" (24-hour). Empty string for a missing or invalid value. */
export const formatDateTime = (value) => {
  const d = toDate(value);
  return d ? d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
};

/** "17 Dec 2026". */
export const formatDate = (value) => {
  const d = toDate(value);
  return d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
};

/** "HAMPSON_RUSSELL" -> "Hampson russell", "CONFIRMED" -> "Confirmed". */
export const toLabel = (value) => {
  if (value === null || value === undefined || value === "") return "";
  const str = String(value).replace(/_/g, " ").toLowerCase();
  return str.charAt(0).toUpperCase() + str.slice(1);
};

/** Inclusive calendar days between two dates. */
export const bookingDays = (start, end) => {
  const a = toDate(start);
  const b = toDate(end);
  if (!a || !b) return null;
  const utc = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(b) - utc(a)) / 86400000) + 1;
};

export const csvCell = (val) => {
  const str = String(val == null ? "" : val);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

export const downloadCSV = (rows, filename) => {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [headers.map(csvCell).join(","), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
};

// Status value -> badge tone. One map for bookings, payments, users and locks.
export const STATUS_TONE = {
  CONFIRMED: "statusSuccess",
  SUCCESS: "statusSuccess",
  ACTIVE: "statusSuccess",
  COMPLETED: "statusInfo",
  REFUNDED: "statusInfo",
  RELEASED: "statusNeutral",
  PENDING: "statusWarning",
  INITIATED: "statusWarning",
  CANCELLED: "statusDanger",
  FAILED: "statusDanger",
  INACTIVE: "statusDanger",
  EXPIRED: "statusNeutral",
};

// Payment records say INITIATED; admins read that as "Pending".
export const STATUS_TEXT = { INITIATED: "Pending" };

// Licence codes as their software names are written.
const LICENCE_NAMES = { DSG: "DSG", PETREL: "Petrel", KINGDOM: "Kingdom", GEOGRAPHIX: "GeoGraphix", HAMPSON_RUSSELL: "Hampson-Russell" };
export const licenceLabel = (code) => (code ? LICENCE_NAMES[code] || toLabel(code) : "");
