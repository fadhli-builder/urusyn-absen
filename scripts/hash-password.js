const bcrypt = require('bcrypt');

const pw = process.argv[2];
if (!pw || pw.length < 12) {
  console.error("Pakai: node scripts/hash-password.js 'password-minimal-12-karakter'");
  process.exit(1);
}
bcrypt.hash(pw, 12).then((h) => {
  console.log("SUPERADMIN_PASSWORD_HASH='" + h + "'");
});
