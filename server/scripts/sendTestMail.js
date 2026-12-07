// Sends one sample OTP email so you can confirm mail delivery works
// before trying a real sign-in.
//
// Usage:   npm --workspace server run mail:test -- you@example.com

import { env } from '../src/config/env.js';
import { sendMail, verifyMailTransport } from '../src/config/mail.js';
import { loginOtpTemplate } from '../src/mail/templates/loginOtp.js';

const to = process.argv[2];
if (!to) {
  console.error('Usage: npm --workspace server run mail:test -- you@example.com');
  process.exit(1);
}

if (!env.MAIL_HOST && !env.RESEND_API_KEY) {
  console.error('MAIL_HOST (or RESEND_API_KEY) is empty in server/.env — nothing to send with.');
  process.exit(1);
}

await verifyMailTransport();
const info = await sendMail({
  to,
  subject: 'DestinofyAI test email',
  html: loginOtpTemplate({ otp: '123456', name: 'Test' }),
});

if (info) {
  console.log(`Sent. Check the inbox (and spam folder) of ${to}.`);
  process.exit(0);
}
console.error('Send failed — see the error above.');
process.exit(1);
