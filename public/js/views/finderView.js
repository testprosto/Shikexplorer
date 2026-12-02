// Relationship Finder View Controller
import { api } from '../api.js';

let initialized = false;

export function initFinderView() {
  if (initialized) return;
  initialized = true;

  const btnRun = document.getElementById('btnRunFinder');
  const inputA = document.getElementById('finderA');
  const inputB = document.getElementById('finderB');
  const resultContainer = document.getElementById('finderResult');

  btnRun?.addEventListener('click', async () => {
    const valA = inputA.value.trim();
    const valB = inputB.value.trim();

    if (!valA || !valB) {
      if (resultContainer) {
        resultContainer.innerHTML = `<p style="color: var(--accent-pink); font-size: 0.9rem;">Пожалуйста, укажите обоих персонажей для поиска связи.</p>`;
      }
      return;
    }

    resultContainer.innerHTML = `
      <div style="display:flex; align-items:center; gap: 10px; padding: 16px;">
        <span class="spinner-small"></span>
        <span style="font-size: 0.9rem; color: var(--text-muted);">Поиск пути в графе родственных связей...</span>
      </div>
    `;

    try {
      const data = await api.findKinship(valA, valB);
      if (data.found && data.path && data.path.length > 0) {
        let pathHtml = `
          <div style="padding: 16px; background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: var(--radius-md);">
            <div style="font-weight: 700; color: #10b981; margin-bottom: 8px;">✓ Связь найдена! Длина пути: ${data.path.length}</div>
            <div style="display: flex; flex-direction: column; gap: 8px; font-size: 0.9rem;">
        `;
        data.path.forEach((step, idx) => {
          pathHtml += `<div><strong>${idx + 1}.</strong> ${step}</div>`;
        });
        pathHtml += `</div></div>`;
        resultContainer.innerHTML = pathHtml;
      } else {
        resultContainer.innerHTML = `
          <div style="padding: 16px; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: var(--radius-md); font-size: 0.9rem; color: #f87171;">
            Прямая связь между «${valA}» и «${valB}» в текущем срезе не обнаружена.
          </div>
        `;
      }
    } catch (err) {
      resultContainer.innerHTML = `
        <div style="padding: 16px; color: var(--accent-pink); font-size: 0.9rem;">
          Ошибка поиска связи: ${err.message}
        </div>
      `;
    }
  });
}

export function openFinderModal() {
  initFinderView();
  const modal = document.getElementById('finderModal');
  if (modal) modal.classList.remove('hidden');
}
