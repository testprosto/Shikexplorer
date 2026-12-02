// Characters Catalog View Controller
import { api, normalizeImageUrl, imgFallbackAttr } from '../api.js';
import { state } from '../state.js';
import { router } from '../router.js';
import { renderPagination } from '../components/pagination.js';
import { openCharacterModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

let initialized = false;

export function initCharactersView() {
  if (initialized) return;
  initialized = true;

  const tagSelect = document.getElementById('charCatalogTag');
  const limitSelect = document.getElementById('charCatalogLimit');
  const searchInput = document.getElementById('charCatalogSearch');
  const btnScanChars = document.getElementById('btnScanCharacters');

  tagSelect?.addEventListener('change', (e) => {
    state.characters.tag = e.target.value;
    state.characters.page = 1;
    router.setParams({ charTag: state.characters.tag, charPage: 1 });
    loadCharacters();
  });

  limitSelect?.addEventListener('change', (e) => {
    state.characters.limit = parseInt(e.target.value, 10) || 24;
    state.characters.page = 1;
    loadCharacters();
  });

  let searchTimeout = null;
  searchInput?.addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      state.characters.search = e.target.value.trim();
      state.characters.page = 1;
      loadCharacters();
    }, 300);
  });

  btnScanChars?.addEventListener('click', async () => {
    if (btnScanChars.disabled) return;
    btnScanChars.disabled = true;
    const oldText = btnScanChars.textContent;
    btnScanChars.textContent = '⏳ Сканируем тайтлы...';
    try {
      await loadCharacters({ scanMore: true });
      showToast('База персонажей и семейных ролей обновлена!', 'success');
    } finally {
      btnScanChars.disabled = false;
      btnScanChars.textContent = oldText;
    }
  });
}

export async function renderCharactersView(params = {}) {
  initCharactersView();

  if (params.charTag) {
    state.characters.tag = params.charTag;
    const tagSelect = document.getElementById('charCatalogTag');
    if (tagSelect) tagSelect.value = params.charTag;
  }

  if (params.charPage) {
    state.characters.page = parseInt(params.charPage, 10) || 1;
  }

  await loadCharacters();
}

async function loadCharacters(opts = {}) {
  const grid = document.getElementById('charCatalogGrid');
  const paginationWrap = document.getElementById('charCatalogPagination');
  if (!grid) return;

  grid.innerHTML = `
    <div style="grid-column: 1 / -1; display:flex; flex-direction:column; align-items:center; justify-content:center; padding: 60px 20px; gap: 14px;">
      <span class="spinner-small" style="width: 36px; height: 36px; border-width: 3px;"></span>
      <p style="color: var(--text-muted); font-size: 0.95rem;">Загрузка персонажей из базы Shikimori...</p>
    </div>
  `;

  try {
    const data = await api.getCharactersCatalog({
      tag: state.characters.tag,
      search: state.characters.search,
      page: state.characters.page,
      limit: state.characters.limit,
      scanMore: !!opts.scanMore
    });

    if (!data.characters || data.characters.length === 0) {
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px;">
          <div style="font-size: 2.5rem; margin-bottom: 12px;">👤</div>
          <h3 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 6px;">Персонажи не найдены</h3>
          <p style="color: var(--text-muted); font-size: 0.9rem;">Попробуйте сбросить фильтр или изменить запрос.</p>
        </div>
      `;
      if (paginationWrap) paginationWrap.innerHTML = '';
      return;
    }

    renderCharactersGrid(grid, data.characters);

    if (paginationWrap) {
      renderPagination(paginationWrap, data.page, data.totalPages, (newPage) => {
        state.characters.page = newPage;
        router.setParams({ charPage: newPage });
        loadCharacters();
        window.scrollTo({ top: grid.offsetTop - 100, behavior: 'smooth' });
      });
    }
  } catch (err) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 50px 20px; color: var(--pink-light);">
        <p style="font-weight: 600;">Ошибка: ${err.message}</p>
        <button type="button" class="btn-submit" id="retryCharBtn" style="margin-top: 14px; margin-inline: auto;">Повторить попытку</button>
      </div>
    `;
    document.getElementById('retryCharBtn')?.addEventListener('click', () => loadCharacters());
  }
}

function getBadgeStyle(role = '') {
  const r = role.toLowerCase();
  if (/мать|мама/.test(r)) return 'background: linear-gradient(135deg, #ec4899, #be185d);';
  if (/отец|папа/.test(r)) return 'background: linear-gradient(135deg, #3b82f6, #1d4ed8);';
  if (/сын/.test(r)) return 'background: linear-gradient(135deg, #0284c7, #0369a1);';
  if (/дочь/.test(r)) return 'background: linear-gradient(135deg, #f43f5e, #be123c);';
  if (/брат/.test(r)) return 'background: linear-gradient(135deg, #6366f1, #4338ca);';
  if (/сестра/.test(r)) return 'background: linear-gradient(135deg, #d946ef, #a21caf);';
  if (/супруг|муж|жена/.test(r)) return 'background: linear-gradient(135deg, #f59e0b, #d97706);';
  if (/дедушка|бабушка/.test(r)) return 'background: linear-gradient(135deg, #10b981, #047857);';
  return 'background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(255,255,255,0.18);';
}

function renderCharacterSlot(char, slotNum) {
  if (!char) {
    return `
      <div class="kinship-split-slot slot-right" style="opacity:0.45; justify-content:center; align-items:center;">
        <span style="font-size:0.82rem; color:var(--text-muted);">Нет пары на странице</span>
      </div>
    `;
  }

  const img = normalizeImageUrl(char.poster || char.image);
  const russian = char.russian || char.name || 'Персонаж';
  const orig = char.name && char.name !== russian ? char.name : '';
  const role = char.role && char.role !== 'Персонаж Shikimori' ? char.role : 'Персонаж';
  const animeText = char.anime ? `🎬 ${char.anime}` : '';
  const slotSide = slotNum === 1 ? 'slot-left' : 'slot-right';

  return `
    <div class="kinship-split-slot ${slotSide}">
      <div class="slot-badge-header">
        <span class="slot-num-badge">${slotNum}</span>
        <span class="slot-title">${animeText || 'ПЕРСОНАЖ'}</span>
      </div>
      <button type="button" class="slot-char-col" data-char-id="${char.id}">
        <div class="kinship-avatar-wrap">
          <img class="kinship-avatar" src="${img}" ${imgFallbackAttr()} alt="${russian}" loading="lazy" />
        </div>
        <div class="kinship-char-meta">
          <span class="kinship-char-name" title="${russian}">${russian}</span>
          ${orig ? `<span class="kinship-char-orig" title="${orig}">${orig}</span>` : ''}
          <span class="pill-role-slot" style="${getBadgeStyle(role)}">${role}</span>
        </div>
      </button>
    </div>
  `;
}

function renderCharactersGrid(container, characters) {
  container.className = 'kinship-catalog-grid';
  let html = '';

  for (let i = 0; i < characters.length; i += 2) {
    const c1 = characters[i];
    const c2 = characters[i + 1] || null;

    const animeTitle = c1?.anime || c2?.anime || 'База Shikimori';
    const animeId = c1?.animeId || c2?.animeId || '';
    const rawAnimeImg = c1?.animeImage || c2?.animeImage || '';
    const animeImg = rawAnimeImg ? normalizeImageUrl(rawAnimeImg) : '';

    html += `
      <article class="kinship-pair-card">
        <div class="pair-card-header">
          <button type="button" class="pair-anime-badge" data-anime-id="${animeId}" data-anime-name="${encodeURIComponent(animeTitle)}" title="${animeTitle}">
            <span>🎬</span>
            <span>${animeTitle}</span>
          </button>
          <span class="pair-relation-pill">👥 Персонажи</span>
        </div>

        <div class="kinship-split-container">
          ${renderCharacterSlot(c1, 1)}

          <div class="kinship-split-divider">
            ${animeImg
              ? `<img class="divider-anime-poster" src="${animeImg}" ${imgFallbackAttr()} alt="${animeTitle}" title="Откуда: ${animeTitle}" loading="lazy" />`
              : `<div class="divider-anime-placeholder" title="Откуда: ${animeTitle}">🎬</div>`
            }
            <div class="split-divider-line"></div>
            <div class="split-divider-badge" title="${animeTitle}">
              <span class="split-divider-icon">👤 ⇆ 👤</span>
              <span class="split-divider-text">ГЕРОИ</span>
            </div>
            <div class="split-divider-line"></div>
          </div>

          ${renderCharacterSlot(c2, 2)}
        </div>
      </article>
    `;
  }

  container.innerHTML = html;

  container.querySelectorAll('.slot-char-col').forEach(slot => {
    slot.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = slot.getAttribute('data-char-id');
      if (id) openCharacterModal(id);
    });
  });

  container.querySelectorAll('.pair-anime-badge').forEach(badge => {
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      const animeId = badge.getAttribute('data-anime-id');
      const animeName = decodeURIComponent(badge.getAttribute('data-anime-name') || '');
      if (animeId) {
        router.navigate(`tab=tree&id=${animeId}&title=${encodeURIComponent(animeName)}`);
      } else if (animeName && animeName !== 'База Shikimori') {
        router.navigate(`tab=titles&search=${encodeURIComponent(animeName)}`);
      }
    });
  });
}
