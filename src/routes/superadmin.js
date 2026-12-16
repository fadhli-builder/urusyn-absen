const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { query, pool } = require('../db/query');

const router = express.Router();

const COOKIE = 'token_superadmin';
const BULAN_VALID = [1, 3, 6, 12];
const HARI_WIB = "(now() AT TIME ZONE 'Asia/Jakarta')::date";

const opsiCookie = () => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/api/superadmin',
});

const limiterLoginSuper = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan gagal, coba lagi 15 menit lagi' },
});

const skemaLogin = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});
const skemaBulan = z.number().int().refine((n) => BULAN_VALID.includes(n), 'bulan tidak valid');
const skemaWa = z.string().regex(/^(\+?[0-9]{8,16})?$/, 'nomor WA tidak valid');
const skemaBuat = z.object({
  nama: z.string().trim().min(3).max(100),
  slug: z
    .string()
    .min(3)
    .max(40)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  bulan: skemaBulan,
  batas_guru: z.number().int().min(1).max(1000).optional(),
  kontak_wa: skemaWa.optional(),
  password: z.string().min(8).max(100).optional(),
});
const skemaPerpanjang = z.object({ bulan: skemaBulan });
const skemaUbah = z.object({
  batas_guru: z.number().int().min(1).max(1000).nullable().optional(),
  kontak_wa: skemaWa.optional(),
});
const skemaAktif = z.object({ aktif: z.boolean() });

function bersihBody(body) {
  const b = { ...(body || {}) };
  if (typeof b.kontak_wa === 'string') b.kontak_wa = b.kontak_wa.replace(/[\s-]/g, '');
  return b;
}

function pesanGalat(cek) {
  const bidang = [...new Set(cek.error.issues.map((i) => i.path.join('.') || 'data'))];
  return 'Data tidak valid: ' + bidang.join(', ');
}

function ambilId(req, res) {
  const id = req.params.id;
  if (!/^\d{1,18}$/.test(id)) {
    res.status(400).json({ error: 'ID tidak valid' });
    return null;
  }
  return id;
}

function sandiAcak() {
  return crypto.randomBytes(12).toString('base64url');
}

function sama(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function hitungStatus(r) {
  if (!r.aktif) return 'nonaktif';
  if (r.sisa_hari === null) return 'tanpa';
  if (r.sisa_hari < 0) return 'expired';
  if (r.sisa_hari <= 7) return 'segera';
  return 'aktif';
}

function requireSuperadmin(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE];
  if (!token) return res.status(401).json({ error: 'Belum login' });
  try {
    const data = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (data.peran !== 'superadmin') {
      return res.status(401).json({ error: 'Belum login' });
    }
    next();
  } catch (err) {
    res.status(401).json({ error: 'Belum login' });
  }
}

// semua respons superadmin tidak boleh di-cache (ada password sementara)
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// ---------- login dan logout (tanpa requireSuperadmin) ----------
router.post('/login', limiterLoginSuper, async (req, res) => {
  const userEnv = process.env.SUPERADMIN_USER;
  const hashEnv = process.env.SUPERADMIN_PASSWORD_HASH;
  if (!userEnv || !hashEnv) {
    return res.status(503).json({ error: 'Superadmin belum diatur di file .env' });
  }
  const cek = skemaLogin.safeParse(req.body);
  if (!cek.success) return res.status(400).json({ error: 'Data tidak valid' });

  const cocokPw = await bcrypt.compare(cek.data.password, hashEnv);
  const cocokUser = sama(cek.data.username, userEnv);
  if (!cocokPw || !cocokUser) {
    return res.status(401).json({ error: 'Username atau password salah' });
  }

  const token = jwt.sign({ peran: 'superadmin' }, process.env.JWT_SECRET, { expiresIn: '4h' });
  res.cookie(COOKIE, token, { ...opsiCookie(), maxAge: 4 * 60 * 60 * 1000 });
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, opsiCookie());
  res.json({ ok: true });
});

// ---------- semua di bawah ini wajib login superadmin ----------
router.use(requireSuperadmin);

router.get('/saya', (req, res) => res.json({ ok: true }));

router.get('/sekolah', async (req, res) => {
  const hasil = await query(
    `SELECT s.id, s.slug, s.nama, s.aktif, s.berlaku_sampai, s.batas_guru, s.kontak_wa,
            (SELECT count(*) FROM guru g WHERE g.sekolah_id = s.id AND g.aktif)::int AS guru_aktif,
            (s.berlaku_sampai - ${HARI_WIB}) AS sisa_hari
     FROM sekolah s
     ORDER BY s.dibuat_pada DESC`
  );
  const sekolah = hasil.rows.map((r) => ({ ...r, status: hitungStatus(r) }));
  const ringkasan = {
    sekolah: sekolah.length,
    guru_aktif: sekolah.reduce((n, s) => n + s.guru_aktif, 0),
    segera_habis: sekolah.filter((s) => s.status === 'segera').length,
    expired: sekolah.filter((s) => s.status === 'expired').length,
  };
  res.json({ sekolah, ringkasan });
});

router.post('/sekolah', async (req, res) => {
  const cek = skemaBuat.safeParse(bersihBody(req.body));
  if (!cek.success) return res.status(400).json({ error: pesanGalat(cek) });
  const d = cek.data;

  const password = d.password || sandiAcak();
  const hash = await bcrypt.hash(password, 12);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const s = await client.query(
      `INSERT INTO sekolah (slug, nama, berlaku_sampai, batas_guru, kontak_wa)
       VALUES ($1, $2, ((${HARI_WIB} + make_interval(months => $3::int))::date), $4, $5)
       RETURNING id, slug, nama, berlaku_sampai`,
      [d.slug, d.nama, d.bulan, d.batas_guru ?? null, d.kontak_wa || null]
    );
    await client.query('INSERT INTO akun_admin (sekolah_id, password_hash) VALUES ($1, $2)', [
      s.rows[0].id,
      hash,
    ]);
    await client.query('COMMIT');
    res.status(201).json({ ok: true, sekolah: s.rows[0], password });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ error: 'ID sekolah "' + d.slug + '" sudah dipakai' });
    }
    throw err;
  } finally {
    client.release();
  }
});

router.post('/sekolah/:id/perpanjang', async (req, res) => {
  const id = ambilId(req, res);
  if (!id) return;
  const cek = skemaPerpanjang.safeParse(req.body || {});
  if (!cek.success) return res.status(400).json({ error: pesanGalat(cek) });

  // kalau masih aktif: dihitung dari tanggal berakhir. Kalau sudah lewat: dari hari ini.
  const hasil = await query(
    `UPDATE sekolah
     SET berlaku_sampai = (GREATEST(COALESCE(berlaku_sampai, ${HARI_WIB}), ${HARI_WIB})
                           + make_interval(months => $1::int))::date
     WHERE id = $2
     RETURNING slug, nama, berlaku_sampai`,
    [cek.data.bulan, id]
  );
  if (hasil.rowCount === 0) return res.status(404).json({ error: 'Sekolah tidak ditemukan' });
  res.json({ ok: true, ...hasil.rows[0] });
});

router.patch('/sekolah/:id', async (req, res) => {
  const id = ambilId(req, res);
  if (!id) return;
  const cek = skemaUbah.safeParse(bersihBody(req.body));
  if (!cek.success) return res.status(400).json({ error: pesanGalat(cek) });

  const d = cek.data;
  const ubahBatas = Object.prototype.hasOwnProperty.call(d, 'batas_guru');
  const ubahWa = Object.prototype.hasOwnProperty.call(d, 'kontak_wa');
  if (!ubahBatas && !ubahWa) return res.status(400).json({ error: 'Tidak ada yang diubah' });

  const hasil = await query(
    `UPDATE sekolah
     SET batas_guru = CASE WHEN $1::boolean THEN $2::int ELSE batas_guru END,
         kontak_wa = CASE WHEN $3::boolean THEN $4::text ELSE kontak_wa END
     WHERE id = $5
     RETURNING slug, nama, batas_guru, kontak_wa`,
    [ubahBatas, d.batas_guru ?? null, ubahWa, d.kontak_wa || null, id]
  );
  if (hasil.rowCount === 0) return res.status(404).json({ error: 'Sekolah tidak ditemukan' });
  res.json({ ok: true, sekolah: hasil.rows[0] });
});

router.post('/sekolah/:id/aktif', async (req, res) => {
  const id = ambilId(req, res);
  if (!id) return;
  const cek = skemaAktif.safeParse(req.body || {});
  if (!cek.success) return res.status(400).json({ error: pesanGalat(cek) });

  const hasil = await query(
    'UPDATE sekolah SET aktif = $1 WHERE id = $2 RETURNING slug, nama, aktif',
    [cek.data.aktif, id]
  );
  if (hasil.rowCount === 0) return res.status(404).json({ error: 'Sekolah tidak ditemukan' });
  res.json({ ok: true, sekolah: hasil.rows[0] });
});

router.post('/sekolah/:id/reset-password', async (req, res) => {
  const id = ambilId(req, res);
  if (!id) return;

  const s = await query('SELECT slug, nama FROM sekolah WHERE id = $1', [id]);
  if (s.rowCount === 0) return res.status(404).json({ error: 'Sekolah tidak ditemukan' });

  const password = sandiAcak();
  const hash = await bcrypt.hash(password, 12);
  const hasil = await query(
    `UPDATE akun_admin SET password_hash = $1, harus_ganti_password = true
     WHERE sekolah_id = $2 AND username = 'admin'`,
    [hash, id]
  );
  if (hasil.rowCount === 0) return res.status(404).json({ error: 'Akun admin tidak ditemukan' });
  res.json({ ok: true, slug: s.rows[0].slug, nama: s.rows[0].nama, password });
});

module.exports = router;
