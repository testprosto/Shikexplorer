// Titles Catalog View Controller
import { api, normalizeImageUrl, imgFallbackAttr } from '../api.js';
import { state } from '../state.js';
import { router } from '../router.js';
import { renderPagination } from '../components/pagination.js';

let initialized = false;

export function initTitlesView() {
  if (initialized) return;
  initialized = true;

  const orderSelect = document.getElementById('titlesCatalogOrder');
  const kindSelect = document.getElementById('titlesCatalogKind');
  const searchInput = document.getElementById('titlesCatalogSearch');

  orderSelect?.addEventListener('change', (e) => {
    state.titles.order = e.target.value;
    state.titles.page = 1;
    router.setParams({ titlesOrder: state.titles.order, titlesPage: 1 });
    loadTitles();
  });

  kindSelect?.addEventListener('change', (e) => {
    state.titles.kind = e.target.value;
    state.titles.page = 1;
    router.setParams({ titlesKind: state.titles.kind, titlesPage: 1 });
    loadTitles();
  });

  let searchTimeout = null;
  searchInput?.addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      state.titles.search = e.target.value.trim();
      state.titles.page = 1;
      loadTitles();
    }, 300);
  });
}

export async function renderTitlesView(params = {}) {
  initTitlesView();

  if (params.titlesOrder) {
    state.titles.order = params.titlesOrder;
    const orderSelect = document.getElementById('titlesCatalogOrder');
    if (orderSelect) orderSelect.value = params.titlesOrder;
  }

  if (params.titlesKind) {
    state.titles.kind = params.titlesKind;
    const kindSelect = document.getElementById('titlesCatalogKind');
    if (kindSelect) kindSelect.value = params.titlesKind;
  }

  if (params.titlesPage) {
    state.titles.page = parseInt(params.titlesPage, 10) || 1;
  }

  if (params.search !== undefined) {
    state.titles.search = params.search;
    const searchInput = document.getElementById('titlesCatalogSearch');
    if (searchInput) searchInput.value = params.search;
  }

  await loadTitles();
}

async function loadTitles() {
  const grid = document.getElementById('titlesCatalogGrid');
  const paginationWrap = document.getElementById('titlesCatalogPagination');
  if (!grid) return;

  grid.innerHTML = `
    <div style="grid-column: 1 / -1; display:flex; flex-direction:column; align-items:center; justify-content:center; padding: 60px 20px; gap: 14px;">
      <span class="spinner-small" style="width: 36px; height: 36px; border-width: 3px;"></span>
      <p style="color: var(--text-muted); font-size: 0.95rem;">Загрузка каталога аниме из официальной базы Shikimori...</p>
    </div>
  `;

  try {
    const data = await api.getTitles({
      page: state.titles.page,
      limit: state.titles.limit,
      order: state.titles.order,
      kind: state.titles.kind,
      search: state.titles.search
    });

    const titles = data.titles || [];

    if (titles.length === 0) {
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px;">
          <div style="font-size: 2.5rem; margin-bottom: 12px;">🎬</div>
          <h3 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 6px;">Аниме не найдено</h3>
          <p style="color: var(--text-muted); font-size: 0.9rem;">Попробуйте изменить поисковый запрос или фильтры.</p>
        </div>
      `;
      if (paginationWrap) paginationWrap.innerHTML = '';
      return;
    }

    renderTitlesGrid(grid, titles);

    if (paginationWrap) {
      renderPagination(paginationWrap, data.page, data.totalPages, (newPage) => {
        state.titles.page = newPage;
        router.setParams({ titlesPage: newPage });
        loadTitles();
        window.scrollTo({ top: grid.offsetTop - 100, behavior: 'smooth' });
      });
    }
  } catch (err) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 50px 20px; color: var(--pink-light);">
        <p style="font-weight: 600;">Ошибка загрузки каталога: ${err.message}</p>
        <button type="button" class="btn-submit" id="retryTitlesBtn" style="margin-top: 14px; margin-inline: auto;">Повторить попытку</button>
      </div>
    `;
    document.getElementById('retryTitlesBtn')?.addEventListener('click', () => loadTitles());
  }
}

function renderTitlesGrid(container, titles) {
  let html = '';

  titles.forEach(anime => {
    const img = normalizeImageUrl(anime.image);
    const russian = anime.russian || anime.name || 'Тайтл';
    const orig = anime.name && anime.name !== russian ? anime.name : '';
    const score = anime.score && parseFloat(anime.score) > 0 ? parseFloat(anime.score).toFixed(1) : null;
    const episodes = anime.episodes ? `${anime.episodes} эп.` : (anime.episodes_aired ? `${anime.episodes_aired} эп.` : '');
    const kind = (anime.kind || '').toUpperCase();
    const year = anime.aired_on ? anime.aired_on.split('-')[0] : '';

    html += `
      <article class="anime-catalog-card" data-anime-id="${anime.id}" data-anime-name="${encodeURIComponent(russian)}" title="${russian}">
        <div class="anime-img-wrap">
          <img src="${img}" ${imgFallbackAttr()} alt="${russian}" loading="lazy" />
          ${score ? `<span class="anime-score-badge">⭐ ${score}</span>` : ''}
          ${kind ? `<span class="anime-kind-badge">${kind}</span>` : ''}
        </div>
        <div class="anime-info">
          <h4 class="anime-name-ru" title="${russian}">${russian}</h4>
          ${orig ? `<p class="anime-name-en" title="${orig}">${orig}</p>` : ''}
          <div class="char-pills-wrap">
            ${year ? `<span class="pill-mini">📅 ${year}</span>` : ''}
            ${episodes ? `<span class="pill-mini">🎞️ ${episodes}</span>` : ''}
          </div>
          <div style="display:flex; gap:6px; align-items:center; margin-top:auto;">
            <button type="button" class="char-action-btn" style="flex:1;">🌳 Ветка</button>
            <a href="https://shikimori.io/animes/${anime.id}" target="_blank" rel="noopener noreferrer" class="pair-ext-link" style="padding:7px 10px;" title="Открыть на Shikimori" onclick="event.stopPropagation();">Shiki ↗</a>
          </div>
        </div>
      </article>
    `;
  });

  container.innerHTML = html;

  container.querySelectorAll('.anime-catalog-card').forEach(card => {
    card.addEventListener('click', () => {
      const animeId = card.getAttribute('data-anime-id');
      const animeName = decodeURIComponent(card.getAttribute('data-anime-name') || '');
      if (animeId) {
        router.navigate(`tab=tree&id=${animeId}&title=${encodeURIComponent(animeName)}`);
      }
    });
  });
}
