const API_BASE = 'https://shikimori.io/api';
const GRAPHQL_URL = 'https://shikimori.io/api/graphql';
const USER_AGENT = 'ShikimoriExplorer/3.0 (Professional High-Speed Direct Mode)';

// In-memory RAM cache with TTL
const cache = new Map();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_ENTRIES = 2000;

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(key, data, ttlMs = CACHE_TTL_MS) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

// Request Queue with pacing to respect Shikimori 5 RPS
const requestQueue = [];
let isProcessing = false;
let lastRequestTime = 0;
let backoffUntil = 0;
const MIN_INTERVAL_MS = 260;

async function processQueue() {
  if (isProcessing) return;
  isProcessing = true;

  while (requestQueue.length > 0) {
    const item = requestQueue.shift();

    const now = Date.now();
    if (now < backoffUntil) {
      await new Promise(r => setTimeout(r, backoffUntil - now));
    }

    const elapsed = Date.now() - lastRequestTime;
    if (elapsed < MIN_INTERVAL_MS) {
      await new Promise(r => setTimeout(r, MIN_INTERVAL_MS - elapsed));
    }

    lastRequestTime = Date.now();

    try {
      const res = await item.fn();
      item.resolve(res);
    } catch (err) {
      item.reject(err);
    }
  }

  isProcessing = false;
}

function scheduleRequest(fn, highPriority = false) {
  return new Promise((resolve, reject) => {
    if (highPriority) requestQueue.unshift({ fn, resolve, reject });
    else requestQueue.push({ fn, resolve, reject });
    processQueue();
  });
}

// REST fetcher
async function shiki(path, options = {}) {
  const cacheKey = `rest:${path}`;
  if (!options.forceFresh) {
    const cached = getCached(cacheKey);
    if (cached !== null) return cached;
  }

  return scheduleRequest(async () => {
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
        const res = await fetch(url, {
          headers: {
            'Accept': 'application/json',
            'User-Agent': USER_AGENT
          },
          signal: AbortSignal.timeout(10000)
        });

        if (res.status === 429) {
          console.warn(`[Shikimori] 429 Rate limited на ${path}. Пауза 2с...`);
          backoffUntil = Date.now() + 2000;
          await new Promise(r => setTimeout(r, 2000));
          continue;
        }

        if (!res.ok) {
          throw new Error(`Shikimori API error: ${res.status}`);
        }

        const data = await res.json();
        setCached(cacheKey, data);
        return data;
      } catch (err) {
        if (attempt === 2) throw err;
        await new Promise(r => setTimeout(r, 800));
      }
    }
  }, options.highPriority);
}

// GraphQL fetcher
async function shikiGraphQL(query, variables = {}) {
  const cacheKey = `gql:${query}:${JSON.stringify(variables)}`;
  const cached = getCached(cacheKey);
  if (cached !== null) return cached;

  return scheduleRequest(async () => {
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const res = await fetch(GRAPHQL_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': USER_AGENT
          },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(10000)
        });

        if (res.status === 429) {
          console.warn('[Shikimori GraphQL] 429 Rate limited. Пауза 2с...');
          backoffUntil = Date.now() + 2000;
          await new Promise(r => setTimeout(r, 2000));
          continue;
        }

        const data = await res.json();
        setCached(cacheKey, data);
        return data;
      } catch (err) {
        if (attempt === 2) throw err;
        await new Promise(r => setTimeout(r, 800));
      }
    }
  });
}

// Fetch web page HTML with User-Agent
async function fetchPage(url) {
  const cacheKey = `page:${url}`;
  const cached = getCached(cacheKey);
  if (cached !== null) return cached;

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'
    },
    signal: AbortSignal.timeout(12000)
  });

  if (!res.ok) throw new Error(`Fetch page error ${res.status} on ${url}`);
  const html = await res.text();
  setCached(cacheKey, html, 60 * 60 * 1000); // 1 hour cache
  return html;
}

// HTTP Response helper
function send(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(data));
}

module.exports = {
  shiki,
  shikiGraphQL,
  fetchPage,
  send
};
