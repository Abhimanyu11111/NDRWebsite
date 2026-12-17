import Booking from "../models/Booking.js";
import User from "../models/User.js";
import Room from "../models/Room.js";
import Payment from "../models/Payment.js";
import Notification from "../models/Notification.js";
import DatasetLock from "../models/DatasetLock.js";
import RegistrationOtp from "../models/RegistrationOtp.js";
import { Op } from "sequelize";
import { sendBookingCancellation, sendRegistrationApprovedEmail, sendRegistrationRejectedEmail } from "../src/services/emailService.js";
import sequelize from "../src/config/db.js";
import { userLocationSchema } from "../src/config/userLocationSchema.js";
import fs from "fs";
import path from "path";
import { toBoundedInt, isInEnum, isPositiveInt, isOptionalBoundedString, isNonEmptyString, validationError } from "../utils/validators.js";

const BOOKING_STATUSES = ["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "EXPIRED"];
const BOOKING_PAYMENT_STATUSES = ["PENDING", "SUCCESS", "FAILED", "REFUNDED"];
const PAYMENT_STATUSES = ["INITIATED", "SUCCESS", "FAILED"];
const DATASET_LOCK_STATUSES = ["ACTIVE", "RELEASED", "EXPIRED"];

/** page/limit query params, clamped to safe bounds shared by every admin list endpoint. */
const readPagination = (query) => ({
  page:  toBoundedInt(query.page, { def: 1, min: 1, max: 100000 }),
  limit: toBoundedInt(query.limit, { def: 20, min: 1, max: 100 }),
});

/* ==================================================
   GET /admin/dashboard/counts
===================================================== */
export const getDashboardCounts = async (req, res) => {
  try {
    const now        = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const last7Days  = new Date(now - 7 * 24 * 60 * 60 * 1000);

    const [
      totalUsers, activeUsers,
      totalRooms, activeRooms,
      totalBookings, confirmedBookings,
      pendingBookings, cancelledBookings,
      revenueData, todayRevenue,
      pendingPayments, failedPayments,
      activeDatasetLocks,
      recentBookings,
      revenueChart,
      pendingRegistrations,
    ] = await Promise.all([
      User.count(),
      User.count({ where: { is_active: true } }),
      Room.count(),
      Room.count({ where: { is_active: true } }),
      Booking.count(),
      Booking.count({ where: { status: "CONFIRMED" } }),
      Booking.count({ where: { status: "PENDING" } }),
      Booking.count({ where: { status: "CANCELLED" } }),

      Payment.sum("amount", { where: { status: "SUCCESS" } }),
      Payment.sum("amount", {
        where: { status: "SUCCESS", created_at: { [Op.gte]: todayStart } },
      }),
      Booking.count({ where: { status: "PENDING", payment_status: "PENDING" } }),
      Payment.count({ where: { status: "FAILED" } }),
      DatasetLock.count({ where: { status: "ACTIVE", expires_at: { [Op.gt]: now } } }),

      Booking.findAll({
        limit: 20,
        order: [["created_at", "DESC"]],
        include: [
          { model: User, as: "user", attributes: ["name", "email"] },
          { model: Room, as: "room", attributes: ["title"] },
        ],
      }), 

      sequelize.query(
        `SELECT 
           DATE(p.created_at) AS date,
           SUM(p.amount)      AS revenue,
           COUNT(*)           AS transactions
         FROM payments p
         WHERE p.status = 'SUCCESS'
           AND p.created_at >= :since
         GROUP BY DATE(p.created_at)
         ORDER BY date ASC`,
        { replacements: { since: last7Days }, type: sequelize.QueryTypes.SELECT }
      ),

      User.count({ where: { approval_status: 'PENDING', is_active: false } }),
    ]);

    const formattedBookings = recentBookings.map((b) => ({
      id:                    b.id,
      booking_id:            b.booking_id,
      userName:              b.user?.name  || "—",
      userEmail:             b.user?.email || "—",
      roomTitle:             b.room?.title || "—",
      booking_type:          b.booking_type,
      start_datetime:        b.start_datetime,
      end_datetime:          b.end_datetime,
      working_days:          b.working_days,
      working_day_surcharge: b.working_day_surcharge,
      total_price:           b.total_price,
      payment_status:        b.payment_status,
      status:                b.status,
      license_type:          b.license_type,
      room_type:             b.room_type,
      block_name:            b.block_name,
      created_at:            b.created_at,
    }));

    const chartMap = {};
    revenueChart.forEach((r) => { chartMap[r.date] = r.revenue; });

    const chartData = [];
    for (let i = 6; i >= 0; i--) {
      const d   = new Date(now - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      chartData.push({
        label:   d.toLocaleDateString("en-IN", { weekday: "short" }),
        date:    key,
        revenue: parseFloat(chartMap[key] || 0),
      });
    }

    res.json({
      success: true,
      stats: {
        totalUsers,
        activeUsers:          activeUsers          || 0,
        totalRooms,
        activeRooms:          activeRooms          || 0,
        totalBookings,
        confirmedBookings,
        pendingBookings,
        cancelledBookings,
        totalRevenue:         parseFloat(revenueData  || 0),
        todayRevenue:         parseFloat(todayRevenue || 0),
        pendingPayments:      pendingPayments       || 0,
        failedPayments:       failedPayments        || 0,
        activeDatasetLocks:   activeDatasetLocks    || 0,
        pendingRegistrations: pendingRegistrations  || 0,
      },
      recentBookings: formattedBookings,
      revenueChart:   chartData,
    });
  } catch (err) {
    console.error("Dashboard counts error:", err);
    res.status(500).json({ success: false, message: "Failed to load dashboard data" });
  }
};

/* =====================================================
   GET /admin/notifications?limit=20
===================================================== */
export const getAdminNotifications = async (req, res) => {
  try {
    const { page, limit } = readPagination(req.query);
    const offset = (page - 1) * limit;

    const notifications = await Notification.findAll({
      order:  [["created_at", "DESC"]],
      limit,
      offset,
      include: [{ model: User, as: "user", attributes: ["name", "email", "phone", "company"] }],
    });

    const unreadCount = await Notification.count({ where: { is_read: false } });

    res.json({
      success: true,
      notifications: notifications.map((n) => ({
        id:         n.id,
        message:    n.message,
        type:       n.type || "GENERAL",
        is_read:    n.is_read,
        room_id:    n.room_id,
        user: n.user ? {
          name:    n.user.name,
          email:   n.user.email,
          phone:   n.user.phone,
          company: n.user.company,
        } : null,
        created_at: n.created_at,
      })),
      unreadCount,
    });
  } catch (err) {
    console.error("Notifications fetch error:", err);
    res.status(500).json({ success: false, message: "Failed to fetch notifications" });
  }
};

/* =====================================================
   PATCH /admin/notifications/:id/read
===================================================== */
export const markNotificationRead = async (req, res) => {
  try {
    if (!isPositiveInt(req.params.id)) {
      return res.status(400).json(validationError("id must be a positive integer"));
    }
    const notif = await Notification.findByPk(req.params.id);
    if (!notif) return res.status(404).json({ success: false, message: "Notification not found" });

    notif.is_read = true;
    await notif.save();

    res.json({ success: true });
  } catch (err) {
    console.error("Mark read error:", err);
    res.status(500).json({ success: false, message: "Failed to update notification" });
  }
};

/* =====================================================
   DELETE /admin/notifications/:id
===================================================== */
export const deleteNotification = async (req, res) => {
  try {
    if (!isPositiveInt(req.params.id)) {
      return res.status(400).json(validationError("id must be a positive integer"));
    }
    const notif = await Notification.findByPk(req.params.id);
    if (!notif) return res.status(404).json({ success: false, message: "Notification not found" });

    await notif.destroy();

    res.json({ success: true });
  } catch (err) {
    console.error("Delete notification error:", err);
    res.status(500).json({ success: false, message: "Failed to delete notification" });
  }
};

/* =====================================================
   PATCH /admin/notifications/:id/unread
===================================================== */
export const markNotificationUnread = async (req, res) => {
  try {
    if (!isPositiveInt(req.params.id)) {
      return res.status(400).json(validationError("id must be a positive integer"));
    }
    const notif = await Notification.findByPk(req.params.id);
    if (!notif) return res.status(404).json({ success: false, message: "Notification not found" });

    notif.is_read = false;
    await notif.save();

    res.json({ success: true });
  } catch (err) {
    console.error("Mark unread error:", err);
    res.status(500).json({ success: false, message: "Failed to update notification" });
  }
};

/* =====================================================
   PATCH /admin/notifications/read-all
===================================================== */
export const markAllNotificationsRead = async (req, res) => {
  try {
    await Notification.update({ is_read: true }, { where: { is_read: false } });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: "Failed to mark all as read" });
  }
};

/* =====================================================
   GET /admin/registrations?status=PENDING
===================================================== */
export const getPendingRegistrations = async (req, res) => {
  try {
    const { page, limit } = readPagination(req.query);
    const offset = (page - 1) * limit;

    const where = { approval_status: 'PENDING', is_active: false };

    // Optional ?country= filter (admins decide who is allowed in)
    const countrySupported = userLocationSchema.countrySupported;
    if (req.query.country !== undefined && req.query.country !== "") {
      if (!isOptionalBoundedString(req.query.country, 100)) {
        return res.status(400).json(validationError("country must be at most 100 characters"));
      }
      if (countrySupported) where.country = req.query.country;
    }

    const { count, rows } = await User.findAndCountAll({
      where,
      limit,
      offset,
      order:  [["created_at", "DESC"]],
      attributes: [
        "id", "name", "email", "phone", "company", "address",
        "city", "state", "pincode", ...(countrySupported ? ["country"] : []),
        "id_proof_type", "id_proof_number",
        "identity_certificate",
        "is_active", "approval_status", "created_at",
      ],
    });

    res.json({
      success: true,
      registrations: rows.map((row) => {
        const registration = row.toJSON();
        const certificateAvailable = Boolean(registration.identity_certificate);
        delete registration.identity_certificate;
        return { ...registration, certificate_available: certificateAvailable };
      }),
      pagination: { total: count, page, limit },
    });
  } catch (err) {
    console.error("Pending registrations error:", err);
    res.status(500).json({ success: false, message: "Failed to fetch registrations" });
  }
};

/* =====================================================
   GET /admin/registrations/:userId/certificate
===================================================== */
export const viewRegistrationCertificate = async (req, res) => {
  try {
    if (!isPositiveInt(req.params.userId)) {
      return res.status(400).json(validationError("userId must be a positive integer"));
    }
    const user = await User.findByPk(req.params.userId, {
      attributes: ["id", "identity_certificate"],
    });

    if (!user?.identity_certificate) {
      return res.status(404).json({ success: false, message: "Identity certificate not found" });
    }

    const certificateRoot = path.resolve("uploads", "identity_certificates");
    const certificatePath = path.resolve(user.identity_certificate);
    if (!certificatePath.startsWith(`${certificateRoot}${path.sep}`) || !fs.existsSync(certificatePath)) {
      return res.status(404).json({ success: false, message: "Identity certificate not found" });
    }

    res.setHeader("Content-Disposition", `inline; filename=\"identity-certificate-${user.id}${path.extname(certificatePath)}\"`);
    return res.sendFile(certificatePath);
  } catch (err) {
    console.error("View registration certificate error:", err);
    return res.status(500).json({ success: false, message: "Failed to open identity certificate" });
  }
};

/* =====================================================
   PATCH /admin/registrations/:userId/approve
===================================================== */
export const approveRegistration = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isPositiveInt(userId)) {
      return res.status(400).json(validationError("userId must be a positive integer"));
    }

    const user = await User.findByPk(userId);
    if (!user) {
      return res.status(404).json({ 
        success: false, 
        message: "User not found" 
      });
    }

    if (user.is_active) {
      return res.status(400).json({
        success: false,
        message: "User is already active",
      });
    }

    // Approve user
    user.is_active = true;
    user.approval_status = 'APPROVED';
    await user.save();

    // Create notification
    await Notification.create({
      user_id:   user.id,
      message:   `Welcome ${user.name}! Your account has been approved. You can now login to the NDR portal.`,
      type:      "SYSTEM",
      is_read:   false,
      is_active: true,
    });

    // Tell the applicant by email (non-blocking – approval already saved)
    sendRegistrationApprovedEmail({
      email:    user.email,
      name:     user.name,
      loginUrl: `${process.env.FRONTEND_URL || ""}/login`,
    }).catch((e) => console.error("Approval email error:", e));

    res.json({
      success: true,
      message: `${user.name}'s account has been approved successfully`,
    });
  } catch (err) {
    console.error("Approve registration error:", err);
    res.status(500).json({ success: false, message: "Failed to approve registration" });
  }
};

/* =====================================================
   PATCH /admin/registrations/:userId/reject
===================================================== */
export const rejectRegistration = async (req, res) => {
  let transaction = null;
  try {
    const { userId } = req.params;
    const { reason } = req.body;
    if (!isPositiveInt(userId)) {
      return res.status(400).json(validationError("userId must be a positive integer"));
    }
    if (!isOptionalBoundedString(reason, 500)) {
      return res.status(400).json(validationError("reason must be at most 500 characters"));
    }

    const user = await User.findByPk(userId);
    if (!user) {
      return res.status(404).json({ 
        success: false, 
        message: "User not found" 
      });
    }

    if (user.is_active) {
      return res.status(400).json({
        success: false,
        message: "Cannot reject an active user",
      });
    }

    const { email, name, identity_certificate: certificate } = user;

    // An account with booking/payment history (e.g. a previously active user
    // who was later deactivated) is never deleted – only marked rejected.
    const [bookingCount, paymentCount, lockCount] = await Promise.all([
      Booking.count({ where: { user_id: user.id } }),
      Payment.count({ where: { user_id: user.id } }),
      DatasetLock.count({ where: { user_id: user.id } }),
    ]);
    const canDelete = bookingCount + paymentCount + lockCount === 0;

    if (canDelete) {
      // Remove the request entirely so the applicant can register again with the same email
      transaction = await sequelize.transaction();
      await Notification.destroy({ where: { user_id: user.id }, transaction });
      await RegistrationOtp.destroy({ where: { email }, transaction });
      await user.destroy({ transaction });
      await transaction.commit();
      transaction = null;
      removeCertificateFile(certificate);
    } else {
      user.is_active = false;
      user.approval_status = 'REJECTED';
      await user.save();
    }

    sendRegistrationRejectedEmail({
      email,
      name,
      reason:      reason ? String(reason).trim() : "",
      registerUrl: `${process.env.FRONTEND_URL || ""}/Register`,
    }).catch((e) => console.error("Rejection email error:", e));

    res.json({
      success: true,
      removed: canDelete,
      message: canDelete
        ? `${name}'s registration has been rejected. They can register again with the same email.`
        : `${name}'s registration has been rejected`,
    });
  } catch (err) {
    if (transaction) await transaction.rollback().catch(() => {});
    console.error("Reject registration error:", err);
    res.status(500).json({ success: false, message: "Failed to reject registration" });
  }
};

// Deletes an uploaded identity certificate, only if it lives in the upload folder.
const removeCertificateFile = (storedPath) => {
  if (!storedPath) return;
  try {
    const certificateRoot = path.resolve("uploads", "identity_certificates");
    const certificatePath = path.resolve(storedPath);
    if (certificatePath.startsWith(`${certificateRoot}${path.sep}`) && fs.existsSync(certificatePath)) {
      fs.unlinkSync(certificatePath);
    }
  } catch (err) {
    console.error("Certificate cleanup error:", err);
  }
};

/* =====================================================
   GET /admin/bookings?status=PENDING&type=WEEKEND
===================================================== */
export const getAdminBookings = async (req, res) => {
  try {
    const { status, payment_status, room_id } = req.query;
    const { page, limit } = readPagination(req.query);
    const offset = (page - 1) * limit;

    if (status && !isInEnum(status, BOOKING_STATUSES)) {
      return res.status(400).json(validationError(`status must be one of: ${BOOKING_STATUSES.join(', ')}`));
    }
    if (payment_status && !isInEnum(payment_status, BOOKING_PAYMENT_STATUSES)) {
      return res.status(400).json(validationError(`payment_status must be one of: ${BOOKING_PAYMENT_STATUSES.join(', ')}`));
    }
    if (room_id && !isPositiveInt(room_id)) {
      return res.status(400).json(validationError("room_id must be a positive integer"));
    }

    const where = {};
    if (status)         where.status         = status;
    if (payment_status) where.payment_status = payment_status;
    if (room_id)        where.room_id        = room_id;

    const { count, rows } = await Booking.findAndCountAll({
      where,
      limit,
      offset,
      order:  [["created_at", "DESC"]],
      include: [
        { model: User, as: "user", attributes: ["name", "email", "phone"] },
        { model: Room, as: "room", attributes: ["title"] },
      ],
    });

    res.json({
      success: true,
      bookings: rows.map((b) => ({
        booking_id:            b.booking_id,
        userName:              b.user?.name  || "—",
        userEmail:             b.user?.email || "—",
        userPhone:             b.user?.phone || "—",
        roomTitle:             b.room?.title || "—",
        booking_type:          b.booking_type,
        start_datetime:        b.start_datetime,
        end_datetime:          b.end_datetime,
        working_days:          b.working_days,
        working_day_surcharge: b.working_day_surcharge,
        total_price:           b.total_price,
        weekend_notice:        b.weekend_notice,
        status:                b.status,
        payment_status:        b.payment_status,
        room_type:             b.room_type,
        license_type:          b.license_type,
        created_at:            b.created_at,
      })),
      pagination: { total: count, page, limit },
    });
  } catch (err) {
    console.error("Admin bookings error:", err);
    res.status(500).json({ success: false, message: "Failed to fetch bookings" });
  }
};

/* =====================================================
   PATCH /admin/bookings/:id/status
===================================================== */
export const updateBookingStatus = async (req, res) => {
  try {
    const { id }     = req.params;
    const { status } = req.body;

    if (!isNonEmptyString(id, 50)) {
      return res.status(400).json(validationError("id must be a valid booking id"));
    }

    const allowed = ["CONFIRMED", "CANCELLED", "PENDING", "COMPLETED"];
    if (!allowed.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed: ${allowed.join(", ")}`,
      });
    }

    const booking = await Booking.findOne({
      where: { booking_id: id },
      include: [
        { model: User, as: "user", attributes: ["name", "email"] },
        { model: Room, as: "room", attributes: ["title"] },
      ],
    });
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });

    const previousStatus = booking.status;
    booking.status = status;
    await booking.save();

    // A cancelled or completed booking must not keep its datasets locked.
    if ((status === "CANCELLED" || status === "COMPLETED") && previousStatus !== status) {
      await DatasetLock.update(
        { status: status === "CANCELLED" ? "RELEASED" : "EXPIRED", released_at: new Date() },
        { where: { booking_id: booking.booking_id, status: "ACTIVE" } }
      );
    }
    if (status === "CANCELLED" && previousStatus !== "CANCELLED" && booking.user?.email) {
      sendBookingCancellation({
        email:     booking.user.email,
        name:      booking.user.name,
        bookingId: booking.booking_id,
        room:      booking.room?.title || "",
      }).catch((e) => console.error("Cancellation email error:", e));
    }

    const startDate = new Date(booking.start_datetime).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
    const endDate = new Date(booking.end_datetime).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });

    const statusMessages = {
      CONFIRMED: ` Booking Confirmed! Your booking ${id} for ${booking.room?.title || "the room"} (${startDate} – ${endDate}) has been confirmed. Amount: ₹${Number(booking.total_price).toLocaleString("en-IN")}.`,
      CANCELLED: ` Booking Cancelled. Your booking ${id} for ${booking.room?.title || "the room"} (${startDate} – ${endDate}) has been cancelled by admin.`,
      COMPLETED: ` Booking Completed. Your booking ${id} for ${booking.room?.title || "the room"} has been marked as completed. Thank you!`,
      PENDING:   ` Your booking ${id} status has been updated to pending review.`,
    };

    await Notification.create({
      user_id:   booking.user_id,
      room_id:   booking.room_id,
      message:   statusMessages[status] || `Your booking ${id} has been ${status.toLowerCase()} by admin.`,
      type:      "BOOKING",
      is_read:   false,
      is_active: true,
    });

    res.json({ success: true, message: `Booking ${status.toLowerCase()} successfully` });
  } catch (err) {
    console.error("Status update error:", err);
    res.status(500).json({ success: false, message: "Failed to update booking status" });
  }
};

/** Optional ?from=YYYY-MM-DD&to=YYYY-MM-DD filter on created_at; `to` covers the whole day. */
const readDateRange = (query) => {
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const { from, to } = query;
  if (from && !DATE.test(from)) return { error: "from must be a date (YYYY-MM-DD)" };
  if (to && !DATE.test(to)) return { error: "to must be a date (YYYY-MM-DD)" };
  if (!from && !to) return {};
  const where = {};
  if (from) where[Op.gte] = new Date(`${from}T00:00:00`);
  if (to) where[Op.lte] = new Date(`${to}T23:59:59.999`);
  return { where };
};

/* =====================================================
   GET /admin/payment-stats
   Counts and amounts across every payment record.
===================================================== */
export const getPaymentStats = async (req, res) => {
  try {
    const rows = await Payment.findAll({
      attributes: [
        "status",
        [sequelize.fn("COUNT", sequelize.col("id")), "count"],
        [sequelize.fn("COALESCE", sequelize.fn("SUM", sequelize.col("amount")), 0), "amount"],
      ],
      group: ["status"],
      raw: true,
    });
    const by = Object.fromEntries(rows.map((r) => [r.status, { count: Number(r.count), amount: Number(r.amount) }]));
    const pick = (s) => by[s] || { count: 0, amount: 0 };

    res.json({
      success: true,
      stats: {
        total:        rows.reduce((n, r) => n + Number(r.count), 0),
        success:      pick("SUCCESS").count,
        failed:       pick("FAILED").count,
        pending:      pick("INITIATED").count,
        totalRevenue: pick("SUCCESS").amount,
        failedAmount: pick("FAILED").amount,
      },
    });
  } catch (err) {
    console.error("Payment stats error:", err);
    res.status(500).json({ success: false, message: "Failed to fetch payment stats" });
  }
};

/* =====================================================
   GET /admin/payments?status=FAILED&limit=10
===================================================== */
export const getAdminPayments = async (req, res) => {
  try {
    const { status } = req.query;
    const { page, limit } = readPagination(req.query);
    const offset = (page - 1) * limit;

    if (status && !isInEnum(status, PAYMENT_STATUSES)) {
      return res.status(400).json(validationError(`status must be one of: ${PAYMENT_STATUSES.join(', ')}`));
    }

    const where = {};
    if (status) where.status = status;

    const range = readDateRange(req.query);
    if (range.error) return res.status(400).json(validationError(range.error));
    if (range.where) where.created_at = range.where;

    const { count, rows } = await Payment.findAndCountAll({
      where,
      limit,
      offset,
      order:   [["created_at", "DESC"]],
      include: [{ model: User, as: "user", attributes: ["name", "email"] }],
    });

    const payments = await Promise.all(
      rows.map(async (p) => {
        const fail_count = await Payment.count({
          where: { booking_id: p.booking_id, status: "FAILED" },
        });
        return {
          order_id:   p.order_id,
          booking_id: p.booking_id,
          userName:   p.user?.name  || "—",
          userEmail:  p.user?.email || "—",
          amount:     p.amount,
          currency:   p.currency,
          status:     p.status,
          fail_count,
          created_at: p.created_at,
        };
      })
    );

    res.json({
      success: true,
      payments,
      pagination: { total: count, page, limit },
    });
  } catch (err) {
    console.error("Admin payments error:", err);
    res.status(500).json({ success: false, message: "Failed to fetch payments" });
  }
};

/* =====================================================
   POST /admin/payments/:order_id/retry
   Reopens a FAILED payment (status INITIATED) so the user can
   re-initiate payment from their Account page.
===================================================== */
export const retryPayment = async (req, res) => {
  try {
    const { order_id } = req.params;
    if (!isNonEmptyString(order_id, 100)) {
      return res.status(400).json(validationError("order_id must be a valid order id"));
    }
    const payment = await Payment.findOne({ where: { order_id } });

    if (!payment) {
      return res.status(404).json({ success: false, message: "Payment not found" });
    }
    if (payment.status !== "FAILED") {
      return res.status(400).json({ success: false, message: "Only FAILED payments can be retried" });
    }

    // payments.status only allows INITIATED / SUCCESS / FAILED. INITIATED takes the
    // record out of the failed list; transaction_status records why.
    await payment.update({ status: "INITIATED", transaction_status: "RETRY_ALLOWED_BY_ADMIN" });

    const booking = await Booking.findOne({ where: { booking_id: payment.booking_id } });
    if (booking) {
      await booking.update({ payment_status: "PENDING" });
    }

    res.json({ success: true, message: "Payment reopened — the user can now pay again from their account" });
  } catch (err) {
    console.error("Retry payment error:", err);
    res.status(500).json({ success: false, message: "Failed to retry payment" });
  }
};

/* =====================================================
   PATCH /admin/dataset-locks/:id/release
   Frees an ACTIVE lock before it expires.
===================================================== */
export const releaseDatasetLock = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isPositiveInt(id)) return res.status(400).json(validationError("id must be a positive integer"));

    const lock = await DatasetLock.findByPk(id);
    if (!lock) return res.status(404).json({ success: false, message: "Lock not found" });
    if (lock.status !== "ACTIVE") return res.status(400).json({ success: false, message: "Only active locks can be released" });

    await lock.update({ status: "RELEASED", released_at: new Date() });
    res.json({ success: true, message: "Dataset lock released" });
  } catch (err) {
    console.error("Release dataset lock error:", err);
    res.status(500).json({ success: false, message: "Failed to release dataset lock" });
  }
};

/* =====================================================
   GET /admin/dataset-locks
===================================================== */
export const getDatasetLocks = async (req, res) => {
  try {
    const status = req.query.status || "ACTIVE";
    const { page, limit } = readPagination(req.query);
    const offset = (page - 1) * limit;

    if (!isInEnum(status, DATASET_LOCK_STATUSES)) {
      return res.status(400).json(validationError(`status must be one of: ${DATASET_LOCK_STATUSES.join(', ')}`));
    }

    const where = { status };

    const { count, rows } = await DatasetLock.findAndCountAll({
      where,
      limit,
      offset,
      order:  [["locked_at", "DESC"]],
      include: [
        {
          model:   Booking,
          as:      "booking",
          include: [{ model: User, as: "user", attributes: ["name", "email"] }],
        },
      ],
    });

    res.json({
      success: true,
      locks: rows.map((l) => ({
        id:         l.id,
        dataset_id: l.dataset_id,
        booking_id: l.booking_id,
        user_id:    l.user_id,
        userName:   l.booking?.user?.name  || "—",
        userEmail:  l.booking?.user?.email || "—",
        locked_at:  l.locked_at,
        expires_at: l.expires_at,
        status:     l.status,
      })),
      pagination: { total: count, page, limit },
    });
  } catch (err) {
    console.error("Dataset locks error:", err);
    res.status(500).json({ success: false, message: "Failed to fetch dataset locks" });
  }
};
