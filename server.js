const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const API_DIR = path.resolve(__dirname, 'lib', 'api');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.json', '.svg']);

function getApiHandler(name) {
  const filePath = path.join(API_DIR, `${name}.js`);
  if (fs.existsSync(filePath)) {
    try {
      const resolved = require.resolve(filePath);
      delete require.cache[resolved];
      return require(filePath);
    } catch (err) {
      console.error(`Ошибка загрузки API ${name}:`, err);
      return null;
    }
  }
  return null;
}

function serveStatic(req, res, filePath) {
  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      const indexPath = path.join(PUBLIC_DIR, 'index.html');
      fs.stat(indexPath, (indexErr, indexStats) => {
        if (indexErr || !indexStats.isFile()) {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }
        serveFile(req, res, indexPath, indexStats);
      });
      return;
    }
    serveFile(req, res, filePath, stats);
  });
}

function serveFile(req, res, targetPath, stats) {
  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  const acceptEncoding = req.headers['accept-encoding'] || '';
  const shouldCompress = COMPRESSIBLE_EXTS.has(ext) && stats.size > 512;

  if (shouldCompress && acceptEncoding.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    const gzip = zlib.createGzip({ level: 6 });
    fs.createReadStream(targetPath).pipe(gzip).pipe(res);
  } else if (shouldCompress && acceptEncoding.includes('deflate')) {
    res.setHeader('Content-Encoding', 'deflate');
    const deflate = zlib.createDeflate({ level: 6 });
    fs.createReadStream(targetPath).pipe(deflate).pipe(res);
  } else {
    fs.createReadStream(targetPath).pipe(res);
  }
}

const server = http.createServer(async (req, res) => {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  // API routing
  if (pathname.startsWith('/api/')) {
    const apiName = pathname.replace('/api/', '').split('/')[0].split('?')[0];
    const handler = getApiHandler(apiName);

    if (handler) {
      req.query = Object.fromEntries(parsedUrl.searchParams);
      try {
        await handler(req, res);
      } catch (err) {
        console.error(`API Error on ${pathname}:`, err);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err.message }));
        }
      }
      return;
    }

    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: `API route ${apiName} not found` }));
    return;
  }

  // Static routing
  let relativePath = pathname.replace(/^\/+/, '');
  if (!relativePath || relativePath.endsWith('/')) {
    relativePath += 'index.html';
  }

  const targetPath = path.resolve(PUBLIC_DIR, relativePath);
  if (!targetPath.startsWith(PUBLIC_DIR)) {
    res.statusCode = 403;
    res.end('Access Denied');
    return;
  }

  serveStatic(req, res, targetPath);
});

server.listen(PORT, () => {
  console.log(`
======================================================
🚀 Shikimori Explorer v3.0 (Professional Direct Edition)
📡 Адрес: http://localhost:${PORT}
⚡ Режим: 100% Прямые live-запросы к сайту и API Shikimori!
⚙️  Node.js ${process.version}
======================================================
  `);

  // Background pre-warming of live collections
  const { getLiveKinshipData } = require('./lib/kinship-site-engine');
  getLiveKinshipData().catch(err => {
    console.warn('Background pre-warming error:', err.message);
  });
});
