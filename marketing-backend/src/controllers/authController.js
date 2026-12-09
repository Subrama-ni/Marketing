
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { Resend } from "resend";
import pool from "../db.js";
import { sendAdminApprovalMail } from "../utils/sendAdminApprovalMail.js";

/* ======================================================
   CONFIGURATION
====================================================== */

const JWT_SECRET = process.env.JWT_SECRET || "supersecretkey";
const FROM_EMAIL = process.env.FROM_EMAIL;

const resend = new Resend(process.env.RESEND_API_KEY);

const FRONTEND_URL = process.env.FRONTEND_URL?.replace(/\/+$/, "");

const VERIFICATION_EXPIRY_HOURS = 24;
const PASSWORD_RESET_EXPIRY_HOURS = 1;

/* ======================================================
   COMMON EMAIL SENDER
====================================================== */

const sendEmail = async ({ to, subject, html }) => {
  if (!FROM_EMAIL) {
    throw new Error("FROM_EMAIL is not configured");
  }

  const result = await resend.emails.send({
    from: FROM_EMAIL,
    to,
    subject,
    html,
  });

  console.log("Resend response:", JSON.stringify(result, null, 2));

  if (result.error || !result.data?.id) {
    throw new Error(
      result.error?.message || "Email could not be submitted to Resend"
    );
  }

  return result.data;
};

/* ======================================================
   VERIFICATION TOKEN GENERATOR
====================================================== */

const generateVerificationToken = () => {
  return crypto.randomBytes(32).toString("hex");
};

/* ======================================================
   REGISTER USER
====================================================== */

export const registerUser = async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;

    if (
      !name?.trim() ||
      !email?.trim() ||
      !password?.trim()
    ) {
      return res.status(400).json({
        message: "All fields are required",
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existing = await pool.query(
      "SELECT id FROM users WHERE email=$1",
      [normalizedEmail]
    );

    if (existing.rowCount > 0) {
      return res.status(400).json({
        message: "Email already registered",
      });
    }

    if (!FRONTEND_URL) {
      throw new Error("FRONTEND_URL is not configured");
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const emailVerifyToken = generateVerificationToken();

    const emailVerifyExpiry = new Date(
      Date.now() + VERIFICATION_EXPIRY_HOURS * 60 * 60 * 1000
    );

    /* ----------------------------------------------
       CREATE USER
    ---------------------------------------------- */

    const result = await pool.query(
      `
      INSERT INTO users
      (
        name,
        email,
        password,
        phone,
        role,
        is_email_verified,
        is_approved,
        email_verify_token,
        email_verify_expiry
      )
      VALUES
      ($1,$2,$3,$4,'user',FALSE,FALSE,$5,$6)
      RETURNING id
      `,
      [
        name.trim(),
        normalizedEmail,
        hashedPassword,
        phone || null,
        emailVerifyToken,
        emailVerifyExpiry,
      ]
    );

    const userId = result.rows[0].id;

    /* ----------------------------------------------
       SEND EMAIL VERIFICATION
    ---------------------------------------------- */

    const verifyLink =
      `${FRONTEND_URL}/verify-email/${emailVerifyToken}`;

    console.log("Verification link generated for:", normalizedEmail);

    try {
      await sendEmail({
        to: normalizedEmail,
        subject: "Verify your email - Marketing App",
        html: `
          <div style="font-family:Arial,sans-serif;padding:24px;max-width:600px;margin:auto;">

            <h2>Email Verification</h2>

            <p>Hello <b>${name.trim()}</b>,</p>

            <p>Thank you for registering with Marketing App.</p>

            <p>Please verify your email address using the button below.</p>

            <a href="${verifyLink}"
               style="
                 display:inline-block;
                 padding:12px 22px;
                 background:#16a34a;
                 color:white;
                 text-decoration:none;
                 border-radius:6px;
                 font-weight:bold;
               ">
               Verify My Email
            </a>

            <p style="margin-top:20px;">
              This verification link expires in 24 hours.
            </p>

            <p>
              Admin approval is also required before you can log in.
            </p>

            <p style="font-size:12px;color:#777;">
              If you did not create this account, you can ignore this email.
            </p>

          </div>
        `,
      });

    } catch (emailError) {
      console.error("Verification email failed:", emailError);

      return res.status(502).json({
        message: "Account created, but verification email could not be sent. Please request a new verification email.",
        emailSent: false,
      });
    }

    /* ----------------------------------------------
       NOTIFY ADMIN
    ---------------------------------------------- */

    try {
      await sendAdminApprovalMail({
        id: userId,
        name: name.trim(),
        email: normalizedEmail,
        phone,
      });
    } catch (adminEmailError) {
      console.error(
        "Admin notification email failed:",
        adminEmailError
      );
    }

    return res.status(201).json({
      message:
        "Registration successful. Please verify your email and wait for admin approval.",
      emailSent: true,
    });

  } catch (err) {
    console.error("Register error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

/* ======================================================
   VERIFY EMAIL
====================================================== */

export const verifyEmail = async (req, res) => {
  try {
    const { token } = req.params;

    if (!token) {
      return res.status(400).json({
        message: "Verification token is required",
      });
    }

    const userRes = await pool.query(
      `
      SELECT id, is_email_verified
      FROM users
      WHERE email_verify_token=$1
        AND email_verify_expiry > NOW()
      `,
      [token]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({
        message: "Invalid or expired verification link",
      });
    }

    const user = userRes.rows[0];

    if (user.is_email_verified) {
      return res.json({
        message: "Email is already verified",
      });
    }

    await pool.query(
      `
      UPDATE users
      SET
        is_email_verified=TRUE,
        email_verify_token=NULL,
        email_verify_expiry=NULL
      WHERE id=$1
      `,
      [user.id]
    );

    return res.json({
      message:
        "Email verified successfully. Please wait for admin approval.",
    });

  } catch (err) {
    console.error("Verify email error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

/* ======================================================
   RESEND EMAIL VERIFICATION
====================================================== */

export const sendVerificationLink = async (req, res) => {
  try {
    const normalizedEmail = req.body.email?.toLowerCase().trim();

    if (!normalizedEmail) {
      return res.status(400).json({
        message: "Email is required",
      });
    }

    if (!FRONTEND_URL) {
      throw new Error("FRONTEND_URL is not configured");
    }

    const userRes = await pool.query(
      `
      SELECT id, name, email, is_email_verified
      FROM users
      WHERE email=$1
      `,
      [normalizedEmail]
    );

    if (userRes.rowCount === 0) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const user = userRes.rows[0];

    if (user.is_email_verified) {
      return res.status(400).json({
        message: "Email already verified",
      });
    }

    const newToken = generateVerificationToken();

    const expiry = new Date(
      Date.now() + VERIFICATION_EXPIRY_HOURS * 60 * 60 * 1000
    );

    /* UPDATE TOKEN */

    await pool.query(
      `
      UPDATE users
      SET
        email_verify_token=$1,
        email_verify_expiry=$2
      WHERE id=$3
      `,
      [newToken, expiry, user.id]
    );

    const verifyLink =
      `${FRONTEND_URL}/verify-email/${newToken}`;

    /* SEND VERIFICATION EMAIL */

    await sendEmail({
      to: user.email,
      subject: "Verify your email - Marketing App",
      html: `
        <div style="font-family:Arial,sans-serif;padding:24px;">

          <h2>Email Verification</h2>

          <p>Hello <b>${user.name}</b>,</p>

          <p>Please verify your email address.</p>

          <a href="${verifyLink}"
             style="
               display:inline-block;
               padding:12px 22px;
               background:#16a34a;
               color:white;
               text-decoration:none;
               border-radius:6px;
             ">
             Verify My Email
          </a>

          <p>This link expires in 24 hours.</p>

        </div>
      `,
    });

    return res.json({
      message: "Verification email sent successfully",
    });

  } catch (err) {
    console.error("Resend verification error:", err);

    return res.status(500).json({
      message: "Unable to send verification email. Please try again.",
    });
  }
};

/* ======================================================
   LOGIN USER
====================================================== */

export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email?.trim() || !password?.trim()) {
      return res.status(400).json({
        message: "Email & password required",
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const userRes = await pool.query(
      "SELECT * FROM users WHERE email=$1",
      [normalizedEmail]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({
        message: "User not found",
      });
    }

    const user = userRes.rows[0];

    const match = await bcrypt.compare(
      password,
      user.password
    );

    if (!match) {
      return res.status(400).json({
        message: "Invalid credentials",
      });
    }

    /* EMAIL VERIFICATION CHECK */

    if (!user.is_email_verified) {
      return res.status(403).json({
        message: "Please verify your email before logging in",
      });
    }

    /* ADMIN APPROVAL CHECK */

    if (!user.is_approved) {
      return res.status(403).json({
        message: "Your account is pending admin approval",
      });
    }

    /* GENERATE JWT */

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
      },
      JWT_SECRET,
      {
        expiresIn: "7d",
      }
    );

    return res.json({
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
    console.error("Login error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

/* ======================================================
   FORGOT PASSWORD
   EMAILJS FLOW - PRESERVED
====================================================== */

export const forgotPassword = async (req, res) => {
  try {
    const normalizedEmail = req.body.email?.toLowerCase().trim();

    if (!normalizedEmail) {
      return res.status(400).json({
        message: "Email is required",
      });
    }

    const userRes = await pool.query(
      "SELECT id, name FROM users WHERE email=$1",
      [normalizedEmail]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({
        message: "User not found",
      });
    }

    const user = userRes.rows[0];

    const resetToken = crypto.randomBytes(32).toString("hex");

    const expiry = new Date(
      Date.now() + PASSWORD_RESET_EXPIRY_HOURS * 60 * 60 * 1000
    );

    await pool.query(
      `
      UPDATE users
      SET reset_token=$1,
          reset_token_expiry=$2
      WHERE id=$3
      `,
      [resetToken, expiry, user.id]
    );

    const resetLink =
      `${FRONTEND_URL}/reset-password/${resetToken}`;

    // Frontend EmailJS sends the reset email.

    return res.json({
      resetLink,
      name: user.name,
    });

  } catch (err) {
    console.error("Forgot password error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

/* ======================================================
   RESET PASSWORD
====================================================== */

export const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword?.trim()) {
      return res.status(400).json({
        message: "Token and new password are required",
      });
    }

    const userRes = await pool.query(
      `
      SELECT id
      FROM users
      WHERE reset_token=$1
        AND reset_token_expiry > NOW()
      `,
      [token]
    );

    if (userRes.rowCount === 0) {
      return res.status(400).json({
        message: "Invalid or expired token",
      });
    }

    const hashedPassword = await bcrypt.hash(
      newPassword,
      10
    );

    await pool.query(
      `
      UPDATE users
      SET
        password=$1,
        reset_token=NULL,
        reset_token_expiry=NULL
      WHERE id=$2
      `,
      [hashedPassword, userRes.rows[0].id]
    );

    return res.json({
      message: "Password reset successful",
    });

  } catch (err) {
    console.error("Reset password error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

/* ======================================================
   BACKWARD-COMPATIBLE EXPORT
====================================================== */

// Keep this export in case another existing module imports it.
export const resendVerificationEmail = sendVerificationLink;
