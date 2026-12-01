ALTER TABLE content_catalog
  MODIFY COLUMN normalized_text VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL;
