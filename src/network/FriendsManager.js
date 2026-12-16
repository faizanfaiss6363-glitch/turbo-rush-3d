import { BackendClient } from './BackendClient.js';

const UID_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function validateUidInput(raw) {
  const clean = String(raw || '').trim().toUpperCase();
  if (!UID_REGEX.test(clean)) {
    return {
      ok: false,
      error: 'Enter a valid 8-character UID (uppercase letters and digits, excluding 0, O, 1, I).',
    };
  }
  return { ok: true, uid: clean };
}

export class FriendsManager {
  constructor(saveManager, onUpdate, onInviteReceived = null) {
    this.save = saveManager;
    this.onUpdate = onUpdate;
    this.onInviteReceived = onInviteReceived;
    this.friends = [];
    this.incomingRequests = [];
    this.outgoingRequests = [];
    this.blocked = [];
    this.incomingInvites = [];
    this.loading = false;
    this.error = '';
    this.lastNotice = '';
    this._pollTimer = null;
    this._seenInviteIds = new Set();
  }

  getToken() {
    return this.save.data.playerProfile?.sessionToken || '';
  }

  getMyUid() {
    return (this.save.data.playerProfile?.uid || '').trim().toUpperCase();
  }

  getMyUsername() {
    return (this.save.data.playerProfile?.displayName || '').trim();
  }

  getPendingCount() {
    return this.incomingRequests.length;
  }

  isFriendUid(uid) {
    const clean = String(uid || '').trim().toUpperCase();
    if (!clean) return false;
    return this.friends.some((f) => String(f.uid || '').toUpperCase() === clean);
  }

  isFriendUsername(username) {
    const clean = String(username || '').trim().toLowerCase();
    if (!clean) return false;
    return this.friends.some((f) => String(f.username || '').trim().toLowerCase() === clean);
  }

  startPolling(intervalMs = 20000) {
    this.stopPolling();
    this.refreshState();
    this._pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      this.refreshState(true);
    }, intervalMs);
  }

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  async refreshState(silent = false) {
    const token = this.getToken();
    if (!token) return { ok: false, error: 'Session not ready.' };

    if (!silent) {
      this.loading = true;
      this.error = '';
      this.onUpdate?.();
    }

    const res = await BackendClient.getFriendsState(token);
    this.loading = false;

    if (!res.ok) {
      if (!silent) {
        this.error = res.data?.error || res.error || 'Unable to load friends right now.';
      }
      this.onUpdate?.();
      return { ok: false, error: this.error };
    }

    const d = res.data || {};
    this.error = '';
    this.friends = Array.isArray(d.friends) ? d.friends : [];
    this.incomingRequests = Array.isArray(d.incomingRequests) ? d.incomingRequests : [];
    this.outgoingRequests = Array.isArray(d.outgoingRequests) ? d.outgoingRequests : [];
    this.blocked = Array.isArray(d.blocked) ? d.blocked : [];
    this.incomingInvites = Array.isArray(d.incomingInvites) ? d.incomingInvites : [];

    // Sync friend count into local save cache
    if (this.save.data.social) {
      this.save.data.social.friends = this.friends;
      this.save.save();
    }

    // Notify UI on newly arrived race invites
    for (const inv of this.incomingInvites) {
      if (inv?.id && !this._seenInviteIds.has(inv.id)) {
        this._seenInviteIds.add(inv.id);
        this.onInviteReceived?.(inv);
      }
    }

    this.onUpdate?.();
    return { ok: true };
  }

  async sendFriendRequest(rawUid) {
    const check = validateUidInput(rawUid);
    if (!check.ok) return check;

    const myUid = this.getMyUid();
    if (myUid && check.uid === myUid) {
      return { ok: false, error: "You can't add yourself" };
    }

    const token = this.getToken();
    if (!token) {
      return { ok: false, error: 'Connecting to server... please try again in a moment.' };
    }

    const res = await BackendClient.sendFriendRequest(token, check.uid);
    if (!res.ok) {
      return { ok: false, error: res.data?.error || res.error || 'Failed to send friend request.' };
    }

    this.lastNotice = res.data?.message || `Friend request sent to ${check.uid}.`;
    await this.refreshState(true);
    return { ok: true, notice: this.lastNotice };
  }

  async respondToFriendRequest(requestId, accept) {
    const token = this.getToken();
    if (!token) return { ok: false, error: 'Session not ready.' };

    const res = await BackendClient.respondFriendRequest(token, requestId, accept);
    if (!res.ok) {
      return { ok: false, error: res.data?.error || res.error || 'Could not update friend request.' };
    }

    this.lastNotice = accept ? 'Friend request accepted!' : 'Friend request declined.';
    await this.refreshState(true);
    return { ok: true, notice: this.lastNotice };
  }

  async cancelFriendRequest(requestId) {
    const token = this.getToken();
    if (!token) return { ok: false, error: 'Session not ready.' };

    const res = await BackendClient.cancelFriendRequest(token, requestId);
    if (!res.ok) {
      return { ok: false, error: res.data?.error || res.error || 'Could not cancel request.' };
    }

    this.lastNotice = 'Friend request canceled.';
    await this.refreshState(true);
    return { ok: true, notice: this.lastNotice };
  }

  async removeFriend(targetUid) {
    const token = this.getToken();
    if (!token) return { ok: false, error: 'Session not ready.' };

    const res = await BackendClient.removeFriend(token, targetUid);
    if (!res.ok) {
      return { ok: false, error: res.data?.error || res.error || 'Could not remove friend.' };
    }

    this.lastNotice = 'Friend removed.';
    await this.refreshState(true);
    return { ok: true, notice: this.lastNotice };
  }

  async blockPlayer(targetUid) {
    const token = this.getToken();
    if (!token) return { ok: false, error: 'Session not ready.' };

    const res = await BackendClient.blockPlayer(token, targetUid);
    if (!res.ok) {
      return { ok: false, error: res.data?.error || res.error || 'Could not block player.' };
    }

    this.lastNotice = 'Player blocked.';
    await this.refreshState(true);
    return { ok: true, notice: this.lastNotice };
  }

  async sendRaceInvite(targetUid, roomCode, trackId) {
    const token = this.getToken();
    if (!token) return { ok: false, error: 'Session not ready.' };

    const res = await BackendClient.sendOrRespondRaceInvite(token, {
      targetUid,
      roomCode,
      trackId,
    });
    if (!res.ok) {
      return { ok: false, error: res.data?.error || res.error || 'Failed to send race invite.' };
    }

    this.lastNotice = res.data?.message || 'Race invite sent!';
    this.onUpdate?.();
    return { ok: true, notice: this.lastNotice, invite: res.data?.invite };
  }

  async respondToRaceInvite(inviteId, accept) {
    const token = this.getToken();
    if (!token) return { ok: false, error: 'Session not ready.' };

    const res = await BackendClient.sendOrRespondRaceInvite(token, {
      action: 'respond',
      inviteId,
      accept,
    });
    if (!res.ok) {
      return { ok: false, error: res.data?.error || res.error || 'Could not respond to invite.' };
    }

    this.incomingInvites = this.incomingInvites.filter((i) => i.id !== inviteId);
    this.onUpdate?.();
    return { ok: true, invite: res.data?.invite };
  }
}
