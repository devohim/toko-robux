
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

function logError(stage, detail) {
  console.error("[ORDER ERROR]", {
    stage,
    time: new Date().toISOString(),
    detail
  });
}

async function markFailed(kode) {
  if (!kode) return;

  try {
    const result = await sheet("fail", {
      kode,
      status: "Gagal"
    });

    if (!result?.ok) {
      logError("UPDATE_ORDER_FAILED", result);
    }
  } catch (error) {
    logError("UPDATE_ORDER_FAILED", error.message);
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "Method not allowed"
    });
  }

  let kode = null;
  let stage = "VALIDATION";

  try {
    const input = typeof req.body === "string"
      ? JSON.parse(req.body)
      : req.body || {};

    const { user, paket, wa, email, cat } = input;

    // Validasi harga paket
    const harga = Number(HARGA[Number(paket)]);

    if (!Number.isSafeInteger(harga) || harga <= 0) {
      logError("INVALID_PACKAGE", { paket });

      return res.status(400).json({
        ok: false,
        error: "Paket Robux tidak valid."
      });
    }

    // Validasi konfigurasi
    stage = "CONFIGURATION";

    const site = String(process.env.SITE_URL || "").replace(/\/+$/, "");
    const clientId = dokuClientId();
    const secretKey = dokuSecretKey();

    if (!site || !clientId || !secretKey) {
      logError("CONFIGURATION", {
        siteConfigured: !!site,
        clientIdConfigured: !!clientId,
        secretConfigured: !!secretKey
      });

      return res.status(500).json({
        ok: false,
        error: "Konfigurasi pembayaran belum lengkap."
      });
    }

    // Validasi pelanggan
    stage = "CUSTOMER_VALIDATION";

    if (
      !/^[A-Za-z0-9_]{3,20}$/.test(String(user || "")) ||
      !/^\S+@\S+\.\S+$/.test(String(email || "")) ||
      !/^62[0-9]{8,14}$/.test(String(wa || ""))
    ) {
      logError("INVALID_CUSTOMER_DATA", {
        userValid: /^[A-Za-z0-9_]{3,20}$/.test(String(user || "")),
        emailValid: /^\S+@\S+\.\S+$/.test(String(email || "")),
        whatsappValid: /^62[0-9]{8,14}$/.test(String(wa || ""))
      });

      return res.status(400).json({
        ok: false,
        error: "Data tidak valid. Periksa username, email, dan WhatsApp. Gunakan format WhatsApp 62xxxxxxxx."
      });
    }

    // Buat kode pesanan
    kode = "RBX-" + crypto.randomBytes(5)
      .toString("hex")
      .toUpperCase();

    // Simpan ke Google Sheets
    stage = "GOOGLE_SHEETS_CREATE";

    let saved;

    try {
      saved = await sheet("create", {
        kode,
        user,
        robux: Number(paket),
        harga,
        wa,
        email,
        cat: String(cat || "").slice(0, 200)
      });
    } catch (error) {
      logError("GOOGLE_SHEETS_EXCEPTION", error.message);

      return res.status(502).json({
        ok: false,
        error: "Tidak dapat menghubungi database pesanan.",
        kode
      });
    }

    if (!saved?.ok) {
      logError("GOOGLE_SHEETS_REJECTED", saved);

      return res.status(502).json({
        ok: false,
        error: "Database menolak penyimpanan pesanan.",
        kode
      });
    }

    // Persiapkan transaksi DOKU
    stage = "DOKU_REQUEST";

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

    const signature = dokuSignature({
      clientId,
      requestId,
      timestamp,
      target: DOKU_TARGET,
      body,
      secretKey
    });

    // Kirim ke DOKU Production
    let response;

    try {
      response = await fetch(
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
    } catch (error) {
      logError("DOKU_CONNECTION", error.message);
      await markFailed(kode);

      return res.status(502).json({
        ok: false,
        error: "Tidak dapat terhubung ke server pembayaran DOKU.",
        kode
      });
    }

    const responseText = await response.text();

    let data;

    try {
      data = JSON.parse(responseText);
    } catch {
      data = {};
    }

    const paymentUrl = data?.response?.payment?.url;

    if (!response.ok || !paymentUrl) {
      const dokuMessage =
        data?.error?.message ||
        data?.message ||
        data?.response?.message ||
        "DOKU tidak memberikan URL pembayaran.";

      logError("DOKU_RESPONSE", {
        httpStatus: response.status,
        requestId,
        kode,
        amount: harga,
        response: responseText.slice(0, 1500)
      });

      await markFailed(kode);

      return res.status(502).json({
        ok: false,
        error: "DOKU gagal membuat pembayaran.",
        detail: dokuMessage,
        dokuStatus: response.status,
        kode
      });
    }

    // Berhasil
    console.log("[ORDER SUCCESS]", {
      kode,
      amount: harga,
      requestId
    });

    return res.status(200).json({
      ok: true,
      kode,
      url: paymentUrl
    });

  } catch (error) {
    logError(stage, error?.stack || error);

    await markFailed(kode);

    return res.status(500).json({
      ok: false,
      error: "Terjadi kesalahan pada server.",
      kode
    });
  }
}
