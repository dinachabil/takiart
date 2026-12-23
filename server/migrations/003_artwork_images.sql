CREATE TABLE IF NOT EXISTS artwork_images (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  artwork_id BIGINT UNSIGNED NOT NULL,
  image VARCHAR(500) NOT NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_artwork_images_artwork_sort (artwork_id, sort_order),
  INDEX idx_artwork_images_primary (artwork_id, is_primary),
  CONSTRAINT fk_artwork_images_artwork FOREIGN KEY (artwork_id) REFERENCES artworks(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO artwork_images (artwork_id, image, is_primary, sort_order)
SELECT a.id, a.image, 1, 0
FROM artworks a
WHERE NOT EXISTS (
  SELECT 1 FROM artwork_images i WHERE i.artwork_id = a.id
);

CREATE TEMPORARY TABLE taki_first_image (
  artwork_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  first_image_id BIGINT UNSIGNED NOT NULL
);

INSERT INTO taki_first_image (artwork_id, first_image_id)
SELECT artwork_id, MIN(id) FROM artwork_images GROUP BY artwork_id;

CREATE TEMPORARY TABLE taki_has_primary (
  artwork_id BIGINT UNSIGNED NOT NULL PRIMARY KEY
);

INSERT INTO taki_has_primary (artwork_id)
SELECT artwork_id FROM artwork_images WHERE is_primary = 1 GROUP BY artwork_id;

UPDATE artwork_images i
JOIN taki_first_image f ON f.artwork_id = i.artwork_id
LEFT JOIN taki_has_primary h ON h.artwork_id = i.artwork_id
SET i.is_primary = 1
WHERE i.id = f.first_image_id AND h.artwork_id IS NULL;

DROP TEMPORARY TABLE taki_has_primary;

CREATE TEMPORARY TABLE taki_keep_primary (
  artwork_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  keep_image_id BIGINT UNSIGNED NOT NULL
);

INSERT INTO taki_keep_primary (artwork_id, keep_image_id)
SELECT artwork_id, MIN(id) FROM artwork_images WHERE is_primary = 1 GROUP BY artwork_id;

UPDATE artwork_images i
JOIN taki_keep_primary k ON k.artwork_id = i.artwork_id
SET i.is_primary = 0
WHERE i.is_primary = 1 AND i.id <> k.keep_image_id;

DROP TEMPORARY TABLE taki_keep_primary;
DROP TEMPORARY TABLE taki_first_image;