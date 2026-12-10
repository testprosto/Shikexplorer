
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const API_DIR = path.resolve(__dirname, '..', 'lib', 'api');

module.exports = async (req, res) => {
  const startedAt = Date.now();

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  let apiName = 'unknown';

  try {
    const parsedUrl = new URL(
      req.url || '/',
      `http://${req.headers.host || 'localhost'}`
    );

    const queryObj = Object.fromEntries(parsedUrl.searchParams);

    const rawRoute =
      (req.query && req.query.__route) ||
      queryObj.__route ||
      parsedUrl.pathname.replace(/^\/api\//, '');

    apiName = String(rawRoute || '')
      .split('/')[0]
      .split('?')[0]
      .replace(/[^a-zA-Z0-9_-]/g, '');

    delete queryObj.__route;

    req.query = {
      ...(req.query || {}),
      ...queryObj
    };

    delete req.query.__route;

    if (!apiName) {
      res.status(400).json({
        error: 'API route is required'
      });
      return;
    }

    const filePath = path.join(API_DIR, `${apiName}.js`);

    if (!fs.existsSync(filePath)) {
      res.status(404).json({
        error: `API route ${apiName} not found`
      });
      return;
    }

    const canEdgeCache =
      req.method === 'GET' &&
      apiName !== 'kinship-status' &&
      req.query.scanMore !== '1' &&
      req.query.scanMore !== 'true';

    if (canEdgeCache) {
      const originalSetHeader = res.setHeader.bind(res);

      res.setHeader = (name, value) => {
        if (String(name).toLowerCase() === 'cache-control') {
          return originalSetHeader(
            name,
            'public, s-maxage=120, stale-while-revalidate=600'
          );
        }

        return originalSetHeader(name, value);
      };
    }

    console.log(`[API START] ${apiName}`);

    const handler = require(filePath);

    if (typeof handler !== 'function') {
      throw new Error(`Invalid API handler: ${apiName}`);
    }

    await handler(req, res);

    console.log(
      `[API END] ${apiName} | ${Date.now() - startedAt}ms | Status: ${res.statusCode}`
    );

  } catch (err) {
    console.error(
      `[API ERROR] ${apiName} | ${Date.now() - startedAt}ms`,
      err
    );

    if (!res.headersSent && !res.writableEnded) {
      res.status(500).json({
        error: err.message || 'Internal Server Error',
        route: apiName
      });
    }
  }
};
