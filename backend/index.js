import "./src/config/env.js";

import express from "express";
import cors from "cors";
import { express as useragentMiddleware } from "express-useragent";
import {
  blockUnsafeMethods,
  corsOptions,
  rejectRequestSmuggling,
  requireHttpsInProduction,
  securityHeaders,
  shouldBypassCors,
  validateRequestPayload,
} from "./middleware/security.js";
import { rateLimit } from "./middleware/rateLimit.js";

import { startBookingExpiryCron } from "./cron/bookingExpiryCron.js";
import sequelize from "./src/config/db.js";
import { ensureUserLocationSchema } from "./src/config/userLocationSchema.js";
import { ensureNotificationTypeSchema } from "./src/config/notificationTypeSchema.js";
import './models/associations.js';

// ROUTES
import roomRoutes from "./routes/roomRoutes.js";
import slotRoutes from "./routes/slotRoutes.js";
import bookingRoutes from "./routes/bookingRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import roomAdminRoutes from "./routes/roomAdminRoutes.js";
import slotAdminRoutes from "./routes/slotAdminRoutes.js";
import userAdminRoutes from "./routes/userAdminRoutes.js";
import adminDashboardRoutes from "./routes/adminDashboardRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import paymentRoutes from './routes/paymentRoutes.js';
import userRoutes from './routes/userRoutes.js';
import blockRoutes from './routes/blockRoutes.js'; 

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.API_RATE_LIMIT_PER_MINUTE || 120),
  keyPrefix: "api",
  includeEmail: false,
  message: "Too many requests. Please slow down and try again shortly.",
});

// Short-window burst guard — catches rapid request flooding (scripted
// hammering / DoS-style bursts) that a per-minute window alone is too
// coarse to stop quickly.
const burstLimiter = rateLimit({
  windowMs: 10 * 1000,
  max: Number(process.env.API_BURST_LIMIT_PER_10S || 30),
  keyPrefix: "burst",
  includeEmail: false,
  message: "Too many requests in a short period. Please slow down.",
});

// MIDDLEWARES
app.use(requireHttpsInProduction);
app.use(rejectRequestSmuggling);
app.use(blockUnsafeMethods);
app.use(securityHeaders);
const corsMiddleware = cors(corsOptions);
app.use((req, res, next) => {
  if (shouldBypassCors(req)) return next();
  return corsMiddleware(req, res, (err) => {
    // A refused origin is a client error, not a server fault.
    if (err) return res.status(403).json({ success: false, message: "Origin not allowed" });
    next();
  });
});
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(validateRequestPayload);
app.use(useragentMiddleware());

// Invoices (backend/invoices) hold customer names and emails, so they are
// deliberately not served as public static files.

// API ROUTES
app.use("/api", burstLimiter, apiLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/rooms", roomRoutes);
app.use("/api/slots", slotRoutes);
app.use("/api/booking", bookingRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/admin/rooms", roomAdminRoutes);
app.use("/api/admin/slots", slotAdminRoutes);
app.use("/api/admin/dashboard", adminDashboardRoutes);
app.use("/api", userAdminRoutes);
app.use('/api/user', userRoutes);
app.use('/api/blocks', blockRoutes);

// 404 — generic message, no stack/route fingerprinting details
app.use((req, res) => {
  res.status(404).json({ success: false, message: "Not found" });
});

// Global error handler — never leak stack traces or framework/version info
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ success: false, message: "Internal server error" });
});

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await sequelize.authenticate();
    console.log(" Database connected successfully");

    await sequelize.sync();
    console.log(" Models synced successfully");

    // Must run before serving requests: adds users.country / widens pincode
    await ensureUserLocationSchema(sequelize);
    await ensureNotificationTypeSchema(sequelize);

    // Start cron job
    startBookingExpiryCron();
    console.log(" Booking expiry cron started");

    app.listen(PORT, () => {
      console.log(` Server running on http://localhost:${PORT}`);
      // Links in every email (sign in, password reset, booking) are built from FRONTEND_URL.
      const frontendUrl = String(process.env.FRONTEND_URL || "").trim();
      if (!frontendUrl || /localhost|127\.0\.0\.1/i.test(frontendUrl)) {
        const level = process.env.NODE_ENV === "production" ? "error" : "warn";
        console[level](
          ` FRONTEND_URL is "${frontendUrl || "(not set)"}". Links in emails will point here.` +
          " Set FRONTEND_URL to the live site address (for example https://your-domain) on the server."
        );
      }

      // Say which payment gateway is in use, so a server left on the test gateway is noticed.
      const liveGateway = process.env.CCAVENUE_ENV === "production";
      console.log(` Payment gateway: CCAvenue ${liveGateway ? "LIVE (secure.ccavenue.com)" : "TEST (test.ccavenue.com)"}`);
      const callbackUrl = String(process.env.CCAVENUE_REDIRECT_URL || process.env.CCA_REDIRECT_URL || "");
      if (liveGateway && !/^https:\/\//i.test(callbackUrl)) {
        console.error(
          " CCA_REDIRECT_URL must be the live https address of /api/payment/callback" +
          " (for example https://your-domain/api/payment/callback); payments cannot complete otherwise."
        );
      }
    });
  } catch (error) {
    console.error(" Unable to start server:", error);
    process.exit(1);
  }
};

startServer();
