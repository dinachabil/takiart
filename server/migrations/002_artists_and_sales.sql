CREATE TABLE IF NOT EXISTS artists (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(190) NOT NULL,
  slug VARCHAR(220) NOT NULL UNIQUE,
  photo VARCHAR(500) NULL,
  cover_image VARCHAR(500) NULL,
  bio TEXT NULL,
  city VARCHAR(120) NULL,
  country VARCHAR(120) NULL DEFAULT 'Morocco',
  style VARCHAR(190) NULL,
  instagram VARCHAR(500) NULL,
  website VARCHAR(500) NULL,
  is_published TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  artwork_id BIGINT UNSIGNED NOT NULL,
  artist_id BIGINT UNSIGNED NULL,
  customer_name VARCHAR(190) NOT NULL,
  phone VARCHAR(50) NOT NULL,
  email VARCHAR(190) NULL,
  message TEXT NULL,
  status ENUM('new','contacted','confirmed','completed','cancelled') NOT NULL DEFAULT 'new',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_purchase_status(status),
  CONSTRAINT fk_purchase_artwork FOREIGN KEY (artwork_id) REFERENCES artworks(id) ON DELETE CASCADE,
  CONSTRAINT fk_purchase_artist FOREIGN KEY (artist_id) REFERENCES artists(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO artists(name,slug,bio,city,country,is_published)
VALUES('Ilhame Taki','ilhame-taki','Moroccan painter exploring identity, women, cultural memory and popular traditions.','Rabat–Salé','Morocco',1);
UPDATE artworks SET artist_id=(SELECT id FROM artists WHERE slug='ilhame-taki' LIMIT 1) WHERE artist_id IS NULL;
