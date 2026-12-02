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
  const rootCard = document.createElement('div');
  rootCard.className = 'tree-root-node';
  rootCard.innerHTML = `
    <img class="tree-root-poster" src="${normalizeImageUrl(anime.image)}" ${imgFallbackAttr()} alt="${animeName}" />
    <div>
      <div class="tree-root-title">🌳 ${animeName}</div>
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
        const res = await api.getAnimeRoles(anime.id, { withKinship: true, charId });
        const pairs = res.pairs || [];

        const relativeIds = new Set();
        pairs.forEach(p => {
          const id1 = Number(p.char1?.id);
          const id2 = Number(p.char2?.id);
          if (id1 && id1 !== charId) relativeIds.add(id1);
          if (id2 && id2 !== charId) relativeIds.add(id2);
        });

        container.querySelectorAll('.tree-node-card').forEach(c => {
          const nid = Number(c.getAttribute('data-char-id'));
          if (relativeIds.has(nid)) c.classList.add('relative-node');
        });

        const headerHtml = `
          <div class="tree-kinship-panel-header">
            <div>
              <h3 style="margin:0; font-size:1.05rem;">🧬 Семейные узы: ${charName} (${pairs.length})</h3>
              <p style="margin:4px 0 0; color: var(--text-muted); font-size:0.85rem;">Родственники также подсвечены розовой рамкой в ветке ниже.</p>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn-submit" id="openSelectedCharModalBtn">👤 Полная карточка</button>
            </div>
          </div>
        `;

        if (pairs.length > 0) {
          kinshipPanel.innerHTML = `${headerHtml}<div id="treeCharPairsGrid" class="kinship-catalog-grid"></div>`;
          const pairsGrid = document.getElementById('treeCharPairsGrid');
          renderPairsGrid(pairsGrid, pairs);
        } else {
          kinshipPanel.innerHTML = `
            ${headerHtml}
            <p style="color:var(--text-muted); font-size:0.9rem; margin:0;">
              У этого персонажа не найдено прямых родственных связей в описаниях тайтла. Откройте «Полная карточка», чтобы посмотреть биографию.
            </p>
          `;
        }
        document.getElementById('openSelectedCharModalBtn')?.addEventListener('click', () => openCharacterModal(charId));
      } catch (err) {
        kinshipPanel.innerHTML += `<p style="color:var(--pink-light); font-size:0.85rem;">Ошибка поиска связей: ${err.message}</p>`;
      }
    });
  });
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
