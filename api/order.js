import crypto from "node:crypto";
import { HARGA, dokuBaseUrl, dokuClientId, dokuSecretKey, dokuSignature, sheet } from "../lib/util.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  const { user, paket, wa, email, cat } = req.body || {};
  const harga = HARGA[Number(paket)];
  const site = String(process.env.SITE_URL || "").replace(/\/$/, "");
  const clientId = dokuClientId();
  const secretKey = dokuSecretKey();

  if (!site || !clientId || !secretKey) {
    return res.status(500).json({ error: "Konfigurasi DOKU belum lengkap. Periksa Environment Variables Vercel." });
  }
  if (!harga || !/^[A-Za-z0-9_]{3,20}$/.test(user || "") || !/^\S+@\S+\.\S+$/.test(email || "") || !/^62[0-9]{8,13}$/.test(wa || "")) {
    return res.status(400).json({ error: "Data tidak valid" });
  }

  const kode = "RBX-" + crypto.randomBytes(5).toString("hex").toUpperCase();
  const saved = await sheet("create", { kode, user, robux: Number(paket), harga, wa, email, cat: String(cat || "").slice(0, 200) });
  if (!saved?.ok) return res.status(502).json({ error: "Gagal menyimpan pesanan. Silakan coba lagi." });

  const target = "/checkout/v1/payment";
  const requestId = crypto.randomUUID();
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const body = JSON.stringify({
    order: {
      amount: harga,
      invoice_number: kode,
      currency: "IDR",
      callback_url: `${site}/?order=${kode}`,
      callback_url_result: `${site}/?order=${kode}`,
      auto_redirect: true,
      line_items: [{ id: String(paket), name: `${paket} Robux`, quantity: 1, price: harga }]
    },
    payment: { payment_due_date: 60 },
    customer: { name: user, phone: wa, email }
  });

  const signature = dokuSignature({ clientId, requestId, timestamp, target, body, secretKey });
  let d;
  try {
    const response = await fetch(dokuBaseUrl() + target, {
      method: "POST",
      headers: {
        "Client-Id": clientId,
        "Request-Id": requestId,
        "Request-Timestamp": timestamp,
        "Signature": signature,
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body
    });
    d = await response.json().catch(() => ({}));
    if (!response.ok || !d?.response?.payment?.url) {
      await sheet("fail", { kode, status: "Gagal" }).catch(() => {});
      console.error("DOKU create payment failed", response.status, JSON.stringify(d).slice(0, 1200));
      return res.status(502).json({ error: "DOKU gagal membuat pembayaran. Periksa kredensial dan aktivasi metode pembayaran di dashboard DOKU." });
    }
  } catch (error) {
    await sheet("fail", { kode, status: "Gagal" }).catch(() => {});
    console.error("DOKU request error", error?.message || error);
    return res.status(502).json({ error: "Tidak dapat terhubung ke DOKU. Coba beberapa saat lagi." });
  }

  return res.status(200).json({ kode, url: d.response.payment.url });
}
