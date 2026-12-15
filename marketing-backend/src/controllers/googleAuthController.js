
import { google } from "googleapis";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
];

const getOAuthClient = () => {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
};

// Start Google OAuth authorization
export const startGoogleAuth = (req, res) => {
  try {
    const oauth2Client = getOAuthClient();

    const authUrl = oauth2Client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: SCOPES,
    });

    return res.redirect(authUrl);
  } catch (error) {
    console.error("Google OAuth start error:", error.message);

    return res.status(500).send("Unable to start Google authorization.");
  }
};

// Handle Google OAuth callback
export const googleAuthCallback = async (req, res) => {
  try {
    const { code, error } = req.query;

    if (error) {
      return res.status(400).send(
        `Google authorization failed: ${String(error)}`
      );
    }

    if (!code) {
      return res.status(400).send("Authorization code is missing.");
    }

    const oauth2Client = getOAuthClient();

    const { tokens } = await oauth2Client.getToken(
      String(code)
    );

    if (!tokens.refresh_token) {
      return res.status(400).send(
        "Google did not return a refresh token. " +
        "Restart authorization and grant consent again."
      );
    }

    // Display the token once so it can be copied into Render.
    // Do not save this token in source code or the database.
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");

    return res.status(200).send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Gmail Authorization Complete</title>
          <meta name="viewport" content="width=device-width, initial-scale=1">
        </head>
        <body style="font-family:Arial,sans-serif;padding:30px;max-width:700px;margin:auto;">
          <h2>Gmail authorization successful</h2>
          <p>Copy the refresh token below and add it to your Render environment variables as GMAIL_REFRESH_TOKEN.</p>
          <textarea id="token" readonly
            style="width:100%;height:120px;padding:10px;box-sizing:border-box;">${tokens.refresh_token}</textarea>
          <br><br>
          <button onclick="copyToken()"
            style="padding:12px 20px;cursor:pointer;">
            Copy Refresh Token
          </button>
          <p id="status"></p>
          <p><strong>Security:</strong> Do not share this token. After saving it in Render, remove the temporary OAuth callback code and route.</p>

          <script>
            function copyToken() {
              const token = document.getElementById("token");
              token.select();
              navigator.clipboard.writeText(token.value)
                .then(() => {
                  document.getElementById("status").textContent =
                    "Refresh token copied.";
                })
                .catch(() => {
                  document.getElementById("status").textContent =
                    "Please select and copy the token manually.";
                });
            }
          </script>
        </body>
      </html>
    `);
  } catch (error) {
    console.error("Google OAuth callback error:", error.message);

    return res.status(500).send(
      "Google authorization failed. Check your Render logs."
    );
  }
};
