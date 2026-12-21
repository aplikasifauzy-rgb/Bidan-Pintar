# BIDAN PINTAR v2 — PWA Pemantauan KIA Multi-Tenant Kecamatan Beber

Pembaruan v2:
- **SQL 100% Bersih untuk D1 Console** (tanpa `PRAGMA`, langsung copy-paste & Execute tanpa perlu edit/hapus baris).
- **Grafik KMS Interaktif (Chart.js)**: Kurva BB/U & TB/U (Skrining Stunting) dengan pita referensi WHO di menu Balita & Portal Warga.
- **100 Data Dummy Warga (`db/seed_dummy_100.sql`)** + tombol **Bersihkan 100% Data Dummy** di Dashboard Super Admin (tanpa menyentuh data asli & master).
- **Setup Awal Super Admin**: Jika belum ada akun Super Admin, form pembuatan Super Admin langsung muncul di halaman awal web.
- **Alur Posyandu Terpadu**: Bidan Desa membuat/mengelola Posyandu, setiap Ibu Hamil masuk ke Posyandu dan otomatis terpantau sampai melahirkan hingga Balita (0–5 tahun).

## Langkah Deploy 100% Lewat Console Web (Tanpa Terminal)
1. **Unggah ke GitHub**: Ekstrak ZIP lalu unggah isi folder `bidan-pintar` ke repositori GitHub baru.
2. **Buat Database D1 & Jalankan SQL**:
   - Buka **Cloudflare Dashboard → Storage & Databases → D1 SQL Database → Create**, beri nama `bidan-pintar-db`.
   - Buka tab **Console**, lalu jalankan secara berurutan (copy-paste penuh, langsung **Execute**):
     1. `db/schema.sql` (membuat 13 tabel + 26 SQL Index)
     2. `db/seed.sql` (mengisi 10 desa Kec. Beber, 4 Posyandu Ciawigajah, dan akun petugas — *opsional: lewati bagian `INSERT users` jika ingin membuat Super Admin sendiri lewat halaman web pertama kali*)
     3. `db/seed_dummy_100.sql` (mengisi 100 warga dummy lengkap dengan riwayat KMS untuk simulasi)
3. **Deploy Cloudflare Pages**:
   - Buka **Workers & Pages → Create → Pages → Import an existing Git repository**.
   - Pilih repo GitHub Anda, kosongkan **Build command**, isi **Build output directory** dengan `public`, lalu klik **Save and Deploy**.
4. **Hubungkan Binding D1 & Environment Variables**:
   - Buka **Settings → Bindings → Add → D1 database**: Variable name `DB`, pilih `bidan-pintar-db`.
   - Buka **Settings → Environment variables**: tambahkan `JWT_SECRET` (string acak 32+ karakter, centang *Encrypt*).
5. **Retry Deployment**:
   - Buka tab **Deployments**, klik titik tiga di deployment terakhir → **Retry deployment**. Aplikasi langsung aktif!
