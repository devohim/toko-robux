import crypto from "node:crypto";
import { statusUrl, auth, sheet, kirimEmail, sign, esc } from "../lib/util.js";

export default async function handler(req, res) {
  const n = req.body || {};
  const expected = crypto.createHash("sha512").update(String(n.order_id) + n.status_code + n.gross_amount + process.env.MIDTRANS_SERVER_KEY).digest("hex");
  if (!n.order_id || n.signature_key !== expected) return res.status(403).end();

  // Verifikasi ulang langsung ke Midtrans, jangan percaya isi notifikasi begitu saja
  const s = await (await fetch(statusUrl(n.order_id), { headers: { Authorization: auth(), Accept: "application/json" } })).json();
  const st = s.transaction_status;
  const lunas = st === "settlement" || (st === "capture" && s.fraud_status === "accept");

  if (lunas) {
    const o = await sheet("paid", { kode: n.order_id, nominal: Number(s.gross_amount) });
    if (o.ok && o.firstTime) {
      const t = o.order, site = process.env.SITE_URL;
      await Promise.all([
        kirimEmail(t.email, `Pembayaran diterima – ${n.order_id}`,
          `<p>Halo <b>${esc(t.user)}</b>, pembayaran Anda sudah kami terima ✅</p><p>Pesanan: <b>${t.robux} Robux</b> (Rp${Number(t.harga).toLocaleString("id-ID")})<br>Kode: ${n.order_id}</p><p>Admin akan memproses pesanan secara manual. Pantau status: <a href="${site}/?order=${n.order_id}">${site}/?order=${n.order_id}</a></p><p><small>Kami tidak pernah meminta password akun Anda.</small></p>`),
        kirimEmail(process.env.ADMIN_EMAIL, `Order DIBAYAR: ${t.robux} Robux – ${t.user}`,
          `<p>Kode: ${n.order_id}<br>Username: <b>${esc(t.user)}</b><br>Robux: <b>${t.robux}</b><br>WA: ${esc(t.wa)}<br>Email: ${esc(t.email)}</p><p><a href="${site}/api/selesai?kode=${n.order_id}&sig=${sign(n.order_id)}">✔ Tandai SELESAI &amp; kirim email ke pembeli</a></p>`)
      ]);
    }
  } else if (["expire", "cancel", "deny", "failure"].includes(st)) {
    await sheet("fail", { kode: n.order_id, status: st === "expire" ? "Kedaluwarsa" : "Gagal" });
  }
  return res.status(200).json({ ok: true });
}
