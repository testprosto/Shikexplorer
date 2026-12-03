const { shiki, send, fillMissingCoversFromAniList, fillMissingCharacterCovers } = require('../shikimori');
const { extractKinshipForAnime } = require('../kinship-site-engine');

module.exports = async (req, res) => {
  const animeId = req.query.animeId || req.query.id;
  if (!animeId) return send(res, 400, { error: 'Параметр animeId обязателен' });

  const withKinship = req.query.withKinship === '1' || req.query.withKinship === 'true';
  const charId = req.query.charId ? Number(req.query.charId) : null;

  try {
    if (withKinship) {
      const result = await extractKinshipForAnime(animeId);
      const animeObj = result.anime || { id: animeId };
      await fillMissingCoversFromAniList([animeObj]);
      const allPairs = result.pairs || [];
      const charPairs = charId
        ? allPairs.filter(p => Number(p.char1?.id) === charId || Number(p.char2?.id) === charId)
        : allPairs;

      return send(res, 200, {
        anime: animeObj,
        characters: result.characters || [],
        pairs: charPairs,
        allPairsCount: allPairs.length
      });
    }

    // Fast cast-only mode: load all characters without kinship discovery
    const [anime, roles] = await Promise.all([
      shiki(`/animes/${animeId}`, { highPriority: true }).catch(() => ({ id: animeId })),
      shiki(`/animes/${animeId}/roles`, { highPriority: true }).catch(() => [])
    ]);
    if (anime) await fillMissingCoversFromAniList([anime]);

    const characters = (Array.isArray(roles) ? roles : [])
      .filter(r => r && r.character && r.character.id)
      .map(r => ({
        ...r.character,
        roles: r.roles || []
      }));

    await fillMissingCharacterCovers(characters, animeId);

    return send(res, 200, {
      anime: anime || { id: animeId },
      characters,
      pairs: []
    });
  } catch (err) {
    return send(res, 500, { error: err.message, characters: [], pairs: [] });
  }
};
