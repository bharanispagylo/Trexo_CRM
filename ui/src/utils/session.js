/**
 * The signed-in user, kept separately for each browser tab.
 *
 * localStorage is shared by all tabs, so on its own a second login would change whose token the
 * first tab sends. Each tab therefore keeps its own copy in sessionStorage; localStorage holds
 * the most recent login, which newly opened tabs start from.
 */
const KEY = 'crm_user';
const SIGNED_OUT_KEY = 'crm_signed_out'; // This tab signed out, so it must not pick up another tab's login

const read = (storage) => {
  try {
    const saved = storage.getItem(KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    console.error('Error reading the saved login:', error);
    return null;
  }
};

export const getSessionUser = () => {
  const own = read(sessionStorage);
  if (own) return own;
  if (sessionStorage.getItem(SIGNED_OUT_KEY)) return null;
  const latest = read(localStorage);
  if (latest) sessionStorage.setItem(KEY, JSON.stringify(latest));
  return latest;
};

export const saveSessionUser = (user) => {
  const value = JSON.stringify(user);
  sessionStorage.removeItem(SIGNED_OUT_KEY);
  sessionStorage.setItem(KEY, value);
  localStorage.setItem(KEY, value);
};

export const clearSessionUser = () => {
  const own = read(sessionStorage);
  const latest = read(localStorage);
  sessionStorage.removeItem(KEY);
  sessionStorage.setItem(SIGNED_OUT_KEY, '1');
  // Leave another user's login alone
  if (!own || !latest || own.id === latest.id) localStorage.removeItem(KEY);
};

// Calls back when the same user signs out in another tab. Returns the unsubscribe function.
export const onSignedOutElsewhere = (callback) => {
  const handleStorage = (event) => {
    if (event.storageArea !== localStorage || event.key !== KEY || event.newValue || !event.oldValue) return;
    const own = read(sessionStorage);
    try {
      if (own && JSON.parse(event.oldValue).id === own.id) callback();
    } catch (_) {}
  };
  window.addEventListener('storage', handleStorage);
  return () => window.removeEventListener('storage', handleStorage);
};
