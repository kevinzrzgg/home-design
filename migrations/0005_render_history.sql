-- Studio's "render history saved" entitlement is real storage: each cloud
-- render keeps its provider URL, the style it ran and the resolution it
-- produced, so the account's history and the per-tier facts are auditable.
ALTER TABLE cloud_renders ADD COLUMN image_url TEXT;
ALTER TABLE cloud_renders ADD COLUMN style TEXT;
ALTER TABLE cloud_renders ADD COLUMN resolution TEXT;
