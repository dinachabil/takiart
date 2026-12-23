import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3001);
const pool = mysql.createPool({
  host: process.env.DATABASE_HOST || '127.0.0.1',
  port: Number(process.env.DATABASE_PORT || 3306),
  user: process.env.DATABASE_USER || 'root',
  password: process.env.DATABASE_PASSWORD || '',
  database: process.env.DATABASE_NAME || 'taki_art',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  allowPublicKeyRetrieval: ['localhost', '127.0.0.1', '::1'].includes(process.env.DATABASE_HOST || '127.0.0.1')
});

app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(',') || 'http://localhost:5173' }));
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(path.resolve(process.env.UPLOAD_DIR || 'public/uploads')));

const AVAILABILITY_VALUES = new Set(['available', 'reserved', 'sold']);
const DEFAULT_SETTINGS = {
  whatsapp: '212668880711',
  email: 'ilhametaki1992@gmail.com',
  instagram: '',
  linkedin: '',
  facebook: '',
  logo: 'TAKI ART'
};

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.admin = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
}

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function parsePositiveId(value) {
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null;
}

function cleanText(value, maxLength = 5000) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function normalizeImageUrl(value) {
  const text = cleanText(value, 500);
  return /^(https?:\/\/|\/)/i.test(text) ? text : null;
}

function normalizeAvailability(value) {
  const availability = String(value ?? 'available').trim().toLowerCase();
  return AVAILABILITY_VALUES.has(availability) ? availability : null;
}

function normalizePrice(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0 || price > 99999999.99) return null;
  return price.toFixed(2);
}

function normalizeImagesList(images, fallbackImage) {
  const source = Array.isArray(images) ? images : [];
  const normalized = source
    .map((entry, index) => {
      const image = typeof entry === 'string' ? entry : entry?.image;
      const url = normalizeImageUrl(image);
      if (!url) return null;
      return {
        id: entry && typeof entry === 'object' && entry.id ? parsePositiveId(entry.id) : null,
        image: url,
        is_primary: Boolean(entry?.is_primary ?? entry?.isPrimary ?? index === 0),
        sort_order: Number.isFinite(Number(entry?.sort_order ?? entry?.sortOrder))
          ? Math.max(0, Math.trunc(Number(entry?.sort_order ?? entry?.sortOrder ?? index)))
          : index
      };
    })
    .filter(Boolean);

  if (!normalized.length && normalizeImageUrl(fallbackImage)) {
    normalized.push({ id: null, image: normalizeImageUrl(fallbackImage), is_primary: true, sort_order: 0 });
  }
  if (!normalized.length) return [];

  const primary = normalized.find(image => image.is_primary) || normalized[0];
  normalized.forEach(image => { image.is_primary = image === primary; });
  normalized.sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order);
  normalized.forEach((image, index) => { image.sort_order = index; });
  return normalized;
}

async function syncArtworkPrimaryImage(connection, artworkId) {
  const [rows] = await connection.execute(
    `SELECT image FROM artwork_images
     WHERE artwork_id = ? AND is_primary = 1
     ORDER BY id LIMIT 1`,
    [artworkId]
  );
  if (rows.length) await connection.execute('UPDATE artworks SET image = ? WHERE id = ?', [rows[0].image, artworkId]);
}

async function replaceArtworkImages(connection, artworkId, images) {
  if (!images.length) throw new Error('At least one artwork image is required');
  await connection.execute('DELETE FROM artwork_images WHERE artwork_id = ?', [artworkId]);
  for (const [index, image] of images.entries()) {
    await connection.execute(
      'INSERT INTO artwork_images(artwork_id,image,is_primary,sort_order) VALUES(?,?,?,?)',
      [artworkId, image.image, image.is_primary ? 1 : 0, Number.isFinite(Number(image.sort_order)) ? Number(image.sort_order) : index]
    );
  }
  await syncArtworkPrimaryImage(connection, artworkId);
}

async function loadArtworkWithImages(artworkId, connection = pool) {
  const [artworks] = await connection.execute(
    `SELECT a.id,a.title,a.category,a.image,a.description,a.artist_id AS artistId,a.price,a.currency,
            a.dimensions,a.medium,a.availability,a.is_published AS published,a.sort_order,
            ar.name AS artistName,ar.slug AS artistSlug,ar.photo AS artistPhoto,
            ar.cover_image AS artistCoverImage,ar.bio AS artistBio,ar.city AS artistCity,
            ar.country AS artistCountry,ar.style AS artistStyle,ar.instagram AS artistInstagram,
            ar.website AS artistWebsite
     FROM artworks a
     LEFT JOIN artists ar ON ar.id = a.artist_id
     WHERE a.id = ?
     LIMIT 1`,
    [artworkId]
  );
  if (!artworks.length) return null;

  const [images] = await connection.execute(
    'SELECT id,image,is_primary,sort_order FROM artwork_images WHERE artwork_id = ? ORDER BY is_primary DESC, sort_order, id',
    [artworkId]
  );
  const artwork = artworks[0];
  const normalizedImages = images.length
    ? images.map(image => ({ ...image, is_primary: Boolean(image.is_primary) }))
    : [{ id: null, image: artwork.image, is_primary: true, sort_order: 0 }];
  const primary = normalizedImages.find(image => image.is_primary) || normalizedImages[0];

  return {
    ...artwork,
    artist: artwork.artistId
      ? {
          id: artwork.artistId,
          name: artwork.artistName,
          slug: artwork.artistSlug,
          photo: artwork.artistPhoto,
          coverImage: artwork.artistCoverImage,
          bio: artwork.artistBio,
          city: artwork.artistCity,
          country: artwork.artistCountry,
          style: artwork.artistStyle,
          instagram: artwork.artistInstagram,
          website: artwork.artistWebsite
        }
      : null,
    images: normalizedImages,
    primaryImage: primary?.image || artwork.image
  };
}

function validateArtworkPayload(body, { partial = false } = {}) {
  const errors = [];
  const data = {};

  if (!partial || body.title !== undefined) {
    const title = cleanText(body.title, 255);
    if (!title) errors.push('Title is required');
    data.title = title;
  }
  if (!partial || body.category !== undefined) data.category = cleanText(body.category, 190) || 'Unsorted';
  if (!partial || body.description !== undefined) data.description = cleanText(body.description, 100000);
  if (!partial || body.dimensions !== undefined) data.dimensions = cleanText(body.dimensions, 190) || null;
  if (!partial || body.medium !== undefined) data.medium = cleanText(body.medium, 190) || null;

  if (!partial || body.currency !== undefined) {
    const currency = cleanText(body.currency, 8).toUpperCase() || 'MAD';
    if (!/^[A-Z0-9]{2,8}$/.test(currency)) errors.push('Currency is invalid');
    data.currency = currency;
  }

  if (!partial || body.price !== undefined) {
    const price = normalizePrice(body.price);
    if (body.price !== null && body.price !== undefined && String(body.price).trim() !== '' && price === null) {
      errors.push('Price must be a positive number');
    }
    data.price = price;
  }

  if (!partial || body.availability !== undefined) {
    const availability = normalizeAvailability(body.availability);
    if (!availability) errors.push('Availability must be available, reserved or sold');
    data.availability = availability;
  }

  if (!partial || body.artistId !== undefined) {
    if (body.artistId === null || body.artistId === undefined || body.artistId === '') data.artistId = null;
    else {
      const artistId = parsePositiveId(body.artistId);
      if (!artistId) errors.push('Artist id is invalid');
      else data.artistId = artistId;
    }
  }

  if (!partial || body.published !== undefined) data.published = ![false, 0, '0', 'false'].includes(body.published);

  // Main image is optional when an images array is provided.
  if (body.image !== undefined) {
    const image = normalizeImageUrl(body.image);
    if (!image) errors.push('Image path is invalid');
    data.image = image;
  }

  // Normalize all artwork images.
  if (body.images !== undefined) {
    if (!Array.isArray(body.images)) {
      errors.push('Images must be an array');
    } else {
      const images = normalizeImagesList(body.images, data.image);
      if (!images.length) errors.push('At least one artwork image is required');
      data.images = images;
    }
  }

  // A new artwork must have at least one image.
  if (!partial && !data.image && !data.images?.length) {
    errors.push('At least one artwork image is required');
  }

  return { errors, data };
}

async function assertArtistExists(artistId) {
  if (!artistId) return true;
  const [rows] = await pool.execute('SELECT id FROM artists WHERE id = ? LIMIT 1', [artistId]);
  return rows.length > 0;
}

async function updatePrimaryImageOnly(connection, artworkId, image) {
  const [primary] = await connection.execute(
    'SELECT id FROM artwork_images WHERE artwork_id = ? AND is_primary = 1 ORDER BY id LIMIT 1',
    [artworkId]
  );
  if (primary.length) {
    await connection.execute('UPDATE artwork_images SET image = ? WHERE id = ?', [image, primary[0].id]);
  } else {
    const [first] = await connection.execute(
      'SELECT id FROM artwork_images WHERE artwork_id = ? ORDER BY sort_order, id LIMIT 1',
      [artworkId]
    );
    if (first.length) await connection.execute('UPDATE artwork_images SET image = ? WHERE id = ?', [image, first[0].id]);
    else await connection.execute('INSERT INTO artwork_images(artwork_id,image,is_primary,sort_order) VALUES(?,?,1,0)', [artworkId, image]);
  }
  await syncArtworkPrimaryImage(connection, artworkId);
}

async function ensureArtworkImagesTable() {
  const [tables] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = 'artwork_images'`
  );
  if (!Number(tables[0].n)) {
    await pool.query(
      `CREATE TABLE artwork_images (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        artwork_id BIGINT UNSIGNED NOT NULL,
        image VARCHAR(500) NOT NULL,
        is_primary TINYINT(1) NOT NULL DEFAULT 0,
        sort_order INT NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_artwork_images_artwork_sort (artwork_id, sort_order),
        INDEX idx_artwork_images_primary (artwork_id, is_primary),
        CONSTRAINT fk_artwork_images_artwork FOREIGN KEY (artwork_id) REFERENCES artworks(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
    console.log('Created artwork_images table.');
  }

  const [missing] = await pool.query(
    `SELECT a.id, a.image FROM artworks a
     LEFT JOIN artwork_images i ON i.artwork_id = a.id
     WHERE i.id IS NULL`
  );
  for (const artwork of missing) {
    await pool.execute('INSERT INTO artwork_images(artwork_id,image,is_primary,sort_order) VALUES(?,?,1,0)', [artwork.id, artwork.image]);
  }

  const [imageRows] = await pool.query(
    'SELECT id,artwork_id,is_primary FROM artwork_images ORDER BY artwork_id,is_primary DESC,sort_order,id'
  );
  const grouped = new Map();
  for (const image of imageRows) {
    if (!grouped.has(image.artwork_id)) grouped.set(image.artwork_id, []);
    grouped.get(image.artwork_id).push(image);
  }
  for (const [artworkId, images] of grouped) {
    const primary = images.find(image => image.is_primary) || images[0];
    if (!primary) continue;
    if (!images.some(image => image.is_primary)) {
      await pool.execute('UPDATE artwork_images SET is_primary = 0 WHERE artwork_id = ?', [artworkId]);
    }
    await pool.execute('UPDATE artwork_images SET is_primary = 1 WHERE id = ?', [primary.id]);
    await pool.execute('UPDATE artworks SET image = ? WHERE id = ? AND image <> ?', [primary.image, artworkId, primary.image]);
  }
}

app.get('/api/health', asyncRoute(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true, database: 'connected' });
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const email = cleanText(req.body?.email, 190).toLowerCase();
  const password = String(req.body?.password || '');
  const [rows] = await pool.execute('SELECT id,email,password_hash FROM admins WHERE email=? LIMIT 1', [email]);
  if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
    return res.status(401).json({ error: 'Email or password incorrect' });
  }
  const token = jwt.sign({ id: rows[0].id, email: rows[0].email }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token, admin: { email: rows[0].email } });
}));

app.get('/api/artworks', asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT a.id,a.title,a.category,a.image,a.description,a.artist_id AS artistId,a.price,a.currency,
            a.dimensions,a.medium,a.availability,ar.name AS artistName,ar.slug AS artistSlug
     FROM artworks a
     LEFT JOIN artists ar ON ar.id = a.artist_id
     WHERE a.is_published = 1
     ORDER BY a.sort_order,a.id`
  );
  const [images] = await pool.query(
    'SELECT id,artwork_id AS artworkId,image,is_primary,sort_order FROM artwork_images ORDER BY artwork_id,is_primary DESC,sort_order,id'
  );
  const grouped = new Map();
  for (const image of images) {
    if (!grouped.has(image.artworkId)) grouped.set(image.artworkId, []);
    grouped.get(image.artworkId).push(image);
  }
  res.json(
    rows.map(artwork => ({
      ...artwork,
      images: grouped.get(artwork.id) || [{ id: null, image: artwork.image, is_primary: 1, sort_order: 0 }]
    }))
  );
}));

app.get('/api/artworks/:id', asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  if (!artworkId) return res.status(400).json({ error: 'Invalid artwork id' });
  const artwork = await loadArtworkWithImages(artworkId);
  if (!artwork || !artwork.published) return res.status(404).json({ error: 'Artwork not found' });
  res.json(artwork);
}));

app.get('/api/settings', asyncRoute(async (_req, res) => {
  const [rows] = await pool.query('SELECT content_json FROM site_content WHERE content_key=?', ['cms']);
  let cms = {};
  if (rows.length) {
    try { cms = JSON.parse(rows[0].content_json) || {}; } catch { cms = {}; }
  }
  const saved = cms.settings || {};
  res.json({
    settings: {
      whatsapp: saved.whatsapp || DEFAULT_SETTINGS.whatsapp,
      email: saved.email || DEFAULT_SETTINGS.email,
      instagram: saved.instagram || '',
      linkedin: saved.linkedin || '',
      facebook: saved.facebook || '',
      logo: saved.logo || DEFAULT_SETTINGS.logo
    }
  });
}));

app.get('/api/artists', asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    'SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website FROM artists WHERE is_published=1 ORDER BY name'
  );
  res.json(rows);
}));

app.get('/api/artists/:slug', asyncRoute(async (req, res) => {
  const [rows] = await pool.execute(
    'SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website FROM artists WHERE slug=? AND is_published=1 LIMIT 1',
    [req.params.slug]
  );
  if (!rows.length) return res.status(404).json({ error: 'Artist not found' });
  const [works] = await pool.execute(
    'SELECT id,title,category,image,description,price,currency,dimensions,medium,availability FROM artworks WHERE artist_id=? AND is_published=1 ORDER BY sort_order,id',
    [rows[0].id]
  );
  res.json({ ...rows[0], artworks: works });
}));

app.get('/api/admin/artworks', auth, asyncRoute(async (_req, res) => {
  const [artworks] = await pool.query(
    'SELECT id,title,category,image,description,artist_id AS artistId,price,currency,dimensions,medium,availability,is_published AS published,sort_order FROM artworks ORDER BY sort_order,id'
  );
  const [images] = await pool.query(
    'SELECT id,artwork_id AS artworkId,image,is_primary,sort_order FROM artwork_images ORDER BY artwork_id,is_primary DESC,sort_order,id'
  );
  const grouped = new Map();
  for (const image of images) {
    if (!grouped.has(image.artworkId)) grouped.set(image.artworkId, []);
    grouped.get(image.artworkId).push(image);
  }
  res.json(
    artworks.map(artwork => ({
      ...artwork,
      images: grouped.get(artwork.id) || [{ id: null, image: artwork.image, is_primary: 1, sort_order: 0 }]
    }))
  );
}));

app.get('/api/admin/artworks/:id', auth, asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  if (!artworkId) return res.status(400).json({ error: 'Invalid artwork id' });
  const artwork = await loadArtworkWithImages(artworkId);
  if (!artwork) return res.status(404).json({ error: 'Artwork not found' });
  res.json(artwork);
}));

app.post('/api/admin/artworks', auth, asyncRoute(async (req, res) => {
  const { data, errors } = validateArtworkPayload(req.body || {});

  if (errors.length) {
    return res.status(400).json({ error: errors[0], errors });
  }

  if (data.artistId && !(await assertArtistExists(data.artistId))) {
    return res.status(400).json({ error: 'Selected artist does not exist' });
  }

  // Use all submitted images, or the main image as fallback.
  const artworkImages = data.images?.length
    ? data.images
    : [{
        image: data.image,
        is_primary: true,
        sort_order: 0
      }];

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [orders] = await connection.query(
      'SELECT COALESCE(MAX(sort_order),0)+1 AS nextSort FROM artworks'
    );

    const [result] = await connection.execute(
      `INSERT INTO artworks
        (title,category,image,description,is_published,artist_id,price,currency,dimensions,medium,availability,sort_order)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        data.title,
        data.category,
        artworkImages[0].image,
        data.description || '',
        data.published ? 1 : 0,
        data.artistId || null,
        data.price,
        data.currency || 'MAD',
        data.dimensions,
        data.medium,
        data.availability || 'available',
        orders[0].nextSort
      ]
    );

    // Save all artwork images.
    await replaceArtworkImages(
      connection,
      result.insertId,
      artworkImages
    );

    const artwork = await loadArtworkWithImages(
      result.insertId,
      connection
    );

    await connection.commit();

    res.status(201).json(artwork);

  } catch (error) {
    await connection.rollback();
    throw error;

  } finally {
    connection.release();
  }
}));

app.put('/api/admin/artworks/:id', auth, asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  if (!artworkId) return res.status(400).json({ error: 'Invalid artwork id' });
  const { data, errors } = validateArtworkPayload(req.body || {}, { partial: true });
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  if (data.artistId && !(await assertArtistExists(data.artistId))) {
    return res.status(400).json({ error: 'Selected artist does not exist' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute('SELECT id FROM artworks WHERE id=? FOR UPDATE', [artworkId]);
    if (!existing.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Artwork not found' });
    }

    if (data.images) {
      await replaceArtworkImages(connection, artworkId, data.images);
    } else if (data.image) {
      await updatePrimaryImageOnly(connection, artworkId, data.image);
    }

    const assignments = [];
    const values = [];
    const set = (column, value) => { assignments.push(`${column}=?`); values.push(value); };
    if (data.title !== undefined) set('title', data.title);
    if (data.category !== undefined) set('category', data.category);
    if (data.description !== undefined) set('description', data.description);
    if (data.dimensions !== undefined) set('dimensions', data.dimensions);
    if (data.medium !== undefined) set('medium', data.medium);
    if (data.currency !== undefined) set('currency', data.currency);
    if (data.price !== undefined) set('price', data.price);
    if (data.availability !== undefined) set('availability', data.availability);
    if (data.artistId !== undefined) set('artist_id', data.artistId || null);
    if (data.published !== undefined) set('is_published', data.published ? 1 : 0);
    if (data.sort_order !== undefined) set('sort_order', data.sort_order);
    if (data.images) set('image', data.images[0].image);
    else if (data.image !== undefined) set('image', data.image);

    if (assignments.length) {
      values.push(artworkId);
      await connection.execute(`UPDATE artworks SET ${assignments.join(',')} WHERE id=?`, values);
    }

    const artwork = await loadArtworkWithImages(artworkId, connection);
    await connection.commit();
    res.json(artwork);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.delete('/api/admin/artworks/:id', auth, asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  if (!artworkId) return res.status(400).json({ error: 'Invalid artwork id' });
  const [requests] = await pool.execute('SELECT COUNT(*) AS n FROM purchase_requests WHERE artwork_id=?', [artworkId]);
  if (Number(requests[0].n) > 0) {
    return res.status(409).json({ error: 'This artwork has purchase requests and cannot be deleted. Contact the requests or archive the artwork instead.' });
  }
  const [result] = await pool.execute('DELETE FROM artworks WHERE id=?', [artworkId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Artwork not found' });
  res.json({ ok: true });
}));

app.get('/api/admin/artworks/:id/images', auth, asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  if (!artworkId) return res.status(400).json({ error: 'Invalid artwork id' });
  const [artwork] = await pool.execute('SELECT id FROM artworks WHERE id=? LIMIT 1', [artworkId]);
  if (!artwork.length) return res.status(404).json({ error: 'Artwork not found' });
  const [images] = await pool.query(
    'SELECT id,image,is_primary,sort_order,created_at FROM artwork_images WHERE artwork_id=? ORDER BY is_primary DESC,sort_order,id',
    [artworkId]
  );
  res.json(images);
}));

app.patch('/api/admin/artworks/:id/images/:imageId', auth, asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  const imageId = parsePositiveId(req.params.imageId);
  if (!artworkId || !imageId) return res.status(400).json({ error: 'Invalid artwork or image id' });
  const hasPrimary = req.body?.is_primary !== undefined || req.body?.isPrimary !== undefined;
  const hasSort = req.body?.sort_order !== undefined || req.body?.sortOrder !== undefined;
  if (!hasPrimary && !hasSort) return res.status(400).json({ error: 'No image changes provided' });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [image] = await connection.execute(
      'SELECT id FROM artwork_images WHERE id=? AND artwork_id=? FOR UPDATE',
      [imageId, artworkId]
    );
    if (!image.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Image not found' });
    }
    if (hasPrimary && Boolean(req.body.is_primary ?? req.body.isPrimary)) {
      await connection.execute('UPDATE artwork_images SET is_primary=0 WHERE artwork_id=?', [artworkId]);
      await connection.execute('UPDATE artwork_images SET is_primary=1 WHERE id=?', [imageId]);
    }
    if (hasSort) {
      const sortOrder = Number(req.body.sort_order ?? req.body.sortOrder);
      if (!Number.isFinite(sortOrder) || sortOrder < 0) {
        await connection.rollback();
        return res.status(400).json({ error: 'sort_order must be a non-negative number' });
      }
      await connection.execute('UPDATE artwork_images SET sort_order=? WHERE id=?', [Math.trunc(sortOrder), imageId]);
    }
    await syncArtworkPrimaryImage(connection, artworkId);
    await connection.commit();
    res.json(await loadArtworkWithImages(artworkId, connection));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.delete('/api/admin/artworks/:id/images/:imageId', auth, asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  const imageId = parsePositiveId(req.params.imageId);
  if (!artworkId || !imageId) return res.status(400).json({ error: 'Invalid artwork or image id' });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [target] = await connection.execute(
      'SELECT id,is_primary FROM artwork_images WHERE id=? AND artwork_id=? FOR UPDATE',
      [imageId, artworkId]
    );
    if (!target.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Image not found' });
    }
    const [images] = await connection.execute(
      'SELECT id,is_primary FROM artwork_images WHERE artwork_id=? ORDER BY is_primary DESC,sort_order,id FOR UPDATE',
      [artworkId]
    );
    if (images.length <= 1) {
      await connection.rollback();
      return res.status(409).json({ error: 'An artwork must keep at least one image' });
    }
    if (target[0].is_primary) {
      const next = images.find(image => image.id !== imageId);
      await connection.execute('UPDATE artwork_images SET is_primary=0 WHERE artwork_id=?', [artworkId]);
      await connection.execute('UPDATE artwork_images SET is_primary=1 WHERE id=?', [next.id]);
    }
    await connection.execute('DELETE FROM artwork_images WHERE id=?', [imageId]);
    await syncArtworkPrimaryImage(connection, artworkId);
    await connection.commit();
    res.json(await loadArtworkWithImages(artworkId, connection));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.put('/api/admin/artworks/:id/images/order', auth, asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  if (!artworkId) return res.status(400).json({ error: 'Invalid artwork id' });
  const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(parsePositiveId).filter(Boolean) : [];
  const primaryId = req.body?.primaryId ? parsePositiveId(req.body.primaryId) : null;
  if (!orderedIds.length || new Set(orderedIds).size !== orderedIds.length) {
    return res.status(400).json({ error: 'A unique, non-empty ordered image list is required' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [images] = await connection.execute(
      'SELECT id,is_primary FROM artwork_images WHERE artwork_id=? FOR UPDATE',
      [artworkId]
    );
    const validIds = new Set(images.map(image => image.id));
    if (orderedIds.length !== images.length || orderedIds.some(id => !validIds.has(id))) {
      await connection.rollback();
      return res.status(400).json({ error: 'Ordered image ids do not match this artwork gallery' });
    }
    for (const [index, id] of orderedIds.entries()) {
      await connection.execute('UPDATE artwork_images SET sort_order=? WHERE id=?', [index, id]);
    }
    const primary = primaryId || orderedIds.find(id => images.some(image => image.id === id && image.is_primary)) || orderedIds[0];
    if (primary) {
      await connection.execute('UPDATE artwork_images SET is_primary=0 WHERE artwork_id=?', [artworkId]);
      await connection.execute('UPDATE artwork_images SET is_primary=1 WHERE id=?', [primary]);
    }
    await syncArtworkPrimaryImage(connection, artworkId);
    await connection.commit();
    res.json(await loadArtworkWithImages(artworkId, connection));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.get('/api/admin/artists', auth, asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    'SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website,is_published AS published FROM artists ORDER BY created_at DESC'
  );
  res.json(rows);
}));

app.post('/api/admin/artists', auth, asyncRoute(async (req, res) => {
  const { name, slug, photo = '', coverImage = '', bio = '', city = '', country = 'Morocco', style = '', instagram = '', website = '', published = false } = req.body || {};
  if (!cleanText(name, 190) || !cleanText(slug, 220)) return res.status(400).json({ error: 'Artist name and page slug are required' });
  const [result] = await pool.execute(
    'INSERT INTO artists(name,slug,photo,cover_image,bio,city,country,style,instagram,website,is_published) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    [cleanText(name, 190), cleanText(slug, 220).toLowerCase(), photo, coverImage, bio, city, country, style, instagram, website, published ? 1 : 0]
  );
  const [rows] = await pool.execute(
    'SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website,is_published AS published FROM artists WHERE id=?',
    [result.insertId]
  );
  res.status(201).json(rows[0]);
}));

app.put('/api/admin/artists/:id', auth, asyncRoute(async (req, res) => {
  const { name, slug, photo = '', coverImage = '', bio = '', city = '', country = 'Morocco', style = '', instagram = '', website = '', published = false } = req.body || {};
  await pool.execute(
    'UPDATE artists SET name=?,slug=?,photo=?,cover_image=?,bio=?,city=?,country=?,style=?,instagram=?,website=?,is_published=? WHERE id=?',
    [cleanText(name, 190), cleanText(slug, 220).toLowerCase(), photo, coverImage, bio, city, country, style, instagram, website, published ? 1 : 0, req.params.id]
  );
  const [rows] = await pool.execute(
    'SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website,is_published AS published FROM artists WHERE id=?',
    [req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Artist not found' });
  res.json(rows[0]);
}));

app.delete('/api/admin/artists/:id', auth, asyncRoute(async (req, res) => {
  await pool.execute('UPDATE artworks SET artist_id=NULL WHERE artist_id=?', [req.params.id]);
  await pool.execute('DELETE FROM artists WHERE id=?', [req.params.id]);
  res.json({ ok: true });
}));

app.post('/api/purchase-requests', asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.body?.artworkId);
  const name = cleanText(req.body?.name, 190);
  const phone = cleanText(req.body?.phone, 50);
  const email = cleanText(req.body?.email, 190);
  const message = cleanText(req.body?.message, 5000);
  const errors = [];
  if (!artworkId) errors.push('A valid artwork is required');
  if (!name) errors.push('Customer name is required');
  if (!phone) errors.push('Phone number is required');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('A valid email address is required');
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [artworks] = await connection.execute(
      'SELECT id,artist_id AS artistId,availability FROM artworks WHERE id=? AND is_published=1 FOR UPDATE',
      [artworkId]
    );
    if (!artworks.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'This artwork is no longer available' });
    }
    const artwork = artworks[0];
    if (artwork.availability !== 'available') {
      await connection.rollback();
      return res.status(409).json({ error: `This artwork is ${artwork.availability} and cannot receive purchase requests` });
    }

    let artistId = artwork.artistId;
    if (artistId) {
      const [artists] = await connection.execute('SELECT id FROM artists WHERE id=? LIMIT 1', [artistId]);
      if (!artists.length) artistId = null;
    }

    const [result] = await connection.execute(
      'INSERT INTO purchase_requests(artwork_id,artist_id,customer_name,phone,email,message,status) VALUES(?,?,?,?,?,?,?)',
      [artworkId, artistId, name, phone, email || null, message || null, 'new']
    );
    await connection.commit();
    res.status(201).json({ ok: true, id: result.insertId, message: 'Your request has been received' });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.get('/api/admin/purchase-requests', auth, asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT pr.id,pr.artwork_id AS artworkId,pr.artist_id AS artistId,pr.customer_name AS customerName,
            pr.phone,pr.email,pr.message,pr.status,pr.created_at AS createdAt,
            a.title AS artworkTitle,a.image AS artworkImage,a.availability AS artworkAvailability,
            ar.name AS artistName
     FROM purchase_requests pr
     JOIN artworks a ON a.id=pr.artwork_id
     LEFT JOIN artists ar ON ar.id=pr.artist_id
     ORDER BY pr.created_at DESC`
  );
  res.json(rows);
}));

app.patch('/api/admin/purchase-requests/:id', auth, asyncRoute(async (req, res) => {
  const allowed = ['new', 'contacted', 'confirmed', 'completed', 'cancelled'];
  if (!allowed.includes(req.body?.status)) return res.status(400).json({ error: 'Invalid request status' });
  const [result] = await pool.execute('UPDATE purchase_requests SET status=? WHERE id=?', [req.body.status, req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Request not found' });
  res.json({ ok: true });
}));

app.get('/api/admin/stats', auth, asyncRoute(async (_req, res) => {
  const [artworkStats] = await pool.query(
    `SELECT COUNT(*) AS totalArtworks,
            COALESCE(SUM(availability='available'),0) AS availableArtworks,
            COALESCE(SUM(availability='reserved'),0) AS reservedArtworks,
            COALESCE(SUM(availability='sold'),0) AS soldArtworks
     FROM artworks`
  );
  const [requestStats] = await pool.query(
    `SELECT COUNT(*) AS totalRequests, COALESCE(SUM(status='new'),0) AS newRequests FROM purchase_requests`
  );
  res.json({ ...artworkStats[0], ...requestStats[0] });
}));

app.get('/api/admin/content/:key', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.execute('SELECT content_json FROM site_content WHERE content_key=?', [req.params.key]);
  res.json(rows.length ? rows[0].content_json : null);
}));

app.put('/api/admin/content/:key', auth, asyncRoute(async (req, res) => {
  await pool.execute(
    'INSERT INTO site_content(content_key,content_json) VALUES(?,?) ON DUPLICATE KEY UPDATE content_json=VALUES(content_json)',
    [req.params.key, JSON.stringify(req.body)]
  );
  res.json({ ok: true });
}));

app.get('/api/admin/ateliers', auth, asyncRoute(async (_req, res) => {
  const [rows] = await pool.query('SELECT id,title,description,DATE_FORMAT(event_date,"%Y-%m-%d") AS date,price,status FROM ateliers ORDER BY event_date,id');
  res.json(rows);
}));

app.post('/api/admin/ateliers', auth, asyncRoute(async (req, res) => {
  const { title, description = '', date = null, price = '', status = 'Draft' } = req.body || {};
  if (!cleanText(title, 255)) return res.status(400).json({ error: 'Atelier title is required' });
  const [result] = await pool.execute(
    'INSERT INTO ateliers(title,description,event_date,price,status) VALUES(?,?,?,?,?)',
    [cleanText(title, 255), description, date || null, price, status]
  );
  res.status(201).json({ id: result.insertId, title, description, date, price, status });
}));

app.delete('/api/admin/ateliers/:id', auth, asyncRoute(async (req, res) => {
  const [result] = await pool.execute('DELETE FROM ateliers WHERE id=?', [req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Atelier not found' });
  res.json({ ok: true });
}));

app.post('/api/messages', asyncRoute(async (req, res) => {
  const name = cleanText(req.body?.name, 190);
  const email = cleanText(req.body?.email, 190);
  const phone = cleanText(req.body?.phone, 50);
  const message = cleanText(req.body?.message, 10000);
  if (!name || !message || (!email && !phone)) return res.status(400).json({ error: 'Name, message and email or phone are required' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address' });
  const [result] = await pool.execute(
    'INSERT INTO messages(name,email,phone,message,source) VALUES(?,?,?,?,?)',
    [name, email || null, phone || null, message, 'website']
  );
  res.status(201).json({ ok: true, id: result.insertId, message: 'Message sent successfully' });
}));

app.get('/api/admin/messages', auth, asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    'SELECT id,name,email,phone,message,source,is_read AS isRead,created_at AS createdAt FROM messages ORDER BY created_at DESC'
  );
  res.json(rows);
}));

app.patch('/api/admin/messages/:id', auth, asyncRoute(async (req, res) => {
  const read = Boolean(req.body?.isRead);
  const [result] = await pool.execute('UPDATE messages SET is_read=? WHERE id=?', [read ? 1 : 0, req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Message not found' });
  res.json({ ok: true });
}));

app.delete('/api/admin/messages/:id', auth, asyncRoute(async (req, res) => {
  const [result] = await pool.execute('DELETE FROM messages WHERE id=?', [req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Message not found' });
  res.json({ ok: true });
}));

const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'public/uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${path.extname(file.originalname).toLowerCase()}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024, files: 12 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype))
});

function isSupportedImage(buffer) {
  if (!buffer || buffer.length < 12) return false;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp = buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50;
  const isGif = buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && (buffer[3] === 0x38 || buffer[3] === 0x39);
  return isJpeg || isPng || isWebp || isGif;
}

function cleanupFiles(files) {
  for (const file of files || []) {
    fs.promises.unlink(file.path).catch(() => {});
  }
}

app.post('/api/admin/upload', auth, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an image (JPG, PNG, WEBP or GIF), max 8 MB' });
  if (!isSupportedImage(fs.readFileSync(req.file.path))) {
    cleanupFiles([req.file]);
    return res.status(400).json({ error: 'That file is not a valid image' });
  }
  res.status(201).json({ url: `/uploads/${req.file.filename}` });
});

app.post('/api/admin/artworks/:id/images', auth, upload.array('images', 12), asyncRoute(async (req, res) => {
  const artworkId = parsePositiveId(req.params.id);
  if (!artworkId) return res.status(400).json({ error: 'Invalid artwork id' });
  if (!req.files?.length) return res.status(400).json({ error: 'Choose at least one image (JPG, PNG, WEBP or GIF), max 8 MB each' });
  if (req.files.some(file => !isSupportedImage(fs.readFileSync(file.path)))) {
    cleanupFiles(req.files);
    return res.status(400).json({ error: 'One or more files are not valid images' });
  }
  const [artwork] = await pool.execute('SELECT id FROM artworks WHERE id=? LIMIT 1', [artworkId]);
  if (!artwork.length) {
    cleanupFiles(req.files);
    return res.status(404).json({ error: 'Artwork not found' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.query('SELECT id FROM artwork_images WHERE artwork_id=? LIMIT 1', [artworkId]);
    const [orders] = await connection.query(
      'SELECT COALESCE(MAX(sort_order),-1)+1 AS nextSort FROM artwork_images WHERE artwork_id=?',
      [artworkId]
    );
    let nextSort = orders[0].nextSort;
    for (const file of req.files) {
      const isPrimary = existing.length === 0 && nextSort === 0;
      await connection.execute(
        'INSERT INTO artwork_images(artwork_id,image,is_primary,sort_order) VALUES(?,?,?,?)',
        [artworkId, `/uploads/${file.filename}`, isPrimary ? 1 : 0, nextSort]
      );
      nextSort += 1;
    }
    await syncArtworkPrimaryImage(connection, artworkId);
    await connection.commit();
    res.status(201).json(await loadArtworkWithImages(artworkId, connection));
  } catch (error) {
    await connection.rollback();
    cleanupFiles(req.files);
    throw error;
  } finally {
    connection.release();
  }
}));

const distDir = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(distDir, 'index.html'), err => { if (err) next(); });
  });
  console.log('Serving production build from dist/');
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Server error. Check API logs and database configuration.' });
});

async function ensureSchema() {
  try {
    const columns = [
      ['artist_id', 'BIGINT UNSIGNED NULL'],
      ['price', 'DECIMAL(10,2) NULL'],
      ['currency', "VARCHAR(8) NOT NULL DEFAULT 'MAD'"],
      ['dimensions', 'VARCHAR(190) NULL'],
      ['medium', 'VARCHAR(190) NULL'],
      ["availability", "ENUM('available','reserved','sold') NOT NULL DEFAULT 'available'"]
    ];
    for (const [column, definition] of columns) {
      const [exists] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name='artworks' AND column_name=?`,
        [column]
      );
      if (!Number(exists[0].n)) {
        await pool.query(`ALTER TABLE artworks ADD COLUMN ${column} ${definition}`);
        console.log(`Added artworks.${column}.`);
      }
    }

    const artistColumns = [
      ['photo', 'VARCHAR(500) NULL'],
      ['cover_image', 'VARCHAR(500) NULL'],
      ['bio', 'TEXT NULL'],
      ['city', 'VARCHAR(120) NULL'],
      ['country', "VARCHAR(120) NULL DEFAULT 'Morocco'"],
      ['style', 'VARCHAR(190) NULL'],
      ['instagram', 'VARCHAR(500) NULL'],
      ['website', 'VARCHAR(500) NULL'],
      ['is_published', 'TINYINT(1) NOT NULL DEFAULT 0']
    ];
    for (const [column, definition] of artistColumns) {
      const [exists] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name='artists' AND column_name=?`,
        [column]
      );
      if (!Number(exists[0].n)) {
        await pool.query(`ALTER TABLE artists ADD COLUMN ${column} ${definition}`);
        console.log(`Added artists.${column}.`);
      }
    }

    const [purchase] = await pool.query(
      `SELECT COUNT(*) AS n FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name='purchase_requests'`
    );
    if (!Number(purchase[0].n)) {
      await pool.query(
        `CREATE TABLE purchase_requests (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
      );
      console.log('Created purchase_requests table.');
    }

    await ensureArtworkImagesTable();
  } catch (error) {
    console.error('Schema initialization warning:', error.message);
  }
}

ensureSchema().then(() => {
  app.listen(PORT, () => console.log(`TAKI ART API listening on http://localhost:${PORT}`));
}).catch(error => {
  console.error('Failed to initialize schema:', error);
  app.listen(PORT, () => console.log(`TAKI ART API listening on http://localhost:${PORT}`));
});