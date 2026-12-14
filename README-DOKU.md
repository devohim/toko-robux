# Migrasi Midtrans ke DOKU Checkout

Project ini menggunakan DOKU Checkout (non-SNAP) melalui backend Vercel Functions.

## Environment Variables Vercel

Tambahkan / ubah variable berikut pada Project Settings → Environment Variables:

| Variable | Nilai |
|---|---|
| `DOKU_CLIENT_ID` | Client ID dari DOKU Back Office (Sandbox untuk testing) |
| `DOKU_SECRET_KEY` | Secret Key dari DOKU Back Office (jangan pernah ditaruh di frontend) |
| `DOKU_ENV` | `sandbox` untuk uji coba; `production` setelah akun live siap |
| `SITE_URL` | URL website lengkap, mis. `https://domainkamu.com` tanpa slash di akhir |
| `SHEET_URL` | URL Google Apps Script yang sebelumnya dipakai |
| `APP_SECRET` | Secret aplikasi yang sebelumnya dipakai |
| `BREVO_API_KEY` | API key Brevo yang sebelumnya dipakai |
| `MAIL_FROM` | Email pengirim terverifikasi Brevo |
| `ADMIN_EMAIL` | Email admin penerima notifikasi pesanan |
| `NAMA_TOKO` | Nama toko (opsional) |

Hapus variable Midtrans lama (`MIDTRANS_SERVER_KEY` dan `MIDTRANS_PROD`) setelah migrasi diuji dan tidak ada transaksi Midtrans tertunda.

## URL webhook DOKU

Set Payment Notification URL / Webhook di dashboard DOKU menjadi:

`https://domainkamu.com/api/webhook`

Pilih channel pembayaran yang ingin diaktifkan. Checkout akan menampilkan metode yang tersedia/diaktifkan untuk merchant karena request tidak membatasi `payment_method_types`.

## File yang berubah

- `api/order.js`: membuat sesi pembayaran di `POST https://api-sandbox.doku.com/checkout/v1/payment` atau endpoint production, lalu mengarahkan pelanggan ke `response.payment.url`.
- `api/webhook.js`: memverifikasi signature notifikasi DOKU dan menandai order lunas hanya saat `transaction.status === SUCCESS`.
- `lib/util.js`: konfigurasi endpoint dan pembentukan HMAC-SHA256 DOKU.
- `index.html`: komentar metode pembayaran diperbarui; alur frontend tetap memakai `/api/order` dan `/api/status`.

## Penting sebelum live

1. Deploy ke Vercel dengan kredensial Sandbox terlebih dahulu.
2. Pastikan `SITE_URL` memakai domain HTTPS yang benar.
3. Daftarkan URL webhook di dashboard DOKU.
4. Lakukan pembayaran simulasi Sandbox dan pastikan status berubah menjadi `Dibayar`.
5. Pastikan email pembeli/admin diterima.
6. Baru pindah ke kredensial Production dan `DOKU_ENV=production` setelah DOKU mengaktifkan akun serta channel live.

Jangan kirim atau commit Secret Key ke GitHub, chat, maupun file frontend.
