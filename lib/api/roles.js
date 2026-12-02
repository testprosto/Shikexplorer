const { send } = require('../shikimori');
const { extractKinshipForAnime } = require('../kinship-site-engine');

module.exports = async (req, res) => {
  const animeId = req.query.animeId || req.query.id;
  if (!animeId) return send(res, 400, { error: 'Параметр animeId обязателен' });

  try {
    const result = await extractKinshipForAnime(animeId);
    return send(res, 200, {
      anime: result.anime || { id: animeId },
      characters: result.characters || [],
      pairs: result.pairs || []
    });
  } catch (err) {
    return send(res, 500, { error: err.message, characters: [], pairs: [] });
  }
};
