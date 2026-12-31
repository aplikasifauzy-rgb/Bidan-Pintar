CREATE TABLE IF NOT EXISTS laporan_kehamilan_baru (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ibu_id INTEGER NOT NULL,
    desa_id INTEGER NOT NULL,
    posyandu_id INTEGER,
    hpht TEXT NOT NULL,
    hpl TEXT NOT NULL,
    kehamilan_ke INTEGER NOT NULL DEFAULT 1,
    paritas INTEGER NOT NULL DEFAULT 0,
    abortus INTEGER NOT NULL DEFAULT 0,
    keluhan_awal TEXT,
    dilaporkan_oleh TEXT NOT NULL DEFAULT 'warga' CHECK (dilaporkan_oleh IN ('warga', 'kader', 'bidan')),
    pelapor_user_id INTEGER,
    status TEXT NOT NULL DEFAULT 'menunggu_konfirmasi' CHECK (status IN ('menunggu_konfirmasi', 'dikonfirmasi', 'ditolak')),
    catatan_bidan TEXT,
    dikonfirmasi_oleh INTEGER,
    dikonfirmasi_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (ibu_id) REFERENCES ibu(id) ON DELETE CASCADE,
    FOREIGN KEY (desa_id) REFERENCES desa(id)
);
CREATE INDEX IF NOT EXISTS idx_lkb_desa_status ON laporan_kehamilan_baru(desa_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_lkb_ibu ON laporan_kehamilan_baru(ibu_id, status);
