/**
 * src/api/client.js
 * Connects the React frontend to the Express backend at localhost:5000
 */

const BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

const getHeaders = (customHeaders = {}) => {
  const headers = { ...customHeaders };
  try {
    const saved = localStorage.getItem('crm_user');
    const user = saved ? JSON.parse(saved) : null;
    if (user && user.id) {
      headers['x-user-id'] = user.id;
    }
    if (user && user.token) {
      headers['Authorization'] = `Bearer ${user.token}`;
    }
  } catch (error) {
    console.error('Error reading user from localStorage:', error);
  }
  return headers;
};

// In-flight GET request deduplication + short-lived client cache (auto-cleared on any mutation)
const pendingRequests = new Map();
const clientCache = new Map();
const CLIENT_CACHE_TTL_MS = 30000; // 30s across tab switches; cleared immediately on POST/PUT/DELETE

function notifyDataChanged(method, route) {
  pendingRequests.clear();
  clientCache.clear();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('crmDataChanged', { detail: { method, route } }));
  }
}

export const clearClientCache = (keyPrefix = null) => {
  if (!keyPrefix) {
    clientCache.clear();
  } else {
    for (const key of clientCache.keys()) {
      if (key.startsWith(keyPrefix)) {
        clientCache.delete(key);
      }
    }
  }
};

export const api = {
  clearCache: clearClientCache,

  async get(route, options = {}) {
    const bypassCache = options?.bypassCache === true || options?.fresh === true;
    if (!bypassCache && clientCache.has(route)) {
      const cached = clientCache.get(route);
      if (Date.now() - cached.time < CLIENT_CACHE_TTL_MS) {
        return cached.data;
      }
      clientCache.delete(route);
    }

    if (pendingRequests.has(route)) {
      return pendingRequests.get(route);
    }

    const requestPromise = (async () => {
      try {
        const separator = route.includes('?') ? '&' : '?';
        const res = await fetch(`${BASE_URL}${route}${separator}t=${Date.now()}`, {
          headers: getHeaders()
        });
        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.details || errorData.error || `GET ${route} failed: ${res.status}`);
        }
        const data = await res.json();
        clientCache.set(route, { data, time: Date.now() });
        return data;
      } finally {
        pendingRequests.delete(route);
      }
    })();

    pendingRequests.set(route, requestPromise);
    return requestPromise;
  },

  async post(route, body) {
    pendingRequests.clear();
    clientCache.clear();
    const res = await fetch(`${BASE_URL}${route}`, {
      method: 'POST',
      headers: getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.details || errorData.error || `POST ${route} failed: ${res.status}`);
    }
    const data = await res.json();
    notifyDataChanged('POST', route);
    return data;
  },

  async postForm(route, formData) {
    pendingRequests.clear();
    clientCache.clear();
    const res = await fetch(`${BASE_URL}${route}`, {
      method: 'POST',
      headers: getHeaders(),
      body: formData,
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.details || errorData.error || `POST ${route} failed: ${res.status}`);
    }
    const data = await res.json();
    notifyDataChanged('POST', route);
    return data;
  },

  async put(route, body) {
    pendingRequests.clear();
    clientCache.clear();
    const res = await fetch(`${BASE_URL}${route}`, {
      method: 'PUT',
      headers: getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.details || errorData.error || `PUT ${route} failed: ${res.status}`);
    }
    const data = await res.json();
    notifyDataChanged('PUT', route);
    return data;
  },

  async delete(route) {
    pendingRequests.clear();
    clientCache.clear();
    const res = await fetch(`${BASE_URL}${route}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.details || errorData.error || `DELETE ${route} failed: ${res.status}`);
    }
    const data = await res.json();
    notifyDataChanged('DELETE', route);
    return data;
  },
};
