# TAKI ART — Artist Studio + MySQL backend

## Stack
- React + Vite frontend
- Node.js + Express API
- MySQL database (`mysql2`)
- JWT + bcrypt password authentication
- Server-side image uploads (8 MB max; JPG/PNG/WEBP/GIF)
- SQL migration and seed of the existing 23 artworks

## Local setup

### 1) Requirements
Node.js 20.19+ (or 22.12+) and MySQL 8+ / MariaDB 10.6+.

### 2) Install dependencies
```bash
npm install
```

### 3) Create database
In MySQL:
```sql
CREATE DATABASE taki_art CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

### 4) Configure environment
```bash
cp .env.example .env
```
Edit `.env` and set:
- `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`
- `JWT_SECRET` to a long random secret
- `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD` for Ilhame
- `CLIENT_ORIGIN=http://localhost:5173`

Do not commit `.env` or send the admin password in a public repository.

### 5) Create tables, seed artworks, create admin
```bash
npm run migrate
```
The migration creates tables and seeds the existing 23 artwork entries only if the artworks table is empty. It creates the first admin account using `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Re-running it does not overwrite an existing admin password.

### 6) Run the API and website
Open two terminals in the project directory.

Terminal 1:
```bash
npm run dev:api
```
API: http://localhost:3001

Terminal 2:
```bash
npm run dev
```
Website: http://localhost:5173

Health check: http://localhost:3001/api/health

## Hosting / Cap Connect deployment
1. Create the MySQL database and database user in cPanel; grant the user all privileges on that database.
2. Upload the project and configure the Node.js app in cPanel (startup file `server/index.js`; app root is the project directory).
3. Set environment variables in cPanel using the same values as `.env.example`. Set `CLIENT_ORIGIN` to the live website origin and `JWT_SECRET` to a new random secret.
4. Run `npm install` and `npm run migrate` in the app environment/SSH.
5. Build the frontend with `npm run build`; serve `dist/` as the website document root or configure the host's static site deployment. Set `VITE_API_URL` to the public API base URL at build time if API is on a separate subdomain.
6. Ensure `public/uploads` is writable and persistent. For production, point uploads to persistent storage and configure HTTPS.
7. Test login, CRUD, image uploads and database persistence before handing over credentials.

Important: the React frontend currently uses the API for artwork listing and Admin artwork CRUD, CMS JSON settings and atelier creation/deletion. Public enquiry POST endpoint is provided; the existing website contact links still open WhatsApp, so they do not automatically create inbox records yet. Translation editor is still a checklist, not a translation management editor. Configure an admin account through `.env`; the old demo code is no longer used.

## Multi-artist directory and purchase enquiries (migration 002)

The second database migration adds:
- `artists`: admin-managed artist profiles with public slugs, biography, images, social links and publish/draft status.
- Artwork fields for artist assignment, price, dimensions, medium and availability (`available`, `reserved`, `sold`).
- `purchase_requests`: customer name, phone/WhatsApp, optional email/message, linked artwork/artist and workflow status.

The migration automatically creates the initial published Ilhame Taki artist profile and assigns existing artworks to it. Existing data is preserved. After replacing the project files, run:

```bash
npm install
npm run migrate
```

The Admin Studio now includes **Artists** and **Purchase requests**. Only the Admin account can create, edit, publish and delete artist profiles and manage purchase request statuses. Public visitors can browse published artists at the Artists link from the artworks gallery, open each artist page, and submit a purchase enquiry from an artwork. No online payment is collected; the Admin contacts the customer to confirm the sale.

New API routes include `GET /api/artists`, `GET /api/artists/:slug`, admin CRUD under `/api/admin/artists`, public `POST /api/purchase-requests`, and authenticated purchase-request list/status routes under `/api/admin/purchase-requests`.
