
import { google } from "googleapis";
import nodemailer from "nodemailer";

/*
 * Gmail API OAuth configuration
 */
const getGmailClient = () => {
  const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI,
    GMAIL_REFRESH_TOKEN,
  } = process.env;

  if (
    !GOOGLE_CLIENT_ID ||
    !GOOGLE_CLIENT_SECRET ||
    !GOOGLE_REDIRECT_URI ||
    !GMAIL_REFRESH_TOKEN
  ) {
    throw new Error(
      "Gmail API configuration is incomplete. Check Google OAuth environment variables and GMAIL_REFRESH_TOKEN."
    );
  }

  const oauth2Client = new google.auth.OAuth2(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI
  );

  oauth2Client.setCredentials({
    refresh_token: GMAIL_REFRESH_TOKEN,
  });

  return google.gmail({
    version: "v1",
    auth: oauth2Client,
  });
};

/*
 * Create MIME email using existing Nodemailer package.
 * Nodemailer is used only to format the message,
 * not to connect to SMTP.
 */
const mimeTransporter = nodemailer.createTransport({
  streamTransport: true,
  buffer: true,
  newline: "unix",
});

/*
 * Shared Gmail API email sender
 */
export const sendGmailEmail = async ({
  to,
  subject,
  html,
  text,
}) => {
  try {
    const senderEmail = process.env.EMAIL_USER;

    if (!senderEmail) {
      throw new Error("EMAIL_USER is not configured.");
    }

    if (!to || !subject || (!html && !text)) {
      throw new Error(
        "Recipient, subject and email content are required."
      );
    }

    // Generate MIME message
    const message = await mimeTransporter.sendMail({
      from: `"Marketing Platform" <${senderEmail}>`,
      to,
      subject,
      html,
      text,
    });

    // Gmail API requires Base64URL encoded MIME content
    const rawMessage = message.message
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const gmail = getGmailClient();

    // Send through Gmail HTTPS API
    const response = await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw: rawMessage,
      },
    });

    console.log("Gmail API email sent successfully:", {
      to,
      messageId: response.data.id,
      threadId: response.data.threadId,
    });

    return response.data;
  } catch (error) {
    console.error("Gmail API sending failed:", {
      message: error.message,
      code: error.code,
    });

    throw error;
  }
};
