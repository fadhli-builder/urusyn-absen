ALTER TABLE sekolah
  ADD COLUMN IF NOT EXISTS batas_guru integer,
  ADD COLUMN IF NOT EXISTS kontak_wa text;

ALTER TABLE sekolah
  ADD CONSTRAINT sekolah_batas_guru_check
  CHECK (batas_guru IS NULL OR (batas_guru >= 1 AND batas_guru <= 1000));
