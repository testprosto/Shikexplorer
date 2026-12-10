const { shiki, shikiGraphQL } = require('./shikimori');

// Vercel functions are short-lived and must finish within the request budget.
// Keep the desktop server's full background expansion unchanged.
const IS_VERCEL_RUNTIME = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

// In-memory RAM caches with TTL (no disk JSON files)
let liveKinshipData = [];
let liveKinshipExpiresAt = 0;
let activeScanPromise = null;
const scannedAnimeMap = new Map(); // animeId -> { id, name, russian, image, pairCount }
const animePairsCache = new Map(); // animeId -> { pairs, expiresAt }
const charDetailsCache = new Map(); // charId -> char object
let nextPopularPageToScan = 1;

const kinshipStatus = {
  isScanning: false,
  percent: 0,
  currentAnime: '',
  scannedAnimeCount: 0,
  discoveredPairs: 0,
  isReady: false
};

const INVALID_SURNAMES = new Set([
  'no', 'the', 'of', 'van', 'von', 'de', 'da', 'la', 'le', 'san', 'kun', 'sama',
  'sensei', 'chan', 'senpai', 'ii', 'iii', 'iv', 'jr', 'sr', 'dr', 'mr', 'mrs', 'ms',
  'captain', 'major', 'general', 'commander', 'king', 'queen', 'prince', 'princess',
  'lord', 'lady', 'sir', 'father', 'mother', 'grandfather', 'grandmother', 'sister',
  'brother', 'uncle', 'aunt', 'офицер', 'капитан', 'доктор', 'отец', 'мать',
  'дедушка', 'бабушка', 'брат', 'сестра', 'дядя', 'тётя', 'сын', 'дочь', 'молодой',
  'unknown', 'unnamed', 'narrator', 'citizen', 'soldier', 'student', 'teacher',
  'darius', 'arthur', 'alexander', 'william', 'george', 'charles', 'edward', 'michael',
  'david', 'john', 'james', 'robert', 'thomas', 'joseph', 'richard', 'daniel', 'matthew',
  'anthony', 'mark', 'paul', 'steven', 'andrew', 'joshua', 'kevin', 'brian', 'maria',
  'anna', 'elena', 'akira', 'haruka', 'yuki', 'ren', 'kai', 'ryo', 'ken', 'shin', 'jun'
]);

// Unicode-safe Cyrillic + Latin letter helpers with strict word boundaries
const KINSHIP_NOUN_RE = /(?:^|[^a-zа-яё])(мать|матерью|матери|мама|мамой|мачеха|мачехой|отец|отцом|отца|папа|папой|отчим|отчимом|жена|женой|супруга|супругой|муж|мужем|супруг|супругом|дочь|дочерью|дочери|сын|сыном|сына|сестра|сестрой|сёстрами|сестре|сестрёнка|брат|братом|братьями|брату|близнец|близняшка|дедушка|дедушкой|дед|бабушка|бабушкой|дядя|тётя|тётушка)(?=[^a-zа-яё]|$)/i;

function classifyKinshipWord(w) {
  w = (w || '').toLowerCase();
  if (/^(?:ма[тм]|мачех)/.test(w)) return 'mother';
  if (/^(?:от[ецч]|пап)/.test(w)) return 'father';
  if (/^(?:жен|муж|супруг)/.test(w)) return 'spouse';
  if (/^(?:доч|сын)/.test(w)) return 'child';
  if (/^(?:сестр|сёстр|брат|близн)/.test(w)) return 'sibling';
  if (/^(?:дед|бабуш)/.test(w)) return 'grandparent';
  if (/^(?:дяд|тёт)/.test(w)) return 'uncle_aunt';
  return null;
}

// Accurate gender detection using bio pronouns/grammar + title keywords + name patterns
function isFemaleCharacter(c) {
  const bio = (c.description || '').toLowerCase();
  const ru = (c.russian || '').trim();
  const en = (c.name || '').trim();
  const combinedTitle = `${ru} ${en}`.toLowerCase();

  let fScore = 0;
  let mScore = 0;

  // Explicit title words in name
  if (/(?:^|[^a-zа-яё])(?:мать|мама|мачеха|mother|mrs|ms|miss|дочь|сестра|бабушка|тётя|королева|принцесса)(?:[^a-zа-яё]|$)/i.test(combinedTitle)) {
    fScore += 50;
  }
  if (/(?:^|[^a-zа-яё])(?:отец|папа|отчим|father|mr|сын|брат|дедушка|дядя|король|принц)(?:[^a-zа-яё]|$)/i.test(combinedTitle)) {
    mScore += 50;
  }

  // Russian grammar and pronouns in bio (high weight!)
  if (bio) {
    const femBio = (bio.match(/(?:^|[^a-zа-яё])(?:она|её|ей|ею|девушка|девочка|женщина|героиня|куноити|волшебница|мать|матерью|дочь|дочерью|сестра|сестрой|жена|женой|супруга|супругой|была|родилась|выросла|стала|погибла|умерла|вышла|занявшая|вступившая|привязана|влюблена)(?:[^a-zа-яё]|$)/gi) || []).length;
    const maleBio = (bio.match(/(?:^|[^a-zа-яё])(?:он|его|ему|им|юноша|парень|мальчик|мужчина|герой|отец|отцом|сын|сыном|брат|братом|муж|мужем|супруг|супругом|был|родился|вырос|стал|погиб|умер|женился|занявший|вступивший|привязан|влюблен)(?:[^a-zа-яё]|$)/gi) || []).length;
    fScore += femBio * 7;
    mScore += maleBio * 7;
  }

  const ruFirst = ru.split(/\s+/)[0] || '';
  const enFirst = en.split(/\s+/)[0] || '';

  // Well-known anime first name dictionary fallback
  if (/^(?:annie|petra|mikasa|carla|kushina|hinata|sakura|tsunade|nezuko|kie|trisha|riza|winry|masaki|karin|yuzu|yor|anya|ai|ruby|himawari|sarada|inko|rei|fuyumi|sachiko|sayu|mito|historia|ayame|kaede|tohru|kyoko|yasuko|nagisa|sanae|ushio|chi|chichi|bulma|videl|pan|bisky|alluka|machi|nanao|orihime|rukia|rangiku|soifon|yachiru|shinobu|mitsuri|kanao|kanae|tamayo|aoi|makomo|nobara|maki|mai|miwa|power|makima|kobeni|himeno|asuka|misato|rei|yui|maria|helga|ylva|erza|lucy|wendy|mirajane|noelle|nero|vanessa|sylphiette|roxy|eris|zenith|lilia|norn|aisha|rem|ram|emilia|beatrice|echidna|kaguya|chika|kei|hayasaka|marin|fern|frieren|faye|ed|robin|nami|vivi|hancock|carrot|yamato|uta|rebecca|olivia|izumi|olivier|lust|mei|satsuki|kiki|chihiro|san|sophie|violet|yumi|haruhi|mikuru|yuki|konata|kagami|tsukasa|miyuki|misa|naomi)$/i.test(enFirst)) {
    fScore += 25;
  }
  if (/^(?:naruto|minato|boruto|sasuke|itachi|fugaku|kakashi|obito|shikamaru|shikaku|choji|choza|shino|shibi|kiba|neji|hiashi|gaara|kankuro|jiraiya|hiruzen|asuma|konohamaru|eren|grisha|zeke|armin|levi|erwin|jean|conny|reiner|bertholdt|falco|ichigo|isshin|uryu|ryuken|soken|byakuya|kaien|ganju|tanjirou|kyojuro|shinjuro|senjuro|sanemi|genya|muichiro|yuichiro|tengen|zenitsu|inosuke|loid|yuri|damian|donovan|bond|aquamarine|aqua|edward|alphonse|hohenheim|roy|alex|gon|ging|killua|silva|zeno|illumi|milluki|kalluto|light|soichiro|shoto|enji|endeavor|touya|dabi|natsuo|izuku|katsuki|thors|thorfinn|canute|askeladd|goku|gohan|goten|bardock|vegeta|trunks|raditz|piccolo|krillin|gojo|megumi|toji|yuji|jin|wasuke|denji|aki|shinji|gendo|gintoki|tomoya|akio|luffy|dragon|garp|ace|sabo|roger|sanji|judge|katakuri|zoro|brook|franky|chopper|natsu|zeref|asta|yuno|yami|nozel|rudeus|paul|subaru|miyuki|kazuma|senku|bakugo|todoroki|midoriya|shuichi|touta)$/i.test(enFirst)) {
    mScore += 25;
  }

  // Weak tie-breaker on Japanese/Russian name endings when bio gives no strong clues
  if (Math.abs(fScore - mScore) < 5) {
    if (/(?:ko|mi|ka|na|sa|ra|ne|ri|yo|miyo)$/i.test(enFirst)) {
      fScore += 6;
    } else if (/[ая]$/i.test(ruFirst) && !/^(?:гриша|илья|никита|лука|фома|саша|дариус|минато|куро|кира|фугаку|шота|тоуя|нацуо|сома|акира|юта|сукуна|мадара|обито)$/i.test(ruFirst.toLowerCase())) {
      fScore += 4;
    }
  }

  return fScore > mScore;
}

// Parse [character=ID] links cleanly with Unicode-safe Russian patterns
function parseBioKinshipLinks(sourceChar, castMap) {
  const text = (sourceChar.description || '').replace(/\r/g, '');
  if (!text) return [];
  const results = [];
  const regex = /\[character=(\d+)\]([^\[]*)\[\/character\]/g;
  let m;

  while ((m = regex.exec(text)) !== null) {
    const targetId = Number(m[1]);
    if (!targetId || targetId === Number(sourceChar.id)) continue;
    const targetChar = castMap.get(targetId);
    if (!targetChar) continue;

    const idx = m.index;
    const afterStart = idx + m[0].length;

    const sentBefore = (text.slice(Math.max(0, idx - 130), idx).split(/[\.\n;!\?]|\[\/?spoiler[^\]]*\]/i).pop() || '');
    const sentAfter = (text.slice(afterStart, Math.min(text.length, afterStart + 100)).split(/[\.\n;!\?]|\[\/?spoiler[^\]]*\]/i)[0] || '');

    let immediateBefore = sentBefore.split('[/character]').pop() || '';
    const isListContinuation = /^\s*(?:и|,|а\s+также)\s*(?:[a-zа-яё]+\s+){0,2}$/i.test(immediateBefore);
    const localClause = isListContinuation
      ? sentBefore.replace(/\[character=\d+\][^\[]*\[\/character\]/g, ' ')
      : immediateBefore;

    const lcLower = localClause.toLowerCase();
    const sentBeforeClean = sentBefore.replace(/\[character=\d+\][^\[]*\[\/character\]/g, ' ').toLowerCase();
    const afterLower = sentAfter.toLowerCase();
    const isAdoptive = /(?:приёмн|усынов|удочер|сводн|мачех|отчим)/i.test(lcLower + ' ' + afterLower);

    let relType = null;

    // 1. Dash appositive directly after tag: "[Char] — его мать / дочь / новая жена / старший брат"
    const dashMatch = afterLower.match(/^\s*[—–-]\s*(?:его\s+|её\s+|их\s+|новая\s+|бывшая\s+|родная\s+|родной\s+|приёмная\s+|приёмный\s+|сводная\s+|сводный\s+|младшая\s+|старшая\s+|младший\s+|старший\s+|первый\s+|второй\s+|единственный\s+|единственная\s+)?(мать|мама|мачеха|отец|папа|отчим|жена|супруга|муж|супруг|дочь|сын|сестра|брат|дедушка|бабушка)(?:[^a-zа-яё]|$)/i);
    if (dashMatch) {
      const role = classifyKinshipWord(dashMatch[1]);
      if (role === 'mother') relType = 'target_is_mother';
      else if (role === 'father') relType = 'target_is_father';
      else if (role === 'spouse') relType = 'spouses';
      else if (role === 'child') relType = 'target_is_child';
      else if (role === 'sibling') relType = 'siblings';
      else if (role === 'grandparent') relType = 'target_is_grandparent';
    }
    // 2. Direct adoption / parentage verb before tag: "удочерил [Лойд]" / "родил [Гриша]"
    else if (/(?:удочерил[а]?|усыновил[а]?)\s*$/i.test(lcLower)) {
      relType = isFemaleCharacter(targetChar) ? 'target_is_mother' : 'target_is_father';
    }
    // 3. Kinship noun immediately before [character=ID]
    else {
      const tail = lcLower.slice(-65);
      const allNouns = [...tail.matchAll(new RegExp(KINSHIP_NOUN_RE.source, 'gi'))];
      const lastMatch = allNouns[allNouns.length - 1];

      if (lastMatch) {
        const roleWord = lastMatch[1];
        const role = classifyKinshipWord(roleWord);
        const wordStart = lastMatch.index + lastMatch[0].indexOf(roleWord);
        const beforeNoun = tail.slice(0, wordStart);
        const afterNoun = tail.slice(wordStart + roleWord.length);

        const hasInterveningRelation = /(?:друг[a-zа-яё]*|подруг[a-zа-яё]*|ученик[a-zа-яё]*|наставник[a-zа-яё]*|враг[a-zа-яё]*|товарищ[a-zа-яё]*|коллег[a-zа-яё]*|убийц[a-zа-яё]*|одноклассник[a-zа-яё]*|знаком[a-zа-яё]*|бывш[a-zа-яё]*\s+партнёр[a-zа-яё]*)\s+(?:его|её|их|сво[a-zа-яё]*)\s*$/i.test(beforeNoun);

        if (!hasInterveningRelation && afterNoun.length <= 28 && !/(?:погиб|умер|сказал|сража|помог|любит|ненавид|убил|спас)/i.test(afterLower)) {
          // Check possessive anywhere in the current clause (handles "его дедушка X и отец Y")
          const clauseHasPossessive = /(?:^|[^a-zа-яё])(?:его|её|их|сво[иейюя][a-zа-яё]*|со\s+сво[a-zа-яё]+|двумя\s+[a-zа-яё]+|обоими)(?:[^a-zа-яё]|$)/i.test(beforeNoun) ||
            (/\sи\s+$/i.test(beforeNoun) && /(?:^|[^a-zа-яё])(?:его|её|их|сво[иейюя][a-zа-яё]*)(?:[^a-zа-яё]|$)/i.test(sentBeforeClean));

          const isNamedAppositive = /[a-zа-яё]+\s*,\s*$/i.test(afterNoun); // e.g. "Отец Эрена, [Гриша]"

          if (clauseHasPossessive || isNamedAppositive) {
            if (role === 'mother') relType = 'target_is_mother';
            else if (role === 'father') relType = 'target_is_father';
            else if (role === 'spouse') relType = 'spouses';
            else if (role === 'child') relType = 'target_is_child';
            else if (role === 'sibling') relType = 'siblings';
            else if (role === 'grandparent') relType = 'target_is_grandparent';
          } else {
            const adjPrefix = '(?:родн[a-zа-яё]*\\s+|приёмн[a-zа-яё]*\\s+|младш[a-zа-яё]*\\s+|старш[a-zа-яё]*\\s+|сводн[a-zа-яё]*\\s+|двоюродн[a-zа-яё]*\\s+|перв[a-zа-яё]*\\s+|втор[a-zа-яё]*\\s+|трет[a-zа-яё]*\\s+|единственн[a-zа-яё]*\\s+)';
            const isClauseStart = new RegExp(`^\\s*${adjPrefix}*$`, 'i').test(beforeNoun);
            const hasCopula = new RegExp(`(?:является|была?|стал[а]?|известн[a-zа-яё]+\\s+как|считается|называет\\s+себя)\\s+${adjPrefix}*$`, 'i').test(beforeNoun);
            const isSecondaryPredicate = new RegExp(`(?:^|\\s)и\\s+${adjPrefix}*$`, 'i').test(beforeNoun) &&
              !/(?:^|[^a-zа-яё])(?:с|со|от|для|у|к|про|о|об)(?:[^a-zа-яё]|$)/i.test(sentBeforeClean.slice(-40));

            if ((isClauseStart || hasCopula || isSecondaryPredicate) && /^\s*(?:для\s+)?$/i.test(afterNoun)) {
              if (role === 'mother') relType = 'source_is_mother';
              else if (role === 'father') relType = 'source_is_father';
              else if (role === 'spouse') relType = 'spouses';
              else if (role === 'child') relType = 'source_is_child';
              else if (role === 'sibling') relType = 'siblings';
              else if (role === 'grandparent') relType = 'source_is_grandparent';
            }
          }
        }
      }
    }

    if (relType) {
      const cleanBefore = sentBefore.replace(/\[character=\d+\]|\[\/character\]/g, '');
      const cleanAfter = sentAfter.replace(/\[character=\d+\]|\[\/character\]/g, '');
      const cleanSnippet = `${cleanBefore}${m[2]}${cleanAfter}`
        .replace(/\s+/g, ' ')
        .trim();
      results.push({
        sourceChar,
        targetChar,
        relType,
        isAdoptive,
        snippet: cleanSnippet.length > 160 ? cleanSnippet.slice(0, 157) + '...' : cleanSnippet
      });
    }
  }
  return results;
}

function buildPairObject({ anime, c1, c2, tags, relationLabel, role1, role2, note, isAdoptive = false, verifiedByBio = true }) {
  const baseTags = isAdoptive ? [...tags, 'adoptive'] : [...tags];
  if (anime.rating === 'rx') baseTags.push('hentai');
  const fTags = [...new Set(baseTags)];
  const animeRu = anime.russian || anime.name || 'Аниме';
  const animeEn = anime.name || animeRu;

  const getImg = (c) => {
    let url = c.poster?.mainUrl || c.poster?.originalUrl || c.image?.original || c.image?.preview || '';
    if (url && !url.startsWith('http')) url = `https://shikimori.io${url}`;
    return url || `https://shikimori.io/system/characters/preview/${c.id}.jpg`;
  };

  return {
    id: `live-${anime.id}-${c1.id}-${c2.id}`,
    animeId: Number(anime.id),
    animeRating: anime.rating || '',
    anime: animeEn,
    animeRu,
    animeImage: anime.image?.preview
      ? (anime.image.preview.startsWith('http') ? anime.image.preview : `https://shikimori.io${anime.image.preview}`)
      : (Number(anime.id) > 0 ? `https://shikimori.io/system/animes/preview/${anime.id}.jpg` : ''),
    tags: fTags,
    relationLabel,
    isAdoptive,
    verifiedByBio,
    char1: {
      id: Number(c1.id),
      name: c1.name,
      russian: c1.russian || c1.name,
      role: role1,
      image: getImg(c1)
    },
    char2: {
      id: Number(c2.id),
      name: c2.name,
      russian: c2.russian || c2.name,
      role: role2,
      image: getImg(c2)
    },
    note: note || `Родственная связь из тайтла «${animeRu}».`
  };
}

function resolvePairFromBioLink(anime, link) {
  const { sourceChar, targetChar, relType, isAdoptive, snippet } = link;
  const srcFemale = isFemaleCharacter(sourceChar);
  const tgtFemale = isFemaleCharacter(targetChar);

  let parent = null;
  let child = null;
  let parentIsFemale = false;
  let childIsFemale = false;

  if (relType === 'source_is_mother') {
    parent = sourceChar; child = targetChar; parentIsFemale = true; childIsFemale = tgtFemale;
  } else if (relType === 'target_is_mother') {
    parent = targetChar; child = sourceChar; parentIsFemale = true; childIsFemale = srcFemale;
  } else if (relType === 'source_is_father') {
    parent = sourceChar; child = targetChar; parentIsFemale = false; childIsFemale = tgtFemale;
  } else if (relType === 'target_is_father') {
    parent = targetChar; child = sourceChar; parentIsFemale = false; childIsFemale = srcFemale;
  } else if (relType === 'source_is_child') {
    parent = targetChar; child = sourceChar; parentIsFemale = tgtFemale; childIsFemale = srcFemale;
  } else if (relType === 'target_is_child') {
    parent = sourceChar; child = targetChar; parentIsFemale = srcFemale; childIsFemale = tgtFemale;
  }

  if (parent && child) {
    const tags = parentIsFemale
      ? (childIsFemale ? ['mother', 'mother_daughter'] : ['mother', 'mother_son'])
      : (childIsFemale ? ['father', 'father_daughter'] : ['father', 'father_son']);
    const pPrefix = isAdoptive ? (parentIsFemale ? '🧬 Приёмная мать' : '🧬 Приёмный отец') : (parentIsFemale ? '👑 Родная мать' : '⚡ Родной отец');
    const cPrefix = isAdoptive ? (childIsFemale ? '👧 Приёмная дочь' : '👶 Приёмный сын') : (childIsFemale ? '👧 Дочь' : '👶 Родной сын');
    const relLabel = parentIsFemale
      ? (childIsFemale ? `${isAdoptive ? '🧬 Приёмная мать' : '👑 Родная мать'} ⇆ 👧 Дочь` : `${isAdoptive ? '🧬 Приёмная мать' : '👑 Родная мать'} ⇆ 👶 Родной сын`)
      : (childIsFemale ? `${isAdoptive ? '🧬 Приёмный отец' : '⚡ Родной отец'} ⇆ 👧 Дочь` : `${isAdoptive ? '🧬 Приёмный отец' : '⚡ Родной отец'} ⇆ 👶 Родной сын`);

    return buildPairObject({
      anime,
      c1: parent,
      c2: child,
      tags,
      relationLabel: relLabel,
      role1: pPrefix,
      role2: cPrefix,
      note: snippet,
      isAdoptive,
      verifiedByBio: true
    });
  }

  if (relType === 'spouses') {
    const wifeFirst = srcFemale && !tgtFemale;
    const husbandFirst = !srcFemale && tgtFemale;
    const c1 = husbandFirst ? sourceChar : (wifeFirst ? targetChar : sourceChar);
    const c2 = c1.id === sourceChar.id ? targetChar : sourceChar;
    return buildPairObject({
      anime,
      c1,
      c2,
      tags: ['spouses'],
      relationLabel: '💍 Супруги',
      role1: isFemaleCharacter(c1) ? '💍 Жена' : '💍 Муж',
      role2: isFemaleCharacter(c2) ? '💍 Жена' : '💍 Муж',
      note: snippet,
      isAdoptive,
      verifiedByBio: true
    });
  }

  if (relType === 'source_is_grandparent' || relType === 'target_is_grandparent') {
    const gp = relType === 'source_is_grandparent' ? sourceChar : targetChar;
    const gc = gp.id === sourceChar.id ? targetChar : sourceChar;
    const gpFemale = isFemaleCharacter(gp);
    const gcFemale = isFemaleCharacter(gc);
    return buildPairObject({
      anime,
      c1: gp,
      c2: gc,
      tags: ['grandparent'],
      relationLabel: gpFemale ? '📜 Бабушка ⇆ Внук/Внучка' : '📜 Дедушка ⇆ Внук/Внучка',
      role1: gpFemale ? '📜 Бабушка' : '📜 Дедушка',
      role2: gcFemale ? '👧 Внучка' : '👶 Внук',
      note: snippet,
      isAdoptive,
      verifiedByBio: true
    });
  }

  if (relType === 'siblings') {
    if (srcFemale !== tgtFemale) {
      const brother = srcFemale ? targetChar : sourceChar;
      const sister = srcFemale ? sourceChar : targetChar;
      return buildPairObject({
        anime,
        c1: brother,
        c2: sister,
        tags: ['brother_sister'],
        relationLabel: isAdoptive ? '🧬 Сводные брат и сестра' : '🤝 Брат и сестра',
        role1: '⚔️ Брат',
        role2: '🌸 Сестра',
        note: snippet,
        isAdoptive,
        verifiedByBio: true
      });
    } else if (srcFemale && tgtFemale) {
      return buildPairObject({
        anime,
        c1: sourceChar,
        c2: targetChar,
        tags: ['sisters'],
        relationLabel: '🌸 Родные сёстры',
        role1: '🌸 Сестра',
        role2: '🌸 Сестра',
        note: snippet,
        isAdoptive,
        verifiedByBio: true
      });
    } else {
      return buildPairObject({
        anime,
        c1: sourceChar,
        c2: targetChar,
        tags: ['brothers'],
        relationLabel: '⚔️ Родные братья',
        role1: '⚔️ Брат',
        role2: '⚔️ Брат',
        note: snippet,
        isAdoptive,
        verifiedByBio: true
      });
    }
  }

  return null;
}

// Extract REAL verified kinship for ANY anime on Shikimori
async function extractKinshipForAnime(animeId) {
  const numId = Number(animeId);
  if (!numId) return { anime: null, pairs: [], characters: [] };

  const cached = animePairsCache.get(numId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  try {
    const [animeData, roles] = await Promise.all([
      shiki(`/animes/${numId}`, IS_VERCEL_RUNTIME ? { highPriority: true, maxAttempts: 1, timeoutMs: 8000 } : {}),
      shiki(`/animes/${numId}/roles`, IS_VERCEL_RUNTIME ? { highPriority: true, maxAttempts: 1, timeoutMs: 8000 } : {}).catch(() => [])
    ]);

    if (!animeData || !animeData.id || !Array.isArray(roles)) {
      return { anime: animeData || null, pairs: [], characters: [] };
    }

    const castMap = new Map();
    const characters = [];
    const mainIds = [];
    const familyKeywordIds = [];
    const surnameMap = new Map();

    roles.forEach(r => {
      const c = r.character;
      if (!c || !c.id) return;
      const charObj = {
        id: Number(c.id),
        name: c.name,
        russian: c.russian || c.name,
        image: c.image,
        url: c.url,
        roles: r.roles || []
      };
      castMap.set(charObj.id, charObj);
      characters.push(charObj);

      if ((r.roles || []).includes('Main')) {
        mainIds.push(charObj.id);
      }

      const fullName = `${charObj.name} ${charObj.russian}`;
      if (/(?:мать|отец|брат|сестра|дедушка|бабушка|mother|father|grandfather|grandmother)/i.test(fullName)) {
        familyKeywordIds.push(charObj.id);
      }

      const parts = (c.name || '').trim().split(/\s+/);
      if (parts.length >= 2) {
        const last = parts[parts.length - 1];
        const first = parts[0];
        [last, first].forEach(token => {
          const norm = token.toLowerCase().replace(/[^a-zа-яё]/gi, '');
          if (norm.length > 2 && !INVALID_SURNAMES.has(norm)) {
            if (!surnameMap.has(token)) surnameMap.set(token, []);
            const arr = surnameMap.get(token);
            if (!arr.some(x => x.id === charObj.id)) arr.push(charObj);
          }
        });
      }
    });

    // Gather candidate IDs for GraphQL description inspection
    const candidateIds = new Set([...mainIds, ...familyKeywordIds]);
    const validSurnameGroups = [];
    for (const [surname, members] of surnameMap.entries()) {
      if (members.length >= 2 && members.length <= 12) {
        validSurnameGroups.push({ surname, members });
        members.forEach(m => candidateIds.add(m.id));
      }
    }

    // Add top supporting roles up to 45 total candidates (keeps it to 1 fast GraphQL batch!)
    for (const c of characters) {
      if (candidateIds.size >= 45) break;
      candidateIds.add(c.id);
    }

    const idsBatch = Array.from(candidateIds).slice(0, 48);
    if (idsBatch.length > 0) {
      try {
        const q = `query { characters(ids: "${idsBatch.join(',')}", limit: 50) { id name russian description poster { mainUrl originalUrl } } }`;
        const gqlRes = await shikiGraphQL(q, {}, IS_VERCEL_RUNTIME ? { highPriority: true, maxAttempts: 1, timeoutMs: 8000 } : {});
        const fetched = gqlRes?.data?.characters || [];
        fetched.forEach(fc => {
          const id = Number(fc.id);
          const existing = castMap.get(id) || {};
          const merged = { ...existing, ...fc, id };
          castMap.set(id, merged);
          charDetailsCache.set(id, merged);
        });
      } catch (e) {
        console.warn(`[Kinship] GraphQL batch warning for anime ${numId}:`, e.message);
      }
    }

    // Also fetch any [character=ID] targets referenced inside bios if they weren't in idsBatch!
    const missingRefIds = new Set();
    for (const id of idsBatch) {
      const c = castMap.get(id);
      if (!c || !c.description) continue;
      const matches = c.description.matchAll(/\[character=(\d+)\]/g);
      for (const m of matches) {
        const tid = Number(m[1]);
        if (tid && castMap.has(tid) && !castMap.get(tid).description && !missingRefIds.has(tid)) {
          missingRefIds.add(tid);
        }
      }
    }

    if (missingRefIds.size > 0) {
      const refBatch = Array.from(missingRefIds).slice(0, 45);
      try {
        const q2 = `query { characters(ids: "${refBatch.join(',')}", limit: 50) { id name russian description poster { mainUrl originalUrl } } }`;
        const gqlRes2 = await shikiGraphQL(q2, {}, IS_VERCEL_RUNTIME ? { highPriority: true, maxAttempts: 1, timeoutMs: 8000 } : {});
        const fetched2 = gqlRes2?.data?.characters || [];
        fetched2.forEach(fc => {
          const id = Number(fc.id);
          const existing = castMap.get(id) || {};
          const merged = { ...existing, ...fc, id };
          castMap.set(id, merged);
          charDetailsCache.set(id, merged);
        });
      } catch (_) {}
    }

    const pairs = [];
    const seenPairKeys = new Set();

    // Stage A: Extract ALL direct [character=ID] verified bio links from Shikimori
    for (const c of castMap.values()) {
      if (!c.description) continue;
      const links = parseBioKinshipLinks(c, castMap);
      for (const link of links) {
        const pairObj = resolvePairFromBioLink(animeData, link);
        if (!pairObj) continue;
        const pKey = `${Math.min(pairObj.char1.id, pairObj.char2.id)}-${Math.max(pairObj.char1.id, pairObj.char2.id)}`;
        if (!seenPairKeys.has(pKey)) {
          seenPairKeys.add(pKey);
          pairs.push(pairObj);
        }
      }
    }

    // Stage A2: Multi-source enrichment via AniList GraphQL API (using idMal == Shikimori animeId)
    try {
      const aniLinks = await fetchAniListKinshipLinks(numId, castMap);
      for (const link of aniLinks) {
        const pairObj = resolvePairFromBioLink(animeData, link);
        if (!pairObj) continue;
        const pKey = `${Math.min(pairObj.char1.id, pairObj.char2.id)}-${Math.max(pairObj.char1.id, pairObj.char2.id)}`;
        if (!seenPairKeys.has(pKey)) {
          seenPairKeys.add(pKey);
          pairs.push(pairObj);
        }
      }
    } catch (_) {}

    // Stage B: Supplement with conservative same-anime surname families (for characters without bio links)
    for (const { surname, members } of validSurnameGroups) {
      if (members.length > 8) continue; // skip overly broad shared names
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const m1 = castMap.get(members[i].id) || members[i];
          const m2 = castMap.get(members[j].id) || members[j];
          const pKey = `${Math.min(m1.id, m2.id)}-${Math.max(m1.id, m2.id)}`;
          if (seenPairKeys.has(pKey)) continue;

          // Check explicit title roles in names (e.g. "Отец Рал" & "Петра Рал")
          const f1 = isFemaleCharacter(m1);
          const f2 = isFemaleCharacter(m2);
          const n1 = `${m1.name} ${m1.russian}`.toLowerCase();
          const n2 = `${m2.name} ${m2.russian}`.toLowerCase();

          const isM1MotherTitle = /(?:^|[^a-zа-яё])(?:мать|мама|mother)(?:[^a-zа-яё]|$)/i.test(n1);
          const isM2MotherTitle = /(?:^|[^a-zа-яё])(?:мать|мама|mother)(?:[^a-zа-яё]|$)/i.test(n2);
          const isM1FatherTitle = /(?:^|[^a-zа-яё])(?:отец|папа|father)(?:[^a-zа-яё]|$)/i.test(n1);
          const isM2FatherTitle = /(?:^|[^a-zа-яё])(?:отец|папа|father)(?:[^a-zа-яё]|$)/i.test(n2);
          const isM1GrandTitle = /(?:^|[^a-zа-яё])(?:дед|дедушка|бабушка|grandfather|grandmother)(?:[^a-zа-яё]|$)/i.test(n1);
          const isM2GrandTitle = /(?:^|[^a-zа-яё])(?:дед|дедушка|бабушка|grandfather|grandmother)(?:[^a-zа-яё]|$)/i.test(n2);

          let pairObj = null;

          if ((isM1MotherTitle && isM2FatherTitle) || (isM1FatherTitle && isM2MotherTitle)) {
            pairObj = buildPairObject({
              anime: animeData,
              c1: isM1FatherTitle ? m1 : m2,
              c2: isM1FatherTitle ? m2 : m1,
              tags: ['spouses'],
              relationLabel: '💍 Супруги',
              role1: '💍 Муж / Отец',
              role2: '💍 Жена / Мать',
              note: `Родители семьи ${surname} из тайтла «${animeData.russian || animeData.name}».`,
              verifiedByBio: false
            });
          } else if (isM1GrandTitle || isM2GrandTitle) {
            const gp = isM1GrandTitle ? m1 : m2;
            const gc = gp.id === m1.id ? m2 : m1;
            const gpFem = isFemaleCharacter(gp);
            const gcFem = isFemaleCharacter(gc);
            pairObj = buildPairObject({
              anime: animeData,
              c1: gp,
              c2: gc,
              tags: ['grandparent'],
              relationLabel: gpFem ? '📜 Бабушка ⇆ Внук/Внучка' : '📜 Дедушка ⇆ Внук/Внучка',
              role1: gpFem ? '📜 Бабушка' : '📜 Дедушка',
              role2: gcFem ? '👧 Внучка' : '👶 Внук',
              note: `Старшее и младшее поколение семьи ${surname} из «${animeData.russian || animeData.name}».`,
              verifiedByBio: false
            });
          } else if (isM1MotherTitle || isM2MotherTitle) {
            const mom = isM1MotherTitle ? m1 : m2;
            const ch = mom.id === m1.id ? m2 : m1;
            const chFem = isFemaleCharacter(ch);
            pairObj = buildPairObject({
              anime: animeData,
              c1: mom,
              c2: ch,
              tags: chFem ? ['mother', 'mother_daughter'] : ['mother', 'mother_son'],
              relationLabel: chFem ? '👑 Родная мать ⇆ 👧 Дочь' : '👑 Родная мать ⇆ 👶 Родной сын',
              role1: '👑 Родная мать',
              role2: chFem ? '👧 Дочь' : '👶 Родной сын',
              note: `Мать и ребёнок семьи ${surname} из «${animeData.russian || animeData.name}».`,
              verifiedByBio: false
            });
          } else if (isM1FatherTitle || isM2FatherTitle) {
            const dad = isM1FatherTitle ? m1 : m2;
            const ch = dad.id === m1.id ? m2 : m1;
            const chFem = isFemaleCharacter(ch);
            pairObj = buildPairObject({
              anime: animeData,
              c1: dad,
              c2: ch,
              tags: chFem ? ['father', 'father_daughter'] : ['father', 'father_son'],
              relationLabel: chFem ? '⚡ Родной отец ⇆ 👧 Дочь' : '⚡ Родной отец ⇆ 👶 Родной сын',
              role1: '⚡ Родной отец',
              role2: chFem ? '👧 Дочь' : '👶 Родной сын',
              note: `Отец и ребёнок семьи ${surname} из «${animeData.russian || animeData.name}».`,
              verifiedByBio: false
            });
          } else {
            pairObj = buildPairObject({
              anime: animeData,
              c1: m1,
              c2: m2,
              tags: ['clans'],
              relationLabel: `🏛️ Клан / Семья ${surname}`,
              role1: f1 ? `🌸 Семья ${surname}` : `⚔️ Семья ${surname}`,
              role2: f2 ? `🌸 Семья ${surname}` : `⚔️ Семья ${surname}`,
              note: `Родственные узы семьи / клана ${surname} в тайтле «${animeData.russian || animeData.name}».`,
              verifiedByBio: false
            });
          }

          if (pairObj) {
            seenPairKeys.add(pKey);
            pairs.push(pairObj);
          }
        }
      }
    }

    // Sort verified bio pairs before generic clan pairs
    pairs.sort((a, b) => (b.verifiedByBio ? 1 : 0) - (a.verifiedByBio ? 1 : 0));

    // Update global registry if pairs discovered
    if (pairs.length > 0) {
      mergeIntoLivePool(animeData, pairs);
    }

    const result = { anime: animeData, pairs, characters };
    animePairsCache.set(numId, { data: result, expiresAt: Date.now() + 60 * 60 * 1000 });
    return result;
  } catch (err) {
    console.error(`[Kinship] Error extracting anime ${animeId}:`, err.message);
    return { anime: null, pairs: [], characters: [] };
  }
}

function normalizeEnName(str) {
  return (str || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function classifyEnglishRole(word) {
  const w = (word || '').toLowerCase();
  if (/mother|mom/.test(w)) return 'mother';
  if (/father|dad/.test(w)) return 'father';
  if (/wife|husband|spouse/.test(w)) return 'spouse';
  if (/son|daughter|child/.test(w)) return 'child';
  if (/brother|sister|sibling|twin/.test(w)) return 'sibling';
  if (/grandfather|grandmother|grandparent/.test(w)) return 'grandparent';
  return null;
}

// Query AniList GraphQL using MyAnimeList/Shikimori animeId to discover relatives missing from Shikimori Russian bios
async function fetchAniListKinshipLinks(malAnimeId, castMap) {
  const nameMap = new Map();
  for (const c of castMap.values()) {
    const norm = normalizeEnName(c.name);
    if (norm) nameMap.set(norm, c);
    const parts = norm.split(' ');
    if (parts.length === 2) {
      nameMap.set(`${parts[1]} ${parts[0]}`, c);
    }
  }

  const query = `query {
    Media(idMal: ${malAnimeId}, type: ANIME) {
      characters(page: 1, perPage: 50, sort: [ROLE, FAVOURITES_DESC]) {
        edges {
          node {
            id
            name { full }
            description
          }
        }
      }
    }
  }`;

  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(5500)
  });

  if (!res.ok) return [];
  const json = await res.json();
  const edges = json?.data?.Media?.characters?.edges || [];
  const results = [];

  for (const edge of edges) {
    const node = edge?.node;
    if (!node?.description) continue;

    const srcNorm = normalizeEnName(node.name?.full);
    const sourceChar = castMap.get(Number(node.id)) || nameMap.get(srcNorm);
    if (!sourceChar) continue;

    const text = node.description.replace(/\r/g, '');
    const linkRe = /\[([^\]]+)\]\(https:\/\/anilist\.co\/character\/(\d+)[^)]*\)/g;
    let m;

    while ((m = linkRe.exec(text)) !== null) {
      const targetName = m[1].trim();
      const targetAniId = Number(m[2]);
      const targetChar = castMap.get(targetAniId) || nameMap.get(normalizeEnName(targetName));
      if (!targetChar || targetChar.id === sourceChar.id) continue;

      const before = text.slice(Math.max(0, m.index - 60), m.index).split(/[\.\n;!?]/).pop() || '';
      const after = text.slice(m.index + m[0].length, Math.min(text.length, m.index + m[0].length + 60)).split(/[\.\n;!?]/)[0] || '';
      const bLower = before.toLowerCase();
      const aLower = after.toLowerCase();
      const isAdoptive = /adopt|step-?mother|step-?father|foster/i.test(bLower + ' ' + aLower);

      let relType = null;

      // 1. Parenthetical role right after link: "[Kushina Uzumaki](...) (mother)"
      const parenMatch = aLower.match(/^\s*\(\s*(?:adoptive\s+|older\s+|younger\s+)?(mother|father|son|daughter|wife|husband|spouse|brother|sister|grandfather|grandmother)\s*\)/i);
      if (parenMatch) {
        const r = classifyEnglishRole(parenMatch[1]);
        if (r === 'mother') relType = 'target_is_mother';
        else if (r === 'father') relType = 'target_is_father';
        else if (r === 'spouse') relType = 'spouses';
        else if (r === 'child') relType = 'target_is_child';
        else if (r === 'sibling') relType = 'siblings';
        else if (r === 'grandparent') relType = 'target_is_grandparent';
      }
      // 2. Role of source before link: "sister of [Gaara]", "son of [Minato]"
      else if (/\b(?:mother|father|son|daughter|wife|husband|brother|sister|grandfather|grandmother)\s+of\s*$/i.test(bLower)) {
        const w = bLower.match(/\b(mother|father|son|daughter|wife|husband|brother|sister|grandfather|grandmother)\s+of\s*$/i)[1];
        const r = classifyEnglishRole(w);
        if (r === 'mother') relType = 'source_is_mother';
        else if (r === 'father') relType = 'source_is_father';
        else if (r === 'spouse') relType = 'spouses';
        else if (r === 'child') relType = 'source_is_child';
        else if (r === 'sibling') relType = 'siblings';
        else if (r === 'grandparent') relType = 'source_is_grandparent';
      }
      // 3. Possessive before link: "his father, [Hiashi]", "a son, [Naruto]"
      else if (/(?:his|her|their|a|an)\s+(?:older\s+|younger\s+|adoptive\s+)?(mother|father|son|daughter|wife|husband|brother|sister|grandfather|grandmother)[,:]?\s*$/i.test(bLower)) {
        const w = bLower.match(/(mother|father|son|daughter|wife|husband|brother|sister|grandfather|grandmother)[,:]?\s*$/i)[1];
        const r = classifyEnglishRole(w);
        if (r === 'mother') relType = 'target_is_mother';
        else if (r === 'father') relType = 'target_is_father';
        else if (r === 'spouse') relType = 'spouses';
        else if (r === 'child') relType = 'target_is_child';
        else if (r === 'sibling') relType = 'siblings';
        else if (r === 'grandparent') relType = 'target_is_grandparent';
      }

      if (relType) {
        results.push({
          sourceChar,
          targetChar,
          relType,
          isAdoptive,
          snippet: `AniList: ${sourceChar.russian || sourceChar.name} ⇆ ${targetChar.russian || targetChar.name}`
        });
      }
    }
  }

  return results;
}

const pairIndexByKey = new Map(); // canonical "minId-maxId" -> index in liveKinshipData

function getCanonicalPairKey(c1, c2) {
  const id1 = Number(c1?.id || 0);
  const id2 = Number(c2?.id || 0);
  return `${Math.min(id1, id2)}-${Math.max(id1, id2)}`;
}

function addOrUpgradePair(p) {
  if (!p?.char1?.id || !p?.char2?.id) return false;
  const pKey = getCanonicalPairKey(p.char1, p.char2);
  if (pairIndexByKey.has(pKey)) {
    const idx = pairIndexByKey.get(pKey);
    const existing = liveKinshipData[idx];
    // Upgrade generic Wikidata entry or generic clan entry with a verified specific anime/bio pair
    if (existing && ((existing.animeId === 0 && p.animeId > 0) || (!existing.verifiedByBio && p.verifiedByBio))) {
      liveKinshipData[idx] = {
        ...existing,
        animeId: p.animeId || existing.animeId,
        anime: p.animeId > 0 ? p.anime : existing.anime,
        animeRu: p.animeId > 0 ? p.animeRu : existing.animeRu,
        animeImage: p.animeImage || existing.animeImage,
        ...(p.verifiedByBio ? {
          tags: p.tags,
          relationLabel: p.relationLabel,
          char1: p.char1,
          char2: p.char2,
          note: p.note,
          verifiedByBio: true
        } : {})
      };
    }
    return false;
  }
  pairIndexByKey.set(pKey, liveKinshipData.length);
  liveKinshipData.push(p);
  return true;
}

function mergeIntoLivePool(animeData, newPairs) {
  if (!animeData || !newPairs || newPairs.length === 0) return;

  let added = 0;
  for (const p of newPairs) {
    if (addOrUpgradePair(p)) added++;
  }

  scannedAnimeMap.set(Number(animeData.id), {
    id: Number(animeData.id),
    anime: animeData.name,
    animeRu: animeData.russian || animeData.name,
    count: newPairs.length
  });

  kinshipStatus.scannedAnimeCount = scannedAnimeMap.size;
  kinshipStatus.discoveredPairs = liveKinshipData.length;
  if (added > 0 && !liveKinshipExpiresAt) {
    liveKinshipExpiresAt = Date.now() + 2 * 60 * 60 * 1000;
  }
}

let wikidataLoaded = false;

// Fetch verified anime mothers, fathers, children, siblings & spouses from Wikidata SPARQL (linked via MAL/Shikimori ID P4085)
async function fetchWikidataAnimeKinship() {
  if (wikidataLoaded) return;
  wikidataLoaded = true;

  try {
    kinshipStatus.currentAnime = 'Синхронизация глобальной базы Wikidata (мамы, отцы, дети, братья, супруги)...';
    const queries = [
      {
        rel: 'mother',
        sparql: `SELECT DISTINCT ?malC ?malP WHERE { ?c wdt:P4085 ?malC . ?c wdt:P25 ?p . ?p wdt:P4085 ?malP . } LIMIT 1500`
      },
      {
        rel: 'father',
        sparql: `SELECT DISTINCT ?malC ?malP WHERE { ?c wdt:P4085 ?malC . ?c wdt:P22 ?p . ?p wdt:P4085 ?malP . } LIMIT 1500`
      },
      {
        rel: 'child',
        sparql: `SELECT DISTINCT ?malC ?malP WHERE { ?p wdt:P4085 ?malP . ?p wdt:P40 ?c . ?c wdt:P4085 ?malC . } LIMIT 1500`
      },
      {
        rel: 'spouse',
        sparql: `SELECT DISTINCT ?malC ?malP WHERE { ?c wdt:P4085 ?malC . ?c wdt:P26 ?p . ?p wdt:P4085 ?malP . } LIMIT 1500`
      },
      {
        rel: 'sibling',
        sparql: `SELECT DISTINCT ?malC ?malP WHERE { ?c wdt:P4085 ?malC . ?c wdt:P3373 ?p . ?p wdt:P4085 ?malP . } LIMIT 1500`
      }
    ];

    const rawRows = [];
    for (const q of queries) {
      try {
        const res = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q.sparql), {
          headers: { 'User-Agent': 'ShikimoriExplorer/3.0' },
          signal: AbortSignal.timeout(6500)
        });
        if (!res.ok) continue;
        const json = await res.json();
        (json?.results?.bindings || []).forEach(b => {
          const malC = Number(b.malC?.value);
          const malP = Number(b.malP?.value);
          if (malC && malP && malC !== malP) {
            rawRows.push({
              rel: q.rel,
              malC,
              malP
            });
          }
        });
      } catch (e) {
        console.warn('[Wikidata] Query warning:', q.rel, e.message);
      }
    }

    if (rawRows.length === 0) return;

    // Order IDs pair-by-pair so both sides of a relation load in the very first chunk
    const missingIds = new Set();
    rawRows.forEach(r => {
      if (!charDetailsCache.has(r.malC)) missingIds.add(r.malC);
      if (!charDetailsCache.has(r.malP)) missingIds.add(r.malP);
    });

    const animeStub = { id: 0, name: 'База Wikidata / Shikimori', russian: 'База Wikidata / Shikimori' };
    const flushedRows = new Set();

    const flushReadyRows = () => {
      for (let idx = 0; idx < rawRows.length; idx++) {
        if (flushedRows.has(idx)) continue;
        const row = rawRows[idx];
        const cChild = charDetailsCache.get(row.malC);
        const cParent = charDetailsCache.get(row.malP);
        if (!cChild || !cParent) continue;
        flushedRows.add(idx);

        if (row.rel === 'mother' || (row.rel === 'child' && isFemaleCharacter(cParent))) {
          const childFemale = isFemaleCharacter(cChild);
          addOrUpgradePair(buildPairObject({
            anime: animeStub,
            c1: cParent,
            c2: cChild,
            tags: childFemale ? ['mother', 'mother_daughter'] : ['mother', 'mother_son'],
            relationLabel: childFemale ? '👑 Родная мать ⇆ 👧 Дочь' : '👑 Родная мать ⇆ 👶 Родной сын',
            role1: '👑 Родная мать',
            role2: childFemale ? '👧 Дочь' : '👶 Родной сын',
            note: `Подтверждено в базе знаний Wikidata & Shikimori.`,
            verifiedByBio: true
          }));
        } else if (row.rel === 'father' || (row.rel === 'child' && !isFemaleCharacter(cParent))) {
          const childFemale = isFemaleCharacter(cChild);
          addOrUpgradePair(buildPairObject({
            anime: animeStub,
            c1: cParent,
            c2: cChild,
            tags: childFemale ? ['father', 'father_daughter'] : ['father', 'father_son'],
            relationLabel: childFemale ? '⚡ Родной отец ⇆ 👧 Дочь' : '⚡ Родной отец ⇆ 👶 Родной сын',
            role1: '⚡ Родной отец',
            role2: childFemale ? '👧 Дочь' : '👶 Родной сын',
            note: `Подтверждено в базе знаний Wikidata & Shikimori.`,
            verifiedByBio: true
          }));
        } else if (row.rel === 'spouse') {
          const pFem = isFemaleCharacter(cParent);
          const cFem = isFemaleCharacter(cChild);
          const husband = (!pFem && cFem) ? cParent : cChild;
          const wife = husband.id === cParent.id ? cChild : cParent;
          addOrUpgradePair(buildPairObject({
            anime: animeStub,
            c1: husband,
            c2: wife,
            tags: ['spouses'],
            relationLabel: '💍 Супруги',
            role1: isFemaleCharacter(husband) ? '💍 Жена' : '💍 Муж',
            role2: isFemaleCharacter(wife) ? '💍 Жена' : '💍 Муж',
            note: `Подтверждено в базе знаний Wikidata & Shikimori.`,
            verifiedByBio: true
          }));
        } else if (row.rel === 'sibling') {
          const f1 = isFemaleCharacter(cParent);
          const f2 = isFemaleCharacter(cChild);
          if (f1 !== f2) {
            const bro = f1 ? cChild : cParent;
            const sis = f1 ? cParent : cChild;
            addOrUpgradePair(buildPairObject({
              anime: animeStub,
              c1: bro,
              c2: sis,
              tags: ['brother_sister'],
              relationLabel: '🤝 Брат и сестра',
              role1: '⚔️ Брат',
              role2: '🌸 Сестра',
              note: `Подтверждено в базе знаний Wikidata & Shikimori.`,
              verifiedByBio: true
            }));
          } else {
            addOrUpgradePair(buildPairObject({
              anime: animeStub,
              c1: cParent,
              c2: cChild,
              tags: f1 ? ['sisters'] : ['brothers'],
              relationLabel: f1 ? '🌸 Родные сёстры' : '⚔️ Родные братья',
              role1: f1 ? '🌸 Сестра' : '⚔️ Брат',
              role2: f1 ? '🌸 Сестра' : '⚔️ Брат',
              note: `Подтверждено в базе знаний Wikidata & Shikimori.`,
              verifiedByBio: true
            }));
          }
        }
      }
      kinshipStatus.discoveredPairs = liveKinshipData.length;
    };

    const idsArr = Array.from(missingIds);
    for (let i = 0; i < idsArr.length; i += 45) {
      const chunk = idsArr.slice(i, i + 45);
      try {
        const q = `query { characters(ids: "${chunk.join(',')}", limit: 50) { id name russian description poster { mainUrl originalUrl } } }`;
        const gqlRes = await shikiGraphQL(q);
        (gqlRes?.data?.characters || []).forEach(fc => {
          charDetailsCache.set(Number(fc.id), { ...fc, id: Number(fc.id) });
        });
        flushReadyRows();
      } catch (_) {}
    }

    flushReadyRows();
    // Quietly resolve real anime titles/posters for Wikidata pairs in the background
    resolveWikidataAnimePosters().catch(() => {});
  } catch (err) {
    console.warn('[Wikidata] Failed global enrichment:', err.message);
  }
}

let wikidataPosterResolveStarted = false;
async function resolveWikidataAnimePosters() {
  if (wikidataPosterResolveStarted) return;
  wikidataPosterResolveStarted = true;
  try {
    const unresolvedCharIds = [];
    const seen = new Set();
    for (const p of liveKinshipData) {
      if (p.animeId === 0 && p.char1?.id && !seen.has(p.char1.id)) {
        seen.add(p.char1.id);
        unresolvedCharIds.push(p.char1.id);
        if (unresolvedCharIds.length >= 12) break;
      }
    }
    for (const cid of unresolvedCharIds) {
      await new Promise(r => setTimeout(r, 1500));
      const ch = await shiki(`/characters/${cid}`).catch(() => null);
      const anime = Array.isArray(ch?.animes) ? ch.animes[0] : null;
      if (!anime || !anime.id) continue;
      const preview = anime.image?.preview && !anime.image.preview.includes('missing_')
        ? (anime.image.preview.startsWith('http') ? anime.image.preview : `https://shikimori.io${anime.image.preview}`)
        : `https://shikimori.io/system/animes/preview/${anime.id}.jpg`;

      for (const p of liveKinshipData) {
        if (p.animeId === 0 && (p.char1?.id === cid || p.char2?.id === cid)) {
          p.animeId = Number(anime.id);
          p.anime = anime.name || anime.russian || p.anime;
          p.animeRu = anime.russian || anime.name || p.animeRu;
          p.animeImage = preview;
        }
      }
    }
  } catch (_) {}
}

// Scan N popular anime titles across pages of Shikimori
async function scanAnimeBatch(count = 5) {
  if (activeScanPromise) return activeScanPromise;
  // On Vercel, do one small unit of work per explicit request. Large Wikidata
  // enrichment and catalog-wide background loops belong to a durable worker.
  const batchCount = IS_VERCEL_RUNTIME ? Math.min(1, Math.max(1, Number(count) || 1)) : count;

  activeScanPromise = (async () => {
    try {
      kinshipStatus.isScanning = true;
      kinshipStatus.percent = Math.max(5, kinshipStatus.percent);
      kinshipStatus.currentAnime = `Быстрая загрузка базы связей (Wikidata + стр. ${nextPopularPageToScan})...`;

      // Full Wikidata enrichment is retained locally; Vercel requests avoid its
      // multi-query + multi-batch workload to prevent 60s invocation timeouts.
      if (!IS_VERCEL_RUNTIME && !wikidataLoaded) {
        await fetchWikidataAnimeKinship();
        kinshipStatus.isReady = liveKinshipData.length > 0;
        kinshipStatus.discoveredPairs = liveKinshipData.length;
      }

      const animeList = await shiki(`/animes?order=popularity&limit=${batchCount}&page=${nextPopularPageToScan}`, IS_VERCEL_RUNTIME ? { highPriority: true, maxAttempts: 1, timeoutMs: 8000 } : {});
      nextPopularPageToScan++;

      if (!Array.isArray(animeList) || animeList.length === 0) {
        kinshipStatus.isScanning = false;
        kinshipStatus.isReady = true;
        kinshipStatus.percent = 100;
        kinshipStatus.currentAnime = 'Все доступные страницы просканированы!';
        return liveKinshipData;
      }

      for (let i = 0; i < animeList.length; i++) {
        const a = animeList[i];
        kinshipStatus.currentAnime = `${a.russian || a.name}`;
        kinshipStatus.percent = Math.min(95, Math.round(((i + 1) / animeList.length) * 95));

        await extractKinshipForAnime(a.id);
      }

      kinshipStatus.percent = 100;
      kinshipStatus.currentAnime = 'Готово!';
      kinshipStatus.isScanning = false;
      kinshipStatus.isReady = true;
      kinshipStatus.scannedAnimeCount = scannedAnimeMap.size;
      kinshipStatus.discoveredPairs = liveKinshipData.length;
      liveKinshipExpiresAt = Date.now() + 2 * 60 * 60 * 1000;

      // Local Node server can safely keep expanding after the response. Vercel
      // serverless invocations cannot be used as durable background workers.
      if (!IS_VERCEL_RUNTIME) scheduleBackgroundExpansion();

      return liveKinshipData;
    } catch (err) {
      console.error('[Kinship] Batch scan error:', err.message);
      kinshipStatus.isScanning = false;
      kinshipStatus.isReady = liveKinshipData.length > 0;
      return liveKinshipData;
    } finally {
      activeScanPromise = null;
    }
  })();

  return activeScanPromise;
}

let bgExpansionStarted = false;
const SHIKIMORI_KINSHIP_COLLECTIONS = [
  'https://shikimori.io/collections/1979-mamy-v-anime-i-mange',
  'https://shikimori.io/collections/4472-mamy-v-anime-i-mangechast-2',
  'https://shikimori.io/collections/8900-mamy-v-anime-i-mange-chast-3',
  'https://shikimori.io/collections/15087-roditeli-i-deti-iduschie-po-ih-stopam-i-drugie-rodstvenniki',
  'https://shikimori.io/collections/2103-bratya-i-sestry',
  'https://shikimori.io/collections/6672-bratya-vrazhduyuschie-drug-s-drugom',
  'https://shikimori.io/collections/14550-otlichnye-roditeli',
  'https://shikimori.io/collections/13104-mnogodetnye-ottsy-v-anime',
  'https://shikimori.io/collections/20682-ottsy-odinochki',
  'https://shikimori.io/collections/1401-hudshie-roditeli'
];

async function harvestShikimoriCollectionsViaBio() {
  const { fetchPage } = require('./shikimori');
  const seedIds = new Set();
  for (const url of SHIKIMORI_KINSHIP_COLLECTIONS) {
    try {
      const html = await fetchPage(url);
      const matches = html.matchAll(/<article class="[^"]*b-catalog_entry[^"]*"[^>]*id="(\d+)"/g);
      for (const m of matches) seedIds.add(Number(m[1]));
    } catch (_) {}
  }

  const allIds = Array.from(seedIds).filter(id => id > 0);
  if (allIds.length === 0) return;

  const colCastMap = new Map();
  for (let i = 0; i < allIds.length; i += 45) {
    const chunk = allIds.slice(i, i + 45);
    try {
      const q = `query { characters(ids: "${chunk.join(',')}", limit: 50) { id name russian description poster { mainUrl originalUrl } } }`;
      const gqlRes = await shikiGraphQL(q);
      (gqlRes?.data?.characters || []).forEach(fc => {
        const id = Number(fc.id);
        const obj = { ...fc, id };
        colCastMap.set(id, obj);
        charDetailsCache.set(id, obj);
      });
    } catch (_) {}
  }

  // Also fetch any referenced [character=ID] targets
  const targetIds = new Set();
  for (const c of colCastMap.values()) {
    if (!c.description) continue;
    for (const m of c.description.matchAll(/\[character=(\d+)\]/g)) {
      const tid = Number(m[1]);
      if (tid && !colCastMap.has(tid)) targetIds.add(tid);
    }
  }
  const tArr = Array.from(targetIds);
  for (let i = 0; i < tArr.length; i += 45) {
    const chunk = tArr.slice(i, i + 45);
    try {
      const q = `query { characters(ids: "${chunk.join(',')}", limit: 50) { id name russian description poster { mainUrl originalUrl } } }`;
      const gqlRes = await shikiGraphQL(q);
      (gqlRes?.data?.characters || []).forEach(fc => {
        const id = Number(fc.id);
        const obj = { ...fc, id };
        colCastMap.set(id, obj);
        charDetailsCache.set(id, obj);
      });
    } catch (_) {}
  }

  const animeStub = { id: 0, name: 'Коллекции Shikimori', russian: 'Коллекции Shikimori' };
  for (const c of colCastMap.values()) {
    if (!c.description) continue;
    const links = parseBioKinshipLinks(c, colCastMap);
    for (const link of links) {
      const pairObj = resolvePairFromBioLink(animeStub, link);
      if (pairObj) addOrUpgradePair(pairObj);
    }
  }
  kinshipStatus.discoveredPairs = liveKinshipData.length;
}

function scheduleBackgroundExpansion() {
  if (IS_VERCEL_RUNTIME || bgExpansionStarted) return;
  bgExpansionStarted = true;
  (async () => {
    try {
      await harvestShikimoriCollectionsViaBio();
      while (nextPopularPageToScan <= 1500) {
        await new Promise(r => setTimeout(r, 1500));
        if (activeScanPromise) continue;
        const pageList = await shiki(`/animes?order=popularity&limit=20&page=${nextPopularPageToScan}`).catch(() => []);
        nextPopularPageToScan++;
        if (!Array.isArray(pageList) || pageList.length === 0) break;
        for (const a of pageList) {
          await new Promise(r => setTimeout(r, 500));
          await extractKinshipForAnime(a.id);
        }
      }
    } catch (_) {}
  })();
}

function hasMorePagesToScan() {
  return nextPopularPageToScan <= 1500;
}

async function getLiveKinshipData() {
  const hasRealPairs = () => liveKinshipData.some(p => p.animeId > 0);
  if (liveKinshipData.length > 0 && hasRealPairs()) {
    if (Date.now() >= liveKinshipExpiresAt) {
      scheduleBackgroundExpansion();
    }
    return liveKinshipData;
  }
  // On Vercel, perform at most one anime's extraction and return. Never wait
  // for a target number of pairs or start an unbounded scan in a serverless call.
  if (IS_VERCEL_RUNTIME) return scanAnimeBatch(1);

  const scanPromise = scanAnimeBatch(6);
  while (liveKinshipData.filter(p => p.animeId > 0).length < 18 && activeScanPromise) {
    const done = await Promise.race([
      scanPromise.then(() => true),
      new Promise(r => setTimeout(() => r(false), 250))
    ]);
    if (done) break;
  }
  return liveKinshipData;
}

function getKinshipProgress() {
  return {
    ...kinshipStatus,
    discoveredPairs: liveKinshipData.length,
    scannedAnimeCount: scannedAnimeMap.size
  };
}

let nextHentaiPageToScan = 1;
async function scanHentaiBatch(count = 6) {
  try {
    const safeCount = IS_VERCEL_RUNTIME ? 1 : count;
    const list = await shiki(`/animes?rating=rx&censored=false&order=popularity&limit=${safeCount}&page=${nextHentaiPageToScan}`);
    nextHentaiPageToScan++;
    if (Array.isArray(list)) {
      for (const a of list) {
        const res = await extractKinshipForAnime(a.id);
        (res?.pairs || []).forEach(p => {
          p.animeRating = 'rx';
          if (!p.tags.includes('hentai')) p.tags.push('hentai');
        });
      }
    }
  } catch (_) {}
  return liveKinshipData;
}

module.exports = {
  getLiveKinshipData,
  scanAnimeBatch,
  scanHentaiBatch,
  extractKinshipForAnime,
  getKinshipProgress,
  hasMorePagesToScan,
  isFemaleCharacter
};
