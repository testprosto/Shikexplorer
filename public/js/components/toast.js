// Toast Notification Component

let toastTimeout = null;

export function showToast(message, type = 'info', duration = 3000) {
  const wrap = document.getElementById('statusWrap');
  const toast = document.getElementById('statusToast');
  if (!wrap || !toast) return;

  if (toastTimeout) {
    clearTimeout(toastTimeout);
  }

  const icons = {
    info: 'ℹ️',
    success: '✅',
    warning: '⚠️',
    error: '❌'
  };

  toast.className = `status-toast ${type}`;
  toast.innerHTML = `<span class="toast-icon">${icons[type] || '🔔'}</span><span>${message}</span>`;
  wrap.classList.remove('hidden');

  toastTimeout = setTimeout(() => {
    wrap.classList.add('hidden');
  }, duration);
}
