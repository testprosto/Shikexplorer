// Home View Controller
import { api, normalizeImageUrl, imgFallbackAttr } from '../api.js';
import { router } from '../router.js';
import { openCharacterModal } from '../components/modal.js';

export function initHomeView() {
  const searchForm = document.getElementById('searchForm');
  const queryInput = document.getElementById('query');
  const clearBtn = document.getElementById('clearSearch');
  const suggestionsBox = document.getElementById('searchSuggestions');

  // Load live telemetry on home hero
  loadHomeStats();

  // Quick launch anime chips
  document.querySelectorAll('.quick-tag').forEach(tag => {
    tag.addEventListener('click', () => {
      const animeId = tag.getAttribute('data-anime-id');
      const animeName = tag.getAttribute('data-anime-name');
      if (animeId) {
        router.navigate(`tab=tree&id=${animeId}&title=${encodeURIComponent(animeName || '')}`);
      }
    });
  });

  // Category portal navigation cards
  document.querySelectorAll('.home-portal-card').forEach(card => {
    card.addEventListener('click', () => {
      const tab = card.getAttribute('data-goto-tab');
      const tag = card.getAttribute('data-goto-tag');
      if (tab) {
        if (tag) {
          router.navigate(`tab=${tab}&tag=${tag}`);
        } else {
          router.navigate(`tab=${tab}`);
        }
      }
    });
  });

  // Global search input handling with debounce
  let debounceTimeout = null;

  queryInput?.addEventListener('input', () => {
    const val = queryInput.value.trim();
    if (val) {
      clearBtn?.classList.remove('hidden');
    } else {
      clearBtn?.classList.add('hidden');
      suggestionsBox?.classList.add('hidden');
      return;
    }

    clearTimeout(debounceTimeout);
    debounceTimeout = setTimeout(async () => {
      if (val.length < 2) return;
      try {
        const { results } = await api.search(val);
        renderSuggestions(results, suggestionsBox);
      } catch (e) {
        console.error('Search error:', e);
      }
    }, 250);
  });

  clearBtn?.addEventListener('click', () => {
    queryInput.value = '';
    clearBtn.classList.add('hidden');
    suggestionsBox?.classList.add('hidden');
    queryInput.focus();
  });

  searchForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = queryInput.value.trim();
    if (!val) return;
    suggestionsBox?.classList.add('hidden');
    router.navigate(`tab=titles&search=${encodeURIComponent(val)}`);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
      e.preventDefault();
      queryInput?.focus();
    }
  });

  document.addEventListener('click', (e) => {
    if (!searchForm?.contains(e.target) && !suggestionsBox?.contains(e.target)) {
      suggestionsBox?.classList.add('hidden');
    }
  });
}

async function loadHomeStats() {
  const el = document.getElementById('homeLiveStats');
  if (!el) return;
  try {
    const s = await api.getKinshipStatus();
    if (!s) return;
    const pairsText = s.discoveredPairs ? `Найдено связей: <strong>${s.discoveredPairs}</strong>` : 'Идёт анализ связей...';
    const animeText = s.scannedAnimeCount ? `Проанализировано тайтлов: <strong>${s.scannedAnimeCount}</strong>` : '';
    el.innerHTML = `
      <span class="hero-stat-pill"><span class="status-dot"></span> ${pairsText}</span>
      ${animeText ? `<span class="hero-stat-pill">🎬 ${animeText}</span>` : ''}
      <span class="hero-stat-pill">🌐 База: <strong>36 000+</strong> аниме · <strong>80 000+</strong> персонажей</span>
    `;
  } catch (_) {}
}

function renderSuggestions(results, container) {
  if (!container || !results || results.length === 0) {
    if (container) container.classList.add('hidden');
    return;
  }

  let html = '';
  results.slice(0, 8).forEach(item => {
    const isAnime = item.type === 'anime';
    const icon = isAnime ? '🎬' : '👤';
    const typeLabel = isAnime ? 'Аниме' : 'Персонаж';
    const title = item.russian || item.name;
    const sub = item.name !== title ? item.name : (item.kind || '');
    const img = normalizeImageUrl(item.image);

    html += `
      <div class="suggestion-item" data-type="${item.type}" data-id="${item.id}" data-name="${encodeURIComponent(title)}">
        <img class="suggestion-thumb" src="${img}" ${imgFallbackAttr()} alt="${title}" />
        <div class="suggestion-info">
          <div class="suggestion-title">${title}</div>
          <div class="suggestion-sub">${icon} ${typeLabel}${sub ? ` · ${sub}` : ''}</div>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  container.classList.remove('hidden');

  container.querySelectorAll('.suggestion-item').forEach(el => {
    el.addEventListener('click', () => {
      const type = el.getAttribute('data-type');
      const id = el.getAttribute('data-id');
      const name = decodeURIComponent(el.getAttribute('data-name') || '');
      container.classList.add('hidden');

      if (type === 'anime') {
        router.navigate(`tab=tree&id=${id}&title=${encodeURIComponent(name)}`);
      } else {
        openCharacterModal(id);
      }
    });
  });
}
