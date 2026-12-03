const { shiki, send, fillMissingCoversFromAniList } = require('../shikimori');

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
    const titles = await shiki(`/animes?${params.toString()}`, { highPriority: true });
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
