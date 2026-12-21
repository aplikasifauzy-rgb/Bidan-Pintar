# BIDAN PINTAR v4 — PWA Kesehatan Ibu & Anak (KIA)

Pembaruan v4:
- **Landing Page / Beranda Rapi & Logo Resmi**: Menggunakan logo BIDAN PINTAR Anda pada halaman beranda, splash screen, sidebar, header HP, favicon, dan ikon PWA (`logo.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`).
- **Multi-Desa Dinamis (Tanpa Batas 10 Desa)**: Seluruh embel-embel "10 desa" dihapus; Super Admin bisa menambah desa baru tanpa batas melalui tombol **+ Tambah Desa** serta mengaktifkan/menonaktifkan desa kapan saja.
- **Peran Kader Posyandu**: Kader difokuskan untuk membantu Bidan dalam pendaftaran warga & memantau Ibu Hamil di Posyandunya (termasuk melaporkan kondisi ibu ke Radar Merah Bidan).
- **Siap Pasang di HP (PWA Penuh)**: Manifest standar dengan ikon `any` & `maskable`, Service Worker v4, tombol pasang 1-klik di Android Chrome/Edge, serta panduan otomatis untuk iOS Safari dan browser internal WA/FB.

## Deploy Cepat ke GitHub & Cloudflare Pages
1. Ekstrak ZIP lalu unggah seluruh **isi folder `bidan-pintar`** ke root repositori GitHub (`db/`, `functions/`, `public/`, `package.json`, `wrangler.toml`, `README.md`).
2. Di Cloudflare Pages, hubungkan repo GitHub tersebut dengan **Build command** kosong dan **Build output directory** = `public`.
3. Pastikan binding D1 `DB` dan environment variable `JWT_SECRET` sudah terpasang, lalu lakukan **Retry deployment**.
