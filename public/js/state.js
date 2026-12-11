// Shikimori Explorer - Reactive Application State

class AppState {
  constructor() {
    this.activeTab = 'home';
    this.spoilers = localStorage.getItem('shiki_spoilers') === 'true';
    this.nsfw = localStorage.getItem('shiki_nsfw') === 'true';
    
    // Favorites: set of favorite character objects or IDs
    try {
      this.favorites = JSON.parse(localStorage.getItem('shiki_favorites') || '[]');
    } catch {
      this.favorites = [];
    }

    // Kinship view state
    this.kinship = {
      tag: 'all',
      animeId: 'all',
      sort: 'default',
      search: '',
      page: 1,
      limit: 18,
      scanMode: localStorage.getItem('shiki_kinship_scan_mode') === 'auto' ? 'auto' : 'manual'
    };

    // Characters catalog state
    this.characters = {
      tag: 'all',
      search: '',
      page: 1,
      limit: 24
    };

    // Titles catalog state
    this.titles = {
      order: 'popularity',
      kind: 'all',
      search: '',
      page: 1,
      limit: 24
    };

    // Current anime in tree view
    this.currentTreeAnime = null;

    this.listeners = new Map();
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
    return () => {
      const arr = this.listeners.get(event) || [];
      const idx = arr.indexOf(callback);
      if (idx !== -1) arr.splice(idx, 1);
    };
  }

  emit(event, payload) {
    const arr = this.listeners.get(event);
    if (arr) {
      for (const cb of arr) {
        try {
          cb(payload);
        } catch (e) {
          console.error(`Error in event listener for ${event}:`, e);
        }
      }
    }
  }

  setActiveTab(tab) {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    this.emit('tabChange', tab);
  }

  toggleSpoilers() {
    this.spoilers = !this.spoilers;
    localStorage.setItem('shiki_spoilers', String(this.spoilers));
    this.emit('spoilersChange', this.spoilers);
    return this.spoilers;
  }

  toggleNsfw() {
    this.nsfw = !this.nsfw;
    localStorage.setItem('shiki_nsfw', String(this.nsfw));
    this.emit('nsfwChange', this.nsfw);
    return this.nsfw;
  }

  isFavorite(id) {
    return this.favorites.some(f => String(f.id) === String(id));
  }

  toggleFavorite(character) {
    if (!character || !character.id) return false;
    const exists = this.isFavorite(character.id);
    if (exists) {
      this.favorites = this.favorites.filter(f => String(f.id) !== String(character.id));
    } else {
      this.favorites.push({
        id: character.id,
        name: character.name || character.russian || 'Без имени',
        russian: character.russian || character.name,
        image: character.image?.original || character.image?.preview || character.poster || '',
        url: character.url || `https://shikimori.io/characters/${character.id}`
      });
    }
    localStorage.setItem('shiki_favorites', JSON.stringify(this.favorites));
    this.emit('favoritesChange', this.favorites);
    return !exists;
  }
}

export const state = new AppState();
