import { sheet } from "../lib/util.js";

export default async function handler(req, res) {
  const kode = String(req.query.kode || "");
  if (!/^RBX-[A-F0-9]{10}$/.test(kode)) return res.status(400).json({ error: "kode tidak valid" });
  const o = await sheet("get", { kode });
  if (!o.ok) {
  console.error("[STATUS ERROR]", o);
  return res.status(404).json({ error: "tidak ditemukan" });
  }
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({ status: o.order.status, robux: o.order.robux });
}
