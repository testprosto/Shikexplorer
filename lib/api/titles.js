const { shiki, send } = require('../shikimori');

const anilistCoverCache = new Map();

async function fillMissingCoversFromAniList(list) {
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

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    return send(res, 405, { error: 'Метод не поддерживается' });
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(4, parseInt(req.query.limit, 10) || 24));
  const order = String(req.query.order || 'popularity').trim();
  const kind = String(req.query.kind || '').trim();
  const search = String(req.query.search || req.query.q || '').trim();

  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    order: order === 'default' ? 'popularity' : order
  });

  if (kind && kind !== 'all') {
    if (kind === 'hentai' || kind === 'rx') {
      params.set('rating', 'rx');
      params.set('censored', 'false');
    } else {
      params.set('kind', kind);
    }
  }
  if (search) params.set('search', search);

  try {
    const titles = await shiki(`/animes?${params.toString()}`);
    const list = Array.isArray(titles) ? titles : [];
    await fillMissingCoversFromAniList(list);

    // Shikimori has ~36,000+ anime titles in total (over 1,500 pages)
    const baseTotal = 36000;
    const total = search
      ? (list.length < limit ? (page - 1) * limit + list.length : page * limit + 60)
      : baseTotal;
    const totalPages = Math.ceil(total / limit);

    return send(res, 200, {
      page,
      limit,
      order,
      kind,
      search,
      total,
      totalPages,
      hasMore: list.length === limit,
      titles: list
    });
  } catch (err) {
    return send(res, 500, { error: err.message, titles: [], total: 0, totalPages: 1 });
  }
};

module.exports.fillMissingCoversFromAniList = fillMissingCoversFromAniList;
