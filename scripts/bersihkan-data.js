const { pool, query } = require('../src/db/query');
const { bersihkanData } = require('../src/services/bersihkanData');

const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const hapusGuru = args.includes('--guru');
const hapusAbsensi = args.includes('--absensi');
const konfirmasi = (args.find((a) => a.startsWith('--konfirmasi=')) || '').slice('--konfirmasi='.length);

function bantuan() {
  console.error('Pakai:');
  console.error('  node scripts/bersihkan-data.js <slug> --absensi              (hanya riwayat absensi + foto)');
  console.error('  node scripts/bersihkan-data.js <slug> --guru                 (guru + riwayat absensi + foto)');
  console.error('Tanpa --konfirmasi hanya SIMULASI. Untuk benar-benar menghapus tambahkan:');
  console.error('  --konfirmasi=<slug yang sama>');
  process.exitCode = 1;
}

async function main() {
  if (!slug || (!hapusGuru && !hapusAbsensi)) return bantuan();
  if (konfirmasi && konfirmasi !== slug) {
    console.error(`Konfirmasi "${konfirmasi}" tidak sama dengan slug "${slug}". Tidak ada yang dihapus.`);
    process.exitCode = 1;
    return;
  }

  const db = (await query('SELECT current_database() AS nama')).rows[0].nama;
  const jalankan = konfirmasi === slug;
  const r = await bersihkanData({ slug, hapusGuru, jalankan });

  console.log(`Database : ${db}`);
  console.log(`Sekolah  : ${r.sekolah} (${slug})`);
  console.log(`Riwayat absensi : ${r.absensi} baris`);
  console.log(`Guru            : ${r.guru} orang${hapusGuru ? '' : ' (tidak dihapus)'}`);
  console.log(`File foto di disk : ${r.fileFoto} file`);
  if (r.dihapus) {
    console.log('\nSELESAI: data di atas sudah dihapus. Sekolah, akun admin, dan pengaturan tetap ada.');
  } else {
    console.log('\nSIMULASI: belum ada yang dihapus.');
    console.log(`Untuk menghapus beneran, ulangi perintah yang sama dan tambahkan: --konfirmasi=${slug}`);
  }
}

main()
  .catch((err) => {
    console.error('Gagal:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
