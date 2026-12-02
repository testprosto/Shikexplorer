// Shikimori Explorer - Application Entry Point
import { state } from './state.js';
import { router } from './router.js';
import { setupModals } from './components/modal.js';
import { showToast } from './components/toast.js';
import { initHomeView } from './views/homeView.js';

document.addEventListener('DOMContentLoaded', () => {
  // 1. Setup Modals
  setupModals();

  // 2. Setup Topbar Toggles
  setupTopbarToggles();

  // 3. Setup Main Navigation Tabs
  setupNavigationTabs();

  // 4. Initialize Home Portal
  initHomeView();

  // 5. Start Hash Router
  router.start();

  console.log('[Shikimori Explorer] App initialized successfully with 100% Direct Live API.');
});

function setupTopbarToggles() {
  const btnSpoiler = document.getElementById('btnSpoilerToggle');
  const spoilerIcon = document.getElementById('spoilerIcon');
  const spoilerText = document.getElementById('spoilerText');

  const btnNsfw = document.getElementById('btnNsfwToggle');
  const nsfwIcon = document.getElementById('nsfwIcon');
  const nsfwText = document.getElementById('nsfwText');

  // Update initial UI state
  updateSpoilerUI(state.spoilers);
  updateNsfwUI(state.nsfw);

  btnSpoiler?.addEventListener('click', () => {
    const val = state.toggleSpoilers();
    updateSpoilerUI(val);
    showToast(val ? 'Спойлеры открыты' : 'Спойлеры скрыты', 'info');
  });

  btnNsfw?.addEventListener('click', () => {
    const val = state.toggleNsfw();
    updateNsfwUI(val);
    showToast(val ? '18+ контент разрешён' : '18+ контент скрыт', 'info');
  });

  function updateSpoilerUI(enabled) {
    if (spoilerIcon) spoilerIcon.textContent = enabled ? '👀' : '🙈';
    if (spoilerText) spoilerText.textContent = enabled ? 'Спойлеры: Открыты' : 'Спойлеры: Скрыты';
    document.body.classList.toggle('show-spoilers', enabled);
  }

  function updateNsfwUI(enabled) {
    if (nsfwIcon) nsfwIcon.textContent = enabled ? '🔞' : '🛡️';
    if (nsfwText) nsfwText.textContent = enabled ? '18+: Показан' : '18+: Размыто';
    document.body.classList.toggle('show-nsfw', enabled);
  }
}

function setupNavigationTabs() {
  document.querySelectorAll('.main-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      if (tab) {
        if (tab === 'finder' || tab === 'favorites') {
          router.navigate(`tab=${tab}`);
        } else {
          router.navigate(`tab=${tab}`);
        }
      }
    });
  });

  if (!document.getElementById('scrollTopBtn')) {
    const scrollBtn = document.createElement('button');
    scrollBtn.id = 'scrollTopBtn';
    scrollBtn.type = 'button';
    scrollBtn.className = 'scroll-top-btn';
    scrollBtn.title = 'Наверх';
    scrollBtn.textContent = '⬆';
    document.body.appendChild(scrollBtn);

    window.addEventListener('scroll', () => {
      scrollBtn.classList.toggle('visible', window.scrollY > 360);
    }, { passive: true });

    scrollBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
}
