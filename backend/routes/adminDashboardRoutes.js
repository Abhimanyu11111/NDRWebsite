import express from "express";
import {
  getDashboardCounts,
  getAdminNotifications,
  markNotificationRead,
  markNotificationUnread,
  markAllNotificationsRead,
  deleteNotification,
  getAdminBookings,
  updateBookingStatus,
  getAdminPayments,
  getPaymentStats,
  releaseDatasetLock,
  retryPayment,
  getDatasetLocks,
  getPendingRegistrations,
  viewRegistrationCertificate,
  approveRegistration,
  rejectRegistration,
} from "../controllers/adminDashboardController.js";
import { verifyAdmin } from "../middleware/adminAuth.js";

const router = express.Router();

// All admin dashboard routes protected
router.use(verifyAdmin);

// Dashboard
router.get("/counts", getDashboardCounts);

// Notifications
router.get("/notifications", getAdminNotifications);
router.patch("/notifications/read-all", markAllNotificationsRead);
router.patch("/notifications/:id/read", markNotificationRead);
router.patch("/notifications/:id/unread", markNotificationUnread);
router.delete("/notifications/:id", deleteNotification);

// Bookings
router.get("/bookings", getAdminBookings);
router.patch("/bookings/:id/status", updateBookingStatus);

// Payments
router.get("/payments", getAdminPayments);
router.get("/payment-stats", getPaymentStats);
router.post("/payments/:order_id/retry", retryPayment);

// Dataset locks
router.get("/dataset-locks", getDatasetLocks);
router.patch("/dataset-locks/:id/release", releaseDatasetLock);

// Registration Approvals
router.get("/registrations", getPendingRegistrations);
router.get("/registrations/:userId/certificate", viewRegistrationCertificate);
router.patch("/registrations/:userId/approve", approveRegistration);
router.patch("/registrations/:userId/reject", rejectRegistration);

export default router;
