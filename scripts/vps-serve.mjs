// Minimal Vercel-compatible runtime: serves the Vite build (dist/) and runs api/ handlers.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.env.APP_DIR || process.cwd();
const DIST = path.join(ROOT, process.env.STATIC_DIR || 'dist');
const API = path.join(ROOT, 'api');
const PORT = Number(process.env.PORT || 4100);
const MAX_BODY = 1024 * 1024;

const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.avif':'image/avif', '.gif':'image/gif', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.mp4':'video/mp4', '.webm':'video/webm', '.woff':'font/woff', '.woff2':'font/woff2', '.txt':'text/plain; charset=utf-8', '.xml':'application/xml', '.webmanifest':'application/manifest+json' };

// vercel.json "headers" support (path-to-regexp style sources such as /api/(.*) or /images/:file(.*).webp).
function sourceToRegex(src) {
  let out = '', i = 0;
  const group = (j) => { let d = 0, k = j; for (; k < src.length; k++) { if (src[k] === '\\') { k++; continue; } if (src[k] === '(') d++; else if (src[k] === ')' && --d === 0) break; } return src.slice(j, k + 1); };
  while (i < src.length) {
    const c = src[i];
    if (c === ':' && /[A-Za-z_]/.test(src[i + 1] || '')) {
      const name = /^:([A-Za-z0-9_]+)/.exec(src.slice(i))[0]; i += name.length;
      let g = '([^/]+)';
      if (src[i] === '(') { g = group(i); i += g.length; }
      const mod = src[i];
      if (mod === '*') { g = '(.*)'; i++; } else if (mod === '+') { g = '(.+)'; i++; } else if (mod === '?') { g = g.slice(0, -1) + '?)'; i++; }
      out += g;
    } else if (c === '(') { const g = group(i); out += g; i += g.length; }
    else { out += c.replace(/[.+?^${}|[\]\\\/]/g, '\\$&'); i++; }
  }
  return new RegExp('^' + out + '$');
}
let HEADER_RULES = [], REDIRECT_RULES = [];
try {
  const vj = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  HEADER_RULES = (vj.headers || []).map(r => ({ re: sourceToRegex(r.source), headers: r.headers || [] }));
  // vercel.json "redirects": { source, destination, permanent | statusCode }. Destination may use $1.. or :name.
  REDIRECT_RULES = (vj.redirects || []).filter(r => !r.has && !r.missing).map(r => {
    const names = [...r.source.matchAll(/:([A-Za-z0-9_]+)/g)].map(m => m[1]);
    return { re: sourceToRegex(r.source), names, dest: r.destination, code: r.statusCode || (r.permanent === false ? 307 : 308) };
  });
} catch (e) { if (e.code !== 'ENOENT') console.error('vercel.json ignored:', e.message); }
function applyRedirect(req, res, url) {
  for (const r of REDIRECT_RULES) {
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    let dest = r.dest.replace(/\$(\d+)/g, (_, i) => m[+i] ?? '');
    r.names.forEach((n, i) => { dest = dest.split(':' + n).join(m[i + 1] ?? ''); });
    if (url.search && !dest.includes('?')) dest += url.search;
    res.statusCode = r.code; res.setHeader('Location', dest); res.end(`Redirecting to ${dest}`);
    return true;
  }
  return false;
}
function applyHeaderRules(res, pathname) {
  for (const r of HEADER_RULES) if (r.re.test(pathname)) for (const h of r.headers) res.setHeader(h.key, h.value);
}

const handlers = new Map();
async function loadHandler(rel) {
  if (handlers.has(rel)) return handlers.get(rel);
  const file = path.join(API, rel + '.js');
  if (!file.startsWith(API + path.sep) || !fs.existsSync(file)) return null;
  const mod = await import(pathToFileURL(file).href);
  const h = mod.default || mod.handler;
  handlers.set(rel, h);
  return h;
}

function enhance(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); return res; };
  res.send = (b) => { if (typeof b === 'object' && !Buffer.isBuffer(b)) return res.json(b); res.end(b); return res; };
  res.redirect = (a, b) => { const [code, url] = typeof a === 'number' ? [a, b] : [307, a]; res.statusCode = code; res.setHeader('Location', url); res.end(); return res; };
  return res;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  const rel = url.pathname.replace(/^\/api\//, '').replace(/\/$/, '');
  if (!/^[a-zA-Z0-9_\-\/]+$/.test(rel) || rel.includes('..')) return notFound(res);
  if (rel.split('/').some(seg => seg.startsWith('_'))) return notFound(res); // Vercel: _-prefixed files/dirs are not functions
  const h = await loadHandler(rel);
  if (!h) return notFound(res);
  const raw = await readBody(req);
  const ct = (req.headers['content-type'] || '').toLowerCase();
  let body = raw.length ? raw.toString('utf8') : undefined;
  try {
    if (body && ct.includes('application/json')) body = JSON.parse(body);
    else if (body && ct.includes('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(body));
  } catch { /* leave as string, like Vercel */ }
  req.body = body;
  req.rawBody = raw;
  req.query = Object.fromEntries(url.searchParams);
  req.cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]));
  applyHeaderRules(res, url.pathname);
  await h(req, enhance(res));
}

function notFound(res) {
  const p = path.join(DIST, '404.html');
  res.statusCode = 404;
  if (fs.existsSync(p)) { res.setHeader('Content-Type', TYPES['.html']); fs.createReadStream(p).pipe(res); }
  else { res.setHeader('Content-Type', 'text/plain'); res.end('Not found'); }
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  let file = path.normalize(path.join(DIST, p));
  if (!file.startsWith(DIST)) return notFound(res);
  try {
    let st = fs.existsSync(file) ? fs.statSync(file) : null;
    if (st && st.isDirectory()) { file = path.join(file, 'index.html'); st = fs.existsSync(file) ? fs.statSync(file) : null; }
    if (!st && !path.extname(file) && fs.existsSync(file + '.html')) { file += '.html'; st = fs.statSync(file); }
    if (!st) return notFound(res);
    const ext = path.extname(file).toLowerCase();
    res.setHeader('Content-Type', TYPES[ext] || 'application/octet-stream');
    const hashed = (/\/assets\//.test(file) && /[-.][A-Za-z0-9_-]{8,}\./.test(path.basename(file))) || /\/_next\/static\//.test(file);
    res.setHeader('Cache-Control', ext === '.html' ? 'public, max-age=0, must-revalidate' : hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    applyHeaderRules(res, url.pathname);
    // Range support for videos
    const range = req.headers.range;
    if (range && /^bytes=\d*-\d*$/.test(range)) {
      let [s, e] = range.replace('bytes=', '').split('-');
      const start = s ? parseInt(s, 10) : st.size - parseInt(e, 10);
      const end = s && e ? parseInt(e, 10) : st.size - 1;
      if (start >= st.size || end >= st.size || start > end) { res.statusCode = 416; res.setHeader('Content-Range', `bytes */${st.size}`); return res.end(); }
      res.statusCode = 206; res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`); res.setHeader('Content-Length', end - start + 1);
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Length', st.size);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  } catch (e) { console.error(e); res.statusCode = 500; res.end('Server error'); }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/healthz') { res.setHeader('Content-Type','text/plain'); return res.end('ok'); }
    if (REDIRECT_RULES.length && applyRedirect(req, res, url)) return;
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
    return serveStatic(req, res, url);
  } catch (e) {
    console.error('Request error', req.method, url.pathname, e);
    if (!res.headersSent) { res.statusCode = 500; res.setHeader('Content-Type','application/json'); }
    res.end(JSON.stringify({ error: 'Internal server error' }));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`listening on 127.0.0.1:${PORT} (${ROOT})`));
