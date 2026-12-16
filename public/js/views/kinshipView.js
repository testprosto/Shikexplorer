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
let autoScanTimer = null;
let autoScanInFlight = false;
let autoScanStopped = false;
let autoScanErrorShown = false;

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

let latestAnimeList = [];
let kinshipDetailAnime = null;
let kinshipDetailPairs = [];
let kinshipDetailLoading = false;

export function initKinshipView() {
  if (initialized) return;
  initialized = true;

  const tagSelect = document.getElementById('kinshipTagSelect');
  const sortSelect = document.getElementById('kinshipSort');
  const limitSelect = document.getElementById('kinshipLimit');
  const searchInput = document.getElementById('kinshipSearch');
  const btnScanMore = document.getElementById('btnScanMoreTitles');
  const scanModeSelect = document.getElementById('kinshipScanMode');
  if (scanModeSelect) scanModeSelect.value = state.kinship.scanMode || 'manual';
  updateScanModeUI();

  scanModeSelect?.addEventListener('change', (e) => {
    state.kinship.scanMode = e.target.value === 'auto' ? 'auto' : 'manual';
    localStorage.setItem('shiki_kinship_scan_mode', state.kinship.scanMode);
    updateScanModeUI();
    if (state.kinship.scanMode === 'auto') {
      autoScanStopped = false;
      scheduleAutoScan(700);
      showToast('Автосканирование включено. Экран не будет перескакивать к новым карточкам.', 'success');
    } else {
      stopAutoScan();
      showToast('Ручное сканирование включено.', 'info');
    }
  });

  state.on('tabChange', (tab) => {
    if (tab !== 'kinship') stopAutoScan();
    else if (state.kinship.scanMode === 'auto') {
      autoScanStopped = false;
      scheduleAutoScan(700);
    }
  });

  const animeCombobox = document.getElementById('kinshipAnimeCombobox');
  const animeTrigger = document.getElementById('kinshipAnimeTrigger');
  const animeDropdown = document.getElementById('kinshipAnimeDropdown');
  const animeSearchInput = document.getElementById('kinshipAnimeSearchInput');

  tagSelect?.addEventListener('change', (e) => {
    const tag = e.target.value || 'all';
    state.kinship.tag = tag;
    state.kinship.page = 1;
    clearPrefetchCache();
    router.setParams({ tag, page: 1 });
    loadKinshipData();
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

  // Searchable Anime Combobox with posters from full catalog
  animeTrigger?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = animeDropdown?.classList.contains('hidden');
    animeDropdown?.classList.toggle('hidden');
    if (isHidden) {
      renderAnimeDropdownOptions(latestAnimeList);
      setTimeout(() => animeSearchInput?.focus(), 40);
    }
  });

  document.addEventListener('click', (e) => {
    if (animeCombobox && !animeCombobox.contains(e.target)) {
      animeDropdown?.classList.add('hidden');
    }
  });

  let animeSearchTimer = null;
  animeSearchInput?.addEventListener('input', (e) => {
    const q = e.target.value.trim();
    clearTimeout(animeSearchTimer);
    if (!q) {
      renderAnimeDropdownOptions(latestAnimeList);
      return;
    }
    const localMatches = latestAnimeList.filter(a =>
      (a.animeRu || '').toLowerCase().includes(q.toLowerCase()) ||
      (a.anime || '').toLowerCase().includes(q.toLowerCase())
    );
    renderAnimeDropdownOptions(localMatches, q.length >= 2 ? '⏳ Ищем в каталоге аниме...' : '');

    if (q.length >= 2) {
      animeSearchTimer = setTimeout(async () => {
        try {
          const res = await api.getTitles({ search: q, limit: 12, page: 1 });
          const catalogItems = (res.titles || []).map(t => ({
            id: Number(t.id),
            anime: t.name,
            animeRu: t.russian || t.name,
            animeImage: t.image?.preview || t.image?.original || '',
            year: t.aired_on ? t.aired_on.split('-')[0] : '',
            kind: (t.kind || '').toUpperCase(),
            count: latestAnimeList.find(x => Number(x.id) === Number(t.id))?.count || 0
          }));
          renderAnimeDropdownOptions(catalogItems);
        } catch (_) {}
      }, 260);
    }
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
      await loadKinshipData({ scanMore: true, focusNewCard: true });
      showToast('База семейных связей расширена новыми тайтлами!', 'success');
    } finally {
      btnScanMore.disabled = false;
      btnScanMore.textContent = oldText;
    }
  });

  pollKinshipStatus();
  if (state.kinship.scanMode === 'auto') {
    autoScanStopped = false;
    scheduleAutoScan(700);
  }
}

export async function renderKinshipView(params = {}) {
  initKinshipView();

  if (params.tag) {
    state.kinship.tag = params.tag;
    const tagSelect = document.getElementById('kinshipTagSelect');
    if (tagSelect) tagSelect.value = params.tag;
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
  const previousData = window.__lastKinshipResponse || null;
  const cachedData = !opts.scanMore ? prefetchedPages.get(currentKey) : null;

  if (!cachedData && !opts.silent) {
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

    window.__lastKinshipResponse = data;
    const items = data.items || [];
    if (kinshipDetailAnime && opts.silent) {
      // Сканирование работает в фоне; обновляем открытый список связей, не закрывая его.
      refreshKinshipDetail().catch(err => console.warn('[Kinship detail refresh]', err));
      return data;
    }

    if (data.tagCounts) {
      updatePillCounts(data.tagCounts);
    }

    if (data.animeList && data.animeList.length > 0) {
      populateAnimeFilterList(data.animeList);
    }

    if (items.length === 0) {
      if (opts.silent) return data;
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

    // В режиме автосканирования показываем только текущую страницу (items уже
    // пришли с серверной пагинацией), а не добавляем новые карточки в конец списка.
    // Сохраняем позицию просмотра, чтобы тихое обновление не отправляло страницу вниз.
    const preservedScrollY = opts.preserveScroll ? window.scrollY : null;
    if (kinshipDetailAnime) renderKinshipDetail(grid);
    else renderGroupedPairsGrid(grid, items);

    if (opts.preserveScroll) {
      requestAnimationFrame(() => window.scrollTo(0, preservedScrollY));
    } else if (opts.focusFirstCard) {
      requestAnimationFrame(() => scrollToKinshipCard('first'));
    } else if (opts.focusNewCard && previousData &&
      Number(data.total || 0) > Number(previousData.total || 0) &&
      (data.page || 1) === (previousData.page || 1) &&
      items.length > ((previousData.items || []).length)) {
      requestAnimationFrame(() => scrollToKinshipCard('last'));
    }

    if (paginationWrap) {
      // Pagination is always based on the selected page size. In auto mode,
      // newly discovered pairs increase totalPages; they never extend the
      // current page beyond the configured limit.
      renderPagination(paginationWrap, data.page, data.totalPages, async (newPage) => {
        // At the end of the currently collected dataset, "Ещё тайтлы" must
        // start a new scan batch instead of requesting an empty page 2.
        if (newPage > data.totalPages && data.hasMoreScan) {
          state.kinship.page = data.page || 1;
          router.setParams({ page: state.kinship.page });
          await loadKinshipData({ scanMore: true, focusNewCard: true });

          // Каждый найденный элемент занимает следующее свободное место.
          // Когда текущая страница заполнена, переходим на следующую и
          // фокусируем первую карточку новой страницы.
          const refreshed = window.__lastKinshipResponse;
          if (refreshed && refreshed.totalPages >= newPage) {
            state.kinship.page = newPage;
            router.setParams({ page: newPage });
            await loadKinshipData({ focusFirstCard: true });
          } else {
            showToast('Новые тайтлы проверены. Следующая найденная связь займёт свободное место на этой странице.', 'info');
          }
        } else {
          state.kinship.page = newPage;
          router.setParams({ page: newPage });
          await loadKinshipData();
        }
        if (newPage > data.totalPages && data.hasMoreScan) {
          if (state.kinship.page === newPage) scrollToKinshipCard('first');
        } else {
          scrollToKinshipCard('top');
        }
      }, { hasMoreScan: Boolean(data.hasMoreScan) });
    }

    // Background prefetch of the next page (e.g. viewing page 20 -> preload page 21)
    prefetchNextPage(data);
    return data;
  } catch (err) {
    if (opts.silent) {
      console.warn('[Kinship auto-scan] Не удалось обновить карточки:', err);
      return null;
    }
    grid.innerHTML = `
      <div style="text-align: center; padding: 50px 20px; color: var(--pink-light);">
        <p style="font-weight: 600;">Ошибка загрузки данных: ${err.message}</p>
        <button type="button" class="btn-submit" id="retryKinshipBtn" style="margin-top: 14px; margin-inline: auto;">Повторить попытку</button>
      </div>
    `;
    document.getElementById('retryKinshipBtn')?.addEventListener('click', () => loadKinshipData());
    return null;
  }
}

function updateScanModeUI() {
  const button = document.getElementById('btnScanMoreTitles');
  const status = document.getElementById('kinshipAutoScanStatus');
  const automatic = state.kinship.scanMode === 'auto';
  if (button) button.style.display = automatic ? 'none' : '';
  if (status) status.style.display = automatic ? 'inline-flex' : 'none';
}

function stopAutoScan() {
  if (autoScanTimer) clearTimeout(autoScanTimer);
  autoScanTimer = null;
}

function scheduleAutoScan(delay = 3000) {
  stopAutoScan();
  if (state.kinship.scanMode !== 'auto' || state.activeTab !== 'kinship' || autoScanStopped) return;
  autoScanTimer = setTimeout(runAutoScanStep, delay);
}

async function runAutoScanStep() {
  if (autoScanInFlight || state.kinship.scanMode !== 'auto' || state.activeTab !== 'kinship' || autoScanStopped) return;
  // Avoid silently scanning a single selected title or a search result set.
  if ((state.kinship.animeId && state.kinship.animeId !== 'all') || (state.kinship.search || '').trim()) {
    const statusHint = document.getElementById('kinshipAutoScanStatus');
    if (statusHint) statusHint.innerHTML = '<span class="status-dot"></span> Автосканирование: выберите «Все тайтлы» и очистите поиск';
    scheduleAutoScan(5000);
    return;
  }

  autoScanInFlight = true;
  const status = document.getElementById('kinshipAutoScanStatus');
  if (status) status.innerHTML = '<span class="status-dot pulsing"></span> Ищем новые карточки…';
  try {
    const data = await loadKinshipData({ scanMore: true, silent: true, preserveScroll: true });
    autoScanErrorShown = false;
    if (data && data.hasMoreScan) {
      if (status) status.innerHTML = `<span class="status-dot pulsing"></span> Автосканирование · стр. ${data.page}/${data.totalPages} · ${data.total} карточек`;
      scheduleAutoScan(2500);
    } else if (!data) {
      if (status) status.innerHTML = '<span class="status-dot"></span> Повторная попытка через 12 сек.';
      scheduleAutoScan(12000);
    } else {
      autoScanStopped = true;
      if (status) status.innerHTML = '<span class="status-dot"></span> Новых тайтлов для сканирования пока нет';
    }
  } catch (err) {
    if (!autoScanErrorShown) {
      showToast('Автосканирование временно не удалось. Повторим попытку позже.', 'info');
      autoScanErrorShown = true;
    }
    if (status) status.innerHTML = '<span class="status-dot"></span> Повторная попытка через 12 сек.';
    scheduleAutoScan(12000);
  } finally {
    autoScanInFlight = false;
  }
}

function scrollToKinshipCard(position = 'top') {
  const grid = document.getElementById('kinshipGrid');
  if (!grid) return;
  const cards = grid.querySelectorAll('.kinship-pair-card');
  const target = position === 'first' ? cards[0]
    : position === 'last' ? cards[cards.length - 1]
    : null;
  const top = target
    ? target.getBoundingClientRect().top + window.scrollY - 110
    : grid.getBoundingClientRect().top + window.scrollY - 100;
  window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

async function prefetchNextPage(currentData) {
  const nextPage = (currentData.page || 1) + 1;
  // The next page beyond totalPages is a scan action, not a normal page fetch.
  // Scanning here in the background caused a stale page-2 cache and made the
  // visible "Ещё тайтлы" button appear to do nothing.
  if (nextPage > (currentData.totalPages || 1)) return;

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

function groupPairsByAnime(pairs) {
  const groups = new Map();
  (pairs || []).forEach(pair => {
    const id = String(pair.animeId || pair.anime || pair.animeRu || 'unknown');
    if (!groups.has(id)) groups.set(id, { id: pair.animeId || '', name: pair.animeRu || pair.anime || 'Аниме', image: pair.animeImage || '', pairs: [] });
    groups.get(id).pairs.push(pair);
  });
  return [...groups.values()];
}

function renderGroupedPairsGrid(container, pairs) {
  const groups = groupPairsByAnime(pairs);
  if (!groups.length) return renderPairsGrid(container, pairs);
  let html = '';
  groups.forEach((group, index) => {
    const shown = group.pairs.slice(0, 5);
    html += `<section class="kinship-anime-group" data-group-anime="${String(group.id)}">
      <header class="kinship-group-header">
        <div class="kinship-group-title">${group.image ? `<img src="${normalizeImageUrl(group.image)}" ${imgFallbackAttr()} alt="Постер ${group.name}" loading="lazy" />` : '<span>🎬</span>'}
          <div><h3>${group.name}</h3><span class="kinship-group-count">${group.pairs.length} ${group.pairs.length === 1 ? 'семейная связь' : 'семейных связей'}</span></div></div>
        <div class="kinship-group-actions">${group.pairs.length > 5 ? `<button class="btn-submit kinship-show-all" type="button" data-anime-id="${group.id}" data-anime-name="${encodeURIComponent(group.name)}">Показать все связи · ${group.pairs.length}</button>` : ''}</div>
      </header><div class="kinship-group-cards" data-group-cards="${index}"></div>
      ${group.pairs.length > 5 ? `<p class="kinship-group-footnote">Показаны первые 5 связей. Остальные находятся внутри этой группы.</p>` : ''}
      </section>`;
  });
  container.innerHTML = html;
  groups.forEach((group, index) => {
    const target = container.querySelector(`[data-group-cards="${index}"]`);
    if (target) renderPairsGrid(target, group.pairs.slice(0, 5));
  });
  container.querySelectorAll('.kinship-show-all').forEach(btn => btn.addEventListener('click', async () => {
    const id = btn.dataset.animeId;
    if (!id) return;
    kinshipDetailAnime = { id, name: decodeURIComponent(btn.dataset.animeName || '') };
    kinshipDetailLoading = true;
    renderKinshipDetail(container);
    await refreshKinshipDetail();
  }));
}

async function refreshKinshipDetail() {
  if (!kinshipDetailAnime) return;
  const requestedAnimeId = String(kinshipDetailAnime.id);
  const query = { tag: state.kinship.tag, animeId: requestedAnimeId, search: state.kinship.search, sort: state.kinship.sort, page: 1, limit: 100 };
  const result = await api.getKinshipPairs(query);
  const allItems = [...(result.items || [])];
  const pages = Math.min(100, Number(result.totalPages || 1));
  for (let page = 2; page <= pages; page++) {
    if (!kinshipDetailAnime || String(kinshipDetailAnime.id) !== requestedAnimeId) return;
    const next = await api.getKinshipPairs({ ...query, page });
    allItems.push(...(next.items || []));
  }
  if (!kinshipDetailAnime || String(kinshipDetailAnime.id) !== requestedAnimeId) return;
  kinshipDetailPairs = allItems;
  kinshipDetailLoading = false;
  const grid = document.getElementById('kinshipGrid');
  if (grid && kinshipDetailAnime) renderKinshipDetail(grid);
}

function renderKinshipDetail(container) {
  if (!kinshipDetailAnime) return;
  const title = kinshipDetailAnime.name || 'Аниме';
  container.innerHTML = `<div class="kinship-detail-view">
    <div class="kinship-detail-toolbar"><button type="button" class="btn-submit kinship-back">← Назад</button>
      <div><h2>${title}</h2><span>${kinshipDetailLoading ? 'Загружаем полный список…' : `Все найденные связи: ${kinshipDetailPairs.length}`}</span></div>
      <span class="kinship-live-indicator"><i></i> Сканирование может продолжаться</span></div>
    <div class="kinship-detail-grid"></div></div>`;
  const back = container.querySelector('.kinship-back');
  back?.addEventListener('click', () => {
    kinshipDetailAnime = null; kinshipDetailPairs = []; kinshipDetailLoading = false;
    const data = window.__lastKinshipResponse;
    if (data) renderGroupedPairsGrid(container, data.items || []);
    else loadKinshipData();
  });
  const cards = container.querySelector('.kinship-detail-grid');
  if (cards && kinshipDetailPairs.length) renderPairsGrid(cards, kinshipDetailPairs);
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

    const shikiHref = Number(animeId) > 0
      ? `https://shikimori.io/animes/${animeId}`
      : (c1.id ? `https://shikimori.io/characters/${c1.id}` : 'https://shikimori.io');

    html += `
      <article class="kinship-pair-card ${theme}">
        <div class="pair-card-header">
          <button type="button" class="pair-anime-badge" data-anime-id="${animeId}" data-anime-name="${encodeURIComponent(animeRu)}" title="Открыть ветку персонажей этого аниме">
            <span>🎬</span>
            <span>${animeRu}</span>
          </button>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span class="pair-relation-pill">${relLabel}</span>
            <a href="${shikiHref}" target="_blank" rel="noopener noreferrer" class="pair-ext-link" title="Открыть на Shikimori" onclick="event.stopPropagation();">Shikimori ↗</a>
          </div>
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
            <a href="${shikiHref}" target="_blank" rel="noopener noreferrer" title="Открыть тайтл на Shikimori: ${animeRu}" onclick="event.stopPropagation();" style="display:inline-flex; text-decoration:none;">
              ${animeImg
                ? `<img class="divider-anime-poster" src="${animeImg}" ${imgFallbackAttr()} alt="${animeRu}" loading="lazy" />`
                : `<div class="divider-anime-placeholder">🎬</div>`
              }
            </a>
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
  const tagSelect = document.getElementById('kinshipTagSelect');
  if (!tagSelect) return;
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
    clans: '🏛️ Кланы и семьи',
    hentai: '🔞 Хентай / 18+'
  };
  tagSelect.querySelectorAll('option').forEach(opt => {
    const tag = opt.value;
    const base = baseLabels[tag];
    if (base && typeof counts[tag] === 'number') {
      opt.textContent = `${base} (${counts[tag]})`;
    }
  });
}

function populateAnimeFilterList(list) {
  if (!list || list.length === 0) return;
  latestAnimeList = list;
  const dropdown = document.getElementById('kinshipAnimeDropdown');
  if (dropdown && !dropdown.classList.contains('hidden')) {
    const q = document.getElementById('kinshipAnimeSearchInput')?.value?.trim() || '';
    if (!q) renderAnimeDropdownOptions(list);
  }
}

function renderAnimeDropdownOptions(list, noteText = '') {
  const optionsWrap = document.getElementById('kinshipAnimeOptions');
  if (!optionsWrap) return;

  const currentVal = String(state.kinship.animeId || 'all');
  let html = `
    <button type="button" class="anime-option-item ${currentVal === 'all' ? 'active' : ''}" data-val="all" data-label="🎬 Все тайтлы">
      <div class="anime-option-poster" style="display:flex; align-items:center; justify-content:center; font-size:1.1rem;">🎬</div>
      <div class="anime-option-meta">
        <span class="anime-option-title">Все тайтлы (${latestAnimeList.length || 100}+)</span>
        <span class="anime-option-sub">Показать связи по всем аниме</span>
      </div>
    </button>
  `;

  if (noteText) {
    html += `<div style="padding:6px 10px; font-size:0.78rem; color:var(--cyan-light);">${noteText}</div>`;
  }

  (list || []).slice(0, 40).forEach(item => {
    const val = item.id && item.id > 0 ? String(item.id) : (item.animeRu || item.anime);
    const title = item.animeRu || item.anime || 'Аниме';
    const imgUrl = item.animeImage ? normalizeImageUrl(item.animeImage) : (item.id > 0 ? normalizeImageUrl(`https://shikimori.io/system/animes/preview/${item.id}.jpg`) : '');
    const subParts = [];
    if (item.kind) subParts.push(item.kind);
    if (item.year) subParts.push(item.year);
    subParts.push(item.count > 0 ? `Связей: ${item.count}` : 'Сканировать по выбору');

    html += `
      <button type="button" class="anime-option-item ${currentVal === val ? 'active' : ''}" data-val="${val}" data-label="${encodeURIComponent(title)}" data-img="${imgUrl}">
        ${imgUrl
          ? `<img class="anime-option-poster" src="${imgUrl}" ${imgFallbackAttr()} alt="${title}" loading="lazy" />`
          : `<div class="anime-option-poster" style="display:flex; align-items:center; justify-content:center;">🎬</div>`
        }
        <div class="anime-option-meta">
          <span class="anime-option-title" title="${title}">${title}</span>
          <span class="anime-option-sub">${subParts.join(' · ')}</span>
        </div>
      </button>
    `;
  });

  if (!noteText && (!list || list.length === 0)) {
    html += `<div style="padding:12px; text-align:center; font-size:0.82rem; color:var(--text-muted);">Тайтлы не найдены. Попробуйте другое название.</div>`;
  }

  optionsWrap.innerHTML = html;

  optionsWrap.querySelectorAll('.anime-option-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-val') || 'all';
      const label = val === 'all' ? '🎬 Все тайтлы' : decodeURIComponent(btn.getAttribute('data-label') || '');
      const img = btn.getAttribute('data-img') || '';

      const triggerLabel = document.getElementById('kinshipAnimeTriggerLabel');
      if (triggerLabel) {
        triggerLabel.innerHTML = (val !== 'all' && img)
          ? `<span style="display:inline-flex; align-items:center; gap:7px; min-width:0;"><img src="${img}" class="anime-combobox-trigger-img" /> <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${label}</span></span>`
          : label;
      }

      document.getElementById('kinshipAnimeDropdown')?.classList.add('hidden');
      state.kinship.animeId = val;
      state.kinship.page = 1;
      clearPrefetchCache();
      loadKinshipData();
    });
  });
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
