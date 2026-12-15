import { BackendClient } from './BackendClient.js';

const INVITE_TTL_MS = 60_000;

export class FriendsManager {
  constructor(saveManager, onUpdate) {
    this.save = saveManager;
    this.onUpdate = onUpdate;
    this.activeLobby = null; // { code, hostUsername, guestUsername, trackId, hostReady, guestReady, status }
    this.lastNotice = '';
    this.backendConfigured = false;
    this.channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('turbo_rush_3d_social') : null;

    if (this.channel) {
      this.channel.onmessage = (ev) => this.handleBroadcastMessage(ev.data);
    }
  }

  getMyUsername() {
    return (this.save.data.playerProfile?.displayName || '').trim();
  }

  validateUsernameInput(name) {
    const clean = String(name || '').trim();
    if (clean.includes('@')) {
      return { ok: false, error: 'Use an in-game username, never an email address.' };
    }
    if (!/^[a-zA-Z0-9_-]{3,24}$/.test(clean)) {
      return { ok: false, error: 'Username must be 3–24 characters (letters, numbers, _ or -).' };
    }
    return { ok: true, username: clean };
  }

  pruneExpiredInvites() {
    const now = Date.now();
    const invites = this.save.data.social.raceInvites || [];
    let changed = false;
    for (const inv of invites) {
      if (inv.status === 'pending' && now > inv.expiresAt) {
        inv.status = 'expired';
        changed = true;
        this.lastNotice = `Race request with ${inv.toUsername || inv.fromUsername} expired (no response).`;
      }
    }
    if (changed) {
      this.save.save();
      this.onUpdate?.();
    }
  }

  async searchAndSendFriendRequest(targetInput) {
    const myName = this.getMyUsername();
    if (!myName) {
      return { ok: false, error: 'Reserve your unique in-game username first before adding friends.' };
    }
    const check = this.validateUsernameInput(targetInput);
    if (!check.ok) return check;
    const targetUsername = check.username;
    if (targetUsername.toLowerCase() === myName.toLowerCase()) {
      return { ok: false, error: 'You cannot send a friend request to yourself.' };
    }

    const token = this.save.data.playerProfile?.sessionToken || '';
    const apiRes = await BackendClient.friendsRequest(token, 'send_friend_request', { targetUsername });
    if (apiRes.ok) {
      this.backendConfigured = true;
      this.lastNotice = `Friend request sent to ${targetUsername}.`;
      this.onUpdate?.();
      return { ok: true, notice: this.lastNotice };
    }

    // Store outgoing request in this account's save & broadcast for same-device multi-tab testing
    const req = {
      id: `fr_${Date.now()}`,
      fromUsername: myName,
      toUsername: targetUsername,
      status: 'pending',
      createdAt: Date.now(),
    };
    const existing = this.save.data.social.outgoingRequests.find(
      (r) => r.toUsername.toLowerCase() === targetUsername.toLowerCase() && r.status === 'pending'
    );
    if (!existing) {
      this.save.data.social.outgoingRequests.push(req);
      this.save.save();
    }
    this.channel?.postMessage({ type: 'FRIEND_REQ', ...req });

    const offlineNote =
      apiRes.status === 503 || apiRes.status === 404 || apiRes.status === 0
        ? ' (Local tab sync only — remote server unconfigured)'
        : '';
    this.lastNotice = `Friend request sent to ${targetUsername}${offlineNote}.`;
    this.onUpdate?.();
    return { ok: true, notice: this.lastNotice };
  }

  respondToFriendRequest(reqId, accept) {
    const myName = this.getMyUsername();
    const list = this.save.data.social.incomingRequests;
    const idx = list.findIndex((r) => r.id === reqId);
    if (idx === -1) return;
    const req = list[idx];
    list.splice(idx, 1);

    if (accept) {
      if (!this.save.data.social.friends.some((f) => f.username.toLowerCase() === req.fromUsername.toLowerCase())) {
        this.save.data.social.friends.push({
          username: req.fromUsername,
          status: 'online',
          addedAt: Date.now(),
        });
      }
      this.lastNotice = `Accepted friend request from ${req.fromUsername}.`;
      this.channel?.postMessage({ type: 'FRIEND_ACCEPTED', fromUsername: req.fromUsername, toUsername: myName });
    } else {
      this.lastNotice = `Declined friend request from ${req.fromUsername}.`;
      this.channel?.postMessage({ type: 'FRIEND_DECLINED', fromUsername: req.fromUsername, toUsername: myName });
    }
    this.save.save();
    this.onUpdate?.();
  }

  sendRaceInvite(friendUsername, trackId) {
    const myName = this.getMyUsername();
    if (!myName) return { ok: false, error: 'Set your in-game username first.' };

    const friend = this.save.data.social.friends.find((f) => f.username === friendUsername);
    if (!friend) return { ok: false, error: 'Player is not in your friends list.' };
    if (friend.status === 'offline') {
      this.lastNotice = `${friendUsername} is currently Offline.`;
      this.onUpdate?.();
      return { ok: false, error: this.lastNotice };
    }
    if (friend.status === 'in_race') {
      this.lastNotice = `${friendUsername} is already In a race.`;
      this.onUpdate?.();
      return { ok: false, error: this.lastNotice };
    }

    const invite = {
      id: `ri_${Date.now()}`,
      fromUsername: myName,
      toUsername: friendUsername,
      lobbyCode: `TR-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      trackId,
      status: 'pending',
      fromReady: false,
      toReady: false,
      expiresAt: Date.now() + INVITE_TTL_MS,
    };
    this.save.data.social.raceInvites.push(invite);
    this.save.save();
    this.channel?.postMessage({ type: 'RACE_INVITE', invite });
    this.lastNotice = `Race request sent to ${friendUsername} (expires in 60s).`;
    this.onUpdate?.();
    return { ok: true, invite };
  }

  respondToRaceInvite(inviteId, accept) {
    this.pruneExpiredInvites();
    const myName = this.getMyUsername();
    const inv = this.save.data.social.raceInvites.find((i) => i.id === inviteId);
    if (!inv || inv.status !== 'pending') {
      this.lastNotice = 'Race request is no longer active or has expired.';
      this.onUpdate?.();
      return;
    }

    if (accept) {
      inv.status = 'accepted';
      this.activeLobby = {
        id: inv.id,
        code: inv.lobbyCode,
        hostUsername: inv.fromUsername,
        guestUsername: myName,
        trackId: inv.trackId,
        hostReady: false,
        guestReady: false,
        status: 'waiting',
      };
      this.lastNotice = `Accepted race request from ${inv.fromUsername}! Joined lobby ${inv.lobbyCode}.`;
      this.channel?.postMessage({ type: 'RACE_ACCEPTED', invite: inv, lobby: this.activeLobby });
    } else {
      inv.status = 'declined';
      this.lastNotice = `Declined race request from ${inv.fromUsername}.`;
      this.channel?.postMessage({ type: 'RACE_DECLINED', invite: inv });
    }
    this.save.save();
    this.onUpdate?.();
  }

  toggleReady() {
    if (!this.activeLobby) return;
    const myName = this.getMyUsername();
    if (this.activeLobby.hostUsername === myName) {
      this.activeLobby.hostReady = !this.activeLobby.hostReady;
    } else if (this.activeLobby.guestUsername === myName) {
      this.activeLobby.guestReady = !this.activeLobby.guestReady;
    }
    this.channel?.postMessage({ type: 'LOBBY_READY', lobby: this.activeLobby });
    this.onUpdate?.();
  }

  leaveLobby() {
    if (!this.activeLobby) return;
    const myName = this.getMyUsername();
    this.channel?.postMessage({ type: 'LOBBY_LEFT', code: this.activeLobby.code, username: myName });
    this.activeLobby = null;
    this.lastNotice = 'Left race lobby.';
    this.onUpdate?.();
  }

  handleBroadcastMessage(msg) {
    if (!msg) return;
    const myName = this.getMyUsername();
    if (!myName) return;

    if (msg.type === 'FRIEND_REQ' && msg.toUsername?.toLowerCase() === myName.toLowerCase()) {
      if (!this.save.data.social.incomingRequests.some((r) => r.id === msg.id)) {
        this.save.data.social.incomingRequests.push(msg);
        this.save.save();
        this.lastNotice = `New friend request from ${msg.fromUsername}!`;
        this.onUpdate?.();
      }
    } else if (msg.type === 'FRIEND_ACCEPTED' && msg.fromUsername?.toLowerCase() === myName.toLowerCase()) {
      if (!this.save.data.social.friends.some((f) => f.username.toLowerCase() === msg.toUsername.toLowerCase())) {
        this.save.data.social.friends.push({ username: msg.toUsername, status: 'online', addedAt: Date.now() });
      }
      this.save.data.social.outgoingRequests = this.save.data.social.outgoingRequests.filter(
        (r) => r.toUsername.toLowerCase() !== msg.toUsername.toLowerCase()
      );
      this.save.save();
      this.lastNotice = `${msg.toUsername} accepted your friend request!`;
      this.onUpdate?.();
    } else if (msg.type === 'FRIEND_DECLINED' && msg.fromUsername?.toLowerCase() === myName.toLowerCase()) {
      this.save.data.social.outgoingRequests = this.save.data.social.outgoingRequests.filter(
        (r) => r.toUsername.toLowerCase() !== msg.toUsername.toLowerCase()
      );
      this.save.save();
      this.lastNotice = `${msg.toUsername} declined your friend request.`;
      this.onUpdate?.();
    } else if (msg.type === 'RACE_INVITE' && msg.invite?.toUsername?.toLowerCase() === myName.toLowerCase()) {
      this.save.data.social.raceInvites.push(msg.invite);
      this.save.save();
      this.lastNotice = `Incoming race request from ${msg.invite.fromUsername}!`;
      this.onUpdate?.();
    } else if (msg.type === 'RACE_ACCEPTED' && msg.invite?.fromUsername?.toLowerCase() === myName.toLowerCase()) {
      this.activeLobby = msg.lobby;
      this.lastNotice = `${msg.invite.toUsername} accepted your race request!`;
      this.onUpdate?.();
    } else if (msg.type === 'RACE_DECLINED' && msg.invite?.fromUsername?.toLowerCase() === myName.toLowerCase()) {
      this.lastNotice = `${msg.invite.toUsername} declined your race request.`;
      this.onUpdate?.();
    } else if (msg.type === 'LOBBY_READY' && this.activeLobby?.code === msg.lobby?.code) {
      this.activeLobby = msg.lobby;
      this.onUpdate?.();
    } else if (msg.type === 'LOBBY_LEFT' && this.activeLobby?.code === msg.code) {
      this.activeLobby = null;
      this.lastNotice = `${msg.username} disconnected from the race lobby.`;
      this.onUpdate?.();
    }
  }
}
