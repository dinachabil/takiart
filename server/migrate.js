import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const db = await mysql.createConnection({
  host: process.env.DATABASE_HOST || '127.0.0.1',
  port: Number(process.env.DATABASE_PORT || 3306),
  user: process.env.DATABASE_USER || 'root',
  password: process.env.DATABASE_PASSWORD || '',
  database: process.env.DATABASE_NAME || 'taki_art',
  multipleStatements: true,
  allowPublicKeyRetrieval:
    (process.env.DATABASE_HOST || '127.0.0.1') === '127.0.0.1'
});
try {
  // Migration 001: Initial database
  const sql = fs.readFileSync(
    path.join(here, 'migrations/001_initial.sql'),
    'utf8'
  );

  await db.query(sql);

  const [done] = await db.execute(
    'SELECT migration FROM migrations WHERE migration = ?',
    ['001_initial.sql']
  );

  if (!done.length) {
    const seed = JSON.parse(
      fs.readFileSync(path.join(here, 'seed-artworks.json'), 'utf8')
    );

    const [count] = await db.query(
      'SELECT COUNT(*) AS n FROM artworks'
    );

    if (Number(count[0].n) === 0) {
      for (const a of seed) {
        await db.execute(
          `INSERT INTO artworks
          (id, title, category, image, description, is_published)
          VALUES (?, ?, ?, ?, ?, 1)`,
          [
            a.id,
            a.title,
            a.category,
            a.image,
            a.description || ''
          ]
        );
      }
    }

    for (const name of [
      'Cities & Memory',
      'Women & Identity',
      'Heritage & Symbols'
    ]) {
      await db.execute(
        'INSERT IGNORE INTO collections(name) VALUES(?)',
        [name]
      );
    }

    const cms = {
      ateliers: [],
      collections: [
        'Cities & Memory',
        'Women & Identity',
        'Heritage & Symbols'
      ],
      profile: {
        name: 'Ilhame Taki',
        bio: '',
        instagram: '',
        location: 'Rabat–Salé, Morocco'
      },
      wearable: {
        title: 'Wearable Art',
        description: '',
        image: '/images/wearable/wearable-01.jpg'
      },
      settings: {
        whatsapp: '212668880711',
        email: 'ilhametaki1992@gmail.com',
        instagram: '',
        linkedin: '',
        facebook: '',
        logo: 'TAKI ART'
      },
      messages: []
    };

    await db.execute(
      `INSERT INTO site_content(content_key, content_json)
       VALUES(?, ?)
       ON DUPLICATE KEY UPDATE content_key = content_key`,
      ['cms', JSON.stringify(cms)]
    );

    await db.execute(
      'INSERT INTO migrations(migration) VALUES(?)',
      ['001_initial.sql']
    );

    console.log('Applied initial migration.');
  }

  // Ensure messages table has phone column
  const [messagesPhone] = await db.execute(
    `SELECT COUNT(*) AS n
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'messages'
       AND column_name = 'phone'`
  );

  if (Number(messagesPhone[0].n) === 0) {
    await db.query(
      'ALTER TABLE messages ADD COLUMN phone VARCHAR(50) NULL AFTER email'
    );
    console.log('Added phone column to messages.');
  }

  // Migration 002: Artists and sales
  const [done2] = await db.execute(
    'SELECT migration FROM migrations WHERE migration = ?',
    ['002_artists_and_sales.sql']
  );

  if (!done2.length) {
    const artworkColumns = [
      ['artist_id', 'BIGINT UNSIGNED NULL'],
      ['price', 'DECIMAL(10,2) NULL'],
      ['currency', "VARCHAR(8) NOT NULL DEFAULT 'MAD'"],
      ['dimensions', 'VARCHAR(190) NULL'],
      ['medium', 'VARCHAR(190) NULL'],
      [
        'availability',
        "ENUM('available','reserved','sold') NOT NULL DEFAULT 'available'"
      ]
    ];

    for (const [column, definition] of artworkColumns) {
      const [exists] = await db.execute(
        `SELECT COUNT(*) AS n
         FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = ?
           AND column_name = ?`,
        ['artworks', column]
      );

      if (Number(exists[0].n) === 0) {
        await db.query(
          `ALTER TABLE artworks ADD COLUMN ${column} ${definition}`
        );
      }
    }

    const sql2 = fs.readFileSync(
      path.join(here, 'migrations/002_artists_and_sales.sql'),
      'utf8'
    );

    await db.query(sql2);

    await db.execute(
      'INSERT INTO migrations(migration) VALUES(?)',
      ['002_artists_and_sales.sql']
    );

    console.log('Applied artists and purchase requests migration.');
  }

  // Migration 003: artwork gallery images
  const [done3] = await db.execute(
    'SELECT migration FROM migrations WHERE migration = ?',
    ['003_artwork_images.sql']
  );

  if (!done3.length) {
    const sql3 = fs.readFileSync(
      path.join(here, 'migrations/003_artwork_images.sql'),
      'utf8'
    );

    await db.query(sql3);

    await db.execute(
      'INSERT INTO migrations(migration) VALUES(?)',
      ['003_artwork_images.sql']
    );

    console.log('Applied artwork gallery images migration.');
  }

  // Ensure the public CMS document exists without overwriting saved admin content.
  const [cmsRows] = await db.execute(
    'SELECT content_json FROM site_content WHERE content_key = ?',
    ['cms']
  );

  if (!cmsRows.length) {
    const cmsFallback = {
      ateliers: [],
      collections: [
        'Cities & Memory',
        'Women & Identity',
        'Heritage & Symbols'
      ],
      profile: {
        name: 'Ilhame Taki',
        bio: '',
        instagram: '',
        location: 'Rabat–Salé, Morocco'
      },
      wearable: {
        title: 'Wearable Art',
        description: '',
        image: '/images/wearable/wearable-01.jpg'
      },
      settings: {
        whatsapp: '212668880711',
        email: 'ilhametaki1992@gmail.com',
        instagram: '',
        linkedin: '',
        facebook: '',
        logo: 'TAKI ART'
      },
      messages: []
    };

    await db.execute(
      `INSERT INTO site_content(content_key, content_json)
       VALUES(?, ?)
       ON DUPLICATE KEY UPDATE content_key = content_key`,
      ['cms', JSON.stringify(cmsFallback)]
    );

    console.log('Created default CMS document.');
  }

  // Create admin account if it does not already exist
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    throw new Error(
      'Set ADMIN_EMAIL and ADMIN_PASSWORD in .env before running migrations.'
    );
  }

  const email = process.env.ADMIN_EMAIL.toLowerCase();

  const [admins] = await db.execute(
    'SELECT id FROM admins WHERE email = ?',
    [email]
  );

  if (!admins.length) {
    const hash = await bcrypt.hash(
      process.env.ADMIN_PASSWORD,
      12
    );

    await db.execute(
      'INSERT INTO admins(email, password_hash) VALUES(?, ?)',
      [email, hash]
    );

    console.log(`Created admin account: ${email}`);
  } else {
    console.log(`Admin account already exists: ${email}`);
  }

  console.log(
    'Database migrations complete. Seeded initial artworks if database was empty.'
  );

} catch (error) {
  console.error('Migration failed:', error);
  process.exitCode = 1;

} finally {
  await db.end();
}
