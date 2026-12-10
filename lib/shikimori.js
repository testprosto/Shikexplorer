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

// Request Queue with pacing to respect Shikimori 5 RPS AND 90 RPM limits
const requestQueue = [];
const inFlightRequests = new Map();
const requestTimestamps = [];
let isProcessing = false;
let lastRequestTime = 0;
let backoffUntil = 0;
let last429LogTime = 0;
const MIN_INTERVAL_MS = 350;
const MAX_REQUESTS_PER_MINUTE = 75; // Safe margin below Shikimori's 90 RPM cap
const WINDOW_MS = 60 * 1000;

function logRateLimit(label) {
  const now = Date.now();
  if (now - last429LogTime > 5000) {
    last429LogTime = now;
    console.warn(`[Shikimori] 429 Rate limited (${label}). Глобальная пауза очереди...`);
  }
}

function get429WaitMs(res, attempt) {
  const retryAfter = res?.headers?.get?.('retry-after');
  const parsed = retryAfter ? parseInt(retryAfter, 10) : NaN;
  if (!Number.isNaN(parsed) && parsed > 0) {
    return Math.min(parsed * 1000 + 500, 65000);
  }
  return Math.min(5000 * Math.pow(2, attempt), 30000);
}

async function waitForRateSlot(highPriority = false) {
  const cap = highPriority ? 82 : 45; // Reserve ~37 RPM exclusively for interactive user requests
  const minGap = highPriority ? 220 : MIN_INTERVAL_MS;

  while (true) {
    const now = Date.now();

    if (now < backoffUntil) {
      await new Promise(r => setTimeout(r, backoffUntil - now));
      continue;
    }

    // Prune timestamps older than 60s
    while (requestTimestamps.length > 0 && now - requestTimestamps[0] >= WINDOW_MS) {
      requestTimestamps.shift();
    }

    if (requestTimestamps.length >= cap) {
      // If a background task is waiting for its cap and a high-priority item arrives, yield immediately
      if (!highPriority && requestQueue.some(x => x.highPriority)) {
        return false;
      }
      const waitWindow = Math.min(1200, WINDOW_MS - (now - requestTimestamps[0]) + 150);
      await new Promise(r => setTimeout(r, Math.max(200, waitWindow)));
      continue;
    }

    const elapsed = now - lastRequestTime;
    if (elapsed < minGap) {
      await new Promise(r => setTimeout(r, minGap - elapsed));
      continue;
    }

    break;
  }

  const ts = Date.now();
  lastRequestTime = ts;
  requestTimestamps.push(ts);
  return true;
}

async function processQueue() {
  if (isProcessing) return;
  isProcessing = true;

  while (requestQueue.length > 0) {
    const hpIdx = requestQueue.findIndex(x => x.highPriority);
    const idx = hpIdx !== -1 ? hpIdx : 0;
    const item = requestQueue.splice(idx, 1)[0];

    const acquired = await waitForRateSlot(item.highPriority);
    if (!acquired) {
      // Put background item back so the high-priority item runs first
      requestQueue.push(item);
      continue;
    }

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
    const entry = { fn, highPriority: Boolean(highPriority), resolve, reject };
    if (highPriority) requestQueue.unshift(entry);
    else requestQueue.push(entry);
    processQueue();
  });
}

function withInFlight(cacheKey, taskFactory) {
  if (inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }
  const promise = taskFactory().finally(() => {
    inFlightRequests.delete(cacheKey);
  });
  inFlightRequests.set(cacheKey, promise);
  return promise;
}

// REST fetcher
async function shiki(path, options = {}) {
  const cacheKey = `rest:${path}`;
  if (!options.forceFresh) {
    const cached = getCached(cacheKey);
    if (cached !== null) return cached;
  }

  return withInFlight(cacheKey, () => scheduleRequest(async () => {
    const maxAttempts = Number.isInteger(options.maxAttempts) ? Math.max(1, Math.min(4, options.maxAttempts)) : 4;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        if (attempt > 0) await waitForRateSlot(options.highPriority);
        const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
        const res = await fetch(url, {
          headers: {
            'Accept': 'application/json',
            'User-Agent': USER_AGENT
          },
          signal: AbortSignal.timeout(options.timeoutMs || 12000)
        });

        if (res.status === 429) {
          const waitMs = get429WaitMs(res, attempt);
          logRateLimit(path);
          backoffUntil = Math.max(backoffUntil, Date.now() + waitMs);
          if (attempt === maxAttempts - 1) throw new Error(`Shikimori API rate limit (429) on ${path}`);
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }

        if (!res.ok) {
          throw new Error(`Shikimori API error: ${res.status}`);
        }

        const data = await res.json();
        setCached(cacheKey, data);
        return data;
      } catch (err) {
        if (attempt === maxAttempts - 1) throw err;
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
  }, options.highPriority));
}

// GraphQL fetcher
async function shikiGraphQL(query, variables = {}, options = {}) {
  const cacheKey = `gql:${query}:${JSON.stringify(variables)}`;
  const cached = getCached(cacheKey);
  if (cached !== null) return cached;

  return withInFlight(cacheKey, () => scheduleRequest(async () => {
    const maxAttempts = Number.isInteger(options.maxAttempts) ? Math.max(1, Math.min(4, options.maxAttempts)) : 4;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        if (attempt > 0) await waitForRateSlot(options.highPriority);
        const res = await fetch(GRAPHQL_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': USER_AGENT
          },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(options.timeoutMs || 12000)
        });

        if (res.status === 429) {
          const waitMs = get429WaitMs(res, attempt);
          logRateLimit('GraphQL');
          backoffUntil = Math.max(backoffUntil, Date.now() + waitMs);
          if (attempt === maxAttempts - 1) throw new Error('Shikimori GraphQL rate limit (429)');
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }

        if (!res.ok) {
          throw new Error(`Shikimori GraphQL error: ${res.status}`);
        }

        const data = await res.json();
        setCached(cacheKey, data);
        return data;
      } catch (err) {
        if (attempt === maxAttempts - 1) throw err;
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
  }, options.highPriority));
}

// Fetch web page HTML with User-Agent
async function fetchPage(url) {
  const cacheKey = `page:${url}`;
  const cached = getCached(cacheKey);
  if (cached !== null) return cached;

  const doFetch = async () => {
    for (let attempt = 0; attempt <= 2; attempt++) {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'
        },
        signal: AbortSignal.timeout(12000)
      });

      if (res.status === 429 && url.includes('shikimori.io')) {
        const waitMs = get429WaitMs(res, attempt);
        logRateLimit(url);
        backoffUntil = Math.max(backoffUntil, Date.now() + waitMs);
        if (attempt < 2) {
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
      }

      if (!res.ok) throw new Error(`Fetch page error ${res.status} on ${url}`);
      const html = await res.text();
      setCached(cacheKey, html, 60 * 60 * 1000); // 1 hour cache
      return html;
    }
  };

  if (url.includes('shikimori.io')) {
    return withInFlight(cacheKey, () => scheduleRequest(doFetch));
  }
  return withInFlight(cacheKey, doFetch);
}

// HTTP Response helper
function send(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(data));
}

const anilistCoverCache = new Map();

async function fillMissingCoversFromAniList(list) {
  if (!Array.isArray(list) || list.length === 0) return;
  const missing = list.filter(a => {
    const orig = a?.image?.original || a?.image?.preview || '';
    return !orig || orig.includes('missing_');
  });
  if (missing.length === 0) return;

  const needIds = missing
    .map(a => Number(a.id))
    .filter(id => id > 0 && !anilistCoverCache.has(id));

  if (needIds.length > 0) {
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          query: `query($ids: [Int]) { Page(perPage: 50) { media(idMal_in: $ids, type: ANIME) { idMal coverImage { large medium } } } }`,
          variables: { ids: needIds.slice(0, 50) }
        }),
        signal: AbortSignal.timeout(4500)
      });
      if (res.ok) {
        const json = await res.json();
        (json?.data?.Page?.media || []).forEach(m => {
          const url = m?.coverImage?.large || m?.coverImage?.medium;
          if (m?.idMal && url) anilistCoverCache.set(Number(m.idMal), url);
        });
      }
    } catch (_) {}
  }

  missing.forEach(a => {
    const cover = anilistCoverCache.get(Number(a.id));
    if (cover) {
      a.image = {
        ...(a.image || {}),
        original: cover,
        preview: cover,
        x96: cover
      };
    }
  });
}

const charCoverCache = new Map();
const anilistAnimeCharsCache = new Map();

function isMissingImgUrl(url) {
  if (!url) return true;
  const s = typeof url === 'object' ? (url.original || url.preview || url.mainUrl || url.originalUrl || '') : String(url);
  return !s || s.includes('missing_') || s.includes('/globals/missing');
}

function normalizeCharNameKey(name = '') {
  return String(name).toLowerCase().replace(/[^a-zа-яё0-9]+/gi, ' ').trim();
}

function applyCharCover(c, url) {
  if (!url || isMissingImgUrl(url)) return;
  if (typeof c.poster === 'string' || !c.image) {
    c.poster = url;
  }
  if (typeof c.image === 'object' && c.image !== null) {
    c.image = { ...c.image, original: url, preview: url, x96: url };
  } else {
    c.image = { original: url, preview: url, x96: url };
  }
}

async function fillMissingCharacterCovers(chars, animeId = null) {
  if (!Array.isArray(chars) || chars.length === 0) return;

  const missing = chars.filter(c => {
    if (!c || !c.id) return false;
    const cached = charCoverCache.get(Number(c.id));
    if (cached) {
      if (isMissingImgUrl(c.poster) && isMissingImgUrl(c.image)) applyCharCover(c, cached);
      return false;
    }
    return isMissingImgUrl(c.poster) && isMissingImgUrl(c.image);
  });

  if (missing.length === 0) return;

  // 1) Try Shikimori GraphQL poster (often has real poster when REST /roles returns missing_)
  const needGqlIds = missing.map(c => Number(c.id)).filter(Boolean).slice(0, 45);
  if (needGqlIds.length > 0) {
    try {
      const gql = await shikiGraphQL(
        `query { characters(ids: "${needGqlIds.join(',')}", limit: 50) { id name poster { mainUrl originalUrl } } }`,
        {},
        { highPriority: true }
      );
      (gql?.data?.characters || []).forEach(fc => {
        const url = fc?.poster?.mainUrl || fc?.poster?.originalUrl;
        if (fc?.id && url && !isMissingImgUrl(url)) {
          charCoverCache.set(Number(fc.id), url);
          const target = missing.find(m => Number(m.id) === Number(fc.id));
          if (target) applyCharCover(target, url);
        }
      });
    } catch (_) {}
  }

  // 2) For any still missing and tied to an animeId, fetch character images from AniList Media
  const stillMissing = missing.filter(c => isMissingImgUrl(c.poster) && isMissingImgUrl(c.image));
  if (stillMissing.length > 0 && animeId && Number(animeId) > 0) {
    const malId = Number(animeId);
    let nameMap = anilistAnimeCharsCache.get(malId);
    if (!nameMap) {
      nameMap = new Map();
      try {
        const res = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({
            query: `query($id: Int) { Media(idMal: $id, type: ANIME) { characters(perPage: 50) { edges { node { name { full alternative } image { large medium } } } } } }`,
            variables: { id: malId }
          }),
          signal: AbortSignal.timeout(4500)
        });
        if (res.ok) {
          const json = await res.json();
          (json?.data?.Media?.characters?.edges || []).forEach(edge => {
            const node = edge?.node;
            const img = node?.image?.large || node?.image?.medium;
            if (!img || img.includes('default.jpg')) return;
            const names = [node?.name?.full, ...(node?.name?.alternative || [])].filter(Boolean);
            names.forEach(n => {
              const k = normalizeCharNameKey(n);
              if (k) nameMap.set(k, img);
              const parts = k.split(' ').filter(Boolean);
              if (parts.length === 2) nameMap.set(`${parts[1]} ${parts[0]}`, img);
            });
          });
          anilistAnimeCharsCache.set(malId, nameMap);
        }
      } catch (_) {}
    }

    stillMissing.forEach(c => {
      const k = normalizeCharNameKey(c.name || c.russian || '');
      const found = nameMap.get(k);
      if (found) {
        charCoverCache.set(Number(c.id), found);
        applyCharCover(c, found);
      }
    });
  }
}

module.exports = {
  shiki,
  shikiGraphQL,
  fetchPage,
  send,
  fillMissingCoversFromAniList,
  fillMissingCharacterCovers
};
