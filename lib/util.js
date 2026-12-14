import crypto from "node:crypto";
const E = process.env;

// HARGA DI SERVER: harus sama dengan PRICELIST di index.html. Ubah di sini juga saat harga berubah.
export const HARGA = {10:1550,20:3100,30:4650,40:6200,50:7750,60:9300,70:10850,80:12400,90:13950,100:15000,200:30000,250:37500,300:45000,350:52500,400:60000,500:75000,1000:150000};

const prod = () => E.MIDTRANS_PROD === "true";
export const snapUrl = () => (prod() ? "https://app.midtrans.com" : "https://app.sandbox.midtrans.com") + "/snap/v1/transactions";
export const statusUrl = id => (prod() ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com") + "/v2/" + encodeURIComponent(id) + "/status";
export const auth = () => "Basic " + Buffer.from(E.MIDTRANS_SERVER_KEY + ":").toString("base64");

export async function sheet(action, data) {
  const r = await fetch(E.SHEET_URL, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ secret: E.APP_SECRET, action, ...data }) });
  return r.json();
}
export async function kirimEmail(to, subject, html) {
  if (!to) return;
  await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": E.BREVO_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ sender: { name: E.NAMA_TOKO || "Toko Robux", email: E.MAIL_FROM }, to: [{ email: to }], subject, htmlContent: html })
  }).catch(() => {});
}
export const sign = kode => crypto.createHmac("sha256", E.APP_SECRET).update(kode).digest("hex").slice(0, 32);
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
