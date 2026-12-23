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

UPDATE artwork_images i
JOIN (
  SELECT artwork_id, MIN(id) AS first_image_id
  FROM artwork_images
  GROUP BY artwork_id
) firsts ON firsts.artwork_id = i.artwork_id
LEFT JOIN (
  SELECT artwork_id
  FROM artwork_images
  WHERE is_primary = 1
  GROUP BY artwork_id
) primaries ON primaries.artwork_id = i.artwork_id
SET i.is_primary = 1
WHERE i.id = firsts.first_image_id AND primaries.artwork_id IS NULL;

UPDATE artwork_images i
JOIN (
  SELECT artwork_id, MIN(id) AS keep_image_id
  FROM artwork_images
  WHERE is_primary = 1
  GROUP BY artwork_id
) keepers ON keepers.artwork_id = i.artwork_id
SET i.is_primary = 0
WHERE i.is_primary = 1 AND i.id <> keepers.keep_image_id;