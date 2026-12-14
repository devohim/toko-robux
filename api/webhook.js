import crypto from "node:crypto";
import { dokuClientId, dokuSecretKey, sheet, kirimEmail, sign, esc } from "../lib/util.js";

// Matikan body parser agar signature dihitung dari byte JSON asli yang dikirim DOKU.
export const config = { api: { bodyParser: false } };

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function verifyNotification(req, rawBody) {
  const clientId = req.headers["client-id"];
  const requestId = req.headers["request-id"];
  const timestamp = req.headers["request-timestamp"];
  const receivedSignature = req.headers.signature;
  if (!clientId || clientId !== dokuClientId() || !requestId || !timestamp || !receivedSignature || !dokuSecretKey()) return false;

  const target = new URL(req.url, "https://merchant.invalid").pathname;
  const digest = crypto.createHash("sha256").update(rawBody).digest("base64");
  const component = [
    `Client-Id:${clientId}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${timestamp}`,
    `Request-Target:${target}`,
    `Digest:${digest}`
  ].join("\n");
  const expected = "HMACSHA256=" + crypto.createHmac("sha256", dokuSecretKey()).update(component).digest("base64");
  const a = Buffer.from(String(receivedSignature));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  let rawBody;
  try { rawBody = await readRawBody(req); }
  catch { return res.status(400).json({ error: "Invalid body" }); }
  if (!verifyNotification(req, rawBody)) return res.status(403).json({ error: "Invalid signature" });

  let n;
  try { n = JSON.parse(rawBody.toString("utf8")); }
  catch { return res.status(400).json({ error: "Invalid JSON" }); }

  const kode = String(n?.order?.invoice_number || "");
  const nominal = Number(n?.order?.amount);
  const status = String(n?.transaction?.status || "").toUpperCase();
  if (!/^RBX-[A-F0-9]{10}$/.test(kode) || !Number.isFinite(nominal) || nominal <= 0) {
    return res.status(400).json({ error: "Invalid order data" });
  }

  // Checkout mendukung pelanggan mencoba metode pembayaran lain. Karena itu,
  // status FAILED tidak dipakai untuk menggagalkan order; hanya SUCCESS yang melunasi.
  if (status === "SUCCESS") {
    const o = await sheet("paid", { kode, nominal });
    if (!o.ok) return res.status(200).json({ ok: true, ignored: "order_not_found_or_amount_mismatch" });
    if (o.firstTime) {
      const t = o.order, site = process.env.SITE_URL;
      await Promise.all([
        kirimEmail(t.email, `Pembayaran diterima – ${kode}`,
          `<p>Halo <b>${esc(t.user)}</b>, pembayaran Anda sudah kami terima ✅</p><p>Pesanan: <b>${t.robux} Robux</b> (Rp${Number(t.harga).toLocaleString("id-ID")})<br>Kode: ${kode}</p><p>Admin akan memproses pesanan secara manual. Pantau status: <a href="${site}/?order=${kode}">${site}/?order=${kode}</a></p><p><small>Kami tidak pernah meminta password akun Anda.</small></p>`),
        kirimEmail(process.env.ADMIN_EMAIL, `Order DIBAYAR: ${t.robux} Robux – ${t.user}`,
          `<p>Kode: ${kode}<br>Username: <b>${esc(t.user)}</b><br>Robux: <b>${t.robux}</b><br>WA: ${esc(t.wa)}<br>Email: ${esc(t.email)}</p><p><a href="${site}/api/selesai?kode=${kode}&sig=${sign(kode)}">✔ Tandai SELESAI &amp; kirim email ke pembeli</a></p>`)
      ]);
    }
  }

  return res.status(200).json({ ok: true });
}
