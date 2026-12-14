
import crypto from "node:crypto";
import {
  HARGA,
  dokuBaseUrl,
  dokuClientId,
  dokuSecretKey,
  dokuSignature,
  sheet
} from "../lib/util.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).end();
  }

  try {
    const { user, paket, wa, email, cat } = req.body || {};

    // Pastikan harga berupa angka integer
    const rawHarga = HARGA[Number(paket)];
    const harga = typeof rawHarga === "number"
      ? rawHarga
      : Number(String(rawHarga ?? "").replace(/[^\d]/g, ""));

    const site = String(process.env.SITE_URL || "").replace(/\/$/, "");
    const clientId = dokuClientId();
    const secretKey = dokuSecretKey();

    if (!site || !clientId || !secretKey) {
      return res.status(500).json({
        error: "Konfigurasi DOKU belum lengkap."
      });
    }

    if (
      !Number.isSafeInteger(harga) ||
      harga <= 0 ||
      !/^[A-Za-z0-9_]{3,20}$/.test(user || "") ||
      !/^\S+@\S+\.\S+$/.test(email || "") ||
      !/^62[0-9]{8,14}$/.test(wa || "")
    ) {
      return res.status(400).json({
        error: "Data pesanan tidak valid."
      });
    }

    const kode =
      "RBX-" + crypto.randomBytes(5).toString("hex").toUpperCase();

    const saved = await sheet("create", {
      kode,
      user,
      robux: Number(paket),
      harga,
      wa,
      email,
      cat: String(cat || "").slice(0, 200)
    });

    if (!saved?.ok) {
      return res.status(502).json({
        error: "Gagal menyimpan pesanan."
      });
    }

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
        line_items: [
          {
            id: String(paket),
            name: `${paket} Robux`,
            quantity: 1,
            price: harga
          }
        ]
      },
      payment: {
        payment_due_date: 60
      },
      customer: {
        name: user,
        phone: wa,
        email
      }
    });

    const signature = dokuSignature({
      clientId,
      requestId,
      timestamp,
      target,
      body,
      secretKey
    });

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

    const responseText = await response.text();

    let d;
    try {
      d = JSON.parse(responseText);
    } catch {
      d = { raw_response: responseText };
    }

    // Log error lengkap agar terlihat di Vercel
    
        if (!response.ok || !d?.response?.payment?.url) {
          console.error(
            "DOKU ERROR DETAIL:",
            JSON.stringify({
              http_status: response.status,
              request_id: requestId,
              amount: harga,
              response: d
            }, null, 2)
          );
        
          await sheet("fail", {
            kode,
            status: "Gagal"
          }).catch(() => {});
        
          return res.status(502).json({
            error: "DOKU gagal membuat pembayaran.",
            kode
          });
        }

    return res.status(200).json({
      kode,
      url: d.response.payment.url
    });

  } catch (error) {
    console.error("CREATE PAYMENT ERROR:", error?.stack || error);

    return res.status(500).json({
      error: "Terjadi kesalahan pada server."
    });
  }
}
