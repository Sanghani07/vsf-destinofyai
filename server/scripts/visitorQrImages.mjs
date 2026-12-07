// Writes a QR image for every QR code in the database, pointing at a given
// public address of the visitor website — so printed QRs work from any
// network once a tunnel (ngrok / Cloudflare) is running.
//
//   node scripts/visitorQrImages.mjs https://xyz.ngrok-free.app ../qr-public

import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { QrCode } from '../src/models/QrCode.js';

const [base, outDir = '../qr-public'] = process.argv.slice(2);
if (!/^https?:\/\//.test(base ?? '')) {
  console.error('usage: node scripts/visitorQrImages.mjs <https://public-address> [out dir]');
  process.exit(1);
}
const origin = base.replace(/\/+$/, '');

await connectDb();
const qrs = await QrCode.find({}).select('code label').lean();
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const lines = [];
for (const q of qrs) {
  const url = `${origin}/s/${q.code}`;
  const name = (q.label || q.code).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || q.code;
  await QRCode.toFile(path.join(outDir, `${name}.png`), url, { width: 600, margin: 2 });
  lines.push(`${q.label || q.code}\t${url}`);
}
fs.writeFileSync(path.join(outDir, 'links.txt'), `${lines.join('\n')}\n`);
await disconnectDb();
process.stdout.write(`${qrs.length} QR images → ${outDir}\n`);
process.exit(0);
