import { sheet, kirimEmail, sign, esc } from "../lib/util.js";

export default async function handler(req, res) {
  const kode = String(req.query.kode || ""), sig = String(req.query.sig || "");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (!/^RBX-[A-F0-9]{10}$/.test(kode) || sig !== sign(kode)) return res.status(403).send("Link tidak valid.");
  const o = await sheet("done", { kode });
  if (!o.ok) return res.status(404).send("Order tidak ditemukan.");
  if (!o.firstTime) return res.send(`Order ${kode} tidak bisa ditandai selesai (status sekarang: ${esc(o.order.status)}).`);
  const t = o.order;
  await kirimEmail(t.email, `Pesanan selesai – ${kode}`,
    `<p>Halo <b>${esc(t.user)}</b>, pesanan <b>${t.robux} Robux</b> Anda sudah selesai diproses 🎉</p><p>Terima kasih sudah support! Kalau ada kendala, hubungi admin dengan menyertakan kode ${kode}.</p>`);
  return res.send(`✅ Order ${kode} (${esc(t.user)}, ${t.robux} Robux) ditandai SELESAI dan email terkirim ke pembeli.`);
}
