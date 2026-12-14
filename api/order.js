
import crypto from "node:crypto";
import {
  HARGA,
  dokuClientId,
  dokuSecretKey,
  dokuSignature,
  sheet
} from "../lib/util.js";

const DOKU_BASE_URL = "https://api.doku.com";
const DOKU_TARGET = "/checkout/v1/payment";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  let kode = null;

  try {
    const { user, paket, wa, email, cat } = req.body || {};

    // Ambil harga paket
    const rawHarga = HARGA[Number(paket)];
    const harga = typeof rawHarga === "number"
      ? rawHarga
      : Number(String(rawHarga ?? "").replace(/[^\d]/g, ""));

    const site = String(process.env.SITE_URL || "").replace(/\/$/, "");
    const clientId = dokuClientId();
    const secretKey = dokuSecretKey();

    // Validasi konfigurasi
    if (!site || !clientId || !secretKey) {
      return res.status(500).json({
        error: "Konfigurasi DOKU belum lengkap."
      });
    }

    // Validasi data pelanggan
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

    // Buat nomor pesanan
    kode = "RBX-" + crypto.randomBytes(5)
      .toString("hex")
      .toUpperCase();

    // Simpan pesanan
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

    // Data request DOKU
    const requestId = crypto.randomUUID();
    const timestamp = new Date().toISOString()
      .replace(/\.\d{3}Z$/, "Z");

    const payload = {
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
    };

    const body = JSON.stringify(payload);

    // Signature DOKU
    const signature = dokuSignature({
      clientId,
      requestId,
      timestamp,
      target: DOKU_TARGET,
      body,
      secretKey
    });

    // Kirim request ke DOKU Production
    const response = await fetch(
      DOKU_BASE_URL + DOKU_TARGET,
      {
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
      }
    );

    const responseText = await response.text();

    let data;

    try {
      data = JSON.parse(responseText);
    } catch {
      data = { raw_response: responseText };
    }

    // Periksa respons DOKU
    const paymentUrl = data?.response?.payment?.url;

    if (!response.ok || !paymentUrl) {
      console.error(
        "DOKU_PRODUCTION_ERROR=" +
        JSON.stringify({
          status: response.status,
          requestId,
          invoice: kode,
          amount: harga,
          response: data
        })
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

    // Berhasil
    return res.status(200).json({
      kode,
      url: paymentUrl
    });

  } catch (error) {
    console.error(
      "ORDER_SERVER_ERROR:",
      error?.stack || error
    );

    if (kode) {
      await sheet("fail", {
        kode,
        status: "Gagal"
      }).catch(() => {});
    }

    return res.status(500).json({
      error: "Terjadi kesalahan pada server."
    });
  }
}
