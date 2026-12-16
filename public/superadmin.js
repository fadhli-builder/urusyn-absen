(() => {
  const $ = (id) => document.getElementById(id);
  let semua = [];
  let timerNotif = null;

  const STATUS = {
    aktif: ['Aktif', 'ok'],
    segera: ['Segera habis', 'warn'],
    expired: ['Expired', 'bad'],
    nonaktif: ['Nonaktif', 'mati'],
    tanpa: ['Tanpa batas waktu', 'info'],
  };

  function el(tag, kelas, teks) {
    const e = document.createElement(tag);
    if (kelas) e.className = kelas;
    if (teks !== undefined && teks !== null) e.textContent = teks; // textContent: aman dari XSS
    return e;
  }

  function tanggalIndo(s) {
    return new Date(s + 'T00:00:00').toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  function teksSisa(n) {
    if (n === null || n === undefined) return '';
    return n >= 0 ? 'sisa ' + n + ' hari' : 'lewat ' + -n + ' hari';
  }

  async function api(metode, url, badan) {
    const opsi = { method: metode, headers: {} };
    if (badan !== undefined) {
      opsi.headers['Content-Type'] = 'application/json';
      opsi.body = JSON.stringify(badan);
    }
    try {
      const res = await fetch('/api/superadmin' + url, opsi);
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && url !== '/login') tampilkanLogin();
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      return { ok: false, status: 0, data: { error: 'Tidak bisa terhubung ke server' } };
    }
  }

  function tampilkanLogin() {
    $('bagian-login').hidden = false;
    $('bagian-dashboard').hidden = true;
    $('keluar').hidden = true;
  }

  function tampilkanDashboard() {
    $('bagian-login').hidden = true;
    $('bagian-dashboard').hidden = false;
    $('keluar').hidden = false;
  }

  function notif(teks, sukses) {
    const n = $('notif');
    n.textContent = teks;
    n.className = 'notif ' + (sukses ? 'ok' : 'bad');
    n.hidden = false;
    clearTimeout(timerNotif);
    timerNotif = setTimeout(() => (n.hidden = true), 7000);
  }

  async function jalankan(tombol, fn) {
    tombol.disabled = true;
    try {
      await fn();
    } finally {
      tombol.disabled = false;
    }
  }

  function tampilSandi(judul, nama, slug, password) {
    const k = $('kotak-sandi');
    k.replaceChildren();
    k.append(el('h3', '', judul), el('p', 'mu', nama));
    const dl = el('dl', 'sandi');
    dl.append(el('dt', '', 'ID Sekolah'), el('dd', '', slug));
    dl.append(el('dt', '', 'Password'), el('dd', '', password));
    const salin = el('button', 'tombol kecil', 'Salin untuk dikirim');
    salin.type = 'button';
    salin.addEventListener('click', async () => {
      const teks =
        'Urusyn Absen\nLogin admin: ' + location.origin + '/login\nID Sekolah: ' + slug +
        '\nPassword sementara: ' + password +
        '\n(Password wajib diganti saat login pertama)';
      try {
        await navigator.clipboard.writeText(teks);
        salin.textContent = 'Tersalin';
      } catch (err) {
        salin.textContent = 'Gagal menyalin, salin manual';
      }
    });
    k.append(
      dl,
      salin,
      el('p', 'bantu', 'CATAT SEKARANG. Password ini tidak akan ditampilkan lagi.')
    );
    k.hidden = false;
    k.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function butir(label, nilai, kelas) {
    const b = el('div', 'butir');
    b.append(el('span', 'lb', label), el('strong', kelas || '', nilai));
    return b;
  }

  function buatKartu(s) {
    const k = el('article', 'sekolah');
    const [label, warna] = STATUS[s.status] || ['?', 'mati'];

    const kepala = el('div', 'kepala');
    const judul = el('div');
    judul.append(el('h3', '', s.nama), el('p', 'mu', 'ID: ' + s.slug));
    kepala.append(judul, el('span', 'lencana ' + warna, label));

    const lebih = s.batas_guru !== null && s.guru_aktif > s.batas_guru;
    const info = el('div', 'info');
    info.append(
      butir(
        'Guru aktif',
        s.guru_aktif + (s.batas_guru !== null ? ' / ' + s.batas_guru : ' (tanpa batas)'),
        lebih ? 'merah' : ''
      ),
      butir(
        'Berlaku sampai',
        s.berlaku_sampai
          ? tanggalIndo(s.berlaku_sampai) + ' · ' + teksSisa(s.sisa_hari)
          : 'Tanpa batas waktu'
      ),
      butir('WhatsApp', s.kontak_wa || '-')
    );

    const aksi = el('div', 'aksi');

    // perpanjang
    const gPerp = el('div', 'grup');
    const pilih = el('select');
    pilih.setAttribute('aria-label', 'Durasi perpanjangan');
    [1, 3, 6, 12].forEach((n) => {
      const o = el('option', '', n + ' bulan');
      o.value = String(n);
      pilih.append(o);
    });
    const bPerp = el('button', 'tombol kecil', 'Perpanjang');
    bPerp.type = 'button';
    bPerp.addEventListener('click', () =>
      jalankan(bPerp, async () => {
        const r = await api('POST', '/sekolah/' + s.id + '/perpanjang', {
          bulan: Number(pilih.value),
        });
        if (!r.ok) return notif(r.data.error || 'Gagal memperpanjang', false);
        notif(s.nama + ' diperpanjang sampai ' + tanggalIndo(r.data.berlaku_sampai), true);
        await muat();
      })
    );
    gPerp.append(pilih, bPerp);

    // batas guru
    const gBatas = el('div', 'grup');
    const inBatas = el('input');
    inBatas.type = 'number';
    inBatas.min = '1';
    inBatas.max = '1000';
    inBatas.placeholder = 'Tanpa batas';
    inBatas.setAttribute('aria-label', 'Batas jumlah guru');
    inBatas.value = s.batas_guru === null ? '' : String(s.batas_guru);
    const bBatas = el('button', 'tombol kecil', 'Simpan batas');
    bBatas.type = 'button';
    bBatas.addEventListener('click', () =>
      jalankan(bBatas, async () => {
        const teks = inBatas.value.trim();
        const r = await api('PATCH', '/sekolah/' + s.id, {
          batas_guru: teks === '' ? null : Number(teks),
        });
        if (!r.ok) return notif(r.data.error || 'Gagal menyimpan batas guru', false);
        notif('Batas guru ' + s.nama + ' disimpan', true);
        await muat();
      })
    );
    gBatas.append(inBatas, bBatas);

    // aktif / nonaktif
    const bAktif = el(
      'button',
      'tombol kecil' + (s.aktif ? ' bahaya' : ''),
      s.aktif ? 'Nonaktifkan' : 'Aktifkan'
    );
    bAktif.type = 'button';
    bAktif.addEventListener('click', () =>
      jalankan(bAktif, async () => {
        if (s.aktif && !confirm('Nonaktifkan ' + s.nama + '? Login sekolah ini akan ditolak.')) return;
        const r = await api('POST', '/sekolah/' + s.id + '/aktif', { aktif: !s.aktif });
        if (!r.ok) return notif(r.data.error || 'Gagal mengubah status', false);
        notif(s.nama + (s.aktif ? ' dinonaktifkan' : ' diaktifkan'), true);
        await muat();
      })
    );

    // reset password
    const bReset = el('button', 'tombol kecil bahaya', 'Reset password');
    bReset.type = 'button';
    bReset.addEventListener('click', () =>
      jalankan(bReset, async () => {
        if (!confirm('Reset password admin ' + s.nama + '? Password lama tidak berlaku lagi.')) return;
        const r = await api('POST', '/sekolah/' + s.id + '/reset-password');
        if (!r.ok) return notif(r.data.error || 'Gagal reset password', false);
        tampilSandi('Password admin direset', r.data.nama, r.data.slug, r.data.password);
      })
    );

    aksi.append(gPerp, gBatas, bAktif, bReset);
    k.append(kepala, info, aksi);
    return k;
  }

  function renderRingkas(r) {
    const box = $('ringkas');
    box.replaceChildren();
    [
      ['Sekolah', r.sekolah],
      ['Guru aktif (semua sekolah)', r.guru_aktif],
      ['Habis dalam 7 hari', r.segera_habis],
      ['Sudah expired', r.expired],
    ].forEach(([a, b]) => {
      const t = el('div', 'stat');
      t.append(el('span', '', a), el('strong', '', String(b)));
      box.append(t);
    });
  }

  function renderDaftar() {
    const kata = $('cari').value.trim().toLowerCase();
    const tampil = semua.filter(
      (s) => !kata || s.nama.toLowerCase().includes(kata) || s.slug.includes(kata)
    );
    const daftar = $('daftar');
    daftar.replaceChildren();
    $('judul-daftar').textContent = 'Sekolah terdaftar (' + semua.length + ')';
    if (tampil.length === 0) {
      daftar.append(
        el(
          'div',
          'panel kosong',
          semua.length ? 'Tidak ada yang cocok.' : 'Belum ada sekolah. Buat yang pertama di formulir atas.'
        )
      );
      return;
    }
    tampil.forEach((s) => daftar.append(buatKartu(s)));
  }

  async function muat() {
    const r = await api('GET', '/sekolah');
    if (!r.ok) return;
    semua = r.data.sekolah;
    renderRingkas(r.data.ringkasan);
    renderDaftar();
  }

  async function masuk() {
    tampilkanDashboard();
    await muat();
  }

  // ----- login -----
  $('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const galat = $('galat-login');
    const t = $('tombol-login');
    galat.textContent = '';
    t.disabled = true;
    const r = await api('POST', '/login', {
      username: $('lu').value.trim(),
      password: $('lp').value,
    });
    t.disabled = false;
    if (!r.ok) {
      galat.textContent =
        r.status === 429
          ? 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.'
          : r.data.error || 'Gagal masuk';
      return;
    }
    $('lp').value = '';
    await masuk();
  });

  $('keluar').addEventListener('click', async () => {
    await api('POST', '/logout');
    tampilkanLogin();
  });

  // ----- form tambah sekolah -----
  function jadiSlug(t) {
    return t
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
  }
  let slugDisentuh = false;
  $('f-slug').addEventListener('input', () => {
    slugDisentuh = true;
  });
  $('f-nama').addEventListener('input', () => {
    if (!slugDisentuh) $('f-slug').value = jadiSlug($('f-nama').value);
  });

  $('form-sekolah').addEventListener('submit', async (e) => {
    e.preventDefault();
    const galat = $('galat-tambah');
    const t = $('tombol-tambah');
    galat.textContent = '';

    const badan = {
      nama: $('f-nama').value.trim(),
      slug: $('f-slug').value.trim(),
      bulan: Number($('f-bulan').value),
    };
    const wa = $('f-wa').value.replace(/[\s-]/g, '');
    if (wa) badan.kontak_wa = wa;
    const batas = $('f-batas').value.trim();
    if (batas) badan.batas_guru = Number(batas);
    const sandi = $('f-sandi').value;
    if (sandi) badan.password = sandi;

    t.disabled = true;
    const r = await api('POST', '/sekolah', badan);
    t.disabled = false;
    if (!r.ok) {
      galat.textContent = r.data.error || 'Gagal membuat sekolah';
      return;
    }
    tampilSandi('Sekolah berhasil dibuat', r.data.sekolah.nama, r.data.sekolah.slug, r.data.password);
    $('form-sekolah').reset();
    slugDisentuh = false;
    await muat();
  });

  $('cari').addEventListener('input', renderDaftar);

  // ----- mulai: cek sudah login atau belum -----
  (async () => {
    const r = await api('GET', '/saya');
    if (r.ok) await masuk();
    else tampilkanLogin();
  })();
})();
