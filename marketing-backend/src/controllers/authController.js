import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { Resend } from "resend";
import pool from "../db.js";
import { sendAdminApprovalMail } from "../utils/sendAdminApprovalMail.js";

const JWT_SECRET = process.env.JWT_SECRET || "supersecretkey";

/* ======================================================
   📧 RESEND CLIENT
====================================================== */
const resend = new Resend(process.env.RESEND_API_KEY);
const FROM_EMAIL = process.env.FROM_EMAIL;

/* ======================================================
   REGISTER (STEP 1)
====================================================== */
export const registerUser = async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;

    if (!name?.trim() || !email?.trim() || !password?.trim()) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existing = await pool.query(
      "SELECT id FROM users WHERE email=$1",
      [normalizedEmail]
    );

    if (existing.rowCount > 0) {
      return res.status(400).json({ message: "Email already registered" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const emailVerifyToken = crypto.randomBytes(32).toString("hex");

    const result = await pool.query(
      `
      INSERT INTO users
        (name, email, password, phone, role, is_email_verified, is_approved, email_verify_token)
      VALUES
        ($1,$2,$3,$4,'user',FALSE,FALSE,$5)
      RETURNING id
      `,
      [name.trim(), normalizedEmail, hashedPassword, phone || null, emailVerifyToken]
    );

    const verifyLink = `${process.env.FRONTEND_URL}/verify-email/${emailVerifyToken}`;

console.log("Verification link:", verifyLink);

const verificationResult = await resend.emails.send({
  from: FROM_EMAIL,
  to: normalizedEmail,
  subject: "Verify your email - Marketing App",
  html: `
    <div style="font-family:Arial,sans-serif;padding:24px;">
      <h2>Email Verification</h2>
      <p>Hello <b>${name}</b>,</p>
      <p>Thank you for registering with Marketing App.</p>
      <p>Please click below to verify your email address.</p>

      <a href="${verifyLink}"
         style="display:inline-block;padding:12px 20px;
         background:#16a34a;color:white;text-decoration:none;
         border-radius:6px;">
         Verify My Email
      </a>

      <p style="margin-top:20px;">
        Admin approval is also required before you can log in.
      </p>
    </div>
  `,
});

console.log(
  "Verification email response:",
  JSON.stringify(verificationResult, null, 2)
);

if (verificationResult.error) {
  console.error("Verification email failed:", verificationResult.error);
  throw new Error("Failed to send verification email");
}

    /* 📩 NOTIFY ADMIN */
    await sendAdminApprovalMail({
      id: result.rows[0].id,
      name,
      email: normalizedEmail,
      phone,
    });

    res.status(201).json({
      message:
        "Registration successful. Please verify your email and wait for admin approval.",
    });
  } catch (err) {
    console.error("❌ Register error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* ======================================================
   EMAIL VERIFICATION (STEP 2)
====================================================== */
export const verifyEmail = async (req, res) => {
  try {
    const { token } = req.params;

    const userRes = await pool.query(
      "SELECT id FROM users WHERE email_verify_token=$1",
      [token]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({ message: "Invalid verification link" });
    }

    await pool.query(
      `
      UPDATE users
      SET is_email_verified=TRUE,
          email_verify_token=NULL
      WHERE email_verify_token=$1
      `,
      [token]
    );

    res.json({
      message: "Email verified successfully. Please wait for admin approval.",
    });
  } catch (err) {
    console.error("❌ Verify email error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* ======================================================
   LOGIN (STEP 4)
====================================================== */
export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email?.trim() || !password?.trim()) {
      return res.status(400).json({ message: "Email & password required" });
    }

    const userRes = await pool.query(
      "SELECT * FROM users WHERE email=$1",
      [email.toLowerCase().trim()]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({ message: "User not found" });
    }

    const user = userRes.rows[0];

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    if (!user.is_email_verified) {
      return res.status(403).json({
        message: "Please verify your email before logging in",
      });
    }

    if (!user.is_approved) {
      return res.status(403).json({
        message: "Your account is pending admin approval",
      });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("❌ Login error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* ======================================================
   FORGOT PASSWORD  (SOLUTION B – EmailJS)
====================================================== */
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const normalizedEmail = email?.toLowerCase().trim();

    if (!normalizedEmail) {
      return res.status(400).json({ message: "Email is required" });
    }

    const userRes = await pool.query(
      "SELECT id, name FROM users WHERE email=$1",
      [normalizedEmail]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({ message: "User not found" });
    }

    const user = userRes.rows[0];

    // 1️⃣ Generate secure reset token
    const resetToken = crypto.randomBytes(32).toString("hex");
    const expiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // 2️⃣ Store token & expiry
    await pool.query(
      "UPDATE users SET reset_token=$1, reset_token_expiry=$2 WHERE id=$3",
      [resetToken, expiry, user.id]
    );

    // 3️⃣ Build reset link (frontend page)
    const resetLink = `${process.env.FRONTEND_URL}/reset-password/${resetToken}`;

    // ❌ DO NOT SEND EMAIL HERE
    // ✅ FRONTEND (EmailJS) WILL SEND IT

    // 4️⃣ Return link to frontend
    res.json({
      resetLink,
      name: user.name,
    });

  } catch (err) {
    console.error("❌ Forgot password error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


/* ======================================================
   RESET PASSWORD
====================================================== */
export const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    const userRes = await pool.query(
      "SELECT id FROM users WHERE reset_token=$1 AND reset_token_expiry > NOW()",
      [token]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({ message: "Invalid or expired token" });
    }

    const hashed = await bcrypt.hash(newPassword, 10);

    await pool.query(
      `
      UPDATE users
      SET password=$1, reset_token=NULL, reset_token_expiry=NULL
      WHERE id=$2
      `,
      [hashed, userRes.rows[0].id]
    );

    res.json({ message: "Password reset successful" });
  } catch (err) {
    console.error("❌ Reset password error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* ======================================================
   🔁 RESEND EMAIL VERIFICATION
====================================================== */
export const resendVerificationEmail = async (req, res) => {
  try {
    const { email } = req.body;
    const normalizedEmail = email?.toLowerCase().trim();

    const userRes = await pool.query(
      "SELECT id, name, email, is_email_verified FROM users WHERE email=$1",
      [normalizedEmail]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({ message: "User not found" });
    }

    const user = userRes.rows[0];

    if (user.is_email_verified) {
      return res.status(400).json({ message: "Email already verified" });
    }

    const newToken = crypto.randomBytes(32).toString("hex");

    await pool.query(
      "UPDATE users SET email_verify_token=$1 WHERE id=$2",
      [newToken, user.id]
    );

    const verifyLink = `${process.env.FRONTEND_URL}/verify-email/${newToken}`;

    await resend.emails.send({
      from: FROM_EMAIL,
      to: user.email,
      subject: "Verify your email",
      html: `
        <p>Hello <b>${user.name}</b>,</p>
        <p>Verify your email:</p>
        <a href="${verifyLink}">${verifyLink}</a>
      `,
    });

    res.json({ message: "Verification email resent successfully" });
  } catch (err) {
    console.error("❌ Resend verification error:", err);
    res.status(500).json({ message: "Server error" });
  }
};
/* ======================================================
   EMAIL VERIFICATION (SOLUTION B – EmailJS)
====================================================== */
export const sendVerificationLink = async (req, res) => {
  try {
    const { email } = req.body;
    const normalizedEmail = email?.toLowerCase().trim();

    if (!normalizedEmail) {
      return res.status(400).json({ message: "Email is required" });
    }

    const userRes = await pool.query(
  "SELECT id, name, is_email_verified FROM users WHERE email=$1",
  [normalizedEmail]
);

    if (userRes.rowCount === 0) {
      return res.status(400).json({ message: "User not found" });
    }

    const user = userRes.rows[0];

    if (user.is_email_verified) {
      return res.status(400).json({ message: "Email already verified" });
    }

    // 1️⃣ Generate verification token
    const verifyToken = crypto.randomBytes(32).toString("hex");
    const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    // 2️⃣ Store token + expiry
    await pool.query(
      `UPDATE users 
       SET email_verify_token=$1, email_verify_expiry=$2 
       WHERE id=$3`,
      [verifyToken, expiry, user.id]
    );

    // 3️⃣ Create verification link (frontend)
    const verifyLink = `${process.env.FRONTEND_URL}/verify-email/${verifyToken}`;

    // ❌ DO NOT SEND EMAIL HERE
    // ✅ FRONTEND (EmailJS) WILL SEND IT

    // 4️⃣ Return link to frontend
    res.json({
      verifyLink,
      name: user.name,
    });

  } catch (err) {
    console.error("❌ Email verification error:", err);
    res.status(500).json({ message: "Server error" });
  }
};
