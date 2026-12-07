export function passwordChangedTemplate({ name, when }) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Your DestinofyAI password was changed</title>
</head>
<body style="margin:0;padding:0;background:#f5f7fa;font-family:Arial,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"
          style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;
                 box-shadow:0 1px 3px rgba(0,0,0,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#10b981 0%,#047857 100%);
                       padding:24px;color:#ffffff;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="padding-right:14px;vertical-align:middle;">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td style="background:#ffffff;border-radius:10px;padding:6px;line-height:0;">
                          <img src="https://res.cloudinary.com/da0tz54ta/image/upload/v1778906519/destinofy/brand/destinofy-email-logo.png" alt="" width="36" height="36"
                               style="display:block;border:0;outline:none;text-decoration:none;" />
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td style="vertical-align:middle;font-size:20px;
                             font-weight:700;color:#ffffff;">
                    DestinofyAI
                  </td>
                </tr>
              </table>
              <div style="font-size:22px;font-weight:600;margin-top:12px;">Password changed</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 28px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">
                Hi ${escapeHtml(name ?? 'there')},
              </p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.5;color:#4b5563;">
                Your DestinofyAI admin password was changed on
                <strong>${escapeHtml(when)}</strong>. If this was you, no action is needed.
              </p>
              <div style="padding:14px 18px;background:#fef2f2;border:1px solid #fecaca;
                          border-radius:8px;font-size:14px;color:#991b1b;">
                <strong>Didn't change your password?</strong><br />
                Someone may have accessed your account. Reset your password immediately
                using the "Forgot password" flow.
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background:#f9fafb;color:#9ca3af;font-size:12px;
                       text-align:center;border-top:1px solid #f3f4f6;">
              © ${new Date().getFullYear()} DestinofyAI
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c] ?? c);
}
