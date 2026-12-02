// Characters Catalog View Controller
import { api, normalizeImageUrl, imgFallbackAttr } from '../api.js';
import { state } from '../state.js';
import { router } from '../router.js';
import { renderPagination } from '../components/pagination.js';
import { openCharacterModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { renderPairsGrid } from './kinshipView.js';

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

    if (data.isPairMode && Array.isArray(data.pairs)) {
      if (data.pairs.length === 0) {
        grid.className = 'shiki-chars-grid';
        grid.innerHTML = `
          <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px;">
            <div style="font-size: 2.5rem; margin-bottom: 12px;">👤</div>
            <h3 style="font-size: 1.2rem; font-weight: 700; margin-bottom: 6px;">Пары не найдены</h3>
            <p style="color: var(--text-muted); font-size: 0.9rem;">Нажмите «⚡ Обновить базу» или выберите другой фильтр.</p>
          </div>
        `;
        if (paginationWrap) paginationWrap.innerHTML = '';
        return;
      }
      grid.className = 'kinship-catalog-grid';
      renderPairsGrid(grid, data.pairs);
    } else if (!data.characters || data.characters.length === 0) {
      grid.className = 'shiki-chars-grid';
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px;">
          <div style="font-size: 2.5rem; margin-bottom: 12px;">👤</div>
          <h3 style="font-size: 1.2rem; font-weight: 700; margin-bottom: 6px;">Персонажи не найдены</h3>
          <p style="color: var(--text-muted); font-size: 0.9rem;">Попробуйте сбросить фильтр или изменить запрос.</p>
        </div>
      `;
      if (paginationWrap) paginationWrap.innerHTML = '';
      return;
    } else {
      renderCharactersGrid(grid, data.characters);
    }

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

function renderCharactersGrid(container, characters) {
  container.className = 'shiki-chars-grid';
  let html = '';

  characters.forEach(char => {
    const img = normalizeImageUrl(char.poster || char.image);
    const russian = char.russian || char.name || 'Персонаж';
    const orig = char.name && char.name !== russian ? char.name : '';
    const role = char.role && char.role !== 'Персонаж Shikimori' ? char.role : '';
    const animeTitle = char.anime || '';

    html += `
      <article class="shiki-mini-card" data-char-id="${char.id}" title="${russian}">
        <div class="shiki-mini-poster">
          <img src="${img}" ${imgFallbackAttr()} alt="${russian}" loading="lazy" />
          ${role ? `<span class="shiki-mini-role" style="${getBadgeStyle(role)}">${role}</span>` : ''}
        </div>
        <div class="shiki-mini-body">
          <div class="shiki-mini-name" title="${russian}">${russian}</div>
          <div class="shiki-mini-sub" title="${animeTitle || orig}">${animeTitle ? `🎬 ${animeTitle}` : (orig || 'Shikimori')}</div>
          <button type="button" class="shiki-mini-btn">Карточка →</button>
        </div>
      </article>
    `;
  });

  container.innerHTML = html;

  container.querySelectorAll('.shiki-mini-card').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-char-id');
      if (id) openCharacterModal(id);
    });
  });
}
