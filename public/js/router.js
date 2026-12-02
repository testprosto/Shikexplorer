// Hash Router
import { state } from './state.js';
import { renderKinshipView } from './views/kinshipView.js';
import { renderCharactersView } from './views/charactersView.js';
import { renderTitlesView } from './views/titlesView.js';
import { renderTreeView } from './views/treeView.js';
import { openFinderModal } from './views/finderView.js';
import { openFavoritesModal } from './views/favoritesView.js';

class Router {
  constructor() {
    this.currentHash = '';
    window.addEventListener('hashchange', () => this.handleRoute());
  }

  parseHash() {
    const hash = window.location.hash.replace(/^#\/?/, '');
    const params = new URLSearchParams(hash);
    const tab = params.get('tab') || 'home';

    const obj = {};
    for (const [key, value] of params.entries()) {
      obj[key] = value;
    }
    obj.tab = tab;
    return obj;
  }

  navigate(query) {
    if (query.startsWith('#')) query = query.slice(1);
    window.location.hash = query;
  }

  setParams(newParams) {
    const current = this.parseHash();
    const updated = { ...current, ...newParams };
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(updated)) {
      if (v !== undefined && v !== null && v !== '') {
        sp.set(k, v);
      }
    }
    window.location.hash = sp.toString();
  }

  handleRoute() {
    const params = this.parseHash();
    const tab = params.tab;

    // Special modal tabs
    if (tab === 'finder') {
      openFinderModal();
      return;
    }
    if (tab === 'favorites') {
      openFavoritesModal();
      return;
    }

    state.setActiveTab(tab);

    // Update main tab navigation buttons active state
    document.querySelectorAll('.main-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });

    // Hide all main sections
    const sections = {
      home: document.getElementById('homeSection'),
      kinship: document.getElementById('kinshipSection'),
      characters: document.getElementById('charactersSection'),
      titles: document.getElementById('titlesSection'),
      tree: document.getElementById('treeSection')
    };

    for (const [secKey, el] of Object.entries(sections)) {
      if (el) {
        if (secKey === tab) {
          el.classList.remove('hidden');
        } else {
          el.classList.add('hidden');
        }
      }
    }

    // Scroll to top
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Render corresponding view
    switch (tab) {
      case 'home':
        break;
      case 'kinship':
        renderKinshipView(params);
        break;
      case 'characters':
        renderCharactersView(params);
        break;
      case 'titles':
        renderTitlesView(params);
        break;
      case 'tree':
        renderTreeView(params);
        break;
      default:
        break;
    }
  }

  start() {
    if (!window.location.hash) {
      window.location.hash = 'tab=home';
    } else {
      this.handleRoute();
    }
  }
}

export const router = new Router();
