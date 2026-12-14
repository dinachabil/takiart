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
  waitForConnections: true, connectionLimit: 10, charset: 'utf8mb4',
  // The app connects to a local MySQL server; this permits caching_sha2_password RSA key exchange on localhost.
  allowPublicKeyRetrieval: ['localhost','127.0.0.1','::1'].includes(process.env.DATABASE_HOST || '127.0.0.1')
});
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(',') || 'http://localhost:5173' }));
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(path.resolve(process.env.UPLOAD_DIR || 'public/uploads')));

function auth(req,res,next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!token) return res.status(401).json({error:'Authentication required'});
  try { req.admin = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({error:'Session expired. Please sign in again.'}); }
}
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);

app.get('/api/health', asyncRoute(async (_req,res) => {
  await pool.query('SELECT 1');
  res.json({ok:true,database:'connected'});
}));
app.post('/api/auth/login', asyncRoute(async (req,res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const [rows] = await pool.execute('SELECT id,email,password_hash FROM admins WHERE email=? LIMIT 1',[email]);
  if (!rows.length || !(await bcrypt.compare(password,rows[0].password_hash)))
    return res.status(401).json({error:'Email or password incorrect'});
  const token = jwt.sign({id:rows[0].id,email:rows[0].email},process.env.JWT_SECRET,{expiresIn:'12h'});
  res.json({token,admin:{email:rows[0].email}});
}));
app.get('/api/artworks', asyncRoute(async (_req,res) => {
  const [rows] = await pool.query(`SELECT a.id,a.title,a.category,a.image,a.description,a.artist_id AS artistId,a.price,a.currency,a.dimensions,a.medium,a.availability,ar.name AS artistName,ar.slug AS artistSlug FROM artworks a LEFT JOIN artists ar ON ar.id=a.artist_id WHERE a.is_published=1 ORDER BY a.sort_order,a.id`);
  res.json(rows);
}));
app.get('/api/artists', asyncRoute(async (_req,res) => {
  const [rows] = await pool.query('SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website FROM artists WHERE is_published=1 ORDER BY name');
  res.json(rows);
}));
app.get('/api/artists/:slug', asyncRoute(async (req,res) => {
  const [rows] = await pool.execute('SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website FROM artists WHERE slug=? AND is_published=1 LIMIT 1',[req.params.slug]);
  if(!rows.length) return res.status(404).json({error:'Artist not found'});
  const [works] = await pool.execute('SELECT id,title,category,image,description,price,currency,dimensions,medium,availability FROM artworks WHERE artist_id=? AND is_published=1 ORDER BY sort_order,id',[rows[0].id]);
  res.json({...rows[0],artworks:works});
}));
app.get('/api/admin/artworks',auth,asyncRoute(async (_req,res) => {
  const [rows] = await pool.query('SELECT id,title,category,image,description,artist_id AS artistId,price,currency,dimensions,medium,availability,is_published AS published FROM artworks ORDER BY sort_order,id');
  res.json(rows);
}));
app.post('/api/admin/artworks',auth,asyncRoute(async (req,res) => {
  const {title,category,image,description='',published=true,artistId=null,price=null,currency='MAD',dimensions='',medium='',availability='available'}=req.body;
  if (!String(title||'').trim() || !String(image||'').trim()) return res.status(400).json({error:'Title and image are required'});
  const [r] = await pool.execute('INSERT INTO artworks(title,category,image,description,is_published,artist_id,price,currency,dimensions,medium,availability) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[title.trim(),category||'Unsorted',image.trim(),description,published?1:0,artistId||null,price||null,currency,dimensions||null,medium||null,availability]);
  const [rows] = await pool.execute('SELECT id,title,category,image,description,artist_id AS artistId,price,currency,dimensions,medium,availability,is_published AS published FROM artworks WHERE id=?',[r.insertId]);
  res.status(201).json(rows[0]);
}));
app.put('/api/admin/artworks/:id',auth,asyncRoute(async (req,res) => {
  const {title,category,image,description='',published=true,artistId=null,price=null,currency='MAD',dimensions='',medium='',availability='available'}=req.body;
  await pool.execute('UPDATE artworks SET title=?,category=?,image=?,description=?,is_published=?,artist_id=?,price=?,currency=?,dimensions=?,medium=?,availability=? WHERE id=?',[title,category,image,description,published?1:0,artistId||null,price||null,currency,dimensions||null,medium||null,availability,req.params.id]);
  const [rows] = await pool.execute('SELECT id,title,category,image,description,artist_id AS artistId,price,currency,dimensions,medium,availability,is_published AS published FROM artworks WHERE id=?',[req.params.id]);
  if (!rows.length) return res.status(404).json({error:'Artwork not found'});
  res.json(rows[0]);
}));
app.delete('/api/admin/artworks/:id',auth,asyncRoute(async (req,res) => {
  await pool.execute('DELETE FROM artworks WHERE id=?',[req.params.id]); res.json({ok:true});
}));
app.get('/api/admin/artists',auth,asyncRoute(async (_req,res)=>{const [rows]=await pool.query('SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website,is_published AS published FROM artists ORDER BY created_at DESC');res.json(rows);}));
app.post('/api/admin/artists',auth,asyncRoute(async(req,res)=>{const {name,slug,photo='',coverImage='',bio='',city='',country='Morocco',style='',instagram='',website='',published=false}=req.body;if(!String(name||'').trim()||!String(slug||'').trim())return res.status(400).json({error:'Artist name and page slug are required'});const [r]=await pool.execute('INSERT INTO artists(name,slug,photo,cover_image,bio,city,country,style,instagram,website,is_published) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[name.trim(),slug.trim().toLowerCase(),photo,coverImage,bio,city,country,style,instagram,website,published?1:0]);const [rows]=await pool.execute('SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website,is_published AS published FROM artists WHERE id=?',[r.insertId]);res.status(201).json(rows[0]);}));
app.put('/api/admin/artists/:id',auth,asyncRoute(async(req,res)=>{const {name,slug,photo='',coverImage='',bio='',city='',country='Morocco',style='',instagram='',website='',published=false}=req.body;await pool.execute('UPDATE artists SET name=?,slug=?,photo=?,cover_image=?,bio=?,city=?,country=?,style=?,instagram=?,website=?,is_published=? WHERE id=?',[name,slug,photo,coverImage,bio,city,country,style,instagram,website,published?1:0,req.params.id]);const [rows]=await pool.execute('SELECT id,name,slug,photo,cover_image AS coverImage,bio,city,country,style,instagram,website,is_published AS published FROM artists WHERE id=?',[req.params.id]);if(!rows.length)return res.status(404).json({error:'Artist not found'});res.json(rows[0]);}));
app.delete('/api/admin/artists/:id',auth,asyncRoute(async(req,res)=>{await pool.execute('UPDATE artworks SET artist_id=NULL WHERE artist_id=?',[req.params.id]);await pool.execute('DELETE FROM artists WHERE id=?',[req.params.id]);res.json({ok:true});}));
app.post('/api/purchase-requests',asyncRoute(async(req,res)=>{const {artworkId,name,phone,email='',message=''}=req.body;if(!artworkId||!String(name||'').trim()||!String(phone||'').trim())return res.status(400).json({error:'Artwork, name and phone are required'});const [works]=await pool.execute('SELECT id,artist_id AS artistId,availability FROM artworks WHERE id=? AND is_published=1',[artworkId]);if(!works.length)return res.status(404).json({error:'This artwork is no longer available'});if(works[0].availability!=='available')return res.status(409).json({error:'This artwork is not currently available for purchase'});const [r]=await pool.execute('INSERT INTO purchase_requests(artwork_id,artist_id,customer_name,phone,email,message) VALUES(?,?,?,?,?,?)',[artworkId,works[0].artistId,name.trim(),phone.trim(),email||null,message||null]);res.status(201).json({ok:true,id:r.insertId,message:'Your request has been received'});}));
app.get('/api/admin/purchase-requests',auth,asyncRoute(async(_req,res)=>{const [rows]=await pool.query(`SELECT pr.id,pr.artwork_id AS artworkId,pr.artist_id AS artistId,pr.customer_name AS customerName,pr.phone,pr.email,pr.message,pr.status,pr.created_at AS createdAt,a.title AS artworkTitle,a.image AS artworkImage,ar.name AS artistName FROM purchase_requests pr JOIN artworks a ON a.id=pr.artwork_id LEFT JOIN artists ar ON ar.id=pr.artist_id ORDER BY pr.created_at DESC`);res.json(rows);}));
app.patch('/api/admin/purchase-requests/:id',auth,asyncRoute(async(req,res)=>{const allowed=['new','contacted','confirmed','completed','cancelled'];if(!allowed.includes(req.body.status))return res.status(400).json({error:'Invalid request status'});const [r]=await pool.execute('UPDATE purchase_requests SET status=? WHERE id=?',[req.body.status,req.params.id]);if(!r.affectedRows)return res.status(404).json({error:'Request not found'});res.json({ok:true});}));
app.get('/api/admin/content/:key',auth,asyncRoute(async (req,res) => {
  const [rows] = await pool.execute('SELECT content_json FROM site_content WHERE content_key=?',[req.params.key]);
  res.json(rows.length ? rows[0].content_json : null);
}));
app.put('/api/admin/content/:key',auth,asyncRoute(async (req,res) => {
  await pool.execute('INSERT INTO site_content(content_key,content_json) VALUES(?,?) ON DUPLICATE KEY UPDATE content_json=VALUES(content_json)',[req.params.key,JSON.stringify(req.body)]);
  res.json({ok:true});
}));
app.get('/api/admin/ateliers',auth,asyncRoute(async (_req,res) => {
  const [rows] = await pool.query('SELECT id,title,description,DATE_FORMAT(event_date,"%Y-%m-%d") AS date,price,status FROM ateliers ORDER BY event_date,id');
  res.json(rows);
}));
app.post('/api/admin/ateliers',auth,asyncRoute(async (req,res) => {
  const {title,description='',date=null,price='',status='Draft'}=req.body;
  if(!String(title||'').trim()) return res.status(400).json({error:'Atelier title is required'});
  const [r]=await pool.execute('INSERT INTO ateliers(title,description,event_date,price,status) VALUES(?,?,?,?,?)',[title,description,date||null,price,status]);
  res.status(201).json({id:r.insertId,title,description,date,price,status});
}));
app.delete('/api/admin/ateliers/:id',auth,asyncRoute(async(req,res)=>{await pool.execute('DELETE FROM ateliers WHERE id=?',[req.params.id]);res.json({ok:true});}));
app.post('/api/messages',asyncRoute(async(req,res)=>{
 const name=String(req.body.name||'').trim(), email=String(req.body.email||'').trim(), phone=String(req.body.phone||'').trim(), message=String(req.body.message||'').trim();
 if(!name||!message||(!email&&!phone)) return res.status(400).json({error:'Name, message and email or phone are required'});
 if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:'Please enter a valid email address'});
 const [r]=await pool.execute('INSERT INTO messages(name,email,phone,message,source) VALUES(?,?,?,?,?)',[name,email||null,phone||null,message,'website']);
 res.status(201).json({ok:true,id:r.insertId,message:'Message sent successfully'});
}));
app.get('/api/admin/messages',auth,asyncRoute(async(_req,res)=>{const [rows]=await pool.query('SELECT id,name,email,phone,message,source,is_read AS isRead,created_at AS createdAt FROM messages ORDER BY created_at DESC');res.json(rows);}));
app.patch('/api/admin/messages/:id',auth,asyncRoute(async(req,res)=>{const read=Boolean(req.body.isRead);const [r]=await pool.execute('UPDATE messages SET is_read=? WHERE id=?',[read?1:0,req.params.id]);if(!r.affectedRows)return res.status(404).json({error:'Message not found'});res.json({ok:true});}));
app.delete('/api/admin/messages/:id',auth,asyncRoute(async(req,res)=>{const [r]=await pool.execute('DELETE FROM messages WHERE id=?',[req.params.id]);if(!r.affectedRows)return res.status(404).json({error:'Message not found'});res.json({ok:true});}));
const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'public/uploads');
fs.mkdirSync(uploadDir,{recursive:true});
const storage=multer.diskStorage({destination:(_req,_file,cb)=>cb(null,uploadDir),filename:(_req,file,cb)=>cb(null,`${Date.now()}-${Math.random().toString(36).slice(2,8)}${path.extname(file.originalname).toLowerCase()}`)});
const upload=multer({storage,limits:{fileSize:8*1024*1024},fileFilter:(_req,file,cb)=>cb(null,/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype))});
app.post('/api/admin/upload',auth,upload.single('image'),(req,res)=>{if(!req.file)return res.status(400).json({error:'Choose an image (JPG, PNG, WEBP or GIF), max 8 MB'});res.status(201).json({url:`/uploads/${req.file.filename}`});});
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
app.use((err,_req,res,_next)=>{console.error(err);res.status(500).json({error:'Server error. Check API logs and database configuration.'});});
app.listen(PORT,()=>console.log(`TAKI ART API listening on http://localhost:${PORT}`));
