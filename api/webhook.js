
import crypto from "node:crypto";
import {
  dokuClientId,
  dokuSecretKey,
  sheet,
  kirimEmail,
  sign,
  esc
} from "../lib/util.js";

// Nonaktifkan body parser agar signature dihitung dari body asli DOKU.
export const config = {
  api: {
    bodyParser: false
  }
};

// Membaca body mentah dari DOKU.
async function readRawBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(
      Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    );
  }

  return Buffer.concat(chunks);
}

// Validasi signature DOKU.
function verifyNotification(req, rawBody) {
  const clientId = req.headers["client-id"];
  const requestId = req.headers["request-id"];
  const timestamp = req.headers["request-timestamp"];
  const receivedSignature = req.headers["signature"];

  const expectedClientId = dokuClientId();
  const secretKey = dokuSecretKey();

  if (
    !clientId ||
    clientId !== expectedClientId ||
    !requestId ||
    !timestamp ||
    !receivedSignature ||
    !secretKey
  ) {
    return false;
  }

  const target = new URL(
    req.url,
    "https://merchant.invalid"
  ).pathname;

  const digest = crypto
    .createHash("sha256")
    .update(rawBody)
    .digest("base64");

  const component = [
    `Client-Id:${clientId}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${timestamp}`,
    `Request-Target:${target}`,
    `Digest:${digest}`
  ].join("\n");

  const expectedSignature =
    "HMACSHA256=" +
    crypto
      .createHmac("sha256", secretKey)
      .update(component)
      .digest("base64");

  const received = Buffer.from(String(receivedSignature));
  const expected = Buffer.from(expectedSignature);

  return (
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected)
  );
}

// Handler utama webhook.
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "Method not allowed"
    });
  }

  // 1. Baca body DOKU.
  let rawBody;

  try {
    rawBody = await readRawBody(req);
  } catch (error) {
    console.error("[DOKU WEBHOOK] Gagal membaca body:", error);

    return res.status(400).json({
      ok: false,
      error: "Invalid body"
    });
  }

  // 2. Validasi signature.
  if (!verifyNotification(req, rawBody)) {
    console.error("[DOKU WEBHOOK] Invalid signature");

    return res.status(403).json({
      ok: false,
      error: "Invalid signature"
    });
  }

  console.log("[DOKU WEBHOOK] Signature valid");

  // 3. Parse JSON.
  let notification;

  try {
    notification = JSON.parse(rawBody.toString("utf8"));
  } catch (error) {
    console.error("[DOKU WEBHOOK] JSON tidak valid:", error);

    return res.status(400).json({
      ok: false,
      error: "Invalid JSON"
    });
  }

  // 4. Ambil data transaksi.
  const kode = String(
    notification?.order?.invoice_number || ""
  );

  const nominal = Number(
    notification?.order?.amount
  );

  const status = String(
    notification?.transaction?.status || ""
  ).toUpperCase();

  console.log("[DOKU WEBHOOK] Notifikasi diterima:", {
    kode,
    nominal,
    status
  });

  // 5. Validasi data pesanan.
  if (
    !/^RBX-[A-F0-9]{10}$/.test(kode) ||
    !Number.isFinite(nominal) ||
    nominal <= 0
  ) {
    console.error("[DOKU WEBHOOK] Data pesanan tidak valid");

    return res.status(400).json({
      ok: false,
      error: "Invalid order data"
    });
  }

  // Hanya SUCCESS yang mengubah status menjadi Dibayar.
  // FAILED tidak langsung menggagalkan order karena pelanggan
  // mungkin masih mencoba metode pembayaran lain.
  if (status !== "SUCCESS") {
    console.log("[DOKU WEBHOOK] Status belum SUCCESS:", {
      kode,
      status
    });

    return res.status(200).json({
      ok: true,
      ignored: true,
      status
    });
  }

  console.log("[DOKU WEBHOOK] Pembayaran SUCCESS diterima:", {
    kode,
    nominal
  });

  // 6. Update Google Sheets.
  let result;

  try {
    result = await sheet("paid", {
      kode,
      nominal
    });
  } catch (error) {
    console.error(
      "[DOKU WEBHOOK] Google Sheets exception:",
      error
    );

    return res.status(500).json({
      ok: false,
      error: "Google Sheets connection failed"
    });
  }

  if (!result || !result.ok) {
    console.error(
      "[DOKU WEBHOOK] Update pembayaran ditolak:",
      {
        kode,
        nominal,
        result
      }
    );

    // Beri tahu DOKU bahwa proses belum berhasil.
    return res.status(500).json({
      ok: false,
      error: "Failed to update order"
    });
  }

  console.log("[DOKU WEBHOOK] Order berhasil diproses:", {
    kode,
    firstTime: result.firstTime,
    status: result.order?.status
  });

  // 7. Kirim email hanya saat status pertama kali berubah.
  if (result.firstTime) {
    const order = result.order;
    const site = process.env.SITE_URL;

    try {
      const tasks = [];

      // Email pembeli.
      if (order.email) {
        tasks.push(
          kirimEmail(
            order.email,
            `Pembayaran diterima – ${kode}`,
            `
              <p>Halo <b>${esc(order.user)}</b>,</p>

              <p>Pembayaran Anda sudah kami terima.</p>

              <p>
                Pesanan: <b>${order.robux} Robux</b><br>
                Total: <b>Rp${Number(order.harga).toLocaleString("id-ID")}</b><br>
                Kode pesanan: <b>${kode}</b>
              </p>

              <p>
                Admin akan segera memproses pesanan Anda.
              </p>

              <p>
                Pantau status pesanan:
                <a href="${site}/?order=${encodeURIComponent(kode)}">
                  ${site}/?order=${kode}
                </a>
              </p>

              <p>
                <small>
                  Kami tidak pernah meminta password akun Roblox Anda.
                </small>
              </p>
            `
          )
        );
      }

      // Email admin.
      if (process.env.ADMIN_EMAIL) {
        tasks.push(
          kirimEmail(
            process.env.ADMIN_EMAIL,
            `Order DIBAYAR: ${order.robux} Robux – ${order.user}`,
            `
              <h3>Pembayaran Robux berhasil</h3>

              <p>
                Kode: <b>${kode}</b><br>
                Username: <b>${esc(order.user)}</b><br>
                Robux: <b>${order.robux}</b><br>
                Harga: <b>Rp${Number(order.harga).toLocaleString("id-ID")}</b><br>
                WhatsApp: <b>${esc(order.wa)}</b><br>
                Email: <b>${esc(order.email)}</b>
              </p>

              <p>
                <a href="${site}/api/selesai?kode=${encodeURIComponent(kode)}&sig=${encodeURIComponent(sign(kode))}">
                  Tandai pesanan SELESAI
                </a>
              </p>
            `
          )
        );
      }

      await Promise.all(tasks);

      console.log("[DOKU WEBHOOK] Email berhasil diproses:", {
        kode
      });

    } catch (error) {
      console.error("[DOKU WEBHOOK] Gagal mengirim email:", error);

      // Status pembayaran tetap Dibayar meskipun email gagal.
      // Jangan mengembalikan error pembayaran setelah Sheets berhasil.
    }
  }

  // 8. Beri respons sukses kepada DOKU.
  return res.status(200).json({
    ok: true,
    kode,
    status: result.order?.status || "Dibayar"
  });
}
