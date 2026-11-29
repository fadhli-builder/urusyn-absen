const fs = require('fs');
const path = require('path');
const { query, pool } = require('../db/query');
const { folderUpload } = require('./uploads');

function hitungFile(sekolahId) {
  try {
    return fs.readdirSync(path.join(folderUpload(), String(sekolahId))).length;
  } catch (err) {
    return 0;
  }
}

// Membersihkan data SATU sekolah (dicari lewat slug). Sekolah, akun admin, dan pengaturannya tetap ada.
// - hapusGuru = false: hanya riwayat absensi (dan foto) yang dihapus
// - hapusGuru = true : guru ikut dihapus (riwayat absensi mereka otomatis ikut)
// - jalankan  = false: hanya menghitung (simulasi), tidak ada yang berubah
async function bersihkanData({ slug, hapusGuru = false, jalankan = false }) {
  const s = await query('SELECT id, nama FROM sekolah WHERE slug = $1', [slug]);
  if (!s.rows[0]) throw new Error(`Sekolah dengan slug "${slug}" tidak ditemukan`);
  const { id, nama } = s.rows[0];

  const h = await query(
    `SELECT (SELECT count(*) FROM absensi WHERE sekolah_id = $1)::int AS absensi,
            (SELECT count(*) FROM guru WHERE sekolah_id = $1)::int AS guru`,
    [id]
  );
  const ringkas = {
    sekolah: nama,
    sekolahId: String(id),
    absensi: h.rows[0].absensi,
    guru: hapusGuru ? h.rows[0].guru : 0,
    fileFoto: hitungFile(id),
    dihapus: false,
  };
  if (!jalankan) return ringkas;

  // satu transaksi: kalau ada yang gagal, tidak ada yang terhapus setengah-setengah
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM absensi WHERE sekolah_id = $1', [id]); // absensi dulu (merujuk ke guru)
    if (hapusGuru) await client.query('DELETE FROM guru WHERE sekolah_id = $1', [id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  // folder foto sekolah itu dihapus SETELAH database berhasil dibersihkan
  const dasar = path.resolve(folderUpload());
  const folder = path.resolve(dasar, String(id));
  if (folder.startsWith(dasar + path.sep)) fs.rmSync(folder, { recursive: true, force: true });

  ringkas.dihapus = true;
  return ringkas;
}

module.exports = { bersihkanData };
