const { shiki, send } = require('../shikimori');
const { getLiveKinshipData, scanAnimeBatch, scanHentaiBatch, extractKinshipForAnime, hasMorePagesToScan } = require('../kinship-site-engine');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    return send(res, 405, { error: 'Метод не поддерживается' });
  }

  let allPairs = [];
  const animeIdParam = req.query.animeId && req.query.animeId !== 'all' ? parseInt(req.query.animeId, 10) : null;
  const scanMore = req.query.scanMore === '1' || req.query.scanMore === 'true';

  if (animeIdParam) {
    const resAnime = await extractKinshipForAnime(animeIdParam);
    allPairs = resAnime.pairs || [];
  } else if (scanMore) {
    allPairs = await scanAnimeBatch(process.env.VERCEL ? 1 : 6);
  } else {
    allPairs = await getLiveKinshipData();
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(4, parseInt(req.query.limit, 10) || 18));
  const tag = String(req.query.tag || 'all').trim();
  const animeFilter = String(req.query.anime || (!animeIdParam && req.query.animeId && req.query.animeId !== 'all' ? req.query.animeId : 'all')).trim();
  const search = String(req.query.search || req.query.q || '').toLowerCase().trim();
  const sort = String(req.query.sort || req.query.order || 'default').trim();

  // Compute tag counts across live pool
  const tagCounts = {
    all: allPairs.length,
    mother: 0,
    mother_son: 0,
    mother_daughter: 0,
    father: 0,
    father_son: 0,
    father_daughter: 0,
    brother_sister: 0,
    brothers: 0,
    sisters: 0,
    spouses: 0,
    grandparent: 0,
    adoptive: 0,
    clans: 0,
    hentai: 0
  };

  allPairs.forEach(p => {
    if (!p.animeId || p.animeId <= 0) return;
    const t = p.tags || [];
    if (t.includes('mother') || t.includes('mother_son') || t.includes('mother_daughter')) tagCounts.mother++;
    if (t.includes('father') || t.includes('father_son') || t.includes('father_daughter')) tagCounts.father++;
    ['mother_son', 'mother_daughter', 'father_son', 'father_daughter', 'brother_sister', 'brothers', 'sisters', 'spouses', 'grandparent', 'adoptive', 'clans', 'hentai'].forEach(k => {
      if (t.includes(k)) tagCounts[k]++;
    });
  });
  tagCounts.all = allPairs.filter(p => p.animeId > 0).length;

  // Anime dropdown list with pair counts + top popular catalog titles (including posters)
  const animeMap = new Map();
  allPairs.forEach(p => {
    if (!p.animeId || p.animeId <= 0) return;
    const key = p.animeRu || p.anime;
    if (!animeMap.has(key)) {
      const fallbackImg = p.animeId > 0 ? `https://shikimori.io/system/animes/preview/${p.animeId}.jpg` : '';
      animeMap.set(key, {
        id: p.animeId,
        anime: key,
        animeRu: key,
        animeImage: p.animeImage || fallbackImg,
        count: 0
      });
    }
    animeMap.get(key).count++;
  });
  try {
    const [pop1, pop2] = await Promise.all([
      shiki('/animes?order=popularity&limit=50&page=1').catch(() => []),
      shiki('/animes?order=popularity&limit=50&page=2').catch(() => [])
    ]);
    [...(Array.isArray(pop1) ? pop1 : []), ...(Array.isArray(pop2) ? pop2 : [])].forEach(a => {
      const key = a.russian || a.name;
      if (key && !animeMap.has(key)) {
        const preview = a.image?.preview
          ? (a.image.preview.startsWith('http') ? a.image.preview : `https://shikimori.io${a.image.preview}`)
          : `https://shikimori.io/system/animes/preview/${a.id}.jpg`;
        animeMap.set(key, { id: Number(a.id), anime: a.name, animeRu: key, animeImage: preview, count: 0 });
      }
    });
  } catch (_) {}
  const animeList = Array.from(animeMap.values()).sort((a, b) => {
    if ((b.count > 0) !== (a.count > 0)) return b.count > 0 ? 1 : -1;
    return a.animeRu.localeCompare(b.animeRu, 'ru');
  });

  const filterFn = (item) => {
    if (!item.animeId || item.animeId <= 0) return false;
    if (tag !== 'all') {
      const t = item.tags || [];
      if (tag === 'mother') {
        if (!t.includes('mother') && !t.includes('mother_son') && !t.includes('mother_daughter')) return false;
      } else if (tag === 'father') {
        if (!t.includes('father') && !t.includes('father_son') && !t.includes('father_daughter')) return false;
      } else if (!t.includes(tag)) {
        return false;
      }
    }

    if (animeFilter !== 'all' && item.anime !== animeFilter && item.animeRu !== animeFilter && String(item.animeId) !== animeFilter) {
      return false;
    }

    if (search) {
      const m1 = (item.char1.russian || '').toLowerCase().includes(search) || (item.char1.name || '').toLowerCase().includes(search);
      const m2 = (item.char2.russian || '').toLowerCase().includes(search) || (item.char2.name || '').toLowerCase().includes(search);
      const mA = (item.anime || '').toLowerCase().includes(search) || (item.animeRu || '').toLowerCase().includes(search);
      const mNote = (item.note || '').toLowerCase().includes(search);
      const mRel = (item.relationLabel || '').toLowerCase().includes(search);
      if (!m1 && !m2 && !mA && !mNote && !mRel) return false;
    }
    return true;
  };

  let filtered = allPairs.filter(filterFn);
  let autoScanned = false;

  if (tag === 'hentai' && !animeIdParam && filtered.length < limit) {
    allPairs = await scanHentaiBatch(6);
    filtered = allPairs.filter(filterFn);
    autoScanned = true;
  }

  // Auto-scan until we have enough filtered pairs to fill the requested page (a full page, not just 1 card)
  const currentTotalPages = Math.max(1, Math.ceil(filtered.length / limit));
  const needFullPageCount = page * limit;
  if (!animeIdParam && !scanMore && !search && animeFilter === 'all' && page > 1 && page >= currentTotalPages && hasMorePagesToScan()) {
    const maxAutoBatches = process.env.VERCEL ? 1 : 4;
    for (let batchTry = 0; batchTry < maxAutoBatches && filtered.length < needFullPageCount && hasMorePagesToScan(); batchTry++) {
      allPairs = await scanAnimeBatch(process.env.VERCEL ? 1 : 6);
      filtered = allPairs.filter(filterFn);
      autoScanned = true;
    }
  }

  // If search didn't find anything in already-scanned anime, search Shikimori live for matching anime and extract!
  if (filtered.length === 0 && search.length >= 2 && !animeIdParam) {
    try {
      const foundAnimes = await shiki(`/animes?search=${encodeURIComponent(search)}&limit=6`);
      if (Array.isArray(foundAnimes) && foundAnimes.length > 0) {
        const dynamicCollected = [];
        for (const a of foundAnimes) {
          const extracted = await extractKinshipForAnime(a.id);
          if (extracted?.pairs?.length) {
            dynamicCollected.push(...extracted.pairs);
          }
        }
        filtered = dynamicCollected.filter(item => {
          if (tag === 'all') return true;
          const t = item.tags || [];
          if (tag === 'mother') return t.includes('mother') || t.includes('mother_son') || t.includes('mother_daughter');
          if (tag === 'father') return t.includes('father') || t.includes('father_son') || t.includes('father_daughter');
          return t.includes(tag);
        });
      }
    } catch (e) {
      console.warn('[Kinship Search Fallback] Error:', e.message);
    }
  }

  if (sort === 'anime') {
    filtered.sort((a, b) => (a.animeRu || a.anime).localeCompare(b.animeRu || b.anime, 'ru'));
  } else if (sort === 'name') {
    filtered.sort((a, b) => (a.char1.russian || a.char1.name).localeCompare(b.char1.russian || b.char1.name, 'ru'));
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const startIndex = (safePage - 1) * limit;
  const paginated = filtered.slice(startIndex, startIndex + limit);

  return send(res, 200, {
    page: safePage,
    limit,
    total,
    totalPages,
    autoScanned,
    hasMoreScan: !animeIdParam && !search && animeFilter === 'all' && hasMorePagesToScan(),
    tagCounts,
    animeList,
    items: paginated
  });
};
