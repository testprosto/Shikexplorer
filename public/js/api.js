// Shikimori Explorer - Frontend API Client

class ApiClient {
  async fetchJson(url, options = {}) {
    try {
      const res = await fetch(url, options);
      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`HTTP ${res.status}: ${errorText || res.statusText}`);
      }
      return await res.json();
    } catch (err) {
      console.error(`[API Error] ${url}:`, err);
      throw err;
    }
  }

  // Kinship Pairs collection
  async getKinshipPairs({ tag = 'all', animeId = 'all', search = '', sort = 'default', page = 1, limit = 18, scanMore = false } = {}) {
    const params = new URLSearchParams({
      tag,
      anime: animeId,
      search,
      sort,
      page: String(page),
      limit: String(limit)
    });
    if (animeId && animeId !== 'all' && /^\d+$/.test(String(animeId))) {
      params.set('animeId', String(animeId));
    }
    if (scanMore) {
      params.set('scanMore', '1');
    }
    return this.fetchJson(`/api/kinship?${params.toString()}`);
  }

  // Kinship Live Scanner Status
  async getKinshipStatus() {
    return this.fetchJson('/api/kinship-status');
  }

  // Characters Catalog
  async getCharactersCatalog({ tag = 'all', page = 1, limit = 24, search = '', scanMore = false } = {}) {
    const params = new URLSearchParams({
      tag,
      page: String(page),
      limit: String(limit),
      search
    });
    if (scanMore) params.set('scanMore', '1');
    return this.fetchJson(`/api/characters-catalog?${params.toString()}`);
  }

  // Titles Catalog
  async getTitles({ page = 1, limit = 24, order = 'popularity', kind = 'all', search = '' } = {}) {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      order,
      kind,
      search
    });
    return this.fetchJson(`/api/titles?${params.toString()}`);
  }

  // Global Quick Search
  async search(query) {
    if (!query || !query.trim()) return { results: [] };
    const params = new URLSearchParams({ q: query.trim() });
    return this.fetchJson(`/api/search?${params.toString()}`);
  }

  // Single Anime Info
  async getAnime(animeId) {
    return this.fetchJson(`/api/anime?id=${encodeURIComponent(animeId)}`);
  }

  // Single Anime Roles & Graph Data
  async getAnimeRoles(animeId, opts = {}) {
    const params = new URLSearchParams({ id: String(animeId) });
    if (opts.withKinship) params.set('withKinship', '1');
    if (opts.charId) params.set('charId', String(opts.charId));
    return this.fetchJson(`/api/roles?${params.toString()}`);
  }

  // Single Character Info
  async getCharacter(charId) {
    return this.fetchJson(`/api/character?id=${encodeURIComponent(charId)}`);
  }

  // Relationship Finder between two characters
  async findKinship(fromName, toName) {
    const params = new URLSearchParams({
      from: fromName.trim(),
      to: toName.trim()
    });
    return this.fetchJson(`/api/shiki-find?${params.toString()}`);
  }
}

export function normalizeImageUrl(url) {
  if (!url) return 'https://shikimori.io/assets/globals/missing_original.jpg';
  if (typeof url === 'object') {
    url = url.original || url.preview || url.x96 || '';
  }
  if (!url) return 'https://shikimori.io/assets/globals/missing_original.jpg';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  if (url.startsWith('/')) return `https://shikimori.io${url}`;
  return `https://shikimori.io/${url}`;
}

export function imgFallbackAttr() {
  return `onerror="if(!this.dataset.proxied){this.dataset.proxied=1;this.src='/api/proxy-image?url='+encodeURIComponent(this.src);}else{this.onerror=null;this.src='https://shikimori.io/assets/globals/missing_original.jpg';}"`;
}

export const api = new ApiClient();
