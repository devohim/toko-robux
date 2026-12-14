
import { sheet } from "../lib/util.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const kode = String(req.query.kode || "").trim();

  if (!/^RBX-[A-F0-9]{10}$/.test(kode)) {
    return res.status(400).json({
      error: "Kode tidak valid"
    });
  }

  try {
    const o = await sheet("get", { kode });

    if (!o?.ok) {
      console.error("[STATUS ERROR]", {
        kode,
        detail: o
      });

      return res.status(404).json({
        error: o?.error || "Pesanan tidak ditemukan"
      });
    }

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      status: o.order.status,
      robux: o.order.robux
    });

  } catch (error) {
    console.error("[STATUS EXCEPTION]", error);

    return res.status(500).json({
      error: "Gagal memeriksa status pesanan"
    });
  }
}
