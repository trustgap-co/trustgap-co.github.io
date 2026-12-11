-- Photos in Cloudflare R2 (when the Worker has an R2 bucket bound as PHOTOS). A photo moved to R2 keeps
-- its row here (mime, sha256, size, checks) with in_r2 = 1 and an empty data column; the picture itself
-- is the R2 object photos/<sha256>. Without the binding nothing changes.
ALTER TABLE deal_photos ADD COLUMN in_r2 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dispute_photos ADD COLUMN in_r2 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE template_photos ADD COLUMN in_r2 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE seller_photos ADD COLUMN in_r2 INTEGER NOT NULL DEFAULT 0;
