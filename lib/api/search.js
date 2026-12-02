const { shiki, send } = require('../shikimori');

module.exports = async (req, res) => {
  const q = String(req.query.q || req.query.search || '').trim();
  const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 6));

  if (!q) {
    return send(res, 200, { results: [] });
  }

  try {
    const [animes, characters] = await Promise.all([
      shiki(`/animes?search=${encodeURIComponent(q)}&limit=${limit}`).catch(() => []),
      shiki(`/characters/search?q=${encodeURIComponent(q)}`).catch(() => [])
    ]);

    const results = [];
    if (Array.isArray(animes)) {
      animes.slice(0, 4).forEach(a => results.push({ ...a, type: 'anime' }));
    }
    if (Array.isArray(characters)) {
      characters.slice(0, 4).forEach(c => results.push({ ...c, type: 'character' }));
    }

    return send(res, 200, { results });
  } catch (err) {
    return send(res, 500, { error: err.message, results: [] });
  }
};
