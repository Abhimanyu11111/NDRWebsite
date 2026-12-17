/**
 * Registration requests are stored as notifications of type 'REGISTRATION'
 * (see routes/authRoutes.js). Older databases were created with an ENUM that
 * lacks this value, and MySQL strict mode then rejects the insert, so every
 * new registration failed with a 500. Deploys only `git pull` + restart, so
 * this runs on every start, is idempotent and never throws.
 */
const NOTIFICATION_TYPES = ["BOOKING", "PAYMENT", "SYSTEM", "INFO", "GENERAL", "REGISTRATION"];

export const ensureNotificationTypeSchema = async (sequelize) => {
  try {
    const [rows] = await sequelize.query("SHOW COLUMNS FROM notifications LIKE 'type'");
    const columnType = String(rows[0]?.Type || "");
    if (!columnType.startsWith("enum(") || columnType.includes("'REGISTRATION'")) return;

    const values = NOTIFICATION_TYPES.map((v) => `'${v}'`).join(",");
    await sequelize.query(
      `ALTER TABLE notifications MODIFY COLUMN type ENUM(${values}) NULL DEFAULT 'GENERAL'`
    );
    console.log(" notifications.type now accepts REGISTRATION");
  } catch (error) {
    console.error(" notifications.type update failed – registrations will not be saved:", error.message);
  }
};
