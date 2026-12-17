import sequelize from "../src/config/db.js";
import Booking from "../models/Booking.js";
import DatasetLock from "../models/DatasetLock.js";
import Room from "../models/Room.js";
import User from "../models/User.js";
import Notification from "../models/Notification.js";
import Payment from "../models/Payment.js";
import { Op } from "sequelize";

import { generateBookingId } from "../utils/dateHelpers.js";
import { sendBookingConfirmation, sendBookingCancellation, sendSlotAvailableNotification } from "../src/services/emailService.js";

import {
  countWorkingDays,
  calcWorkingDaySurcharge,
} from "../utils/durationMap.js";
import {
  calculateRoomPrice,
  getBookingDurationLabel,
  resolveBookingWindow,
} from "../utils/bookingDuration.js";

import {
  violatesAdvanceRule,
  violatesMaxAdvanceRule,
  hasWeekendInRange,
  validateBookingRequest,
  getHolidaySet,
  GOVT_HOLIDAYS,
} from "../utils/bookingRules.js";
import {
  isPositiveInt,
  isOptionalBoundedString,
  validationError,
} from "../utils/validators.js";

const toIndiaDateKey = (value) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(value));

/* =====================================================
   DATASET LOCK HELPER
===================================================== */
const lockDatasetsForBooking = async (booking, transaction) => {
  let datasetIds = booking.data_catalogue;
  if (typeof datasetIds === "string") {
    try {
      datasetIds = JSON.parse(datasetIds);
    } catch {
      datasetIds = [];
    }
  }  
  if (!Array.isArray(datasetIds)) datasetIds = [];
  // Defense in depth: only ever lock well-formed, positive integer dataset
  // ids, even though createBooking already validates dataCatalogue up front.
  datasetIds = datasetIds.filter((id) => isPositiveInt(id));
  if (!datasetIds || datasetIds.length === 0) return;

  await DatasetLock.destroy({
    where: { booking_id: booking.booking_id, status: "ACTIVE" },
    transaction,
  });

  const locks = datasetIds.map((dataset_id) => ({
    dataset_id,
    booking_id: booking.booking_id,
    user_id:    booking.user_id,
    locked_at:  new Date(),
    expires_at: booking.end_datetime,
    status:     "ACTIVE",
  }));

  await DatasetLock.bulkCreate(locks, { transaction });
};

/* =====================================================
   CHECK AVAILABILITY
===================================================== */
export const checkAvailability = async (req, res) => {
  try {
    const { room_id, start_datetime, end_datetime, bookingType } = req.body;

    if (!room_id || !start_datetime || !end_datetime) {
      return res.status(400).json({
        success: false,
        message: "room_id, start_datetime and end_datetime are required",
      });
    }
    if (!isPositiveInt(room_id)) {
      return res.status(400).json(validationError("room_id must be a positive integer"));
    }

    const { start, end } = resolveBookingWindow({
      bookingType,
      startDatetime: start_datetime,
      endDatetime: end_datetime,
    });

    if (violatesAdvanceRule(start)) {
      return res.status(400).json({
        success: false,
        message: "Bookings must be made at least 3 days in advance",
      });
    }

    const conflict = await Booking.findOne({
      where: {
        room_id,
        status:         { [Op.in]: ["PENDING", "CONFIRMED"] },
        start_datetime: { [Op.lt]: end },
        end_datetime:   { [Op.gt]: start },
      },
    });

    res.json({ success: true, available: !conflict });
  } catch (err) {
    console.error("Availability error:", err);
    if (err.code === "INVALID_BOOKING_WINDOW") {
      return res.status(400).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: "Failed to check availability" });
  }
};

/* =====================================================
   BOOKING PREVIEW
===================================================== */
export const getBookingPreview = async (req, res) => {
  try {
    const { room_id, start_datetime, end_datetime, bookingType } = req.body;

    if (!room_id || !start_datetime || !end_datetime) {
      return res.status(400).json({ success: false, message: "room_id, start_datetime, and end_datetime are required" });
    }
    if (!isPositiveInt(room_id)) {
      return res.status(400).json(validationError("room_id must be a positive integer"));
    }

    const room = await Room.findByPk(room_id);
    if (!room || !room.is_active) return res.status(404).json({ success: false, message: "Room not found" });

    const window = resolveBookingWindow({
      bookingType,
      startDatetime: start_datetime,
      endDatetime: end_datetime,
    });
    const { start, end, durationMinutes } = window;

    const holidaySet          = await getHolidaySet();
    const workingDays         = countWorkingDays(start, end, holidaySet);
    const workingDaySurcharge = calcWorkingDaySurcharge(workingDays);
    const roomPrice           = calculateRoomPrice({ ...window, room });
    const estimatedTotal      = roomPrice + workingDaySurcharge;

    const { valid, errors } = await validateBookingRequest({ startDatetime: start });

    res.json({
      success: true,
      preview: {
        room: room.title,
        start,
        end,
        durationMinutes,
        bookingType: window.bookingType,
        durationLabel: getBookingDurationLabel(window.bookingType, durationMinutes),
        hasWeekend:         hasWeekendInRange(start, end),
        violatesAdvance:    violatesAdvanceRule(start),
        violatesMaxAdvance: violatesMaxAdvanceRule(start),
        workingDays,
        pricing: {
          roomPrice:           roomPrice.toFixed(2),
          workingDaySurcharge: workingDaySurcharge.toFixed(2),
          estimatedTotal:      estimatedTotal.toFixed(2),
        },
        validationWarnings: valid ? [] : errors,
      },
    });
  } catch (err) {
    console.error("Preview error:", err);
    if (err.code === "INVALID_BOOKING_WINDOW") {
      return res.status(400).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: "Failed to generate booking preview" });
  }
};

/* =====================================================
   CREATE BOOKING
===================================================== */
export const createBooking = async (req, res) => {
  const t = await sequelize.transaction();

  try {
    const userId = req.user.id;
    const {
      room_id,
      bookingType,
      start_datetime,
      end_datetime,
      dataCatalogue,
      weekendNotice,
      license_type,
      room_type,
      block_name,
      data_category,
      data_subcategory,
      data_requirements,
    } = req.body;

    if (!room_id || !start_datetime || !end_datetime) {
      await t.rollback();
      return res.status(400).json({ success: false, message: "room_id, start_datetime, and end_datetime are required" });
    }
    if (!isPositiveInt(room_id)) {
      await t.rollback();
      return res.status(400).json(validationError("room_id must be a positive integer"));
    }
    if (dataCatalogue !== undefined && dataCatalogue !== null &&
        !(Array.isArray(dataCatalogue) && dataCatalogue.every((id) => isPositiveInt(id)))) {
      await t.rollback();
      return res.status(400).json(validationError("dataCatalogue must be an array of positive integer dataset ids"));
    }
    for (const [field, maxLen] of [
      ["weekendNotice", 2000], ["license_type", 100], ["room_type", 50],
      ["block_name", 255], ["data_category", 100], ["data_subcategory", 100],
      ["data_requirements", 2000],
    ]) {
      if (!isOptionalBoundedString(req.body[field], maxLen)) {
        await t.rollback();
        return res.status(400).json(validationError(`${field} must be at most ${maxLen} characters`));
      }
    }

    // Validate
    const { valid, errors } = await validateBookingRequest({
      startDatetime: new Date(start_datetime),
    });

    if (!valid) {
      await t.rollback();
      return res.status(400).json({ success: false, message: errors[0], errors });
    }

    const [user, room] = await Promise.all([
      User.findByPk(userId),
      Room.findByPk(room_id, { lock: t.LOCK.UPDATE, transaction: t }),
    ]);

    if (!user || !room) {
      await t.rollback();
      return res.status(404).json({ success: false, message: "User or Room not found" });
    }
    if (!room.is_active) {
      await t.rollback();
      return res.status(400).json({ success: false, message: "This room is not open for booking." });
    }

    let window;
    try {
      window = resolveBookingWindow({
        bookingType,
        startDatetime: start_datetime,
        endDatetime: end_datetime,
      });
    } catch (validationError) {
      await t.rollback();
      return res.status(400).json({ success: false, message: validationError.message });
    }
    const { start, end, durationMinutes } = window;

    const hasWeekend = hasWeekendInRange(start, end);
    if (hasWeekend && !weekendNotice) {
      await t.rollback();
      return res.status(400).json({
        success: false,
        message: "Weekend booking requires advance notice. Please fill the Weekend Notice field.",
      });
    }

    // Release this user's own unpaid holds on the same slot. Otherwise a retry
    // after an abandoned/failed payment is blocked by their own PENDING booking
    // until the expiry cron runs. If a payment for the released hold still
    // succeeds later, confirmBookingAfterPayment re-checks the slot.
    await Booking.update(
      { status: "CANCELLED" },
      {
        where: {
          user_id:        userId,
          room_id,
          status:         "PENDING",
          payment_status: { [Op.ne]: "SUCCESS" },
          start_datetime: { [Op.lt]: end },
          end_datetime:   { [Op.gt]: start },
        },
        transaction: t,
      }
    );

    // Conflict check
    const conflict = await Booking.findOne({
      where: {
        room_id,
        status:         { [Op.in]: ["PENDING", "CONFIRMED"] },
        start_datetime: { [Op.lt]: end },
        end_datetime:   { [Op.gt]: start },
      },
      lock: t.LOCK.UPDATE,
      transaction: t,
    });

    if (conflict) {
      await t.rollback();
      return res.status(409).json({ success: false, message: "This time slot is already booked" });
    }

    // Pricing
    const holidaySet          = await getHolidaySet();
    const workingDays         = countWorkingDays(start, end, holidaySet);
    const workingDaySurcharge = calcWorkingDaySurcharge(workingDays);
    const roomPrice           = calculateRoomPrice({ ...window, room });
    const totalPrice          = roomPrice + workingDaySurcharge;
    const finalStatus         = "PENDING";

    if (!(roomPrice > 0)) {
      await t.rollback();
      return res.status(400).json({
        success: false,
        message: "Pricing is not configured for this room. Please contact support.",
      });
    }

    const booking = await Booking.create(
      {
        booking_id:            generateBookingId(),
        user_id:               userId,
        room_id,
        booking_type:          window.bookingType,
        start_datetime:        start,
        end_datetime:          end,
        duration_minutes:      durationMinutes,
        data_catalogue:        dataCatalogue || [],
        weekend_notice:        weekendNotice || null,
        working_days:          workingDays,
        working_day_surcharge: workingDaySurcharge,
        room_price:            roomPrice,
        total_price:           totalPrice,
        status:                finalStatus,
        license_type:          license_type || null,
        room_type:             room_type || null,
        block_name:            block_name || null,
        data_category:         data_category || null,
        data_subcategory:      data_subcategory || null,
        data_requirements:     data_requirements || null,
      },
      { transaction: t }
    );

    await t.commit();

    sendBookingConfirmation({
      email:     user.email,
      name:      user.name,
      bookingId: booking.booking_id,
      room:      room.title,
      startDate: start.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      endDate:   end.toLocaleString("en-IN",   { timeZone: "Asia/Kolkata" }),
      durationLabel: getBookingDurationLabel(window.bookingType, durationMinutes),
      totalPrice,
    }).catch((e) => console.error("Email error:", e));

    res.status(201).json({
      success:    true,
      booking_id: booking.booking_id,
      status:     booking.status,
      totalPrice,
      workingDays,
      workingDaySurcharge,
      message: "Booking created. Please complete payment within 15 minutes to confirm it.",
    });
  } catch (err) {
    await t.rollback();
    console.error("Create booking error:", err);
    res.status(500).json({ success: false, message: "Booking failed" });
  }
};

/* =====================================================
   USER BOOKINGS
===================================================== */
export const getUserBookings = async (req, res) => {
  try {
    const userId   = req.user.id;
    const bookings = await Booking.findAll({
      where:   { user_id: userId },
      include: [{ model: Room, as: "room" }],
      order:   [["created_at", "DESC"]],
    });
    res.json({ success: true, bookings });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Failed to fetch bookings" });
  }
};

/* =====================================================
   ADMIN BOOKING DETAILS
===================================================== */
export const getAdminBookingDetails = async (req, res) => {
  try {
    const { booking_id } = req.params;

    const booking = await Booking.findOne({
      where: { booking_id },
      include: [
        {
          model: User,
          as: "user",
          attributes: [
            "id",
            "name",
            "email",
            "phone",
            "company",
            "role",
            "is_active",
            "created_at",
          ],
        },
        {
          model: Room,
          as: "room",
          attributes: [
            "id",
            "title",
            "description",
            "capacity",
            "hourly_rate",
            "half_day_rate",
            "full_day_rate",
            "license_type",
            "room_type",
            "is_active",
          ],
        },
        {
          model: DatasetLock,
          as: "datasetLocks",
          required: false,
        },
      ],
      order: [["created_at", "DESC"]],
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    const payments = await Payment.findAll({
      where: { booking_id },
      order: [["created_at", "DESC"]],
    });

    const latestPayment = payments[0] || null;

    return res.json({
      success: true,
      booking: {
        id: booking.id,
        booking_id: booking.booking_id,
        booking_type: booking.booking_type,
        status: booking.status,
        payment_status: booking.payment_status,
        payment_id: booking.payment_id,
        dataset_locked: booking.dataset_locked,
        first_accessed_at: booking.first_accessed_at,
        access_suspended: booking.access_suspended,
        start_datetime: booking.start_datetime,
        end_datetime: booking.end_datetime,
        duration_minutes: booking.duration_minutes,
        working_days: booking.working_days,
        working_day_surcharge: booking.working_day_surcharge,
        room_price: booking.room_price,
        data_price: booking.data_price,
        discount_amount: booking.discount_amount,
        total_price: booking.total_price,
        weekend_notice: booking.weekend_notice,
        data_catalogue: booking.data_catalogue || [],
        data_category: booking.data_category,
        data_subcategory: booking.data_subcategory,
        data_requirements: booking.data_requirements,
        license_type: booking.license_type,
        room_type: booking.room_type,
        block_name: booking.block_name,
        created_at: booking.created_at,
        updated_at: booking.updated_at,
        user: booking.user,
        room: booking.room,
        datasetLocks: booking.datasetLocks || [],
        payments,
        latestPayment,
      },
    });
  } catch (err) {
    console.error("Admin booking details error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch booking details",
    });
  }
};

/* =====================================================
   CALENDAR BOOKINGS
===================================================== */
export const getBookingCalendar = async (req, res) => {
  try {
    const { room_id } = req.query;
    if (!room_id) {
      return res.status(400).json({ success: false, message: "room_id is required" });
    }
    if (!isPositiveInt(room_id)) {
      return res.status(400).json(validationError("room_id must be a positive integer"));
    }

    // Any logged-in user can read this, so expose only what the calendar needs
    // (no user details) and skip bookings that have already ended.
    const bookings = await Booking.findAll({
      where: {
        room_id,
        status:       { [Op.in]: ["PENDING", "CONFIRMED"] },
        end_datetime: { [Op.gt]: new Date() },
      },
      attributes: ["start_datetime", "end_datetime", "status", "booking_type"],
      order:   [["start_datetime", "ASC"]],
    });

    res.json({ success: true, bookings });
  } catch (err) {
    console.error("Calendar error:", err);
    res.status(500).json({ success: false, message: "Failed to load calendar" });
  }
};

/* =====================================================
   HOLIDAYS (single source for the frontend calendars)
===================================================== */
export const getHolidays = (req, res) => {
  res.json({ success: true, holidays: GOVT_HOLIDAYS });
};

/* =====================================================
   CANCEL BOOKING
===================================================== */
export const cancelBooking = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { booking_id } = req.params;
    const userId = req.user.id;

    // Defense in depth: scope to the owning user even though the route
    // already enforces this via requireBookingOwnership middleware.
    const booking = await Booking.findOne({
      where:   { booking_id, user_id: userId },
      include: [{ model: Room, as: "room" }],
      lock:    t.LOCK.UPDATE,
      transaction: t,
    });

    if (!booking) {
      await t.rollback();
      return res.status(404).json({ success: false, message: "Booking not found" });
    }

    if (!["PENDING", "CONFIRMED"].includes(booking.status)) {
      await t.rollback();
      return res.status(409).json({ success: false, message: `Booking is already ${booking.status.toLowerCase()} and cannot be cancelled.` });
    }

    await DatasetLock.update(
      { status: "RELEASED", released_at: new Date() },
      { where: { booking_id, status: "ACTIVE" }, transaction: t }
    );

    booking.status = "CANCELLED";
    await booking.save({ transaction: t });
    await t.commit();

    const owner = await User.findByPk(booking.user_id, { attributes: ["email", "name"] });
    if (owner) {
      sendBookingCancellation({
        email:     owner.email,
        name:      owner.name,
        bookingId: booking.booking_id,
        room:      booking.room?.title || "",
      }).catch((e) => console.error("Cancellation email error:", e));
    }

    // Only "notify me" subscriptions (they carry a date range) whose dates
    // overlap the freed slot – not every notification that mentions this room.
    const freedFrom = toIndiaDateKey(booking.start_datetime);
    const freedTo   = toIndiaDateKey(new Date(new Date(booking.end_datetime).getTime() - 1));
    const notifications = await Notification.findAll({
      where: {
        room_id:    booking.room_id,
        is_active:  true,
        user_id:    { [Op.ne]: booking.user_id },
        start_date: { [Op.ne]: null, [Op.lte]: freedTo },
        end_date:   { [Op.ne]: null, [Op.gte]: freedFrom },
      },
      include: [{ model: User, as: "user" }],
    });

    for (const n of notifications) {
      await sendSlotAvailableNotification({
        email: n.user.email,
        name:  n.user.name,
        room:  booking.room.title,
        startDate: new Date(booking.start_datetime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
        endDate:   new Date(booking.end_datetime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      }).catch((e) => console.error("Notification email error:", e));
      n.is_active = false;
      await n.save();
    }

    res.json({ success: true, message: "Booking cancelled successfully" });
  } catch (err) {
    await t.rollback();
    console.error("Cancel error:", err);
    res.status(500).json({ success: false, message: "Cancel failed" });
  }
};

/* =====================================================
   CONFIRM BOOKING AFTER PAYMENT
===================================================== */
export const confirmBookingAfterPayment = async (bookingId, transaction) => {
  const existing = await Booking.findOne({
    where: { booking_id: bookingId },
    attributes: ["room_id"],
    transaction,
  });
  if (!existing) throw new Error(`Booking ${bookingId} not found`);

  // Lock the room first (same order as createBooking) so a concurrent booking
  // for this room can't slip in while we decide.
  await Room.findByPk(existing.room_id, { lock: transaction.LOCK.UPDATE, transaction });

  const booking = await Booking.findOne({
    where: { booking_id: bookingId },
    lock:  transaction.LOCK.UPDATE,
    transaction,
  });

  // Another order already paid for this booking: this payment is a duplicate.
  // Checked under the booking lock so two concurrent callbacks can't both win.
  if (booking.payment_status === "SUCCESS") return { booking, alreadyPaid: true };

  // Idempotency: skip only if fully confirmed AND datasets already locked
  if (booking.status === "CONFIRMED" && booking.dataset_locked) return { booking, alreadyPaid: false };

  // The hold may have expired (or been released) while the user was on the
  // payment gateway. Only revive it if the slot is still free and not over.
  if (booking.status !== "PENDING" && booking.status !== "CONFIRMED") {
    const conflict = await Booking.findOne({
      where: {
        id:             { [Op.ne]: booking.id },
        room_id:        booking.room_id,
        status:         { [Op.in]: ["PENDING", "CONFIRMED"] },
        start_datetime: { [Op.lt]: booking.end_datetime },
        end_datetime:   { [Op.gt]: booking.start_datetime },
      },
      transaction,
    });

    if (conflict || new Date(booking.end_datetime) <= new Date()) {
      const error = new Error(`Slot for booking ${bookingId} is no longer available`);
      error.code = "SLOT_UNAVAILABLE";
      throw error;
    }
  }

  booking.status         = "CONFIRMED";
  booking.payment_status = "SUCCESS";
  booking.dataset_locked = true;
  await booking.save({ transaction });

  await lockDatasetsForBooking(booking, transaction);
  return { booking, alreadyPaid: false };
};


/**
 * Get booking statistics for user's My Account page
 */
export const getUserBookingStats = async (req, res) => {
  try {
    const userId = req.user.id; // From auth middleware

    const bookings = await Booking.findAll({
      where: { user_id: userId },
      include: [
        {
          model: Room,
          as: 'room',
          attributes: ['title', 'room_type']
        }
      ],
      order: [['created_at', 'DESC']]
    });

    // Calculate total days booked
    const totalDays = bookings.reduce((sum, booking) => {
      return sum + booking.working_days;
    }, 0);

    // Group by status
    const stats = {
      total_bookings: bookings.length,
      total_days_booked: totalDays,
      pending: bookings.filter(b => b.status === 'PENDING').length,
      confirmed: bookings.filter(b => b.status === 'CONFIRMED').length,
      completed: bookings.filter(b => b.status === 'COMPLETED').length,
      cancelled: bookings.filter(b => b.status === 'CANCELLED').length,
      recent_bookings: bookings.slice(0, 5) // Last 5 bookings
    };

    res.status(200).json({
      success: true,
      stats
    });
  } catch (error) {
    console.error('Get user booking stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch booking statistics'
    });
  }
};
