ALTER TABLE matches
  ADD COLUMN game_variant VARCHAR(10) NOT NULL DEFAULT 'classic',
  ADD COLUMN chaos_intensity VARCHAR(10) NULL;
