const fs = require('fs');
const path = require('path');
const { query, pool } = require('../src/db/query');
const { folderUpload } = require('../src/services/uploads');
const { bersihkanData } = require('../src/services/bersihkanData');
const { resetDb, buatSekolah, tambahGuru } = require('./helpers');

function tulis(relatif) {
  const penuh = path.join(folderUpload(), relatif);
  fs.mkdirSync(path.dirname(penuh), { recursive: true });
  fs.writeFileSync(penuh, 'isi-foto');
  return penuh;
}

describe('bersihkanData', () => {
  let idA;
  let idB;

  const hitung = async (tabel, sekolahId) =>
    (await query(`SELECT count(*)::int AS n FROM ${tabel} WHERE sekolah_id = $1`, [sekolahId])).rows[0].n;
  const fileDi = (id) => {
    try {
      return fs.readdirSync(path.join(folderUpload(), String(id))).length;
    } catch (e) {
      return 0;
    }
  };

  const sisip = (sekolahId, guruId, tanggal, masuk, pulang) =>
    query(
      `INSERT INTO absensi (sekolah_id, guru_id, tanggal, jam_masuk, status, lat, lng, foto_path, foto_hash,
         foto_pulang_path, foto_pulang_hash)
       VALUES ($1, $2, $3, now(), 'hadir', -6.2, 106.8, $4, $5, $6, $7)`,
      [sekolahId, guruId, tanggal, masuk, masuk ? 'hm-' + guruId : null, pulang, pulang ? 'hp-' + guruId : null]
    );

  // keadaan awal: sekolah A (2 guru, 2 absensi, 3 foto + 1 file yatim), sekolah B (1 guru, 1 absensi, 1 foto)
  beforeEach(async () => {
    fs.rmSync(folderUpload(), { recursive: true, force: true });
    await resetDb();
    idA = await buatSekolah('sekolah-a', 'Sekolah A', 'passA-12345');
    idB = await buatSekolah('sekolah-b', 'Sekolah B', 'passB-12345');
    const a1 = await tambahGuru(idA, 'Guru A1');
    const a2 = await tambahGuru(idA, 'Guru A2');
    const b1 = await tambahGuru(idB, 'Guru B1');
    tulis(`${idA}/a1-masuk.png`);
    tulis(`${idA}/a1-pulang.png`);
    tulis(`${idA}/a2-masuk.png`);
    tulis(`${idA}/yatim.png`);
    tulis(`${idB}/b1-masuk.png`);
    await sisip(idA, a1, '2026-11-01', `${idA}/a1-masuk.png`, `${idA}/a1-pulang.png`);
    await sisip(idA, a2, '2026-11-01', `${idA}/a2-masuk.png`, null);
    await sisip(idB, b1, '2026-11-01', `${idB}/b1-masuk.png`, null);
  });

  afterAll(async () => {
    fs.rmSync(folderUpload(), { recursive: true, force: true });
    await pool.end();
  });

  test('slug yang tidak ada ditolak dengan pesan jelas', async () => {
    await expect(bersihkanData({ slug: 'tidak-ada', jalankan: true })).rejects.toThrow(/tidak ditemukan/);
  });

  test('slug berisi sisipan SQL tidak menjangkau sekolah mana pun', async () => {
    await expect(
      bersihkanData({ slug: "sekolah-a' OR '1'='1", hapusGuru: true, jalankan: true })
    ).rejects.toThrow(/tidak ditemukan/);
    expect(await hitung('absensi', idA)).toBe(2);
    expect(await hitung('absensi', idB)).toBe(1);
  });

  test('simulasi menghitung dengan benar dan tidak mengubah apa pun', async () => {
    const r = await bersihkanData({ slug: 'sekolah-a', hapusGuru: true, jalankan: false });
    expect(r).toMatchObject({ sekolah: 'Sekolah A', absensi: 2, guru: 2, fileFoto: 4, dihapus: false });
    expect(await hitung('absensi', idA)).toBe(2);
    expect(await hitung('guru', idA)).toBe(2);
    expect(fileDi(idA)).toBe(4);
  });

  test('simulasi tanpa hapusGuru melaporkan guru 0 (tidak akan dihapus)', async () => {
    const r = await bersihkanData({ slug: 'sekolah-a', jalankan: false });
    expect(r.guru).toBe(0);
    expect(r.absensi).toBe(2);
  });

  test('hanya absensi: riwayat dan foto sekolah itu hilang, guru dan sekolah lain utuh', async () => {
    const r = await bersihkanData({ slug: 'sekolah-a', jalankan: true });
    expect(r.dihapus).toBe(true);
    expect(await hitung('absensi', idA)).toBe(0);
    expect(await hitung('guru', idA)).toBe(2); // guru tidak disentuh
    expect(fileDi(idA)).toBe(0); // termasuk file yatim
    expect(fs.existsSync(path.join(folderUpload(), String(idA)))).toBe(false);

    expect(await hitung('absensi', idB)).toBe(1);
    expect(await hitung('guru', idB)).toBe(1);
    expect(fileDi(idB)).toBe(1);
  });

  test('guru: guru dan riwayatnya hilang, sekolah dan akun admin tetap, sekolah lain utuh', async () => {
    const r = await bersihkanData({ slug: 'sekolah-a', hapusGuru: true, jalankan: true });
    expect(r.dihapus).toBe(true);
    expect(await hitung('guru', idA)).toBe(0);
    expect(await hitung('absensi', idA)).toBe(0);
    expect(fileDi(idA)).toBe(0);

    expect(await hitung('akun_admin', idA)).toBe(1);
    expect((await query('SELECT 1 FROM sekolah WHERE id = $1', [idA])).rowCount).toBe(1);

    expect(await hitung('guru', idB)).toBe(1);
    expect(await hitung('absensi', idB)).toBe(1);
    expect(fileDi(idB)).toBe(1);
  });

  test('dijalankan lagi tidak error dan tidak ada yang tersisa', async () => {
    await bersihkanData({ slug: 'sekolah-a', hapusGuru: true, jalankan: true });
    const lagi = await bersihkanData({ slug: 'sekolah-a', hapusGuru: true, jalankan: true });
    expect(lagi).toMatchObject({ absensi: 0, guru: 0, fileFoto: 0, dihapus: true });
  });

  test('setelah dibersihkan, guru baru bisa ditambahkan lagi dengan nama yang sama', async () => {
    await bersihkanData({ slug: 'sekolah-a', hapusGuru: true, jalankan: true });
    await tambahGuru(idA, 'Guru A1');
    expect(await hitung('guru', idA)).toBe(1);
  });
});
