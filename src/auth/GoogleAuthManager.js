const CLIENT_ID_STORAGE_KEY = 'turbo_rush_3d_google_client_id';
const ACTIVE_USER_KEY = 'turbo_rush_3d_active_google_user';

function decodeJwtPayload(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Invalid Google ID token format.');
  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(
    atob(base64)
      .split('')
      .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
      .join('')
  );
  return JSON.parse(json);
}

export class GoogleAuthManager {
  constructor(onAuthChanged) {
    this.onAuthChanged = onAuthChanged;
    this.user = this.loadStoredUser();
    this.gisLoaded = false;
  }

  getClientId() {
    let stored = '';
    try {
      stored = localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '';
    } catch {
      stored = '';
    }
    return (import.meta.env?.VITE_GOOGLE_CLIENT_ID || stored).trim();
  }

  setCustomClientId(clientId) {
    try {
      localStorage.setItem(CLIENT_ID_STORAGE_KEY, String(clientId || '').trim());
    } catch {
      // Ignore storage errors cleanly
    }
  }

  loadStoredUser() {
    try {
      const raw = localStorage.getItem(ACTIVE_USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  getAccountKey() {
    return this.user?.sub ? `google_${this.user.sub}` : 'guest';
  }

  async ensureGisScript() {
    if (this.gisLoaded || window.google?.accounts?.id) {
      this.gisLoaded = true;
      return true;
    }
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => {
        this.gisLoaded = true;
        resolve(true);
      };
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
  }

  isValidClientId(id) {
    return /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(String(id || '').trim());
  }

  async renderSignInButton(containerEl) {
    const clientId = this.getClientId();
    if (!clientId || !this.isValidClientId(clientId)) {
      containerEl.innerHTML = `
        <div class="car-tag" style="color:#fbbf24;">
          ${clientId ? 'Invalid Google OAuth Client ID format. It must look like <code>123456789-abc.apps.googleusercontent.com</code>.' : 'Google OAuth Client ID not configured.'}
          Create a <strong>Web application</strong> OAuth Client ID in Google Cloud Console and add <code>${window.location.origin}</code> to <strong>Authorized JavaScript origins</strong>.
        </div>
      `;
      return false;
    }

    const ok = await this.ensureGisScript();
    if (!ok || !window.google?.accounts?.id) {
      containerEl.innerHTML = '<div class="car-tag" style="color:#f87171;">Failed to load Google Identity Services script.</div>';
      return false;
    }

    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => {
        try {
          const payload = decodeJwtPayload(response.credential);
          this.user = {
            sub: payload.sub,
            name: payload.name || payload.email || 'Google Driver',
            email: payload.email || '',
            picture: payload.picture || '',
            credential: response.credential,
          };
          try {
            localStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(this.user));
          } catch {
            // Ignore storage errors
          }
          this.onAuthChanged?.(this.user);
        } catch (err) {
          console.error('Google Sign-In parse error:', err);
        }
      },
    });

    containerEl.innerHTML = '';
    window.google.accounts.id.renderButton(containerEl, {
      theme: 'filled_black',
      size: 'large',
      text: 'signin_with',
      shape: 'pill',
    });
    return true;
  }

  signOut() {
    this.user = null;
    try {
      localStorage.removeItem(ACTIVE_USER_KEY);
    } catch {
      // Ignore storage errors
    }
    try {
      window.google?.accounts?.id?.disableAutoSelect();
    } catch {
      // Ignore
    }
    this.onAuthChanged?.(null);
  }
}
