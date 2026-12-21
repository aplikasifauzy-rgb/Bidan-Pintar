-- ============================================================================
-- BIDAN PINTAR v2 - Seed Master Awal (10 Desa Kec. Beber + Posyandu + Petugas)
-- Hanya Desa Percontohan CIAWIGAJAH berstatus aktif = 1 di awal
-- Catatan: Jika ingin buat Super Admin sendiri lewat layar awal web,
--          Anda cukup jalankan bagian desa & posyandu saja (tanpa INSERT users).
-- ============================================================================

INSERT OR IGNORE INTO desa (id, kode_desa, nama_desa, aktif, nama_bidan_pj, no_wa_bidan) VALUES
(1,  '3209122001', 'Beber',        0, 'Bidan Desa Beber',            '081200000001'),
(2,  '3209122002', 'Ciawigajah',   1, 'Bd. Siti Rahmawati, S.Tr.Keb','081234567890'),
(3,  '3209122003', 'Cikancas',     0, 'Bidan Desa Cikancas',         '081200000003'),
(4,  '3209122004', 'Cipinang',     0, 'Bidan Desa Cipinang',         '081200000004'),
(5,  '3209122005', 'Halimpu',      0, 'Bidan Desa Halimpu',          '081200000005'),
(6,  '3209122006', 'Kondangsari',  0, 'Bidan Desa Kondangsari',      '081200000006'),
(7,  '3209122007', 'Patapan',      0, 'Bidan Desa Patapan',          '081200000007'),
(8,  '3209122008', 'Sindanghayu',  0, 'Bidan Desa Sindanghayu',      '081200000008'),
(9,  '3209122009', 'Sindangkasih', 0, 'Bidan Desa Sindangkasih',     '081200000009'),
(10, '3209122010', 'Wanayasa',     0, 'Bidan Desa Wanayasa',         '081200000010');

INSERT OR IGNORE INTO posyandu (id, desa_id, nama_posyandu, dusun, jadwal_rutin, nama_kader_pj, no_wa_kader, status_aktif) VALUES
(1, 2, 'Posyandu Melati 1',  'Dusun Manis',  'Tanggal 5 setiap bulan',  'Ibu Neneng',  '081311112221', 1),
(2, 2, 'Posyandu Melati 2',  'Dusun Pahing', 'Tanggal 10 setiap bulan', 'Ibu Tati',    '081311112222', 1),
(3, 2, 'Posyandu Melati 3',  'Dusun Pon',    'Tanggal 15 setiap bulan', 'Ibu Yuyun',   '081311112223', 1),
(4, 2, 'Posyandu Melati 4',  'Dusun Wage',   'Tanggal 20 setiap bulan', 'Ibu Euis',    '081311112224', 1);

-- Akun Default Petugas (Password: "bidan123", auto-upgrade ke PBKDF2 saat login pertama)
INSERT OR IGNORE INTO users (id, username, no_hp, nama_lengkap, password_hash, role, desa_id, posyandu_id, status_aktif) VALUES
(1, 'superadmin',     '081100000001', 'Super Admin Kec. Beber',        'plain:bidan123', 'super_admin',       NULL, NULL, 1),
(2, 'koordinator',    '081100000002', 'Bd. Hj. Rohayati (Puskesmas)',  'plain:bidan123', 'bidan_koordinator', NULL, NULL, 1),
(3, 'bidanciawigajah','081234567890', 'Bd. Siti Rahmawati, S.Tr.Keb',  'plain:bidan123', 'bidan_desa',        2,    NULL, 1),
(4, 'kadermelati1',   '081311112221', 'Ibu Neneng (Kader Melati 1)',   'plain:bidan123', 'kader_posyandu',    2,    1,    1),
(5, 'kadermelati2',   '081311112222', 'Ibu Tati (Kader Melati 2)',     'plain:bidan123', 'kader_posyandu',    2,    2,    1);
