const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const API_DIR = path.resolve(__dirname, '..', 'lib', 'api');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const queryObj = Object.fromEntries(parsedUrl.searchParams);

  const rawRoute = (req.query && req.query.__route) || queryObj.__route || parsedUrl.pathname.replace(/^\/api\//, '');
  const apiName = String(rawRoute || '').split('/')[0].split('?')[0].replace(/[^a-zA-Z0-9_-]/g, '');

  delete queryObj.__route;
  req.query = { ...(req.query || {}), ...queryObj };
  delete req.query.__route;

  if (!apiName) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'API route is required' }));
    return;
  }

  const filePath = path.join(API_DIR, `${apiName}.js`);
  if (!fs.existsSync(filePath)) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: `API route ${apiName} not found` }));
    return;
  }

  const startedAt = Date.now();
  try {
    const canEdgeCache = req.method === 'GET' &&
      apiName !== 'kinship-status' &&
      req.query.scanMore !== '1' &&
      req.query.scanMore !== 'true';

    if (canEdgeCache) {
      const origSetHeader = res.setHeader.bind(res);
      res.setHeader = (name, value) => {
        if (String(name).toLowerCase() === 'cache-control') {
          return origSetHeader(name, 'public, s-maxage=120, stale-while-revalidate=600');
        }
        return origSetHeader(name, value);
      };
    }

    const handler = require(filePath);
    await handler(req, res);
    console.info(`[Vercel API] /api/${apiName} completed in ${Date.now() - startedAt}ms`);
  } catch (err) {
    console.error(`[Vercel API Error] /api/${apiName}:`, err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: err.message || 'Internal Server Error' }));
    }
  }
};
