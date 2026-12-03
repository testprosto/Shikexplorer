const { shikiGraphQL, send, fillMissingCharacterCovers } = require('../shikimori');
const { getLiveKinshipData, scanAnimeBatch, scanHentaiBatch } = require('../kinship-site-engine');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    return send(res, 405, { error: 'Метод не поддерживается' });
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(4, parseInt(req.query.limit, 10) || 24));
  const tag = String(req.query.tag || 'all').trim();
  const search = String(req.query.search || req.query.q || '').trim();
  const scanMore = req.query.scanMore === '1' || req.query.scanMore === 'true';

  if (scanMore) {
    await scanAnimeBatch(6).catch(() => []);
  }

  // If viewing ALL characters, query live Shikimori GraphQL API across the entire 80k+ database!
  if (tag === 'all') {
    try {
      const searchArg = search ? `, search: "${search.replace(/"/g, '\\"')}"` : '';
      const query = `{
        characters(page: ${page}, limit: ${limit}${searchArg}) {
          id
          name
          russian
          url
          poster {
            originalUrl
            mainUrl
          }
        }
      }`;

      const [gqlRes, livePairs] = await Promise.all([
        shikiGraphQL(query, {}, { highPriority: true }).catch(() => ({ data: { characters: [] } })),
        Promise.race([
          getLiveKinshipData().catch(() => []),
          new Promise(r => setTimeout(() => r([]), 500))
        ])
      ]);

      const gqlChars = gqlRes?.data?.characters || [];

      // Map discovered family roles & relatives if present in live kinship registry
      const pairMap = new Map();
      const addInfo = (c, relChar, p) => {
        if (!c?.id) return;
        const k = String(c.id);
        if (!pairMap.has(k)) {
          pairMap.set(k, {
            role: c.role,
            anime: p.animeRu || p.anime,
            animeId: p.animeId || 0,
            animeImage: p.animeImage || '',
            relations: []
          });
        }
        const entry = pairMap.get(k);
        if (!entry.animeImage && p.animeImage) {
          entry.animeImage = p.animeImage;
          entry.animeId = p.animeId || entry.animeId;
          entry.anime = p.animeRu || p.anime || entry.anime;
        }
        if (relChar?.id && !entry.relations.some(r => String(r.id) === String(relChar.id))) {
          entry.relations.push({
            id: relChar.id,
            russian: relChar.russian || relChar.name,
            label: p.relationLabel
          });
        }
      };

      livePairs.forEach(p => {
        addInfo(p.char1, p.char2, p);
        addInfo(p.char2, p.char1, p);
      });

      const formatted = gqlChars.map(c => {
        const known = pairMap.get(String(c.id));
        const posterUrl = c.poster?.mainUrl || c.poster?.originalUrl || '';
        return {
          id: c.id,
          name: c.name,
          russian: c.russian || c.name,
          poster: posterUrl,
          role: known ? known.role : 'Персонаж Shikimori',
          anime: known ? known.anime : '',
          animeId: known ? known.animeId : 0,
          animeImage: known ? known.animeImage : '',
          relations: known ? known.relations : [],
          url: c.url,
          hasRelatives: !!known
        };
      });

      await fillMissingCharacterCovers(formatted);
      formatted.forEach(f => {
        if (!f.poster) f.poster = `https://shikimori.io/system/characters/preview/${f.id}.jpg`;
      });

      const estimatedTotal = search
        ? (formatted.length < limit ? (page - 1) * limit + formatted.length : page * limit + 48)
        : 80000;
      const totalPages = Math.max(1, Math.ceil(estimatedTotal / limit));

      return send(res, 200, {
        page,
        limit,
        total: estimatedTotal,
        totalPages,
        characters: formatted
      });
    } catch (err) {
      console.error('Error fetching GraphQL characters:', err);
    }
  }

  // Specific kinship role filter across all discovered anime families
  let pairs = await getLiveKinshipData();
  if (tag === 'hentai') {
    const existingHentai = pairs.filter(p => (p.tags || []).includes('hentai') || p.animeRating === 'rx');
    if (existingHentai.length < 12 || scanMore) {
      pairs = await scanHentaiBatch(8);
    }
  }
  const charMap = new Map();

  const addChar = (c, otherChar, p) => {
    if (!c || !c.id) return;
    const roleStr = c.role || '';
    let roleType = 'relative';

    if (/мать|мама/i.test(roleStr)) roleType = 'mother';
    else if (/отец|папа/i.test(roleStr)) roleType = 'father';
    else if (/брат/i.test(roleStr)) roleType = 'brother';
    else if (/сестра/i.test(roleStr)) roleType = 'sister';
    else if (/сын/i.test(roleStr)) roleType = 'son';
    else if (/дочь/i.test(roleStr)) roleType = 'daughter';
    else if (/супруг|муж|жена/i.test(roleStr)) roleType = 'spouse';
    else if (/дедушка|бабушка/i.test(roleStr)) roleType = 'grandparent';

    if (!charMap.has(c.id)) {
      charMap.set(c.id, {
        id: c.id,
        name: c.name,
        russian: c.russian || c.name,
        poster: c.image || `https://shikimori.io/system/characters/preview/${c.id}.jpg`,
        role: c.role || 'Персонаж',
        roleType,
        anime: p.animeRu || p.anime,
        animeId: p.animeId || 0,
        animeImage: p.animeImage || '',
        tags: p.tags || [],
        relations: [],
        hasRelatives: true
      });
    }

    const entry = charMap.get(c.id);
    if (otherChar && otherChar.id && !entry.relations.some(r => r.id === otherChar.id)) {
      entry.relations.push({
        id: otherChar.id,
        name: otherChar.name,
        russian: otherChar.russian || otherChar.name,
        role: otherChar.role,
        label: p.relationLabel
      });
    }
  };

  pairs.forEach(p => {
    const pTags = p.tags || [];
    const c1 = p.char1;
    const c2 = p.char2;

    if (tag === 'mother') {
      if (pTags.includes('mother') || pTags.includes('mother_son') || pTags.includes('mother_daughter')) {
        const mother = /мать|мама/i.test(c1.role || '') ? c1 : (/мать|мама/i.test(c2.role || '') ? c2 : c1);
        const child = mother.id === c1.id ? c2 : c1;
        addChar(mother, child, p);
      }
    } else if (tag === 'father') {
      if (pTags.includes('father') || pTags.includes('father_son') || pTags.includes('father_daughter')) {
        const father = /отец|папа/i.test(c1.role || '') ? c1 : (/отец|папа/i.test(c2.role || '') ? c2 : c1);
        const child = father.id === c1.id ? c2 : c1;
        addChar(father, child, p);
      }
    } else if (pTags.includes(tag)) {
      addChar(c1, c2, p);
      if (c2 && c2.id) addChar(c2, c1, p);
    }
  });

  const PAIR_TAGS = new Set([
    'mother_son', 'mother_daughter', 'father_son', 'father_daughter',
    'brother_sister', 'brothers', 'sisters', 'spouses', 'grandparent', 'adoptive', 'clans'
  ]);
  const isPairMode = PAIR_TAGS.has(tag);

  if (isPairMode) {
    let matchedPairs = pairs.filter(p => p.animeId > 0 && (p.tags || []).includes(tag));
    if (search) {
      const sLower = search.toLowerCase();
      matchedPairs = matchedPairs.filter(p =>
        (p.char1?.russian || '').toLowerCase().includes(sLower) ||
        (p.char1?.name || '').toLowerCase().includes(sLower) ||
        (p.char2?.russian || '').toLowerCase().includes(sLower) ||
        (p.char2?.name || '').toLowerCase().includes(sLower) ||
        (p.animeRu || p.anime || '').toLowerCase().includes(sLower)
      );
    }
    const pTotal = matchedPairs.length;
    const pTotalPages = Math.max(1, Math.ceil(pTotal / limit));
    const pSafePage = Math.max(1, Math.min(page, pTotalPages));
    const pStart = (pSafePage - 1) * limit;
    return send(res, 200, {
      page: pSafePage,
      limit,
      total: pTotal,
      totalPages: pTotalPages,
      isPairMode: true,
      pairs: matchedPairs.slice(pStart, pStart + limit),
      characters: []
    });
  }

  let chars = Array.from(charMap.values());

  if (search) {
    const sLower = search.toLowerCase();
    chars = chars.filter(c => {
      const matchName = (c.name || '').toLowerCase().includes(sLower) || (c.russian || '').toLowerCase().includes(sLower);
      const matchAnime = (c.anime || '').toLowerCase().includes(sLower);
      return matchName || matchAnime;
    });
  }

  const total = chars.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const startIndex = (safePage - 1) * limit;
  const paginated = chars.slice(startIndex, startIndex + limit);

  return send(res, 200, {
    page: safePage,
    limit,
    total,
    totalPages,
    isPairMode: false,
    characters: paginated
  });
};
