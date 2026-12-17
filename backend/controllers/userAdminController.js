import sequelize from "../src/config/db.js";
import { userLocationSchema } from "../src/config/userLocationSchema.js";
import { clearActiveSession } from "../utils/sessionStore.js";
import { isPositiveInt, validationError } from "../utils/validators.js";

/**
 * GET ALL USERS (Admin)
 * /api/admin/users
 */
export const getAllUsersAdmin = async (req, res) => {
  try {
    const [rows] = await sequelize.query(`
      SELECT 
        id,
        name,
        email,
        phone,
        role,
        is_active,
        company,${userLocationSchema.countrySupported ? "\n        country," : ""}
        created_at
      FROM users
      ORDER BY id DESC
    `);

    //  Normalize – frontend expects is_active field
    const users = rows.map((u) => ({
      ...u,
      is_active: Boolean(u.is_active),
      //  Also provide status string for backward compatibility
      status: u.is_active ? "Active" : "Inactive",
    }));

    res.json({ success: true, users });
  } catch (error) {
    console.error("Get users error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch users", error: error.message });
  }
};

/**
 * UPDATE USER STATUS (active / blocked)
 * /api/admin/users/:id/status
 */
export const updateUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body; // expects "Active" or "Inactive"

    if (!isPositiveInt(id)) {
      return res.status(400).json(validationError("id must be a positive integer"));
    }
    if (status !== "Active" && status !== "Inactive") {
      return res.status(400).json(validationError('status must be "Active" or "Inactive"'));
    }
    if (status === "Inactive" && Number(id) === Number(req.user?.id)) {
      return res.status(400).json({ success: false, message: "You cannot deactivate your own admin account." });
    }

    const [found] = await sequelize.query("SELECT id, role FROM users WHERE id = ? LIMIT 1", { replacements: [id] });
    if (found.length === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    //  Map status string → is_active boolean
    const isActive = status === "Active" ? 1 : 0;

    //  Keep approval_status in sync with is_active so a user activated
    //  here isn't still blocked at login by a stale PENDING/REJECTED status.
    await sequelize.query(
      `UPDATE users
       SET is_active = ?,
           approval_status = CASE WHEN ? = 1 THEN 'APPROVED' ELSE approval_status END
       WHERE id = ?`,
      { replacements: [isActive, isActive, id] }
    );

    // A deactivated account is signed out at once, not when its token expires.
    if (!isActive) clearActiveSession(found[0].id, found[0].role || "USER");

    res.json({ success: true, message: "User status updated successfully" });
  } catch (error) {
    console.error("Update status error:", error);
    res.status(500).json({ success: false, message: "Failed to update status" });
  }
};