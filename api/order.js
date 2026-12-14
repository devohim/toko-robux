import crypto from "node:crypto";
import { HARGA, snapUrl, auth, sheet } from "../lib/util.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const { user, paket, wa, email, cat } = req.body || {};
  const harga = HARGA[Number(paket)];
  if (!harga || !/^[A-Za-z0-9_]{3,20}$/.test(user || "") || !/^\S+@\S+\.\S+$/.test(email || "") || !/^62[0-9]{8,13}$/.test(wa || "")) {
    return res.status(400).json({ error: "Data tidak valid" });
  }
  const kode = "RBX-" + crypto.randomBytes(5).toString("hex").toUpperCase();
  await sheet("create", { kode, user, robux: Number(paket), harga, wa, email, cat: String(cat || "").slice(0, 200) });

  const r = await fetch(snapUrl(), {
    method: "POST",
    headers: { Authorization: auth(), "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      transaction_details: { order_id: kode, gross_amount: harga },
      item_details: [{ id: String(paket), price: harga, quantity: 1, name: `${paket} Robux` }],
      customer_details: { first_name: user, email, phone: wa },
      callbacks: { finish: `${process.env.SITE_URL}/?order=${kode}` }
    })
  });
  const d = await r.json();
  if (!d.redirect_url) return res.status(502).json({ error: "Gagal membuat pembayaran" });
  return res.status(200).json({ kode, url: d.redirect_url });
}
