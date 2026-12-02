// Modal Management Component
import { api, normalizeImageUrl, imgFallbackAttr } from '../api.js';
import { state } from '../state.js';
import { router } from '../router.js';
import { showToast } from './toast.js';

export function setupModals() {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllModals();
    }
  });

  setupModalBackdrop('charModal', 'closeCharModal');
  setupModalBackdrop('finderModal', 'closeFinderModal');
  setupModalBackdrop('favoritesModal', 'closeFavoritesModal');
}

function setupModalBackdrop(modalId, closeBtnId) {
  const modal = document.getElementById(modalId);
  const closeBtn = document.getElementById(closeBtnId);

  closeBtn?.addEventListener('click', () => {
    modal?.classList.add('hidden');
  });

  modal?.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
    }
  });
}

export function closeAllModals() {
  ['charModal', 'finderModal', 'favoritesModal'].forEach(id => {
    document.getElementById(id)?.classList.add('hidden');
  });
}

function formatBioText(raw = '') {
  if (!raw) return '<p style="color: var(--text-muted); font-style: italic;">Описание отсутствует.</p>';
  let safe = raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Convert BBCode [character=ID]Name[/character] into clickable buttons
  safe = safe.replace(/\[character=(\d+)\]([^\[]*)\[\/character\]/g, (_, id, name) => {
    return `<button type="button" class="bio-char-link" data-char-id="${id}">${name}</button>`;
  });

  // Convert [spoiler=...]...[/spoiler]
  safe = safe.replace(/\[spoiler[^\]]*\]([\s\S]*?)\[\/spoiler\]/gi, (_, content) => {
    return `<span class="spoiler-inline" title="Нажмите или включите спойлеры">${content}</span>`;
  });

  // Clean [url=...]text[/url]
  safe = safe.replace(/\[url=[^\]]*\]([^\[]*)\[\/url\]/gi, '$1');

  return safe
    .split(/\n{2,}/)
    .map(p => `<p style="margin-bottom: 10px;">${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

export async function openCharacterModal(charId) {
  const modal = document.getElementById('charModal');
  const container = document.getElementById('charModalContent');
  if (!modal || !container) return;

  modal.classList.remove('hidden');
  container.innerHTML = `
    <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding: 40px; gap: 16px;">
      <span class="spinner-small" style="width: 32px; height: 32px; border-width: 3px;"></span>
      <p style="color: var(--text-muted); font-size: 0.95rem;">Загрузка данных персонажа из Shikimori...</p>
    </div>
  `;

  try {
    const res = await api.getCharacter(charId);
    const char = res?.character || res;
    if (!char || !char.id) {
      container.innerHTML = `<p style="color: var(--pink-light);">Не удалось загрузить данные персонажа.</p>`;
      return;
    }

    const isFav = state.isFavorite(char.id);
    const imgUrl = normalizeImageUrl(char.image);
    const russianName = char.russian || char.name;
    const originalName = char.name && char.name !== russianName ? char.name : (char.japanese || '');
    const relatives = Array.isArray(char.relatives) ? char.relatives : [];
    const animes = Array.isArray(char.animes) ? char.animes.slice(0, 6) : [];
    const primaryAnime = animes[0] || null;

    container.innerHTML = `
      <div style="display: flex; gap: 24px; flex-wrap: wrap;">
        <div style="flex: 0 0 200px; max-width: 100%;">
          <img src="${imgUrl}" ${imgFallbackAttr()} alt="${russianName}" style="width: 100%; border-radius: var(--radius-md); border: 1px solid var(--border-light); box-shadow: var(--shadow-md);" />
          <button type="button" class="btn-submit" id="modalFavBtn" style="width: 100%; margin-top: 12px; justify-content: center; font-size: 0.85rem;">
            ${isFav ? '⭐ В избранном' : '☆ В избранное'}
          </button>
          <button type="button" class="btn-submit" id="modalGoTreeBtn" style="width: 100%; margin-top: 8px; justify-content: center; font-size: 0.85rem; background: linear-gradient(135deg, rgba(56,189,248,0.22), rgba(139,92,246,0.25)); border: 1px solid rgba(56,189,248,0.5);">
            🌳 На дерево связей
          </button>
          <a href="https://shikimori.io/characters/${char.id}" target="_blank" rel="noopener noreferrer" class="portal-card-link" style="display: block; text-align: center; margin-top: 12px; font-size: 0.8rem;">
            Открыть на Shikimori ↗
          </a>
        </div>
        <div style="flex: 1; min-width: 260px;">
          <h2 style="font-size: 1.55rem; font-weight: 800; margin-bottom: 4px; color: #fff;">${russianName}</h2>
          ${originalName ? `<p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 14px;">${originalName}</p>` : ''}

          ${relatives.length > 0 ? `
            <div style="margin-bottom: 16px;">
              <div style="font-size: 0.76rem; font-weight: 700; color: var(--gold-light); text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 8px;">👑 Родственные связи (${relatives.length})</div>
              <div class="modal-relatives-grid">
                ${relatives.map(r => `
                  <button type="button" class="modal-rel-chip" data-char-id="${r.id}">
                    <img src="${normalizeImageUrl(r.image)}" ${imgFallbackAttr()} alt="${r.russian}" />
                    <div>
                      <div class="modal-rel-name">${r.russian}</div>
                      <div class="modal-rel-role">${r.role || r.relationLabel}</div>
                    </div>
                  </button>
                `).join('')}
              </div>
            </div>
          ` : ''}

          ${animes.length > 0 ? `
            <div style="margin-bottom: 14px;">
              <div style="font-size: 0.76rem; font-weight: 700; color: var(--cyan-light); text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 8px;">🎬 Аниме с персонажем</div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                ${animes.map(a => `
                  <button type="button" class="quick-tag modal-anime-btn" data-anime-id="${a.id}" data-anime-name="${encodeURIComponent(a.russian || a.name)}">
                    🎬 ${a.russian || a.name}
                  </button>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <div style="max-height: 260px; overflow-y: auto; padding-right: 8px; color: var(--text-main); font-size: 0.9rem; line-height: 1.6;">
            ${formatBioText(char.description)}
          </div>
        </div>
      </div>
    `;

    document.getElementById('modalFavBtn')?.addEventListener('click', (e) => {
      const added = state.toggleFavorite(char);
      e.currentTarget.textContent = added ? '⭐ В избранном' : '☆ В избранное';
      showToast(added ? 'Добавлено в избранное' : 'Удалено из избранного', 'success');
    });

    document.getElementById('modalGoTreeBtn')?.addEventListener('click', () => {
      closeAllModals();
      if (primaryAnime?.id) {
        const title = primaryAnime.russian || primaryAnime.name || '';
        router.navigate(`tab=tree&id=${primaryAnime.id}&charId=${char.id}&title=${encodeURIComponent(title)}`);
      } else {
        router.navigate(`tab=finder`);
      }
    });

    container.querySelectorAll('.modal-rel-chip, .bio-char-link').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-char-id');
        if (targetId) openCharacterModal(targetId);
      });
    });

    container.querySelectorAll('.modal-anime-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const animeId = btn.getAttribute('data-anime-id');
        const animeName = decodeURIComponent(btn.getAttribute('data-anime-name') || '');
        closeAllModals();
        if (animeId) {
          router.navigate(`tab=tree&id=${animeId}&title=${encodeURIComponent(animeName)}`);
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<p style="color: var(--pink-light);">Ошибка при загрузке: ${err.message}</p>`;
  }
}
