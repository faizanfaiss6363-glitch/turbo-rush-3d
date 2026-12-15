function getWorkerBaseUrl() {
  if (import.meta.env?.VITE_WORKER_API_URL) {
    return import.meta.env.VITE_WORKER_API_URL.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    return 'http://127.0.0.1:8787';
  }
  return '';
}

export function getWorkerWsUrl() {
  const httpBase = getWorkerBaseUrl();
  if (!httpBase) return '';
  return httpBase.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
}

async function apiFetch(path, options = {}) {
  const base = getWorkerBaseUrl();
  const url = base ? `${base}${path}` : `/.netlify/functions${path.replace('/api/', '/')}`;
  try {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: err.message || 'Network unavailable' } };
  }
}

export const BackendClient = {
  getWorkerBaseUrl,
  getWorkerWsUrl,

  async checkHealth() {
    return apiFetch('/api/health');
  },

  async googleSignIn(payload) {
    return apiFetch('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async registerDisplayName(username, country = 'US', sessionToken = '') {
    return apiFetch('/api/auth/username', {
      method: 'POST',
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      body: JSON.stringify({ username, country }),
    });
  },

  async saveCloudData(sessionToken, saveData) {
    return apiFetch('/api/profile/save', {
      method: 'POST',
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      body: JSON.stringify({ saveData }),
    });
  },

  async listRooms() {
    return apiFetch('/api/rooms');
  },

  async createRoom(sessionToken, payload) {
    return apiFetch('/api/rooms', {
      method: 'POST',
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      body: JSON.stringify(payload),
    });
  },

  async fetchLeaderboard(category = 'distance', country = '', search = '', page = 1, trackId = '') {
    const params = new URLSearchParams({ category, country, search, page: String(page), trackId });
    return apiFetch(`/api/leaderboard?${params.toString()}`);
  },

  async submitDistanceRecord(payload, sessionToken = '') {
    return apiFetch('/api/leaderboard/distance', {
      method: 'POST',
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      body: JSON.stringify(payload),
    });
  },

  async reportChat(sessionToken, payload) {
    return apiFetch('/api/chat/report', {
      method: 'POST',
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      body: JSON.stringify(payload),
    });
  },

  async adminRequest(adminToken, action, body = {}) {
    return apiFetch('/api/admin', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action, ...body }),
    });
  },
};
