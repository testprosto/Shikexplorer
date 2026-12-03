// Family Tree & Graph View Controller
import { api, normalizeImageUrl, imgFallbackAttr } from '../api.js';
import { openCharacterModal } from '../components/modal.js';
import { renderPairsGrid } from './kinshipView.js';

let initialized = false;

export function initTreeView() {
  if (initialized) return;
  initialized = true;

  const btnBack = document.getElementById('btnBackFromTree');
  btnBack?.addEventListener('click', () => {
    window.history.back();
  });
}

export async function renderTreeView(params = {}) {
  initTreeView();

  const animeId = params.id || '20';
  const animeTitle = params.title ? decodeURIComponent(params.title) : '';

  const posterEl = document.getElementById('treePoster');
  const titleEl = document.getElementById('treeAnimeTitle');
  const descEl = document.getElementById('treeAnimeDesc');
  const canvas = document.getElementById('treeCanvas');

  if (titleEl) titleEl.textContent = animeTitle || 'Загрузка аниме...';
  if (descEl) descEl.textContent = 'Анализ ролей, биографий и построение семейных уз в реальном времени...';
  if (canvas) {
    canvas.innerHTML = `
      <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding: 80px 20px; gap: 14px;">
        <span class="spinner-small" style="width: 40px; height: 40px; border-width: 3px;"></span>
        <p style="color: var(--text-muted); font-size: 1rem;">Сканируем персонажей и вычисляем родственные связи тайтла...</p>
      </div>
    `;
  }

  try {
    const rolesData = await api.getAnimeRoles(animeId);
    const anime = rolesData.anime || {};
    const characters = rolesData.characters || [];

    if (titleEl) titleEl.textContent = anime.russian || anime.name || animeTitle || `Аниме #${animeId}`;
    if (descEl) {
      const score = anime.score ? ` · ⭐ ${anime.score}` : '';
      const year = anime.aired_on ? ` · ${anime.aired_on.split('-')[0]}` : '';
      descEl.textContent = `Персонажей: ${characters.length}${score}${year} · Нажмите на персонажа в ветке, чтобы открыть его семейные узы`;
    }
    if (posterEl) {
      posterEl.src = normalizeImageUrl(anime.image);
      posterEl.alt = titleEl.textContent;
    }

    renderTreeCanvas(canvas, anime, characters);

    if (params.charId) {
      const targetCard = canvas.querySelector(`.tree-node-card[data-char-id="${params.charId}"]`);
      if (targetCard) targetCard.click();
    }
  } catch (err) {
    if (canvas) {
      canvas.innerHTML = `
        <div style="text-align: center; padding: 60px 20px; color: var(--pink-light);">
          <p style="font-weight: 700; font-size: 1.1rem; margin-bottom: 8px;">Ошибка построения ветки</p>
          <p style="color: var(--text-muted); font-size: 0.9rem;">${err.message}</p>
          <button type="button" class="btn-submit" id="retryTreeBtn" style="margin-top: 16px; margin-inline: auto;">Повторить попытку</button>
        </div>
      `;
      document.getElementById('retryTreeBtn')?.addEventListener('click', () => renderTreeView(params));
    }
  }
}

function renderTreeCanvas(container, anime, characters) {
  if (!container) return;

  if (characters.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 60px 20px;">
        <div style="font-size: 2.5rem; margin-bottom: 12px;">🌱</div>
        <h3 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 6px;">Данные о персонажах отсутствуют</h3>
        <p style="color: var(--text-muted); font-size: 0.9rem;">В базе пока нет ролей для этого тайтла.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = '';

  // Panel that stays hidden until the user clicks a character
  const kinshipPanel = document.createElement('div');
  kinshipPanel.id = 'treeSelectedKinshipPanel';
  kinshipPanel.className = 'tree-kinship-panel hidden';
  container.appendChild(kinshipPanel);

  // Branch hierarchy root
  const branchRoot = document.createElement('div');
  branchRoot.className = 'tree-branch-root';

  const animeName = anime.russian || anime.name || 'Тайтл';
  const rootCard = document.createElement('a');
  rootCard.className = 'tree-root-node';
  rootCard.href = `https://shikimori.io/animes/${anime.id}`;
  rootCard.target = '_blank';
  rootCard.rel = 'noopener noreferrer';
  rootCard.style.textDecoration = 'none';
  rootCard.title = `Открыть «${animeName}» на Shikimori`;
  rootCard.innerHTML = `
    <img class="tree-root-poster" src="${normalizeImageUrl(anime.image)}" ${imgFallbackAttr()} alt="${animeName}" />
    <div>
      <div class="tree-root-title">🌳 ${animeName} <span style="font-size:0.75rem; color:var(--cyan-light);">↗</span></div>
      <div class="tree-root-sub">Всего персонажей: ${characters.length} · Нажмите на любого для поиска семьи</div>
    </div>
  `;
  branchRoot.appendChild(rootCard);

  const trunk = document.createElement('div');
  trunk.className = 'tree-trunk-line';
  branchRoot.appendChild(trunk);

  const mainChars = characters.filter(c => (c.roles || []).includes('Main'));
  const supportingChars = characters.filter(c => !(c.roles || []).includes('Main'));

  if (mainChars.length > 0) {
    const mainSection = document.createElement('div');
    mainSection.className = 'tree-branch-section';
    mainSection.innerHTML = `
      <span class="tree-cluster-title">⭐ ВЕТКА: ГЛАВНЫЕ ГЕРОИ (${mainChars.length})</span>
      <div class="tree-trunk-line" style="height:18px;"></div>
      <div class="tree-branch-nodes">
        ${mainChars.map(c => `<div class="tree-branch-item">${renderNodeCard(c, 'Главный герой')}</div>`).join('')}
      </div>
    `;
    branchRoot.appendChild(mainSection);
  }

  if (supportingChars.length > 0) {
    const supSection = document.createElement('div');
    supSection.className = 'tree-branch-section';
    supSection.innerHTML = `
      <span class="tree-cluster-title">👥 ВЕТКА: ОСТАЛЬНЫЕ ПЕРСОНАЖИ (${supportingChars.length})</span>
      <div class="tree-trunk-line" style="height:18px;"></div>
      <div class="tree-branch-nodes">
        ${supportingChars.map(c => `<div class="tree-branch-item">${renderNodeCard(c, (c.roles || []).join(', ') || 'Персонаж')}</div>`).join('')}
      </div>
    `;
    branchRoot.appendChild(supSection);
  }

  container.appendChild(branchRoot);

  // Discover kinship ONLY after clicking a character
  container.querySelectorAll('.tree-node-card').forEach(card => {
    card.addEventListener('click', async (e) => {
      e.stopPropagation();
      const charId = Number(card.getAttribute('data-char-id'));
      const charName = card.querySelector('.tree-node-name')?.textContent || 'Персонаж';
      if (!charId) return;

      container.querySelectorAll('.tree-node-card').forEach(c => {
        c.classList.remove('active-node', 'relative-node');
      });
      card.classList.add('active-node');

      kinshipPanel.classList.remove('hidden');
      kinshipPanel.innerHTML = `
        <div class="tree-kinship-panel-header">
          <div>
            <h3 style="margin:0; font-size:1.05rem;">🧬 Семейные узы: ${charName}</h3>
            <p style="margin:4px 0 0; color: var(--text-muted); font-size:0.85rem;">Анализ биографий и родственных связей персонажа...</p>
          </div>
          <button type="button" class="btn-submit" id="openSelectedCharModalBtn">👤 Полная карточка</button>
        </div>
        <div style="display:flex; align-items:center; gap:10px; padding:12px 0;">
          <span class="spinner-small" style="width:22px; height:22px;"></span>
          <span style="color:var(--text-muted); font-size:0.9rem;">Сканируем родственные связи...</span>
        </div>
      `;
      document.getElementById('openSelectedCharModalBtn')?.addEventListener('click', () => openCharacterModal(charId));
      kinshipPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

      try {
        const [rolesRes, charRes] = await Promise.all([
          api.getAnimeRoles(anime.id, { withKinship: true, charId }),
          api.getCharacter(charId).catch(() => null)
        ]);
        const pairs = rolesRes.pairs || [];
        const charObj = charRes?.character || characters.find(c => Number(c.id) === charId) || { id: charId, russian: charName };

        const treeBuckets = buildCharacterTreeBuckets(charId, pairs, charObj, characters);
        const relativeIds = new Set(treeBuckets.allIds);

        container.querySelectorAll('.tree-node-card').forEach(c => {
          const nid = Number(c.getAttribute('data-char-id'));
          if (relativeIds.has(nid)) c.classList.add('relative-node');
        });

        const totalLinks = treeBuckets.top.length + treeBuckets.left.length + treeBuckets.right.length + treeBuckets.bottom.length;
        const headerHtml = `
          <div class="tree-kinship-panel-header">
            <div>
              <h3 style="margin:0; font-size:1.05rem;">🌳 Дерево связей: ${charName} (${totalLinks})</h3>
              <p style="margin:4px 0 0; color: var(--text-muted); font-size:0.85rem;">Сверху: родители · Слева: братья · Справа: сёстры/супруги · Снизу: дети, родственники и друзья.</p>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn-submit" id="openSelectedCharModalBtn">👤 Полная карточка</button>
            </div>
          </div>
        `;

        kinshipPanel.innerHTML = `${headerHtml}${renderCrossFamilyTree(charObj, treeBuckets)}`;

        document.getElementById('openSelectedCharModalBtn')?.addEventListener('click', () => openCharacterModal(charId));
        kinshipPanel.querySelectorAll('.cft-mini-card').forEach(mini => {
          mini.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const targetId = Number(mini.getAttribute('data-char-id'));
            if (!targetId) return;
            const branchCard = container.querySelector(`.tree-node-card[data-char-id="${targetId}"]`);
            if (branchCard) {
              branchCard.click();
            } else {
              openCharacterModal(targetId);
            }
          });
        });
      } catch (err) {
        kinshipPanel.innerHTML += `<p style="color:var(--pink-light); font-size:0.85rem;">Ошибка поиска связей: ${err.message}</p>`;
      }
    });
  });
}

function classifyRelationSide(roleText = '', relLabel = '', tags = []) {
  const r = `${roleText} ${relLabel}`.toLowerCase();
  if (/при[её]мн|мачех|отчим|опекун/.test(r)) {
    if (/сын|дочь|реб[её]н|воспитан|усыновл/.test(roleText.toLowerCase())) return 'bottom';
    return 'top';
  }
  if (/мать|мама|отец|папа|родит|бабушк|дедушк|прадед|прабаб/.test(r)) return 'top';
  if (/брат/.test(r) && !/сестр/.test(r)) return 'left';
  if (/сестр|жена|муж|супруг|невест|жених/.test(r)) return 'right';
  if (tags.includes('brothers')) return 'left';
  if (tags.includes('sisters') || tags.includes('spouses')) return 'right';
  return 'bottom';
}

function buildCharacterTreeBuckets(charId, pairs, charObj, allCharacters) {
  const top = [];
  const left = [];
  const right = [];
  const bottom = [];
  const seen = new Set([charId]);
  const charById = new Map(allCharacters.map(c => [Number(c.id), c]));

  const pushNode = (side, node) => {
    const nid = Number(node.id);
    if (!nid || seen.has(nid)) return;
    seen.add(nid);
    if (side === 'top') top.push(node);
    else if (side === 'left') left.push(node);
    else if (side === 'right') right.push(node);
    else bottom.push(node);
  };

  pairs.forEach(p => {
    const isFirst = Number(p.char1?.id) === charId;
    const other = isFirst ? p.char2 : p.char1;
    if (!other || !other.id) return;
    const role = other.role || p.relationLabel || 'Родственник';
    const side = classifyRelationSide(role, p.relationLabel || '', p.tags || []);
    pushNode(side, {
      id: Number(other.id),
      russian: other.russian || other.name || 'Персонаж',
      image: other.image || charById.get(Number(other.id))?.image,
      roleLabel: role
    });
  });

  // Also include global relatives if any
  (charObj.relatives || []).forEach(rel => {
    const role = rel.role || rel.relationLabel || 'Родственник';
    const side = classifyRelationSide(role, rel.relationLabel || '', []);
    pushNode(side, {
      id: Number(rel.id),
      russian: rel.russian || 'Персонаж',
      image: rel.image || charById.get(Number(rel.id))?.image,
      roleLabel: role
    });
  });

  // Extract friends / comrades / mentors from character description [character=ID]
  const desc = charObj.description || '';
  if (desc) {
    const regex = /\[character=(\d+)\]([^\[]*)\[\/character\]/g;
    let m;
    while ((m = regex.exec(desc)) !== null) {
      const targetId = Number(m[1]);
      if (!targetId || seen.has(targetId)) continue;
      const ctx = desc.slice(Math.max(0, m.index - 80), Math.min(desc.length, m.index + m[0].length + 80)).toLowerCase();
      let label = null;
      if (/друг|подруг|товарищ|напарник|союзник|лучш/.test(ctx)) label = '🤝 Друг / Товарищ';
      else if (/учител|наставник|сенсей|сэмпай/.test(ctx)) label = '🎓 Наставник';
      else if (/ученик|подопечн/.test(ctx)) label = '📘 Ученик';
      else if (/соперник|враг|противник/.test(ctx)) label = '⚔️ Соперник';
      else if (charById.has(targetId)) label = '🔗 Связанный персонаж';

      if (label) {
        const known = charById.get(targetId);
        pushNode('bottom', {
          id: targetId,
          russian: known?.russian || known?.name || m[2]?.trim() || `Персонаж #${targetId}`,
          image: known?.image,
          roleLabel: label
        });
      }
    }
  }

  return {
    top,
    left,
    right,
    bottom,
    allIds: Array.from(seen).filter(id => id !== charId)
  };
}

function renderMiniTreeCards(list, emptyText) {
  if (!list || list.length === 0) {
    return `<div class="cft-empty-slot">${emptyText}</div>`;
  }
  return list.map(n => `
    <div class="cft-mini-card" data-char-id="${n.id}" title="${n.russian} — ${n.roleLabel}">
      <img src="${normalizeImageUrl(n.image)}" ${imgFallbackAttr()} alt="${n.russian}" loading="lazy" />
      <span class="cft-mini-name">${n.russian}</span>
      <span class="cft-mini-role">${n.roleLabel}</span>
    </div>
  `).join('');
}

function renderCrossFamilyTree(centerChar, buckets) {
  const centerName = centerChar.russian || centerChar.name || 'Персонаж';
  const centerImg = normalizeImageUrl(centerChar.image);

  return `
    <div class="char-family-tree">
      <div class="cft-row-top">
        <div class="cft-side-col" style="max-width: 680px;">
          <span class="cft-branch-label">👑 Сверху: Мама · Папа · Приёмные родители · Предки</span>
          <div class="cft-nodes-wrap">
            ${renderMiniTreeCards(buckets.top, 'Родители в описании не указаны')}
          </div>
        </div>
        <div class="cft-vline"></div>
      </div>

      <div class="cft-row-middle">
        <div class="cft-side-col">
          <span class="cft-branch-label">⚔️ Слева: Братья</span>
          <div class="cft-nodes-wrap">
            ${renderMiniTreeCards(buckets.left, 'Нет данных')}
          </div>
        </div>

        <div class="cft-center-wrap">
          <div class="cft-center-card">
            <img src="${centerImg}" ${imgFallbackAttr()} alt="${centerName}" />
            <div class="cft-mini-name" style="font-size:0.88rem;">${centerName}</div>
            <span class="cft-mini-role" style="background:rgba(56,189,248,0.2); color:#38bdf8;">⭐ Выбран</span>
          </div>
        </div>

        <div class="cft-side-col">
          <span class="cft-branch-label">🌸 Справа: Сёстры · Супруги</span>
          <div class="cft-nodes-wrap">
            ${renderMiniTreeCards(buckets.right, 'Нет данных')}
          </div>
        </div>
      </div>

      <div class="cft-row-bottom">
        <div class="cft-vline"></div>
        <div class="cft-side-col" style="max-width: 780px;">
          <span class="cft-branch-label">🌱 Снизу: Дети · Другие родственники · Друзья и связи</span>
          <div class="cft-nodes-wrap">
            ${renderMiniTreeCards(buckets.bottom, 'Дети, другие родственники и друзья не указаны')}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderNodeCard(char, roleTitle) {
  const img = normalizeImageUrl(char.image);
  const russian = char.russian || char.name || 'Персонаж';

  return `
    <div class="tree-node-card" data-char-id="${char.id}">
      <img class="tree-node-avatar" src="${img}" ${imgFallbackAttr()} alt="${russian}" loading="lazy" />
      <span class="tree-node-name" title="${russian}">${russian}</span>
      <span class="tree-node-role">${roleTitle}</span>
    </div>
  `;
}
