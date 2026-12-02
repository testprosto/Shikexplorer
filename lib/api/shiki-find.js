const { send } = require('../shikimori');
const { getLiveKinshipData } = require('../kinship-site-engine');

module.exports = async (req, res) => {
  const c1Query = String(req.query.from || req.query.char1 || req.query.a || '').toLowerCase().trim();
  const c2Query = String(req.query.to || req.query.char2 || req.query.b || '').toLowerCase().trim();

  if (!c1Query || !c2Query) {
    return send(res, 400, { error: 'Укажите обоих персонажей для поиска связи' });
  }

  const pairs = await getLiveKinshipData();

  // Build bidirectional graph keyed by character ID
  const nodeMeta = new Map();
  const adj = new Map();

  const registerNode = (c) => {
    if (!c?.id) return;
    const id = String(c.id);
    if (!nodeMeta.has(id)) {
      nodeMeta.set(id, {
        id,
        name: c.name,
        russian: c.russian || c.name,
        image: c.image
      });
    }
    if (!adj.has(id)) adj.set(id, []);
  };

  pairs.forEach(p => {
    if (!p.char1?.id || !p.char2?.id) return;
    registerNode(p.char1);
    registerNode(p.char2);
    const id1 = String(p.char1.id);
    const id2 = String(p.char2.id);
    adj.get(id1).push({ to: id2, relationLabel: p.relationLabel, animeRu: p.animeRu || p.anime });
    adj.get(id2).push({ to: id1, relationLabel: p.relationLabel, animeRu: p.animeRu || p.anime });
  });

  const findMatchingNodeId = (q) => {
    for (const [id, meta] of nodeMeta.entries()) {
      const ru = (meta.russian || '').toLowerCase();
      const en = (meta.name || '').toLowerCase();
      if (ru === q || en === q) return id;
    }
    for (const [id, meta] of nodeMeta.entries()) {
      const ru = (meta.russian || '').toLowerCase();
      const en = (meta.name || '').toLowerCase();
      if (ru.includes(q) || en.includes(q) || q.includes(ru)) return id;
    }
    return null;
  };

  const startId = findMatchingNodeId(c1Query);
  const targetId = findMatchingNodeId(c2Query);

  if (!startId || !targetId) {
    return send(res, 200, {
      found: false,
      message: 'Один или оба персонажа ещё не просканированы. Откройте их аниме в каталоге или просканируйте больше тайтлов!'
    });
  }

  if (startId === targetId) {
    const m = nodeMeta.get(startId);
    return send(res, 200, {
      found: true,
      path: [`${m.russian} (это один и тот же персонаж)`]
    });
  }

  // BFS shortest path tracking edges
  const queue = [[{ id: startId, edge: null }]];
  const visited = new Set([startId]);
  let foundChain = null;

  while (queue.length > 0) {
    const chain = queue.shift();
    const cur = chain[chain.length - 1];

    if (cur.id === targetId) {
      foundChain = chain;
      break;
    }

    for (const edge of adj.get(cur.id) || []) {
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        queue.push([...chain, { id: edge.to, edge }]);
      }
    }
  }

  if (foundChain) {
    const path = [];
    for (let i = 0; i < foundChain.length; i++) {
      const node = nodeMeta.get(foundChain[i].id);
      if (i === 0) {
        path.push(`👤 ${node.russian}`);
      } else {
        const e = foundChain[i].edge;
        path.push(`${e.relationLabel} («${e.animeRu}») → 👤 ${node.russian}`);
      }
    }
    return send(res, 200, {
      found: true,
      path,
      steps: foundChain.map(s => ({ ...nodeMeta.get(s.id), edge: s.edge }))
    });
  }

  return send(res, 200, {
    found: false,
    message: 'Прямая родственная цепочка между персонажами не найдена.'
  });
};
