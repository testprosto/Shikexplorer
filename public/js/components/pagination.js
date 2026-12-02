// Pagination Component

export function renderPagination(container, currentPage, totalPages, onPageChange, opts = {}) {
  if (!container) return;
  const hasMoreScan = Boolean(opts.hasMoreScan);
  if (totalPages <= 1 && !hasMoreScan) {
    container.innerHTML = '';
    return;
  }

  const pages = getPaginationPages(currentPage, totalPages);
  const canGoNext = currentPage < totalPages || hasMoreScan;
  const nextLabel = (currentPage >= totalPages && hasMoreScan) ? 'Ещё тайтлы →' : '→';

  let html = `
    <span class="pagination-counter" style="color: var(--text-muted); font-size: 0.88rem; margin-right: 12px; font-weight: 600;">
      Стр. ${currentPage} из ${totalPages.toLocaleString('ru-RU')}${hasMoreScan ? '+' : ''}
    </span>
    <button type="button" class="pagination-btn prev-btn" ${currentPage <= 1 ? 'disabled' : ''} data-page="${currentPage - 1}">
      ←
    </button>
  `;

  for (const p of pages) {
    if (p === '...') {
      html += `<span class="pagination-dots" style="color: var(--text-muted); padding: 0 4px;">…</span>`;
    } else {
      const active = p === currentPage ? 'active' : '';
      html += `<button type="button" class="pagination-btn ${active}" data-page="${p}">${p}</button>`;
    }
  }

  html += `
    <button type="button" class="pagination-btn next-btn" ${!canGoNext ? 'disabled' : ''} data-page="${currentPage + 1}">
      ${nextLabel}
    </button>
  `;

  container.innerHTML = html;

  container.querySelectorAll('.pagination-btn:not([disabled])').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetPage = parseInt(btn.getAttribute('data-page'), 10);
      const maxAllowed = hasMoreScan ? totalPages + 1 : totalPages;
      if (targetPage && targetPage !== currentPage && targetPage >= 1 && targetPage <= maxAllowed) {
        onPageChange(targetPage);
      }
    });
  });
}

function getPaginationPages(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const pages = [];
  pages.push(1);

  if (current > 4) {
    pages.push('...');
  }

  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  for (let i = start; i <= end; i++) {
    pages.push(i);
  }

  if (current < total - 3) {
    pages.push('...');
  }

  pages.push(total);
  return pages;
}
