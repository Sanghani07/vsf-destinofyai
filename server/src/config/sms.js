// Sends a sign-in code by SMS through the provider set in server/.env:
//   SMS_PROVIDER=2factor   SMS_API_KEY=…  (SMS_TEMPLATE=… optional)
//   SMS_PROVIDER=fast2sms  SMS_API_KEY=…
//   SMS_PROVIDER=twilio    TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM
// Numbers are 10-digit Indian mobiles. Returns true when the provider
// accepted the message; never throws.

import { env } from './env.js';
import { logger } from '../utils/logger.js';

export const smsConfigured = () =>
  (env.SMS_PROVIDER === '2factor' || env.SMS_PROVIDER === 'fast2sms') ? Boolean(env.SMS_API_KEY)
    : env.SMS_PROVIDER === 'twilio' ? Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM)
      : false;

export async function sendOtpSms(phone10, otp, eventName) {
  if (!smsConfigured()) {
    logger.warn('sms: no SMS provider set in server/.env — the sign-in code was NOT sent');
    return false;
  }
  try {
    let ok = false;
    let detail = '';
    if (env.SMS_PROVIDER === '2factor') {
      const tpl = env.SMS_TEMPLATE ? `/${encodeURIComponent(env.SMS_TEMPLATE)}` : '';
      const res = await fetch(`https://2factor.in/API/V1/${encodeURIComponent(env.SMS_API_KEY)}/SMS/+91${phone10}/${otp}${tpl}`, { signal: AbortSignal.timeout(15000) });
      const body = await res.json().catch(() => ({}));
      ok = res.ok && body.Status === 'Success';
      detail = body.Details ?? res.status;
    } else if (env.SMS_PROVIDER === 'fast2sms') {
      const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: { authorization: env.SMS_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ route: 'otp', variables_values: otp, numbers: phone10 }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await res.json().catch(() => ({}));
      ok = res.ok && body.return === true;
      detail = body.message ?? res.status;
    } else if (env.SMS_PROVIDER === 'twilio') {
      const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          To: `+91${phone10}`,
          From: env.TWILIO_FROM,
          Body: `${otp} is your ${eventName} sign-in code. It works for 10 minutes. - DestinofyAI`,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await res.json().catch(() => ({}));
      ok = res.ok && Boolean(body.sid);
      detail = body.message ?? res.status;
    }
    if (ok) logger.info({ provider: env.SMS_PROVIDER, to: `******${phone10.slice(-4)}` }, 'sms: sign-in code sent');
    else logger.error({ provider: env.SMS_PROVIDER, detail }, 'sms: provider refused the message');
    return ok;
  } catch (err) {
    logger.error({ err, provider: env.SMS_PROVIDER }, 'sms: send failed');
    return false;
  }
}
