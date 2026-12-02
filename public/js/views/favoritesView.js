// Favorites View Controller
import { state } from '../state.js';
import { normalizeImageUrl, imgFallbackAttr } from '../api.js';
import { openCharacterModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

let initialized = false;

export function initFavoritesView() {
  if (initialized) return;
  initialized = true;

  state.on('favoritesChange', () => {
    renderFavorites();
  });
}

export function openFavoritesModal() {
  initFavoritesView();
  const modal = document.getElementById('favoritesModal');
  if (modal) {
    modal.classList.remove('hidden');
    renderFavorites();
  }
}

function renderFavorites() {
  const container = document.getElementById('favoritesList');
  if (!container) return;

  const items = state.favorites || [];

  if (items.length === 0) {
    container.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 40px 20px;">
        <div style="font-size: 2.2rem; margin-bottom: 10px;">⭐</div>
        <h4 style="font-size: 1.1rem; font-weight: 700; margin-bottom: 6px;">Закладок пока нет</h4>
        <p style="color: var(--text-muted); font-size: 0.88rem;">Нажмите звёздочку в карточке любого персонажа, чтобы сохранить его сюда.</p>
      </div>
    `;
    return;
  }

  let html = '';
  items.forEach(item => {
    const img = normalizeImageUrl(item.image);
    const russian = item.russian || item.name || 'Персонаж';

    html += `
      <article class="char-catalog-card" data-fav-id="${item.id}">
        <div class="char-img-wrap">
          <img src="${img}" ${imgFallbackAttr()} alt="${russian}" loading="lazy" />
          <button type="button" class="btn-clear remove-fav-btn" data-remove-id="${item.id}" style="position: absolute; top: 8px; right: 8px; background: rgba(0,0,0,0.75); width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff; border: 1px solid rgba(255,255,255,0.2);" title="Удалить из закладок">✕</button>
        </div>
        <div class="char-info">
          <h4 class="char-name-ru" title="${russian}">${russian}</h4>
        </div>
      </article>
    `;
  });

  container.innerHTML = html;

  container.querySelectorAll('.char-catalog-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.remove-fav-btn')) return;
      const id = card.getAttribute('data-fav-id');
      if (id) openCharacterModal(id);
    });
  });

  container.querySelectorAll('.remove-fav-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-remove-id');
      state.toggleFavorite({ id });
      showToast('Удалено из закладок', 'info');
    });
  });
}
