
// src/controllers/adminController.js

import pool from "../db.js";
import { sendGmailEmail } from "../utils/gmailClient.js";

/* ================================
   GET PENDING USERS
================================ */
export const getPendingUsers = async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT id, name, email, phone, created_at
      FROM users
      WHERE is_approved = FALSE
      ORDER BY created_at DESC
    `);

    return res.json(rows);
  } catch (err) {
    console.error("getPendingUsers error:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ================================
   APPROVE USER
================================ */
export const approveUser = async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Check whether user exists
    const userRes = await pool.query(
      `SELECT id, name, email, is_approved
       FROM users
       WHERE id = $1`,
      [id]
    );

    if (userRes.rowCount === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = userRes.rows[0];

    // 2. Prevent double approval
    if (user.is_approved) {
      return res.status(400).json({
        message: "User already approved",
      });
    }

    // 3. Update approval status
    await pool.query(
      `
      UPDATE users
      SET is_approved = TRUE
      WHERE id = $1
      `,
      [id]
    );

    // 4. Send approval email using Gmail API
    try {
      await sendGmailEmail({
        to: user.email,
        subject: "Your account has been approved",
        html: `
          <div style="
            font-family:Arial,sans-serif;
            max-width:600px;
            margin:auto;
            padding:24px;
            border:1px solid #e5e7eb;
            border-radius:10px;
          ">
            <h2 style="color:#16a34a;">
              Account Approved
            </h2>

            <p>Hello <b>${user.name}</b>,</p>

            <p>
              Your account has been approved by the admin.
            </p>

            <p>
              You can now log in after verifying your email.
            </p>

            <br/>

            <p>
              Regards,<br/>
              Admin<br/>
              Marketing Platform
            </p>
          </div>
        `,
        text: `
Hello ${user.name},

Your account has been approved by the admin.

You can now log in after verifying your email.

Regards,
Admin
Marketing Platform
        `,
      });

      console.log("Account approval email sent:", user.email);

    } catch (emailError) {
      // Account remains approved even if email delivery fails.
      console.error(
        "Account approved, but approval email failed:",
        emailError.message
      );

      return res.status(200).json({
        message:
          "User approved successfully, but the notification email could not be sent.",
        emailSent: false,
      });
    }

    return res.json({
      message: "User approved successfully",
      emailSent: true,
    });

  } catch (err) {
    console.error("approveUser error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

/* ================================
   REJECT USER
================================ */
export const rejectUser = async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Check whether user exists
    const userRes = await pool.query(
      "SELECT id FROM users WHERE id = $1",
      [id]
    );

    if (userRes.rowCount === 0) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    // 2. Soft reject
    await pool.query(
      `
      UPDATE users
      SET is_approved = FALSE
      WHERE id = $1
      `,
      [id]
    );

    return res.json({
      message: "User rejected successfully",
    });

  } catch (err) {
    console.error("rejectUser error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};
({ message: "Server error" });
  }
};
