const { shiki, shikiGraphQL, send, fillMissingCharacterCovers } = require('../shikimori');
const { getLiveKinshipData } = require('../kinship-site-engine');

module.exports = async (req, res) => {
  const id = req.query.id;
  if (!id) return send(res, 400, { error: 'Параметр id обязателен' });

  try {
    const [restChar, gqlRes, livePairs] = await Promise.all([
      shiki(`/characters/${id}`, { highPriority: true }).catch(() => null),
      shikiGraphQL(`query { characters(ids: "${id}", limit: 1) { id name russian description poster { mainUrl originalUrl } } }`, {}, { highPriority: true }).catch(() => null),
      Promise.race([
        getLiveKinshipData().catch(() => []),
        new Promise(r => setTimeout(() => r([]), 500))
      ])
    ]);

    const gqlChar = gqlRes?.data?.characters?.[0];
    if (!restChar && !gqlChar) {
      return send(res, 404, { error: 'Персонаж не найден' });
    }

    const base = restChar || gqlChar;
    const numId = Number(id);

    // Collect relatives from live kinship pool
    const relatives = [];
    const seenRelIds = new Set();
    livePairs.forEach(p => {
      if (p.char1?.id === numId && p.char2?.id && !seenRelIds.has(p.char2.id)) {
        seenRelIds.add(p.char2.id);
        relatives.push({
          id: p.char2.id,
          russian: p.char2.russian || p.char2.name,
          role: p.char2.role,
          image: p.char2.image,
          relationLabel: p.relationLabel,
          animeRu: p.animeRu || p.anime
        });
      } else if (p.char2?.id === numId && p.char1?.id && !seenRelIds.has(p.char1.id)) {
        seenRelIds.add(p.char1.id);
        relatives.push({
          id: p.char1.id,
          russian: p.char1.russian || p.char1.name,
          role: p.char1.role,
          image: p.char1.image,
          relationLabel: p.relationLabel,
          animeRu: p.animeRu || p.anime
        });
      }
    });

    const image = {
      original: gqlChar?.poster?.originalUrl || (restChar?.image?.original ? `https://shikimori.io${restChar.image.original}` : ''),
      preview: gqlChar?.poster?.mainUrl || (restChar?.image?.preview ? `https://shikimori.io${restChar.image.preview}` : `https://shikimori.io/system/characters/preview/${id}.jpg`)
    };

    const charObj = {
      id: Number(base.id),
      name: base.name,
      russian: base.russian || gqlChar?.russian || base.name,
      japanese: restChar?.japanese || '',
      url: restChar?.url || `https://shikimori.io/characters/${id}`,
      image,
      description: restChar?.description || gqlChar?.description || '',
      description_html: restChar?.description_html || '',
      animes: Array.isArray(restChar?.animes) ? restChar.animes : [],
      mangas: Array.isArray(restChar?.mangas) ? restChar.mangas : [],
      relatives
    };

    const firstAnimeId = charObj.animes[0]?.id || null;
    await fillMissingCharacterCovers([charObj], firstAnimeId);

    return send(res, 200, {
      character: charObj
    });
  } catch (err) {
    return send(res, 500, { error: err.message });
  }
};
