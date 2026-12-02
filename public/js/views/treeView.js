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
    const pairs = rolesData.pairs || [];

    if (titleEl) titleEl.textContent = anime.russian || anime.name || animeTitle || `Аниме #${animeId}`;
    if (descEl) {
      const score = anime.score ? ` · ⭐ ${anime.score}` : '';
      const year = anime.aired_on ? ` · ${anime.aired_on.split('-')[0]}` : '';
      descEl.textContent = `Персонажей: ${characters.length} · Найдено семейных связей: ${pairs.length}${score}${year}`;
    }
    if (posterEl) {
      posterEl.src = normalizeImageUrl(anime.image);
      posterEl.alt = titleEl.textContent;
    }

    renderTreeCanvas(canvas, characters, pairs);
  } catch (err) {
    if (canvas) {
      canvas.innerHTML = `
        <div style="text-align: center; padding: 60px 20px; color: var(--pink-light);">
          <p style="font-weight: 700; font-size: 1.1rem; margin-bottom: 8px;">Ошибка построения древа</p>
          <p style="color: var(--text-muted); font-size: 0.9rem;">${err.message}</p>
          <button type="button" class="btn-submit" id="retryTreeBtn" style="margin-top: 16px; margin-inline: auto;">Повторить попытку</button>
        </div>
      `;
      document.getElementById('retryTreeBtn')?.addEventListener('click', () => renderTreeView(params));
    }
  }
}

function renderTreeCanvas(container, characters, pairs) {
  if (!container) return;

  if (characters.length === 0 && pairs.length === 0) {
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

  // 1. Confirmed Family Clusters rendered with the cohesive split-card engine
  if (pairs.length > 0) {
    const cluster = document.createElement('div');
    cluster.className = 'tree-cluster';
    cluster.innerHTML = `<span class="tree-cluster-title">👑 ОБНАРУЖЕННЫЕ СЕМЕЙНЫЕ УЗЫ (${pairs.length})</span>`;

    const pairsWrap = document.createElement('div');
    pairsWrap.className = 'kinship-catalog-grid';
    pairsWrap.style.width = '100%';
    pairsWrap.style.maxWidth = '980px';
    renderPairsGrid(pairsWrap, pairs);

    cluster.appendChild(pairsWrap);
    container.appendChild(cluster);
  } else {
    const emptyPairsNote = document.createElement('div');
    emptyPairsNote.style.cssText = 'text-align:center; padding: 14px 20px; margin-bottom: 24px; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid var(--border); color: var(--text-muted); font-size: 0.9rem;';
    emptyPairsNote.textContent = 'Явные семейные пары в описаниях этого тайтла не указаны. Ниже представлен весь актёрский состав — нажмите на любого персонажа, чтобы изучить его биографию.';
    container.appendChild(emptyPairsNote);
  }

  // Build quick role map from discovered pairs
  const roleMap = new Map();
  pairs.forEach(p => {
    if (p.char1?.id) roleMap.set(Number(p.char1.id), p.char1.role);
    if (p.char2?.id) roleMap.set(Number(p.char2.id), p.char2.role);
  });

  // 2. Main Characters
  const mainChars = characters.filter(c => (c.roles || []).includes('Main'));
  const supportingChars = characters.filter(c => !(c.roles || []).includes('Main'));

  if (mainChars.length > 0) {
    const mainDiv = document.createElement('div');
    mainDiv.className = 'tree-cluster';
    mainDiv.innerHTML = `
      <span class="tree-cluster-title">⭐ ГЛАВНЫЕ ГЕРОИ (${mainChars.length})</span>
      <div class="tree-cluster-nodes">
        ${mainChars.map(c => renderNodeCard(c, roleMap.get(Number(c.id)) || 'Главный герой')).join('')}
      </div>
    `;
    container.appendChild(mainDiv);
  }

  // 3. Supporting Characters
  if (supportingChars.length > 0) {
    const supDiv = document.createElement('div');
    supDiv.className = 'tree-cluster';
    supDiv.innerHTML = `
      <span class="tree-cluster-title">👥 ВТОРОСТЕПЕННЫЕ ПЕРСОНАЖИ (${supportingChars.length})</span>
      <div class="tree-cluster-nodes">
        ${supportingChars.slice(0, 60).map(c => renderNodeCard(c, roleMap.get(Number(c.id)) || (c.roles || []).join(', ') || 'Персонаж')).join('')}
      </div>
    `;
    container.appendChild(supDiv);
  }

  container.querySelectorAll('.tree-node-card').forEach(card => {
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = card.getAttribute('data-char-id');
      if (id) openCharacterModal(id);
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
