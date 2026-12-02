// Kinship View Controller - 2-Slot Split Pairs
import { api, normalizeImageUrl, imgFallbackAttr } from '../api.js';
import { state } from '../state.js';
import { router } from '../router.js';
import { renderPagination } from '../components/pagination.js';
import { openCharacterModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

let statusPollTimer = null;
let initialized = false;
const prefetchedPages = new Map();
let prefetchInFlightKey = null;

function getKinshipCacheKey(page) {
  return [
    state.kinship.tag || 'all',
    state.kinship.animeId || 'all',
    state.kinship.search || '',
    state.kinship.sort || 'default',
    state.kinship.limit || 18,
    page
  ].join('|');
}

function clearPrefetchCache() {
  prefetchedPages.clear();
  prefetchInFlightKey = null;
}

export function initKinshipView() {
  if (initialized) return;
  initialized = true;

  const sortSelect = document.getElementById('kinshipSort');
  const animeSelect = document.getElementById('kinshipAnimeFilter');
  const limitSelect = document.getElementById('kinshipLimit');
  const searchInput = document.getElementById('kinshipSearch');
  const pillsBar = document.getElementById('kinshipPillsBar');
  const btnScanMore = document.getElementById('btnScanMoreTitles');

  pillsBar?.querySelectorAll('.filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      const tag = pill.getAttribute('data-tag') || 'all';
      pillsBar.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.kinship.tag = tag;
      state.kinship.page = 1;
      clearPrefetchCache();
      router.setParams({ tag, page: 1 });
      loadKinshipData();
    });
  });

  sortSelect?.addEventListener('change', (e) => {
    state.kinship.sort = e.target.value;
    state.kinship.page = 1;
    clearPrefetchCache();
    loadKinshipData();
  });

  limitSelect?.addEventListener('change', (e) => {
    state.kinship.limit = parseInt(e.target.value, 10) || 18;
    state.kinship.page = 1;
    clearPrefetchCache();
    loadKinshipData();
  });

  animeSelect?.addEventListener('change', (e) => {
    state.kinship.animeId = e.target.value;
    state.kinship.page = 1;
    clearPrefetchCache();
    loadKinshipData();
  });

  let searchTimeout = null;
  searchInput?.addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      state.kinship.search = e.target.value.trim();
      state.kinship.page = 1;
      clearPrefetchCache();
      loadKinshipData();
    }, 350);
  });

  btnScanMore?.addEventListener('click', async () => {
    if (btnScanMore.disabled) return;
    btnScanMore.disabled = true;
    const oldText = btnScanMore.textContent;
    btnScanMore.textContent = '⏳ Сканируем новые тайтлы...';
    clearPrefetchCache();
    pollKinshipStatus();
    try {
      await loadKinshipData({ scanMore: true });
      showToast('База семейных связей расширена новыми тайтлами!', 'success');
    } finally {
      btnScanMore.disabled = false;
      btnScanMore.textContent = oldText;
    }
  });

  pollKinshipStatus();
}

export async function renderKinshipView(params = {}) {
  initKinshipView();

  if (params.tag) {
    state.kinship.tag = params.tag;
    const pillsBar = document.getElementById('kinshipPillsBar');
    pillsBar?.querySelectorAll('.filter-pill').forEach(p => {
      p.classList.toggle('active', p.getAttribute('data-tag') === params.tag);
    });
  }

  if (params.page) {
    state.kinship.page = parseInt(params.page, 10) || 1;
  }

  if (params.search !== undefined) {
    state.kinship.search = params.search;
    const searchInput = document.getElementById('kinshipSearch');
    if (searchInput) searchInput.value = params.search;
  }

  await loadKinshipData();
}

async function loadKinshipData(opts = {}) {
  const grid = document.getElementById('kinshipGrid');
  const paginationWrap = document.getElementById('kinshipPagination');
  const loadingContainer = document.getElementById('kinshipLoading');
  if (!grid) return;

  const currentKey = getKinshipCacheKey(state.kinship.page);
  const cachedData = !opts.scanMore ? prefetchedPages.get(currentKey) : null;

  if (!cachedData) {
    loadingContainer?.classList.remove('hidden');
    pollKinshipStatus();
    grid.innerHTML = `
      <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding: 60px 20px; gap: 14px;">
        <span class="spinner-small" style="width: 36px; height: 36px; border-width: 3px;"></span>
        <p style="color: var(--text-muted); font-size: 0.95rem;">Загрузка и анализ родственных связей Shikimori...</p>
      </div>
    `;
  }

  try {
    const data = cachedData || await api.getKinshipPairs({
      tag: state.kinship.tag,
      animeId: state.kinship.animeId,
      search: state.kinship.search,
      sort: state.kinship.sort,
      page: state.kinship.page,
      limit: state.kinship.limit,
      scanMore: !!opts.scanMore
    });

    if (cachedData) {
      prefetchedPages.delete(currentKey);
    }

    const items = data.items || [];

    if (data.tagCounts) {
      updatePillCounts(data.tagCounts);
    }

    if (data.animeList && data.animeList.length > 0) {
      populateAnimeFilterList(data.animeList);
    }

    if (items.length === 0) {
      grid.innerHTML = `
        <div style="text-align: center; padding: 60px 20px;">
          <div style="font-size: 2.5rem; margin-bottom: 12px;">🔍</div>
          <h3 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 6px;">Семейные пары не найдены</h3>
          <p style="color: var(--text-muted); font-size: 0.9rem;">Попробуйте выбрать другой фильтр, ввести название аниме в поиск или нажать «Сканировать ещё тайтлы».</p>
        </div>
      `;
      if (paginationWrap) paginationWrap.innerHTML = '';
      return;
    }

    if (data.autoScanned) {
      showToast(`Просканированы новые тайтлы! Всего связей: ${data.total}`, 'success');
    }

    renderPairsGrid(grid, items);

    if (paginationWrap) {
      renderPagination(paginationWrap, data.page, data.totalPages, (newPage) => {
        state.kinship.page = newPage;
        router.setParams({ page: newPage });
        loadKinshipData();
        window.scrollTo({ top: grid.offsetTop - 100, behavior: 'smooth' });
      }, { hasMoreScan: Boolean(data.hasMoreScan) });
    }

    // Background prefetch of the next page (e.g. viewing page 20 -> preload page 21)
    prefetchNextPage(data);
  } catch (err) {
    grid.innerHTML = `
      <div style="text-align: center; padding: 50px 20px; color: var(--pink-light);">
        <p style="font-weight: 600;">Ошибка загрузки данных: ${err.message}</p>
        <button type="button" class="btn-submit" id="retryKinshipBtn" style="margin-top: 14px; margin-inline: auto;">Повторить попытку</button>
      </div>
    `;
    document.getElementById('retryKinshipBtn')?.addEventListener('click', () => loadKinshipData());
  }
}

async function prefetchNextPage(currentData) {
  const nextPage = (currentData.page || 1) + 1;
  if (nextPage > (currentData.totalPages || 1) && !currentData.hasMoreScan) return;

  const nextKey = getKinshipCacheKey(nextPage);
  if (prefetchedPages.has(nextKey) || prefetchInFlightKey === nextKey) return;
  prefetchInFlightKey = nextKey;

  const paginationWrap = document.getElementById('kinshipPagination');
  let statusEl = document.getElementById('kinshipPrefetchStatus');
  if (!statusEl && paginationWrap) {
    statusEl = document.createElement('div');
    statusEl.id = 'kinshipPrefetchStatus';
    statusEl.style.cssText = 'width:100%; max-width:340px; margin:6px auto 0; text-align:center; font-size:0.78rem; color:var(--text-muted);';
    paginationWrap.appendChild(statusEl);
  }

  if (statusEl) {
    statusEl.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:center; gap:8px;">
        <span>⏳ Подготовка стр. ${nextPage}...</span>
        <div style="width:90px; height:3px; background:rgba(255,255,255,0.08); border-radius:999px; overflow:hidden;">
          <div style="height:100%; width:65%; background:linear-gradient(90deg, var(--accent), #38bdf8); border-radius:999px;"></div>
        </div>
      </div>
    `;
  }

  try {
    const nextData = await api.getKinshipPairs({
      tag: state.kinship.tag,
      animeId: state.kinship.animeId,
      search: state.kinship.search,
      sort: state.kinship.sort,
      page: nextPage,
      limit: state.kinship.limit
    });
    prefetchedPages.set(nextKey, nextData);
    if (statusEl && document.body.contains(statusEl)) {
      statusEl.innerHTML = `<span style="color:#4ade80;">✓ Стр. ${nextPage} готова</span>`;
    }
  } catch (_) {
    if (statusEl) statusEl.innerHTML = '';
  } finally {
    if (prefetchInFlightKey === nextKey) prefetchInFlightKey = null;
  }
}

function getSlotMeta(pair) {
  const tags = pair.tags || [];
  let theme = '';
  let slot1Title = 'ПЕРСОНАЖ';
  let slot2Title = 'РОДСТВЕННИК';
  let bridgeIcon = '⇆';

  if (tags.includes('mother_son')) {
    theme = 'theme-mother-son'; slot1Title = '👑 МАМА'; slot2Title = '👶 СЫН'; bridgeIcon = '👑 ⇆ 👶';
  } else if (tags.includes('mother_daughter')) {
    theme = 'theme-mother-daughter'; slot1Title = '👑 МАМА'; slot2Title = '👧 ДОЧЬ'; bridgeIcon = '👑 ⇆ 👧';
  } else if (tags.includes('father_son')) {
    theme = 'theme-father-son'; slot1Title = '⚡ ОТЕЦ'; slot2Title = '👶 СЫН'; bridgeIcon = '⚡ ⇆ 👶';
  } else if (tags.includes('father_daughter')) {
    theme = 'theme-father-daughter'; slot1Title = '⚡ ОТЕЦ'; slot2Title = '👧 ДОЧЬ'; bridgeIcon = '⚡ ⇆ 👧';
  } else if (tags.includes('spouses')) {
    theme = 'theme-spouses'; slot1Title = '💍 СУПРУГ'; slot2Title = '💍 СУПРУГА'; bridgeIcon = '💍 ⇆ 💍';
  } else if (tags.includes('brother_sister')) {
    theme = 'theme-brother-sister'; slot1Title = '⚔️ БРАТ'; slot2Title = '🌸 СЕСТРА'; bridgeIcon = '⚔️ ⇆ 🌸';
  } else if (tags.includes('brothers')) {
    theme = 'theme-brothers'; slot1Title = '⚔️ БРАТ'; slot2Title = '⚔️ БРАТ'; bridgeIcon = '⚔️ ⇆ ⚔️';
  } else if (tags.includes('sisters')) {
    theme = 'theme-sisters'; slot1Title = '🌸 СЕСТРА'; slot2Title = '🌸 СЕСТРА'; bridgeIcon = '🌸 ⇆ 🌸';
  } else if (tags.includes('grandparent')) {
    theme = 'theme-spouses'; slot1Title = '📜 СТАРШИЙ'; slot2Title = '👶 ВНУК / ВНУЧКА'; bridgeIcon = '📜 ⇆ 👶';
  } else if (tags.includes('clans')) {
    slot1Title = '🏛️ КЛАН'; slot2Title = '🏛️ СЕМЬЯ'; bridgeIcon = '🏛️ ⇆ 🏛️';
  }

  return { theme, slot1Title, slot2Title, bridgeIcon };
}

export function renderPairsGrid(container, pairs) {
  let html = '';

  pairs.forEach(pair => {
    const c1 = pair.char1 || {};
    const c2 = pair.char2 || {};
    const animeRu = pair.animeRu || pair.anime || 'Аниме';
    const animeId = pair.animeId || '';
    const animeImg = pair.animeImage ? normalizeImageUrl(pair.animeImage) : '';

    const imgA = normalizeImageUrl(c1.image);
    const imgB = normalizeImageUrl(c2.image);
    const nameA = c1.russian || c1.name || 'Персонаж 1';
    const nameB = c2.russian || c2.name || 'Персонаж 2';
    const origA = c1.name && c1.name !== nameA ? c1.name : '';
    const origB = c2.name && c2.name !== nameB ? c2.name : '';

    const { theme, slot1Title, slot2Title, bridgeIcon } = getSlotMeta(pair);
    const relLabel = pair.relationLabel || 'Родство';

    html += `
      <article class="kinship-pair-card ${theme}">
        <div class="pair-card-header">
          <button type="button" class="pair-anime-badge" data-anime-id="${animeId}" data-anime-name="${encodeURIComponent(animeRu)}" title="Открыть древо этого аниме">
            <span>🎬</span>
            <span>${animeRu}</span>
          </button>
          <span class="pair-relation-pill">${relLabel}</span>
        </div>

        <div class="kinship-split-container">
          <!-- Slot 1 -->
          <div class="kinship-split-slot slot-left">
            <div class="slot-badge-header">
              <span class="slot-num-badge">1</span>
              <span class="slot-title">${slot1Title}</span>
            </div>
            <button type="button" class="slot-char-col" data-char-id="${c1.id || ''}">
              <div class="kinship-avatar-wrap">
                <img class="kinship-avatar" src="${imgA}" ${imgFallbackAttr()} alt="${nameA}" loading="lazy" />
              </div>
              <div class="kinship-char-meta">
                <span class="kinship-char-name" title="${nameA}">${nameA}</span>
                ${origA ? `<span class="kinship-char-orig" title="${origA}">${origA}</span>` : ''}
                <span class="pill-role-slot">${c1.role || 'Родственник'}</span>
              </div>
            </button>
          </div>

          <!-- Divider -->
          <div class="kinship-split-divider">
            ${animeImg
              ? `<img class="divider-anime-poster" src="${animeImg}" ${imgFallbackAttr()} alt="${animeRu}" title="Тайтл: ${animeRu}" loading="lazy" />`
              : `<div class="divider-anime-placeholder" title="Тайтл: ${animeRu}">🎬</div>`
            }
            <div class="split-divider-line"></div>
            <div class="split-divider-badge" title="${relLabel}">
              <span class="split-divider-icon">${bridgeIcon}</span>
              <span class="split-divider-text">СЕМЬЯ</span>
            </div>
            <div class="split-divider-line"></div>
          </div>

          <!-- Slot 2 -->
          <div class="kinship-split-slot slot-right">
            <div class="slot-badge-header">
              <span class="slot-num-badge">2</span>
              <span class="slot-title">${slot2Title}</span>
            </div>
            <button type="button" class="slot-char-col" data-char-id="${c2.id || ''}">
              <div class="kinship-avatar-wrap">
                <img class="kinship-avatar" src="${imgB}" ${imgFallbackAttr()} alt="${nameB}" loading="lazy" />
              </div>
              <div class="kinship-char-meta">
                <span class="kinship-char-name" title="${nameB}">${nameB}</span>
                ${origB ? `<span class="kinship-char-orig" title="${origB}">${origB}</span>` : ''}
                <span class="pill-role-slot">${c2.role || 'Родственник'}</span>
              </div>
            </button>
          </div>
        </div>

        ${pair.note ? `<p class="pair-note">${pair.note}</p>` : ''}
      </article>
    `;
  });

  container.innerHTML = html;

  container.querySelectorAll('.slot-char-col').forEach(slot => {
    slot.addEventListener('click', (e) => {
      e.stopPropagation();
      const charId = slot.getAttribute('data-char-id');
      if (charId) openCharacterModal(charId);
    });
  });

  container.querySelectorAll('.pair-anime-badge').forEach(badge => {
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      const animeId = badge.getAttribute('data-anime-id');
      const animeName = decodeURIComponent(badge.getAttribute('data-anime-name') || '');
      if (animeId) {
        router.navigate(`tab=tree&id=${animeId}&title=${encodeURIComponent(animeName)}`);
      } else if (animeName) {
        router.navigate(`tab=titles&search=${encodeURIComponent(animeName)}`);
      }
    });
  });
}

function updatePillCounts(counts) {
  const pillsBar = document.getElementById('kinshipPillsBar');
  if (!pillsBar) return;
  const baseLabels = {
    all: '🌐 Все связи',
    mother: '👑 Все мамы',
    mother_son: '👑 Мама и сын',
    mother_daughter: '🌷 Мать и дочь',
    father: '⚡ Все отцы',
    father_son: '⚡ Отец и сын',
    father_daughter: '🎀 Отец и дочь',
    spouses: '💍 Муж и жена',
    brother_sister: '🤝 Брат и сестра',
    brothers: '⚔️ Братья',
    sisters: '🌸 Сёстры',
    grandparent: '📜 Дедушка / Бабушка',
    adoptive: '🧬 Приёмная семья',
    clans: '🏛️ Кланы и семьи'
  };
  pillsBar.querySelectorAll('.filter-pill').forEach(pill => {
    const tag = pill.getAttribute('data-tag');
    const base = baseLabels[tag];
    if (base && typeof counts[tag] === 'number') {
      pill.innerHTML = `${base} <span class="pill-count">${counts[tag]}</span>`;
    }
  });
}

function populateAnimeFilterList(list) {
  const animeSelect = document.getElementById('kinshipAnimeFilter');
  if (!animeSelect || !list || list.length === 0) return;

  const currentVal = animeSelect.value || 'all';
  animeSelect.innerHTML = '<option value="all">🎬 Все тайтлы (' + list.length + ')</option>';
  list.forEach(item => {
    const opt = document.createElement('option');
    opt.value = item.id && item.id > 0 ? String(item.id) : (item.animeRu || item.anime);
    opt.textContent = item.count > 0
      ? `🎬 ${item.animeRu || item.anime} (${item.count})`
      : `🎬 ${item.animeRu || item.anime} (сканировать)`;
    animeSelect.appendChild(opt);
  });
  animeSelect.value = currentVal;
}

async function pollKinshipStatus() {
  const loadingContainer = document.getElementById('kinshipLoading');
  const percentEl = document.getElementById('kinshipProgressPercent');
  const barEl = document.getElementById('kinshipProgressBar');
  const animeEl = document.getElementById('kinshipProgressCurrentAnime');
  const pairsEl = document.getElementById('kinshipProgressPairsCount');

  try {
    const status = await api.getKinshipStatus();
    if (!status) return;

    if (status.isScanning) {
      loadingContainer?.classList.remove('hidden');
      if (percentEl) percentEl.textContent = `${status.percent || 0}%`;
      if (barEl) barEl.style.width = `${Math.max(5, status.percent || 0)}%`;
      if (animeEl) animeEl.textContent = `Анализ: ${status.currentAnime || 'Shikimori...'}`;
      if (pairsEl) pairsEl.textContent = `Связей: ${status.discoveredPairs || 0} · Тайтлов: ${status.scannedAnimeCount || 0}`;

      clearTimeout(statusPollTimer);
      statusPollTimer = setTimeout(pollKinshipStatus, 700);
    } else {
      loadingContainer?.classList.add('hidden');
      clearTimeout(statusPollTimer);
    }
  } catch (_) {}
}
