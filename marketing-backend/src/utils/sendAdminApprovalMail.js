
import { sendGmailEmail } from "./gmailClient.js";

/* ======================================================
   ADMIN APPROVAL EMAIL
   Gmail API - HTTPS (No SMTP)
====================================================== */

const EMAIL_USER = process.env.EMAIL_USER;

/* ======================================================
   SEND ADMIN APPROVAL NOTIFICATION
====================================================== */

export async function sendAdminApprovalMail(user) {
  try {
    if (!EMAIL_USER) {
      throw new Error("EMAIL_USER is not configured");
    }

    if (!process.env.ADMIN_EMAIL) {
      console.warn(
        "ADMIN_EMAIL is not configured. Skipping admin notification."
      );
      return;
    }

    const BACKEND_URL = process.env.BACKEND_URL?.replace(/\/+$/, "");

    if (!BACKEND_URL) {
      throw new Error("BACKEND_URL is not configured");
    }

    const approveUrl = `${BACKEND_URL}/api/admin/approve/${encodeURIComponent(user.id)}`;

    const rejectUrl = `${BACKEND_URL}/api/admin/reject/${encodeURIComponent(user.id)}`;

    const html = `
      <div style="
        font-family:Arial,sans-serif;
        max-width:600px;
        margin:auto;
        padding:24px;
        border:1px solid #e5e7eb;
        border-radius:10px;
      ">

        <h2 style="color:#1f2937;">
          New User Registration
        </h2>

        <p>A new user has registered and is waiting for your approval.</p>

        <table style="
          width:100%;
          border-collapse:collapse;
          margin:20px 0;
        ">
          <tr>
            <td style="padding:8px;border-bottom:1px solid #eee;">
              <b>User ID</b>
            </td>
            <td style="padding:8px;border-bottom:1px solid #eee;">
              ${user.id}
            </td>
          </tr>

          <tr>
            <td style="padding:8px;border-bottom:1px solid #eee;">
              <b>Name</b>
            </td>
            <td style="padding:8px;border-bottom:1px solid #eee;">
              ${user.name}
            </td>
          </tr>

          <tr>
            <td style="padding:8px;border-bottom:1px solid #eee;">
              <b>Email</b>
            </td>
            <td style="padding:8px;border-bottom:1px solid #eee;">
              ${user.email}
            </td>
          </tr>

          <tr>
            <td style="padding:8px;border-bottom:1px solid #eee;">
              <b>Phone</b>
            </td>
            <td style="padding:8px;border-bottom:1px solid #eee;">
              ${user.phone || "Not provided"}
            </td>
          </tr>
        </table>

        <p>Please review this registration.</p>

        <div style="margin:24px 0;">

          <a href="${approveUrl}"
             style="
               display:inline-block;
               padding:12px 20px;
               background:#16a34a;
               color:white;
               text-decoration:none;
               border-radius:6px;
               margin-right:10px;
               font-weight:bold;
             ">
             Approve User
          </a>

          <a href="${rejectUrl}"
             style="
               display:inline-block;
               padding:12px 20px;
               background:#dc2626;
               color:white;
               text-decoration:none;
               border-radius:6px;
               font-weight:bold;
             ">
             Reject User
          </a>

        </div>

        <p style="font-size:12px;color:#777;">
          This is an automated notification from Marketing Platform.
        </p>

      </div>
    `;

    const result = await sendGmailEmail({
      to: process.env.ADMIN_EMAIL,
      subject: "New User Approval Required - Marketing Platform",
      html,
      text: `
New User Registration

User ID: ${user.id}
Name: ${user.name}
Email: ${user.email}
Phone: ${user.phone || "Not provided"}

Approve: ${approveUrl}
Reject: ${rejectUrl}
      `,
    });

    console.log("Admin notification email sent successfully:", {
      messageId: result.id,
      threadId: result.threadId,
    });

    return result;

  } catch (err) {
    console.error(
      "Failed to send admin approval email:",
      err.message
    );

    throw err;
  }
}
