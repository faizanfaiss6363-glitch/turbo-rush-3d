import { CARS, TRACKS, UPGRADES, getCarById, getTrackById, getUpgradeCost } from '../data/catalog.js';
import { GRAPHICS_PRESETS, detectDefaultControlMode } from '../storage/SaveManager.js';
import { BackendClient, getWorkerWsUrl } from '../network/BackendClient.js';
import { FriendsManager, escapeHtml } from '../network/FriendsManager.js';
import { MultiplayerClient } from '../network/MultiplayerClient.js';

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const tenths = Math.floor((sec * 10) % 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

export class UIManager {
  constructor(saveManager, soundManager, authManager = null) {
    this.save = saveManager;
    this.sound = soundManager;
    this.auth = authManager;
    this.friends = new FriendsManager(
      saveManager,
      () => {
        this.updateFriendsBadges();
        if (this.screens.online?.classList.contains('active')) {
          this.renderOnlineLobby();
        }
        if (this.screens.friends?.classList.contains('active')) {
          this.renderFriendsScreen();
        }
        if (this.friends.lastNotice) {
          this.onToast(this.friends.lastNotice);
          this.friends.lastNotice = '';
        }
      },
      (invite) => this.showRaceInviteModal(invite)
    );
    this.activeFriendsTab = 'friends';
    this.viewingProfileUid = null;
    this.pendingInvite = null;
    this.pendingConfirmAction = null;
    this.engine = null;
    this.toastTimer = null;
    this.countdownTimer = null;
    this.lbCategory = 'distance';
    this.lbPage = 1;
    this.ownerToken = '';
    this.nextTrackId = null;
    this.roomChatMessages = [];
    this.currentRoomState = null;
    this.multiplayer = new MultiplayerClient(getWorkerWsUrl(), {
      onConnected: (code) => {
        this.onToast(`Connected to Room ${code}`);
        if (this.screens.online?.classList.contains('active')) this.renderOnlineLobby();
      },
      onRoomState: (msg) => {
        this.currentRoomState = msg;
        if (this.screens.online?.classList.contains('active')) this.renderOnlineLobby();
      },
      onRaceCountdown: (msg) => {
        if (msg.mode === 'openworld') {
          this.engine.startOpenWorld();
        } else {
          if (msg.trackId) this.save.setSelectedTrack(msg.trackId);
          this.engine.startRace('online');
        }
      },
      onChat: (msg) => {
        this.roomChatMessages.push(msg);
        if (this.roomChatMessages.length > 30) this.roomChatMessages.shift();
        if (this.screens.online?.classList.contains('active')) this.renderOnlineLobby();
      },
      onChatError: (err) => this.onToast(err, 'crash'),
      onRaceResults: (results) => {
        const top = results[0];
        if (top) this.onToast(`🏆 Winner: ${top.username} (${top.finish_time_sec}s)`);
      },
      onDisconnected: () => {
        if (this.screens.online?.classList.contains('active')) this.renderOnlineLobby();
      },
    });

    this.screens = {
      signin: document.getElementById('screen-signin'),
      menu: document.getElementById('screen-menu'),
      garage: document.getElementById('screen-garage'),
      events: document.getElementById('screen-events'),
      leaderboard: document.getElementById('screen-leaderboard'),
      online: document.getElementById('screen-online'),
      settings: document.getElementById('screen-settings'),
      account: document.getElementById('screen-account'),
      profile: document.getElementById('screen-profile'),
      friends: document.getElementById('screen-friends'),
      owner: document.getElementById('screen-owner'),
      pause: document.getElementById('screen-pause'),
      results: document.getElementById('screen-results'),
    };

    this.hud = document.getElementById('race-hud');
    this.openWorldHud = document.getElementById('openworld-hud');
    this.topbar = document.getElementById('menu-topbar');
    this.countdownOverlay = document.getElementById('countdown-overlay');
    this.countdownText = document.getElementById('countdown-text');

    this.bindUI();
    this.refreshMuteButtons();
    this.ensureServerSession();
  }

  attachEngine(engine) {
    this.engine = engine;
    this.engine.attachMultiplayer?.(this.multiplayer);
    const bar = document.getElementById('loading-bar-fill');
    const status = document.getElementById('loading-status');
    const screen = document.getElementById('loading-screen');
    if (bar) bar.style.width = '100%';
    if (status) status.textContent = 'Ready to race!';
    setTimeout(() => screen?.classList.add('done'), 220);
  }

  bindUI() {
    document.getElementById('btn-quick-race').addEventListener('click', () => {
      this.sound.ensureContext();
      this.engine.startRace('career');
    });

    document.getElementById('btn-distance-mode').addEventListener('click', () => {
      this.sound.ensureContext();
      this.engine.startDistanceMode();
    });

    document.getElementById('btn-open-garage').addEventListener('click', () => {
      this.renderGarage();
      this.showScreen('garage');
    });

    document.getElementById('btn-open-events').addEventListener('click', () => {
      this.renderTracks();
      this.showScreen('events');
    });

    document.getElementById('btn-open-leaderboard').addEventListener('click', () => {
      this.showScreen('leaderboard');
      this.refreshLeaderboard();
    });

    document.getElementById('btn-open-online').addEventListener('click', () => {
      this.renderOnlineLobby();
      this.showScreen('online');
    });

    document.getElementById('btn-open-world').addEventListener('click', () => {
      if (!this.save.isOpenWorldUnlocked()) {
        this.onToast('LOCKED: Complete Race 31 Grand Finale to unlock Open-World Mode!', 'crash');
        return;
      }
      this.sound.ensureContext();
      this.engine.startOpenWorld();
    });

    document.getElementById('btn-open-settings').addEventListener('click', () => {
      this.renderSettings();
      this.showScreen('settings');
    });

    document.getElementById('btn-open-account').addEventListener('click', () => {
      this.renderAccountScreen();
      this.showScreen('account');
    });

    const openProfile = () => {
      this.viewingProfileUid = null;
      this.renderProfileScreen();
      this.showScreen('profile');
    };
    document.getElementById('btn-open-profile')?.addEventListener('click', openProfile);
    document.getElementById('btn-menu-profile')?.addEventListener('click', openProfile);
    document.getElementById('btn-profile-back')?.addEventListener('click', () => {
      if (this.viewingProfileUid) {
        this.viewingProfileUid = null;
        this.openFriendsScreen();
      } else {
        this.showScreen('menu');
      }
    });

    const openFriends = () => this.openFriendsScreen();
    document.getElementById('btn-open-friends')?.addEventListener('click', openFriends);
    document.getElementById('btn-menu-friends')?.addEventListener('click', openFriends);
    document.getElementById('btn-friends-back')?.addEventListener('click', () => this.showScreen('menu'));

    document.querySelectorAll('#friends-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeFriendsTab = btn.dataset.friendsTab || 'friends';
        document.querySelectorAll('#friends-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.renderFriendsScreen();
      });
    });

    document.getElementById('btn-invite-join')?.addEventListener('click', async () => {
      const inv = this.pendingInvite;
      document.getElementById('race-invite-modal')?.classList.remove('active');
      if (!inv) return;
      this.pendingInvite = null;
      await this.friends.respondToRaceInvite(inv.id, true);
      const token = this.save.data.playerProfile?.sessionToken || '';
      if (token && inv.roomCode) {
        this.roomChatMessages = [];
        this.multiplayer.connect(inv.roomCode, token, this.save.data.selectedCarId);
        this.renderOnlineLobby();
        this.showScreen('online');
      }
    });

    document.getElementById('btn-invite-decline')?.addEventListener('click', async () => {
      const inv = this.pendingInvite;
      document.getElementById('race-invite-modal')?.classList.remove('active');
      this.pendingInvite = null;
      if (inv) await this.friends.respondToRaceInvite(inv.id, false);
    });

    document.getElementById('btn-friend-confirm-yes')?.addEventListener('click', async () => {
      const action = this.pendingConfirmAction;
      document.getElementById('friend-confirm-modal')?.classList.remove('active');
      this.pendingConfirmAction = null;
      if (action) await action();
    });

    document.getElementById('btn-friend-confirm-no')?.addEventListener('click', () => {
      document.getElementById('friend-confirm-modal')?.classList.remove('active');
      this.pendingConfirmAction = null;
    });

    document.getElementById('btn-photo-mode')?.addEventListener('click', () => this.capturePhotoMode());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyP' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        if (this.engine && this.engine.state !== 'menu') {
          this.capturePhotoMode();
        }
      }
    });

    document.getElementById('btn-garage-back').addEventListener('click', () => this.showScreen('menu'));
    document.getElementById('btn-events-back').addEventListener('click', () => this.showScreen('menu'));
    document.getElementById('btn-lb-back').addEventListener('click', () => this.showScreen('menu'));
    document.getElementById('btn-online-back').addEventListener('click', () => this.showScreen('menu'));
    document.getElementById('btn-settings-back').addEventListener('click', () => this.showScreen('menu'));
    document.getElementById('btn-account-back').addEventListener('click', () => this.showScreen('menu'));
    document.getElementById('btn-owner-back').addEventListener('click', () => this.showScreen('menu'));

    document.getElementById('btn-garage-race').addEventListener('click', () => {
      this.sound.ensureContext();
      this.engine.startRace('career');
    });

    document.getElementById('btn-reset-save').addEventListener('click', () => {
      if (confirm('Reset all career progress, credits, and unlocks?')) {
        this.save.reset();
        this.engine.loadPreviewWorld();
        this.renderGarage();
        this.refreshMenuSummary();
      }
    });

    // Leaderboard tabs & filters
    document.querySelectorAll('.lb-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.lb-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.lbCategory = btn.dataset.cat;
        this.refreshLeaderboard();
      });
    });
    document.getElementById('btn-lb-refresh').addEventListener('click', () => this.refreshLeaderboard());

    // Hidden Owner Portal access: Ctrl+Shift+O or #owner-portal hash
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyO') {
        e.preventDefault();
        this.renderOwnerPortal();
        this.showScreen('owner');
      }
    });
    if (window.location.hash === '#owner-portal') {
      setTimeout(() => {
        this.renderOwnerPortal();
        this.showScreen('owner');
      }, 150);
    }

    // Control mode toggles
    document.getElementById('btn-mode-pc').addEventListener('click', () => this.setControlMode('pc'));
    document.getElementById('btn-mode-mobile').addEventListener('click', () => this.setControlMode('mobile'));
    document.getElementById('btn-pause-mode').addEventListener('click', () => {
      const next = this.save.getControlMode() === 'pc' ? 'mobile' : 'pc';
      this.setControlMode(next);
    });
    document.getElementById('btn-pause-dual-mode').addEventListener('click', () => {
      this.save.setDualMode(!this.save.isDualMode());
      this.applyControlModeUI();
      this.engine?.applyGraphicsSettings();
    });

    document.getElementById('btn-camera-toggle').addEventListener('click', () => this.engine.toggleCamera());
    document.getElementById('btn-pause').addEventListener('click', () => this.engine.togglePause());
    document.getElementById('btn-ow-pause').addEventListener('click', () => this.engine.togglePause());
    document.getElementById('btn-ow-toggle-car').addEventListener('click', () => this.engine.openWorld?.toggleVehicleEntry());

    document.getElementById('btn-resume').addEventListener('click', () => this.engine.togglePause());
    document.getElementById('btn-pause-restart').addEventListener('click', () => {
      if (this.engine.gameMode === 'distance') this.engine.startDistanceMode();
      else if (this.engine.gameMode === 'openworld') this.engine.startOpenWorld();
      else this.engine.startRace('career');
    });
    document.getElementById('btn-pause-end-distance').addEventListener('click', () => {
      this.screens.pause.classList.remove('active');
      this.engine.finishDistanceRun();
    });
    document.getElementById('btn-pause-quit').addEventListener('click', () => this.engine.quitToMenu());

    document.getElementById('btn-results-next').addEventListener('click', () => {
      if (this.nextTrackId) {
        this.save.setSelectedTrack(this.nextTrackId);
        this.sound.ensureContext();
        this.engine.startRace('career');
      }
    });

    document.getElementById('btn-results-restart').addEventListener('click', () => {
      if (this.engine.gameMode === 'distance') this.engine.startDistanceMode();
      else this.engine.startRace('career');
    });
    document.getElementById('btn-results-garage').addEventListener('click', () => {
      this.engine.loadPreviewWorld();
      this.renderGarage();
      this.showScreen('garage');
    });
    document.getElementById('btn-results-menu').addEventListener('click', () => this.engine.quitToMenu());
    document.getElementById('btn-results-signin')?.addEventListener('click', () => {
      this.engine.loadPreviewWorld();
      this.renderAccountScreen();
      this.showScreen('account');
    });

    document.getElementById('btn-mute-menu').addEventListener('click', () => this.toggleMute());
    document.getElementById('btn-mute-hud').addEventListener('click', () => this.toggleMute());

    this.bindTouchControls();
  }

  bindTouchControls() {
    const buttons = document.querySelectorAll('#mobile-controls .touch-btn');
    buttons.forEach((btn) => {
      const action = btn.dataset.action;
      if (!action) return;
      const setActive = (active) => {
        btn.classList.toggle('pressed', active);
        this.engine?.setTouchAction(action, active);
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.sound.ensureContext();
        btn.setPointerCapture?.(e.pointerId);
        setActive(true);
      });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => {
        btn.addEventListener(ev, () => setActive(false));
      });
    });
  }

  clearTouchControls() {
    document.querySelectorAll('#mobile-controls .touch-btn.pressed').forEach((b) => b.classList.remove('pressed'));
  }

  setControlMode(mode) {
    this.save.setControlMode(mode);
    this.applyControlModeUI();
    this.engine?.applyGraphicsSettings();
  }

  applyControlModeUI() {
    const mode = this.save.getControlMode();
    const isMobile = mode === 'mobile';
    const isDual = this.save.isDualMode();
    document.body.classList.toggle('mode-mobile', isMobile);
    document.body.classList.toggle('mode-pc', !isMobile);
    document.body.classList.toggle('dual-mode', isDual);

    document.getElementById('btn-mode-pc').classList.toggle('active', !isMobile);
    document.getElementById('btn-mode-mobile').classList.toggle('active', isMobile);
    document.getElementById('controls-guide-pc').classList.toggle('hidden', isMobile);
    document.getElementById('controls-guide-mobile').classList.toggle('hidden', !isMobile);
    document.getElementById('mobile-controls').classList.toggle('hidden', !isMobile);

    const detected = detectDefaultControlMode() === 'mobile' ? 'Mobile' : 'PC';
    document.getElementById('menu-device-hint').textContent = this.save.isControlModeAuto()
      ? `Auto-detected: ${detected}`
      : `Selected: ${isMobile ? 'Mobile' : 'PC'}`;

    document.getElementById('btn-pause-mode').textContent = isMobile
      ? 'Controls: Mobile (Switch to PC)'
      : 'Controls: PC (Switch to Mobile)';
    const dualBtn = document.getElementById('btn-pause-dual-mode');
    if (dualBtn) {
      dualBtn.textContent = isDual ? 'Portrait Dual Mode: ON' : 'Portrait Dual Mode: OFF';
      dualBtn.classList.toggle('hidden', !isMobile);
    }

    const mobEl = document.getElementById('mobile-controls');
    if (mobEl) {
      mobEl.style.setProperty('--touch-scale', String(this.save.data.touchScale ?? 1.0));
      mobEl.style.setProperty('--touch-opacity', String(this.save.data.touchOpacity ?? 0.9));
    }
  }

  toggleMute() {
    const next = !this.save.data.muted;
    this.save.data.muted = next;
    this.save.save();
    this.sound.setMuted(next);
    this.refreshMuteButtons();
  }

  refreshMuteButtons() {
    const icon = this.save.data.muted ? '🔇' : '🔊';
    document.getElementById('btn-mute-menu').textContent = icon;
    document.getElementById('btn-mute-hud').textContent = icon;
  }

  showScreen(name) {
    document.body.classList.remove('in-gameplay');
    this.engine?.applyGraphicsSettings();
    Object.values(this.screens).forEach((el) => el?.classList.remove('active'));
    this.hud.classList.add('hidden');
    this.openWorldHud.classList.add('hidden');
    this.countdownOverlay.classList.add('hidden');
    this.topbar.classList.remove('hidden');

    if (this.screens[name]) {
      this.screens[name].classList.add('active');
    }
    this.refreshMenuSummary();
    this.applyControlModeUI();
  }

  refreshMenuSummary() {
    const car = getCarById(this.save.data.selectedCarId);
    const track = getTrackById(this.save.data.selectedTrackId);
    document.getElementById('menu-credits').textContent = this.save.data.credits.toLocaleString();
    document.getElementById('menu-selected-car').textContent = `${car.name} (${this.save.getCarCondition(car.id)}%)`;
    document.getElementById('menu-selected-track').textContent = `Lv.${track.level}: ${track.name}`;
    const acctEl = document.getElementById('topbar-account-name');
    if (acctEl) {
      acctEl.textContent = this.auth?.user?.name ? this.auth.user.name.split(' ')[0] : 'Guest';
    }

    const lvl = this.save.data.highestCompletedLevel || 0;
    const onlineBadge = document.getElementById('badge-online-lock');
    const onlineBar = document.getElementById('bar-online-prog');
    if (onlineBar) onlineBar.style.width = `${Math.min(100, Math.round((lvl / 15) * 100))}%`;
    if (this.save.isOnlineUnlocked()) {
      onlineBadge.textContent = '✓ UNLOCKED';
      onlineBadge.style.color = '#4ade80';
    } else {
      onlineBadge.textContent = `Unlocks at Lv.15 (${lvl}/15)`;
    }

    const owBadge = document.getElementById('badge-ow-lock');
    const owBar = document.getElementById('bar-ow-prog');
    if (owBar) owBar.style.width = `${Math.min(100, Math.round((lvl / 31) * 100))}%`;
    if (this.save.isOpenWorldUnlocked()) {
      owBadge.textContent = '✓ UNLOCKED';
      owBadge.style.color = '#4ade80';
    } else {
      owBadge.textContent = `Unlocks at Race 31 (${lvl}/31)`;
    }
  }

  async onAccountChanged(user) {
    if (user?.sub) {
      await this.save.restoreFromCloud();
    }
    this.sound.setMuted(this.save.data.muted);
    this.sound.setVolumes(this.save.data.audio);
    this.refreshMuteButtons();
    this.engine?.loadPreviewWorld();
    this.refreshMenuSummary();
    this.renderSignInScreen();
    if (this.screens.account?.classList.contains('active')) {
      this.renderAccountScreen();
    }
    if (!user) {
      this.showScreen('signin');
    }
    this.onToast(user ? `Signed in as ${user.email || user.name}` : 'Signed out — Google Sign-In required');
  }

  renderSignInScreen() {
    const body = document.getElementById('signin-gate-body');
    if (!body) return;
    const user = this.auth?.user;

    if (!user) {
      body.innerHTML = `
        <div id="signin-google-btn-wrap" style="display:flex;justify-content:center;margin:14px 0;"></div>
        <div class="car-tag" style="margin-top:8px;">Sign in with Google to continue.</div>
      `;
      const wrap = document.getElementById('signin-google-btn-wrap');
      this.auth?.renderSignInButton(wrap);
      return;
    }

    body.innerHTML = `
      <div class="settings-group" style="text-align:left;">
        <div class="summary-label">VERIFIED GOOGLE ACCOUNT</div>
        <strong style="font-size:1.05rem;">${user.email || user.name}</strong>
        <p class="car-tag">${user.name} • Account ID linked</p>
        <div id="signin-continue-status" class="car-tag">Click Continue to load your saved progress and enter the game.</div>
        <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap;">
          <button id="btn-signin-continue" class="btn btn-primary" style="flex:1;">Continue →</button>
          <button id="btn-signin-switch" class="btn btn-ghost btn-sm">Switch Account</button>
        </div>
      </div>
    `;

    document.getElementById('btn-signin-continue').addEventListener('click', async () => {
      const status = document.getElementById('signin-continue-status');
      const btn = document.getElementById('btn-signin-continue');
      btn.disabled = true;
      status.textContent = 'Loading your account & saved progress...';

      const authRes = await BackendClient.googleSignIn({
        credential: user.credential || '',
        googleSub: user.sub,
        email: user.email || '',
        name: user.name || '',
        guestSessionToken: this.save.data.playerProfile?.sessionToken || '',
      });

      let restored = false;
      if (authRes.ok && authRes.data?.sessionToken) {
        this.save.data.playerProfile.sessionToken = authRes.data.sessionToken;
        this.save.data.playerProfile.accountId = authRes.data.player?.id || user.sub;
        if (authRes.data.player?.uid) {
          this.save.data.playerProfile.uid = authRes.data.player.uid;
        }
        this.save.data.playerProfile.displayName = authRes.data.player?.username || this.save.data.playerProfile.displayName;
        if (authRes.data.player?.saveData && Object.keys(authRes.data.player.saveData).length > 0) {
          this.save.data = { ...this.save.data, ...authRes.data.player.saveData };
          restored = true;
        }
        this.save.save();
        this.friends.startPolling(20000);
      }

      if (!this.heartbeatTimer && user.sub) {
        this.heartbeatTimer = setInterval(() => {
          if (this.auth?.user?.sub) {
            BackendClient.sendHeartbeat(this.auth.user.sub, 'online');
          }
        }, 60_000);
      }

      this.engine?.loadPreviewWorld();
      this.refreshMenuSummary();
      this.showScreen('menu');
      this.onToast(restored ? 'Loaded your cloud save!' : 'Account ready — progress will autosave.');
    });

    document.getElementById('btn-signin-switch').addEventListener('click', () => {
      this.auth.signOut();
    });
  }

  renderAccountScreen() {
    const body = document.getElementById('account-body');
    const user = this.auth?.user;
    const clientId = this.auth?.getClientId() || '';
    const saveKey = this.save.getStorageKey();

    body.innerHTML = `
      <div class="settings-group">
        <h3>GOOGLE ACCOUNT SIGN-IN</h3>
        ${user ? `
          <div class="setting-row">
            <div>
              <strong>${user.name}</strong>
              <p class="car-tag">${user.email || 'Google Account Connected'}</p>
            </div>
            <button id="btn-google-signout" class="btn btn-danger-outline btn-sm">Sign Out</button>
          </div>
        ` : `
          <p class="car-tag">Sign in securely with Google OAuth (never asks for your Gmail password).</p>
          <div id="google-signin-btn-wrap" style="margin:8px 0;"></div>
        `}
        <div class="setting-row" style="margin-top:8px;">
          <span>Google OAuth Client ID</span>
          <div style="display:flex;gap:6px;">
            <input id="input-google-client-id" class="ui-input" value="${clientId}" placeholder="...apps.googleusercontent.com" />
            <button id="btn-save-client-id" class="btn btn-secondary btn-sm">Save ID</button>
          </div>
        </div>
      </div>

      <div class="settings-group">
        <h3>INDIVIDUAL SAVE &amp; LOAD</h3>
        <p class="car-tag">Active Save Slot: <code>${saveKey}</code></p>
        <p class="car-tag">Autosave runs automatically after races, upgrades, purchases, and settings changes.</p>
        <div id="save-status-msg" class="car-tag">${this.save.lastSavedAt ? `Last saved at ${this.save.lastSavedAt}` : 'Ready'}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <button id="btn-manual-save" class="btn btn-primary btn-sm">💾 Save Now</button>
          <button id="btn-manual-load" class="btn btn-secondary btn-sm">📂 Reload Saved Data</button>
        </div>
      </div>
    `;

    if (user) {
      document.getElementById('btn-google-signout').addEventListener('click', () => this.auth.signOut());
    } else {
      const wrap = document.getElementById('google-signin-btn-wrap');
      this.auth?.renderSignInButton(wrap);
    }

    document.getElementById('btn-save-client-id').addEventListener('click', () => {
      const val = document.getElementById('input-google-client-id').value.trim();
      this.auth?.setCustomClientId(val);
      this.renderAccountScreen();
    });

    document.getElementById('btn-manual-save').addEventListener('click', () => {
      const res = this.save.save();
      const msg = document.getElementById('save-status-msg');
      msg.textContent = res.ok ? `✓ Saved at ${res.timestamp}` : `✕ Save failed: ${res.error}`;
    });

    document.getElementById('btn-manual-load').addEventListener('click', () => {
      this.save.data = this.save.load();
      this.engine?.loadPreviewWorld();
      this.refreshMenuSummary();
      document.getElementById('save-status-msg').textContent = '✓ Save reloaded from account storage.';
    });
  }

  renderGarage() {
    this.refreshMenuSummary();
    const carList = document.getElementById('car-list');
    carList.innerHTML = '';

    CARS.forEach((car) => {
      const status = this.save.getCarUnlockStatus(car);
      const selected = this.save.data.selectedCarId === car.id;
      const cond = this.save.getCarCondition(car.id);
      const homeTrack = getTrackById(car.homeTrackId);

      const card = document.createElement('div');
      card.className = `car-card ${selected ? 'selected' : ''} ${!status.unlocked ? 'locked' : ''}`;
      const hex = '#' + this.save.getCarColor(car).toString(16).padStart(6, '0');

      const actionHtml = status.unlocked
        ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
             <button class="btn ${selected ? 'btn-primary' : 'btn-secondary'} btn-sm" data-select="${car.id}">${selected ? 'Selected' : 'Select'}</button>
             ${cond < 100 ? `<button class="btn btn-ghost btn-sm" data-repair="${car.id}">Repair (${(100 - cond) * 3} CR)</button>` : ''}
           </div>`
        : status.meetsMilestone
          ? `<button class="btn btn-primary btn-sm" data-buy="${car.id}">Unlock (${status.creditsReq} CR)</button>`
          : `<span class="badge-locked">Need ${status.wins}/${status.winsReq} wins on Lv.${homeTrack.level} & ${status.distKm}/${status.distReq}km</span>`;

      card.innerHTML = `
        <div class="car-card-top">
          <div class="car-title-row">
            <span class="car-swatch" style="background:${hex}"></span>
            <div>
              <strong>${car.name}</strong> <span style="font-size:0.75rem;color:#94a3b8;">${car.carClass}</span>
              <p class="car-tag">${car.tagline} • Home: Lv.${homeTrack.level}</p>
            </div>
          </div>
          ${actionHtml}
        </div>
        <div class="stat-bars">
          <div class="stat-row"><span>SPD</span><div class="stat-track"><div class="stat-fill" style="width:${car.ratings.speed}%"></div></div></div>
          <div class="stat-row"><span>ACC</span><div class="stat-track"><div class="stat-fill" style="width:${car.ratings.accel}%"></div></div></div>
          <div class="stat-row"><span>HND</span><div class="stat-track"><div class="stat-fill" style="width:${car.ratings.handling}%"></div></div></div>
          <div class="stat-row"><span>DUR</span><div class="stat-track"><div class="stat-fill" style="width:${car.ratings.durability}%"></div></div></div>
        </div>
      `;

      card.querySelector('[data-select]')?.addEventListener('click', () => {
        this.save.setSelectedCar(car.id);
        this.engine.loadPreviewWorld();
        this.renderGarage();
      });

      card.querySelector('[data-repair]')?.addEventListener('click', () => {
        const cost = (100 - cond) * 3;
        if (this.save.spendCredits(cost)) {
          this.save.setCarCondition(car.id, 100);
          this.renderGarage();
        }
      });

      card.querySelector('[data-buy]')?.addEventListener('click', () => {
        if (this.save.spendCredits(status.creditsReq)) {
          this.save.unlockCar(car.id);
          this.save.setSelectedCar(car.id);
          this.sound.playPurchase();
          this.engine.loadPreviewWorld();
          this.renderGarage();
        }
      });

      carList.appendChild(card);
    });

    const selectedCar = getCarById(this.save.data.selectedCarId);
    const upgradeList = document.getElementById('upgrade-list');
    upgradeList.innerHTML = '';
    UPGRADES.forEach((upg) => {
      const lvl = this.save.data.upgrades[upg.id] || 0;
      const maxed = lvl >= upg.maxLevel;
      const cost = getUpgradeCost(upg, lvl, selectedCar);
      const canAfford = this.save.data.credits >= cost;
      const shortfall = Math.max(0, cost - this.save.data.credits);

      const row = document.createElement('div');
      row.className = 'upgrade-card';
      row.innerHTML = `
        <div>
          <strong>${upg.name} <span class="lvl-pill">Lv.${lvl}/${upg.maxLevel}</span></strong>
          <p class="car-tag">${upg.description}</p>
          ${!maxed && !canAfford ? `<p class="car-tag" style="color:#fca5a5;">Need ${shortfall.toLocaleString()} more CR</p>` : ''}
        </div>
        <button class="btn ${maxed ? 'btn-ghost' : canAfford ? 'btn-primary' : 'btn-secondary'} btn-sm" ${maxed || !canAfford ? 'disabled' : ''}>
          ${maxed ? 'MAXED' : canAfford ? `Upgrade (${cost.toLocaleString()} CR)` : `Need ${cost.toLocaleString()} CR`}
        </button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        if (!maxed && this.save.spendCredits(cost)) {
          this.save.data.upgrades[upg.id] = lvl + 1;
          this.save.save();
          this.sound.playPurchase();
          this.engine.loadPreviewWorld();
          this.renderGarage();
        }
      });
      upgradeList.appendChild(row);
    });
  }

  renderTracks() {
    const trackList = document.getElementById('track-list');
    trackList.innerHTML = '';

    TRACKS.forEach((t) => {
      const unlocked = this.save.isTrackUnlocked(t.level);
      const selected = this.save.data.selectedTrackId === t.id;
      const best = this.save.data.bestTimes[t.id];
      const wins = this.save.getTrackWins(t.id);
      const sigCar = t.signatureCarId ? getCarById(t.signatureCarId).name : 'Any Top Hypercar';

      const card = document.createElement('div');
      card.className = `track-card ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}`;
      card.innerHTML = `
        <div class="track-banner" style="background:${t.bannerGradient}"></div>
        <div class="track-body">
          <div class="track-head">
            <div>
              <h3>Lv.${t.level}: ${t.name} ${t.isFinale ? '🏆 FINALE' : ''}</h3>
              <p class="car-tag">${t.subtitle}</p>
            </div>
            <button class="btn ${selected ? 'btn-primary' : 'btn-secondary'} btn-sm" ${!unlocked ? 'disabled' : ''}>
              ${!unlocked ? `🔒 Win Lv.${t.level - 1}` : selected ? 'Selected' : 'Select'}
            </button>
          </div>
          <div class="track-meta">
            <span>🌤️ ${t.weather.replace('_', ' ')} (${t.timeOfDay})</span>
            <span>🔄 ${t.laps} Laps</span>
            <span>🏎️ Sig: ${sigCar}</span>
            <span>🏆 1st: ${t.prizes[0]} CR</span>
            <span>✅ Wins: ${wins}</span>
            <span>⏱️ ${best != null ? formatTime(best) : '--:--.-'}</span>
          </div>
        </div>
      `;

      if (unlocked) {
        card.querySelector('button').addEventListener('click', () => {
          this.save.setSelectedTrack(t.id);
          this.engine.loadPreviewWorld();
          this.renderTracks();
        });
      }
      trackList.appendChild(card);
    });
  }

  async refreshLeaderboard() {
    const wrap = document.getElementById('lb-table-wrap');
    const statusText = document.getElementById('lb-status-text');
    const summary = document.getElementById('lb-personal-summary');
    const ds = this.save.data.distanceStats;

    summary.innerHTML = `
      <div class="summary-tile"><span class="summary-label">YOUR BEST DISTANCE</span><strong>${ds.bestKm} km</strong></div>
      <div class="summary-tile"><span class="summary-label">YOUR BEST SCORE</span><strong>${ds.bestScore.toLocaleString()}</strong></div>
      <div class="summary-tile"><span class="summary-label">TOTAL DRIVEN</span><strong>${ds.totalKm} km</strong></div>
    `;

    wrap.innerHTML = '<div class="lb-empty">Loading global rankings...</div>';
    const search = document.getElementById('lb-search').value.trim();
    const country = document.getElementById('lb-country').value;
    const res = await BackendClient.fetchLeaderboard(
      this.lbCategory,
      country,
      search,
      this.lbPage,
      this.save.data.selectedTrackId
    );

    if (!res.ok || !res.data?.live) {
      statusText.textContent = 'Offline / Worker API not connected — showing real server status (no fake players).';
      wrap.innerHTML = `
        <div class="lb-empty">
          <strong>Global Leaderboard Server Not Connected</strong><br/>
          ${res.data?.error || res.data?.message || 'Deploy the Cloudflare Worker + D1 database (wrangler deploy) and set VITE_WORKER_API_URL.'}
        </div>
      `;
      return;
    }

    const records = res.data.records || [];
    statusText.textContent = `Live Global Rankings — Page ${this.lbPage} (Server Validated)`;
    if (records.length === 0) {
      wrap.innerHTML = '<div class="lb-empty">No real verified records submitted yet for this category.</div>';
      return;
    }

    const headerMap = {
      distance: '<tr><th>Rank</th><th>Driver</th><th>Country</th><th>Distance</th><th>Score</th><th>Car</th></tr>',
      best_times: '<tr><th>Rank</th><th>Driver</th><th>Country</th><th>Best Time</th><th>Car</th><th>Track</th></tr>',
      wins: '<tr><th>Rank</th><th>Driver</th><th>Country</th><th>Wins</th><th>Races</th><th>XP</th></tr>',
      xp: '<tr><th>Rank</th><th>Driver</th><th>Country</th><th>XP</th><th>Wins</th><th>Races</th></tr>',
      overall: '<tr><th>Rank</th><th>Driver</th><th>Country</th><th>Rating</th><th>Wins</th><th>Best Dist</th></tr>',
    };

    wrap.innerHTML = `
      <table class="lb-table">
        <thead>${headerMap[this.lbCategory] || headerMap.distance}</thead>
        <tbody>
          ${records.map((r, i) => {
            const rankNum = (this.lbPage - 1) * 20 + i + 1;
            const badge = rankNum === 1 ? '🥇' : rankNum === 2 ? '🥈' : rankNum === 3 ? '🥉' : `#${rankNum}`;
            const rawName = r.username || r.display_name || 'Racer';
            const isFriend = this.friends.isFriendUsername(rawName);
            const nameHtml = `${escapeHtml(rawName)}${isFriend ? '<span class="friend-marker">🤝 Friend</span>' : ''}`;
            const country = escapeHtml(r.country || 'US');
            const carId = escapeHtml(r.car_id || '');
            const trackId = escapeHtml(r.track_id || '');
            if (this.lbCategory === 'best_times') {
              return `<tr><td>${badge}</td><td>${nameHtml}</td><td>${country}</td><td>${formatTime(r.best_time_sec)}</td><td>${carId}</td><td>${trackId}</td></tr>`;
            }
            if (this.lbCategory === 'wins') {
              return `<tr><td>${badge}</td><td>${nameHtml}</td><td>${country}</td><td>${r.wins}</td><td>${r.races_completed}</td><td>${r.xp}</td></tr>`;
            }
            if (this.lbCategory === 'xp') {
              return `<tr><td>${badge}</td><td>${nameHtml}</td><td>${country}</td><td>${r.xp}</td><td>${r.wins}</td><td>${r.races_completed}</td></tr>`;
            }
            if (this.lbCategory === 'overall') {
              return `<tr><td>${badge}</td><td>${nameHtml}</td><td>${country}</td><td>${r.overall_rating}</td><td>${r.wins}</td><td>${r.best_distance_km} km</td></tr>`;
            }
            return `<tr><td>${badge}</td><td>${nameHtml}</td><td>${country}</td><td>${r.distance_km} km</td><td>${r.score}</td><td>${carId}</td></tr>`;
          }).join('')}
        </tbody>
      </table>
      <div style="display:flex;justify-content:space-between;margin-top:8px;">
        <button id="btn-lb-prev" class="btn btn-ghost btn-sm" ${this.lbPage <= 1 ? 'disabled' : ''}>← Prev</button>
        <button id="btn-lb-next" class="btn btn-ghost btn-sm" ${records.length < 20 ? 'disabled' : ''}>Next →</button>
      </div>
    `;
    document.getElementById('btn-lb-prev')?.addEventListener('click', () => {
      if (this.lbPage > 1) {
        this.lbPage -= 1;
        this.refreshLeaderboard();
      }
    });
    document.getElementById('btn-lb-next')?.addEventListener('click', () => {
      this.lbPage += 1;
      this.refreshLeaderboard();
    });
  }

  renderOnlineLobby() {
    const body = document.getElementById('online-body');
    if (!this.save.isOnlineUnlocked()) {
      body.innerHTML = `
        <div class="lb-empty">
          <h3>🔒 Online Racing Locked</h3>
          <p>Complete Career Level 15 (Prism Grand Circuit) to unlock Online Multiplayer.</p>
          <p>Progress: <strong>${this.save.data.highestCompletedLevel} / 15</strong></p>
        </div>
      `;
      return;
    }

    const profile = this.save.data.playerProfile;
    const friendsList = this.friends.friends || [];
    const pendingRequests = this.friends.incomingRequests || [];

    body.innerHTML = `
      <div class="garage-grid">
        <div class="settings-group">
          <h3>CLOUDFLARE MULTIPLAYER ROOMS (WSS)</h3>
          <div class="setting-row">
            <label>In-Game Username</label>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <input id="online-name-input" class="ui-input" value="${escapeHtml(profile.displayName || '')}" placeholder="DriverName" />
              <button id="btn-register-name" class="btn btn-secondary btn-sm">Set Username</button>
            </div>
          </div>
          <div id="online-status-msg" class="car-tag">${escapeHtml(this.friends.lastNotice || 'Real-time WSS rooms via Cloudflare Durable Objects.')}</div>

          ${this.multiplayer.connected && this.currentRoomState ? `
            <div class="owner-card" style="margin-top:8px;border-color:#22d3ee;">
              <strong>ROOM ${escapeHtml(this.currentRoomState.room.code)} (${escapeHtml(this.currentRoomState.room.mode.toUpperCase())})</strong>
              <p class="car-tag">${escapeHtml(this.currentRoomState.room.name)} • ${this.currentRoomState.players.length}/5 Players</p>
              <div style="margin:6px 0;">
                ${this.currentRoomState.players.map((p) => `
                  <div class="car-tag">• <strong>${escapeHtml(p.username)}</strong>${this.friends.isFriendUsername(p.username) ? '<span class="friend-marker">🤝 Friend</span>' : ''} ${p.ready ? '✅ Ready' : '⏳ Waiting'}</div>
                `).join('')}
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button id="btn-ws-ready" class="btn btn-secondary btn-sm">Toggle Ready</button>
                ${this.currentRoomState.room.hostPlayerId === profile.accountId ? `<button id="btn-ws-start" class="btn btn-primary btn-sm">🏁 Start Race</button>` : ''}
                <button id="btn-ws-leave" class="btn btn-danger-outline btn-sm">Leave Room</button>
              </div>
              <div style="margin-top:8px;border-top:1px solid rgba(255,255,255,0.1);padding-top:6px;">
                <div style="max-height:90px;overflow-y:auto;font-size:0.78rem;margin-bottom:6px;">
                  ${this.roomChatMessages.length === 0 ? '<span class="car-tag">Room chat ready...</span>' : this.roomChatMessages.map((m) => `<div><strong>${escapeHtml(m.from)}:</strong> ${escapeHtml(m.text)}</div>`).join('')}
                </div>
                <div style="display:flex;gap:6px;">
                  <input id="ws-chat-input" class="ui-input" style="flex:1;" maxlength="200" placeholder="Type message..." />
                  <button id="btn-ws-chat-send" class="btn btn-secondary btn-sm">Send</button>
                </div>
              </div>
            </div>
          ` : `
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
              <button id="btn-online-public" class="btn btn-primary btn-sm">🌐 Create Public Room</button>
              <button id="btn-online-private" class="btn btn-secondary btn-sm">🔑 Create Private Room</button>
            </div>
            <div style="display:flex;gap:6px;margin-top:8px;">
              <input id="join-room-code" class="ui-input" style="max-width:130px;text-transform:uppercase;" placeholder="ROOM CODE" />
              <button id="btn-join-room-code" class="btn btn-secondary btn-sm">Join Code</button>
              <button id="btn-refresh-rooms" class="btn btn-ghost btn-sm">↻ Public Rooms</button>
            </div>
            <div id="public-rooms-list" class="car-tag" style="margin-top:6px;">Click "↻ Public Rooms" to browse active rooms.</div>
          `}
        </div>

        <div class="settings-group">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <h3>FRIENDS (${friendsList.length})</h3>
            <button id="btn-online-open-friends" class="btn btn-secondary btn-sm">👥 Manage Friends ${pendingRequests.length > 0 ? `(${pendingRequests.length})` : ''}</button>
          </div>
          <p class="car-tag">Your UID: <strong>${escapeHtml(profile.uid || 'Connecting...')}</strong></p>
          ${friendsList.length === 0 ? '<p class="car-tag">No friends yet. Open Manage Friends to add by UID!</p>' : friendsList.map((f) => `
            <div class="setting-row" style="margin-top:6px;">
              <span>
                <span class="status-dot ${escapeHtml(f.status || 'offline')}"></span>
                <strong>${escapeHtml(f.username)}</strong>
                <span class="lock-tag">Lv.${f.level || 1}</span>
              </span>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${f.currentRoomCode ? `<button class="btn btn-primary btn-sm" data-join-friend-room="${escapeHtml(f.currentRoomCode)}">🚀 Join Lobby</button>` : ''}
                <button class="btn btn-secondary btn-sm" data-invite-friend-uid="${escapeHtml(f.uid)}" ${f.status === 'offline' ? 'disabled' : ''}>🏁 Invite</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    document.getElementById('btn-register-name').addEventListener('click', async () => {
      const name = document.getElementById('online-name-input').value.trim();
      const msg = document.getElementById('online-status-msg');
      const res = await BackendClient.updateUsername(profile.sessionToken || '', name, profile.country || 'US');
      if (!res.ok) {
        msg.textContent = res.error || 'Could not update username.';
        return;
      }
      this.save.data.playerProfile.displayName = res.data?.username || name;
      this.save.save();
      this.refreshMenuSummary();
      msg.textContent = `Username "${this.save.data.playerProfile.displayName}" saved!`;
    });

    document.getElementById('btn-online-open-friends')?.addEventListener('click', () => this.openFriendsScreen());

    body.querySelectorAll('[data-join-friend-room]').forEach((b) => {
      b.addEventListener('click', () => {
        const code = b.dataset.joinFriendRoom;
        if (!profile.sessionToken) return;
        this.roomChatMessages = [];
        this.multiplayer.connect(code, profile.sessionToken, this.save.data.selectedCarId);
      });
    });

    body.querySelectorAll('[data-invite-friend-uid]').forEach((b) => {
      b.addEventListener('click', async () => {
        await this.inviteFriendToRace(b.dataset.inviteFriendUid);
      });
    });

    const token = profile.sessionToken || '';
    const createAndJoin = async (isPrivate) => {
      const msgEl = document.getElementById('online-status-msg');
      if (!token) {
        msgEl.textContent = 'Sign in with Google and connect to the Worker API first.';
        return;
      }
      const res = await BackendClient.createRoom(token, {
        isPrivate,
        trackId: this.save.data.selectedTrackId,
        mode: 'race',
      });
      if (res.ok && res.data?.code) {
        this.roomChatMessages = [];
        this.multiplayer.connect(res.data.code, token, this.save.data.selectedCarId);
      } else {
        msgEl.textContent = res.data?.error || 'Could not create room (Worker API offline).';
      }
    };

    document.getElementById('btn-online-public')?.addEventListener('click', () => createAndJoin(false));
    document.getElementById('btn-online-private')?.addEventListener('click', () => createAndJoin(true));

    document.getElementById('btn-join-room-code')?.addEventListener('click', () => {
      const code = document.getElementById('join-room-code').value.trim().toUpperCase();
      if (!code || !token) {
        document.getElementById('online-status-msg').textContent = 'Enter a room code and ensure you are signed in.';
        return;
      }
      this.roomChatMessages = [];
      this.multiplayer.connect(code, token, this.save.data.selectedCarId);
    });

    document.getElementById('btn-refresh-rooms')?.addEventListener('click', async () => {
      const listEl = document.getElementById('public-rooms-list');
      listEl.textContent = 'Loading public rooms...';
      const res = await BackendClient.listRooms();
      if (!res.ok) {
        listEl.textContent = res.data?.error || 'Worker API unavailable.';
        return;
      }
      const rooms = res.data?.rooms || [];
      if (rooms.length === 0) {
        listEl.textContent = 'No public rooms active. Create one above!';
        return;
      }
      listEl.innerHTML = rooms.map((r) => `
        <div class="setting-row" style="margin-top:4px;">
          <span><strong>${r.code}</strong> • ${r.name} (${r.player_count}/${r.max_players})</span>
          <button class="btn btn-primary btn-sm" data-join-code="${r.code}">Join</button>
        </div>
      `).join('');
      listEl.querySelectorAll('[data-join-code]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!token) return;
          this.roomChatMessages = [];
          this.multiplayer.connect(btn.dataset.joinCode, token, this.save.data.selectedCarId);
        });
      });
    });

    document.getElementById('btn-ws-ready')?.addEventListener('click', () => {
      const me = this.currentRoomState?.players?.find((p) => p.playerId === profile.accountId);
      this.multiplayer.sendReady(!me?.ready, this.save.data.selectedCarId);
    });
    document.getElementById('btn-ws-start')?.addEventListener('click', () => this.multiplayer.sendStartRace());
    document.getElementById('btn-ws-leave')?.addEventListener('click', () => {
      this.multiplayer.disconnect();
      this.currentRoomState = null;
      this.renderOnlineLobby();
    });
    document.getElementById('btn-ws-chat-send')?.addEventListener('click', () => {
      const input = document.getElementById('ws-chat-input');
      const text = input.value.trim();
      if (text) {
        this.multiplayer.sendChat(text);
        input.value = '';
      }
    });
  }

  renderSettings() {
    const body = document.getElementById('settings-body');
    const gfx = this.save.data.graphics;
    const audio = this.save.data.audio;
    body.innerHTML = `
      <div class="settings-group">
        <h3>GRAPHICS SETTINGS</h3>
        <div class="setting-row">
          <span>Quality Preset</span>
          <select id="gfx-preset" class="ui-input">
            ${Object.keys(GRAPHICS_PRESETS).map((p) => `<option value="${p}" ${gfx.preset === p ? 'selected' : ''}>${p.toUpperCase()}</option>`).join('')}
          </select>
        </div>
        <div class="setting-row">
          <span>Dynamic Shadows</span>
          <input id="gfx-shadows" type="checkbox" ${gfx.shadows ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <span>Camera Collision Shake</span>
          <input id="gfx-shake" type="checkbox" ${gfx.cameraShake ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <span>Portrait Dual Mode (Split-Screen Controls)</span>
          <input id="gfx-dual-mode" type="checkbox" ${this.save.isDualMode() ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <span>Steering Sensitivity (${Math.round(this.save.getSteeringSensitivity() * 100)}%)</span>
          <input id="gfx-steer-sens" type="range" min="0.4" max="1.6" step="0.1" value="${this.save.getSteeringSensitivity()}" />
        </div>
        <div class="setting-row">
          <span>Touch Control Size (${Math.round((this.save.data.touchScale ?? 1.0) * 100)}%)</span>
          <input id="gfx-touch-scale" type="range" min="0.8" max="1.2" step="0.05" value="${this.save.data.touchScale ?? 1.0}" />
        </div>
        <div class="setting-row">
          <span>Touch Control Opacity (${Math.round((this.save.data.touchOpacity ?? 0.9) * 100)}%)</span>
          <input id="gfx-touch-opacity" type="range" min="0.4" max="1.0" step="0.05" value="${this.save.data.touchOpacity ?? 0.9}" />
        </div>
        <div class="setting-row">
          <span>Render Scale (${Math.round((gfx.renderScale || 1) * 100)}%)</span>
          <input id="gfx-scale" type="range" min="0.5" max="1" step="0.05" value="${gfx.renderScale || 1}" />
        </div>
      </div>

      <div class="settings-group">
        <h3>AUDIO SETTINGS</h3>
        <div class="setting-row">
          <span>Master Volume</span>
          <input id="aud-master" type="range" min="0" max="1" step="0.05" value="${audio.masterVolume}" />
        </div>
        <div class="setting-row">
          <span>Engine Volume</span>
          <input id="aud-engine" type="range" min="0" max="1" step="0.05" value="${audio.engineVolume ?? 0.85}" />
        </div>
        <div class="setting-row">
          <span>Effects Volume</span>
          <input id="aud-sfx" type="range" min="0" max="1" step="0.05" value="${audio.sfxVolume}" />
        </div>
        <div class="setting-row">
          <span>Music Volume</span>
          <input id="aud-music" type="range" min="0" max="1" step="0.05" value="${audio.musicVolume}" />
        </div>
      </div>
    `;

    document.getElementById('gfx-preset').addEventListener('change', (e) => {
      this.save.applyGraphicsPreset(e.target.value);
      this.engine.applyGraphicsSettings();
      this.renderSettings();
    });
    document.getElementById('gfx-shadows').addEventListener('change', (e) => {
      this.save.updateGraphicsSetting('shadows', e.target.checked);
      this.engine.applyGraphicsSettings();
    });
    document.getElementById('gfx-shake').addEventListener('change', (e) => {
      this.save.updateGraphicsSetting('cameraShake', e.target.checked);
    });
    document.getElementById('gfx-dual-mode').addEventListener('change', (e) => {
      this.save.setDualMode(e.target.checked);
      this.applyControlModeUI();
      this.engine?.applyGraphicsSettings();
    });
    document.getElementById('gfx-steer-sens').addEventListener('input', (e) => {
      this.save.setSteeringSensitivity(Number(e.target.value));
    });
    document.getElementById('gfx-touch-scale').addEventListener('input', (e) => {
      this.save.data.touchScale = Number(e.target.value);
      this.save.save();
      this.applyControlModeUI();
    });
    document.getElementById('gfx-touch-opacity').addEventListener('input', (e) => {
      this.save.data.touchOpacity = Number(e.target.value);
      this.save.save();
      this.applyControlModeUI();
    });
    document.getElementById('gfx-scale').addEventListener('input', (e) => {
      this.save.updateGraphicsSetting('renderScale', Number(e.target.value));
      this.engine.applyGraphicsSettings();
    });

    const syncAudio = () => {
      this.save.data.audio.masterVolume = Number(document.getElementById('aud-master').value);
      this.save.data.audio.engineVolume = Number(document.getElementById('aud-engine').value);
      this.save.data.audio.musicVolume = Number(document.getElementById('aud-music').value);
      this.save.data.audio.sfxVolume = Number(document.getElementById('aud-sfx').value);
      this.save.save();
      this.sound.setVolumes(this.save.data.audio);
    };
    ['aud-master', 'aud-engine', 'aud-music', 'aud-sfx'].forEach((id) => {
      document.getElementById(id).addEventListener('input', syncAudio);
    });
  }

  renderOwnerPortal() {
    const body = document.getElementById('owner-body');
    const sentinelStats = this.engine.sentinel.stageCounts;
    const incidents = this.engine.sentinel.incidents;
    body.innerHTML = `
      <div class="settings-group">
        <div class="setting-row">
          <span>Server Owner Token (OWNER_ADMIN_TOKEN)</span>
          <div style="display:flex;gap:8px;">
            <input id="owner-token-input" type="password" class="ui-input" value="${this.ownerToken}" placeholder="Paste server token..." />
            <button id="btn-owner-auth" class="btn btn-primary btn-sm">Verify Server Auth</button>
          </div>
        </div>
        <div id="owner-auth-status" class="car-tag">Not authenticated. Server verification required before enabling owner actions.</div>
      </div>
      <div class="owner-grid">
        <div class="owner-card">
          <strong>Users &amp; Live Activity</strong>
          <p class="car-tag" id="admin-user-counts">Verify admin token to load registered &amp; active user counts.</p>
        </div>
        <div class="owner-card">
          <strong>Project Sentinel Live Telemetry</strong>
          <p class="car-tag">Rules v${this.engine.sentinel.rulesVersion}</p>
          <p class="car-tag">Detected: ${sentinelStats.detected} | Confirmed: ${sentinelStats.confirmed}</p>
          <p class="car-tag">Recent Incidents: ${incidents.length}</p>
        </div>
        <div class="owner-card">
          <strong>Owner Test Tools (Excluded from Public Rankings)</strong>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
            <button class="btn btn-secondary btn-sm" id="btn-test-unlock-all" disabled>Unlock All (Test)</button>
            <button class="btn btn-secondary btn-sm" id="btn-test-credits" disabled>+10,000 Test CR</button>
          </div>
        </div>
      </div>
      <div id="admin-users-table-wrap" class="lb-table-wrap" style="margin-top:12px;">
        <div class="lb-empty">Authenticate with OWNER_ADMIN_TOKEN to view the admin-only player list.</div>
      </div>
    `;

    document.getElementById('btn-owner-auth').addEventListener('click', async () => {
      const tok = document.getElementById('owner-token-input').value.trim();
      this.ownerToken = tok;
      const res = await BackendClient.adminRequest(tok, 'dashboard');
      const status = document.getElementById('owner-auth-status');
      const countsEl = document.getElementById('admin-user-counts');
      const tableWrap = document.getElementById('admin-users-table-wrap');

      if (res.ok && res.data?.authorized) {
        status.textContent = '✓ Server Authenticated as Owner. Audit log active.';
        document.getElementById('btn-test-unlock-all').disabled = false;
        document.getElementById('btn-test-credits').disabled = false;

        countsEl.innerHTML = `Total Registered: <strong>${res.data.totalUsers}</strong> • Active (15m): <strong>${res.data.activeUsers}</strong>`;
        const users = res.data.users || [];
        if (!res.data.databaseConfigured) {
          tableWrap.innerHTML = '<div class="lb-empty">Set DATABASE_URL on Netlify to list registered users.</div>';
        } else if (users.length === 0) {
          tableWrap.innerHTML = '<div class="lb-empty">No registered users in database yet.</div>';
        } else {
          tableWrap.innerHTML = `
            <table class="lb-table">
              <thead><tr><th>Username</th><th>Verified Email</th><th>Level</th><th>Credits</th><th>Best Dist</th><th>Last Active</th></tr></thead>
              <tbody>
                ${users.map((u) => `
                  <tr>
                    <td>${u.displayName}</td>
                    <td>${u.verifiedEmail}</td>
                    <td>Lv.${u.level}</td>
                    <td>${u.credits} CR</td>
                    <td>${u.bestKm} km</td>
                    <td>${new Date(u.lastActiveAt).toLocaleString()}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;
        }
      } else {
        status.textContent = res.data?.error || 'Authentication failed.';
      }
    });

    document.getElementById('btn-test-unlock-all').addEventListener('click', () => {
      this.save.data.highestCompletedLevel = 31;
      CARS.forEach((c) => this.save.unlockCar(c.id));
      this.save.save();
      this.refreshMenuSummary();
      this.onToast('Owner Test: All 30 cars, 31 tracks & Open-World unlocked locally.');
    });

    document.getElementById('btn-test-credits').addEventListener('click', () => {
      this.save.addCredits(10000);
      this.refreshMenuSummary();
      this.onToast('Owner Test: +10,000 Test Credits added.');
    });
  }

  onRaceStarted(trackDef, cameraMode, mode = 'career') {
    document.body.classList.add('in-gameplay');
    this.engine?.applyGraphicsSettings();
    Object.values(this.screens).forEach((el) => el?.classList.remove('active'));
    this.topbar.classList.add('hidden');
    this.openWorldHud.classList.add('hidden');
    this.hud.classList.remove('hidden');
    document.getElementById('hud-event-name').textContent = trackDef.name;
    document.getElementById('pause-track-label').textContent = trackDef.name;
    document.getElementById('btn-pause-end-distance').classList.toggle('hidden', mode !== 'distance');
    this.onCameraChanged(cameraMode);
    this.applyControlModeUI();
  }

  onOpenWorldStarted() {
    document.body.classList.add('in-gameplay');
    this.engine?.applyGraphicsSettings();
    Object.values(this.screens).forEach((el) => el?.classList.remove('active'));
    this.topbar.classList.add('hidden');
    this.hud.classList.add('hidden');
    this.openWorldHud.classList.remove('hidden');
    document.getElementById('pause-track-label').textContent = 'Open-World City & Coast';
    document.getElementById('btn-pause-end-distance').classList.add('hidden');
  }

  onOpenWorldHud(data) {
    document.getElementById('ow-district').textContent = data.district;
    document.getElementById('ow-wanted').textContent =
      '★'.repeat(data.wantedStars) + '☆'.repeat(5 - data.wantedStars);
    document.getElementById('ow-vitals').textContent = `${data.health}% / ${data.stamina}%`;
    document.getElementById('ow-speed').textContent = data.speedKmh;
    document.getElementById('ow-mission-banner').textContent = data.mission
      ? `${data.mission.title}${data.missionTimer > 0 ? ` (${Math.ceil(data.missionTimer)}s)` : ''}`
      : 'Free Roam';

    const warn = document.getElementById('ow-busted-warning');
    if (data.bustedCountdown != null) {
      warn.classList.remove('hidden');
      document.getElementById('ow-busted-sec').textContent = data.bustedCountdown.toFixed(1);
    } else {
      warn.classList.add('hidden');
    }
  }

  onCameraChanged(mode) {
    document.getElementById('hud-camera-label').textContent = mode === 'cockpit' ? 'Cockpit' : 'Chase';
  }

  onCountdownTick(label) {
    this.countdownOverlay.classList.remove('hidden');
    this.countdownText.textContent = label;
    clearTimeout(this.countdownTimer);
    if (label === 'GO!') {
      this.countdownTimer = setTimeout(() => this.countdownOverlay.classList.add('hidden'), 650);
    }
  }

  onPauseChanged(paused) {
    this.screens.pause.classList.toggle('active', paused);
    this.applyControlModeUI();
  }

  onToast(text, kind = 'nearmiss') {
    const toast = document.getElementById('hud-toast');
    const isVisible = !toast.classList.contains('hidden');
    if (isVisible && this.lastToastBase === text) {
      this.lastToastCount = (this.lastToastCount || 1) + 1;
      toast.textContent = `${text} (x${this.lastToastCount})`;
    } else {
      this.lastToastBase = text;
      this.lastToastCount = 1;
      toast.textContent = text;
    }
    toast.className = `hud-toast ${kind}`;
    toast.classList.remove('hidden');
    if (kind === 'nearmiss' && String(text).includes('NEAR MISS')) {
      this.triggerHudFlash('nearmiss');
    }
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
      this.lastToastBase = null;
      this.lastToastCount = 0;
    }, 1350);
  }

  onHudUpdate(hud) {
    if (hud.mode === 'distance') {
      document.getElementById('hud-position').textContent = `${hud.distanceKm} km`;
      document.getElementById('hud-lap').textContent = `BEST ${hud.bestKm || '0.00'} km`;
      document.getElementById('hud-progress').textContent = `HP ${hud.conditionPct}% • ${hud.distanceScore} PTS`;
    } else {
      document.getElementById('hud-position').textContent = `${ordinal(hud.position)} / ${hud.totalRacers}`;
      document.getElementById('hud-lap').textContent = `${hud.lap} / ${hud.totalLaps}`;
      document.getElementById('hud-progress').textContent = `${hud.progressPct}% • HP ${hud.conditionPct}%`;
    }
    document.getElementById('hud-timer').textContent = formatTime(hud.time);
    document.getElementById('hud-score').textContent = `+${hud.raceCredits}`;
    document.getElementById('hud-speed').textContent = hud.speedKmh;
    document.getElementById('hud-speed-bar').style.width = `${Math.round(hud.speedRatio * 100)}%`;
    document.getElementById('hud-drift-badge').classList.toggle('hidden', !hud.drifting);
    const speedLines = document.getElementById('speed-lines-overlay');
    if (speedLines) {
      speedLines.style.opacity = hud.speedRatio > 0.72 ? String(Math.min(0.85, (hud.speedRatio - 0.72) * 3.0)) : '0';
    }
  }

  triggerHudFlash(type) {
    const flash = document.getElementById('hud-flash');
    if (!flash) return;
    flash.className = 'hud-flash';
    void flash.offsetWidth;
    flash.classList.add(type);
  }

  capturePhotoMode() {
    if (!this.engine?.captureScreenshot) return;
    const wasHudVisible = !this.hud.classList.contains('hidden');
    if (wasHudVisible) this.hud.classList.add('hidden');
    const saved = this.engine.captureScreenshot();
    if (wasHudVisible) this.hud.classList.remove('hidden');
    this.triggerHudFlash('shutter');
    this.onToast(saved ? '📸 Photo saved!' : '📸 Photo capture unavailable', 'nearmiss');
  }

  onRaceFinished(res) {
    this.hud.classList.add('hidden');
    this.topbar.classList.remove('hidden');
    const isMilestoneUnlock = res.mode === 'career' && res.position === 1 && (res.trackLevel === 15 || res.trackLevel === 31);
    document.getElementById('results-badge').textContent = isMilestoneUnlock
      ? (res.trackLevel === 15 ? '🎉 ONLINE RACING UNLOCKED!' : '🎉 OPEN-WORLD MODE UNLOCKED!')
      : res.isBest
        ? '★ NEW TRACK RECORD!'
        : 'RACE COMPLETE';
    document.getElementById('results-place').textContent = `${ordinal(res.position).toUpperCase()} PLACE!`;
    document.getElementById('results-subtitle').textContent = `Lv.${res.trackLevel}: ${res.trackName}`;
    document.getElementById('results-signin-prompt')?.classList.toggle('hidden', Boolean(this.auth?.user?.sub));
    document.getElementById('res-time').textContent = formatTime(res.time);
    document.getElementById('res-nearmisses').textContent = String(res.nearMisses);
    document.getElementById('res-prize').textContent = `+${res.prize} CR`;
    document.getElementById('res-bonus').textContent = `+${res.nearMissBonus} CR`;
    const totalEl = document.getElementById('res-total');
    const targetTotal = Math.max(0, Math.round(res.totalEarned || 0));
    const animStart = performance.now();
    const tickCount = (now) => {
      const t = Math.min(1, (now - animStart) / 600);
      const eased = 1 - Math.pow(1 - t, 3);
      totalEl.textContent = `+${Math.round(targetTotal * eased).toLocaleString()} CR`;
      if (t < 1) requestAnimationFrame(tickCount);
    };
    requestAnimationFrame(tickCount);

    const nextBtn = document.getElementById('btn-results-next');
    const restartBtn = document.getElementById('btn-results-restart');
    const nextTrack = res.mode === 'career' && res.position === 1
      ? TRACKS.find((t) => t.level === res.trackLevel + 1)
      : null;
    if (nextTrack) {
      this.nextTrackId = nextTrack.id;
      nextBtn.textContent = `⏭️ Next Race: Lv.${nextTrack.level} ${nextTrack.name}`;
      nextBtn.classList.remove('hidden');
      restartBtn.textContent = '↻ Race Again';
      restartBtn.className = 'btn btn-secondary';
    } else {
      this.nextTrackId = null;
      nextBtn.classList.add('hidden');
      restartBtn.textContent = '↻ Play Again';
      restartBtn.className = 'btn btn-primary';
    }

    this.screens.results.classList.add('active');
    this.refreshMenuSummary();
  }

  async onDistanceFinished(res) {
    this.nextTrackId = null;
    document.getElementById('btn-results-next').classList.add('hidden');
    this.hud.classList.add('hidden');
    this.topbar.classList.remove('hidden');
    document.getElementById('results-badge').textContent = !res.valid
      ? 'SENTINEL REJECTED'
      : res.isNewBest
        ? '★ NEW BEST DISTANCE!'
        : res.crashed
          ? 'CRASHED — RUN ENDED'
          : 'DISTANCE RUN BANKED';
    document.getElementById('results-place').textContent = `${res.km} KM`;
    document.getElementById('results-subtitle').textContent = `${res.carName} • Best: ${res.bestKm} KM • Score: ${res.score}`;
    document.getElementById('res-time').textContent = formatTime(res.time);
    document.getElementById('res-nearmisses').textContent = String(res.nearMisses);
    document.getElementById('res-prize').textContent = `${res.score} PTS`;
    document.getElementById('res-bonus').textContent = res.valid ? 'Submitting to Global Leaderboard...' : res.reason;
    document.getElementById('res-total').textContent = `+${res.earned} CR`;
    document.getElementById('results-signin-prompt')?.classList.toggle('hidden', Boolean(this.auth?.user?.sub));
    this.screens.results.classList.add('active');
    this.refreshMenuSummary();

    if (res.valid) {
      const displayName =
        this.save.data.playerProfile?.displayName ||
        this.auth?.user?.name ||
        '';
      const subRes = await BackendClient.submitDistanceRecord({
        displayName,
        accountId: this.auth?.user?.sub || '',
        country: this.save.data.playerProfile?.country || 'US',
        carId: res.carId,
        upgrades: res.upgrades,
        distanceMeters: Math.round(res.km * 1000),
        elapsedSec: res.time,
        nearMisses: res.nearMisses,
        score: res.score,
      });
      const statusEl = document.getElementById('res-bonus');
      if (subRes.ok && subRes.data?.accepted) {
        statusEl.textContent = '✓ Global Leaderboard Verified';
      } else if (
        subRes.data?.configured === false ||
        subRes.status === 503 ||
        subRes.status === 404 ||
        subRes.status === 0 ||
        subRes.status === 200
      ) {
        statusEl.textContent = 'Saved Locally (Global Server Unconfigured)';
      } else {
        statusEl.textContent = subRes.data?.sentinelFlag || subRes.data?.error || 'Submission Rejected';
      }
    }
  }

  async ensureServerSession() {
    const profile = this.save.data.playerProfile;
    if (profile.sessionToken && profile.uid) {
      this.friends.startPolling(20000);
      return;
    }
    const res = await BackendClient.guestAuth(profile.sessionToken || '');
    if (res.ok && res.data?.sessionToken && res.data?.player) {
      profile.sessionToken = res.data.sessionToken;
      profile.uid = res.data.player.uid;
      profile.accountId = res.data.player.id;
      if (!profile.displayName && res.data.player.username) {
        profile.displayName = res.data.player.username;
      }
      this.save.save();
      this.refreshMenuSummary();
      if (this.screens.profile?.classList.contains('active')) {
        this.renderProfileScreen();
      }
      this.friends.startPolling(20000);
    }
  }

  updateFriendsBadges() {
    const reqCount = this.friends.getPendingCount();
    const friendCount = this.friends.friends.length;
    for (const id of ['friends-req-badge', 'menu-friends-badge', 'friends-tab-badge']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.textContent = String(reqCount);
      el.classList.toggle('hidden', reqCount <= 0);
    }
    const tabCount = document.getElementById('friends-tab-count');
    if (tabCount) tabCount.textContent = String(friendCount);
  }

  async copyUid(uid) {
    if (!uid) return;
    try {
      await navigator.clipboard.writeText(uid);
      this.onToast(`Copied UID: ${uid}`);
    } catch {
      this.onToast(`Your UID: ${uid}`);
    }
  }

  async shareUid(uid) {
    if (!uid) return;
    const text = `Add me on Turbo Rush 3D! My UID is ${uid}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Turbo Rush 3D Friend UID', text, url: window.location.href });
        return;
      } catch {
        // User canceled or share unsupported; fall back to copy
      }
    }
    await this.copyUid(uid);
  }

  openFriendsScreen() {
    this.showScreen('friends');
    this.renderFriendsScreen();
    this.friends.refreshState();
  }

  async renderProfileScreen() {
    const body = document.getElementById('profile-body');
    if (!body) return;

    if (this.viewingProfileUid) {
      body.innerHTML = '<div class="lb-empty">Loading player profile...</div>';
      const res = await BackendClient.getPublicProfile(this.viewingProfileUid);
      if (!res.ok || !res.data?.profile) {
        body.innerHTML = `
          <div class="lb-empty">
            <p>${escapeHtml(res.data?.error || res.error || 'Unable to load player profile.')}</p>
            <button id="btn-prof-back-friends" class="btn btn-secondary">← Back to Friends</button>
          </div>
        `;
        document.getElementById('btn-prof-back-friends')?.addEventListener('click', () => {
          this.viewingProfileUid = null;
          this.openFriendsScreen();
        });
        return;
      }
      const p = res.data.profile;
      const xpInLevel = (p.xp || 0) % 250;
      const xpPct = Math.min(100, Math.round((xpInLevel / 250) * 100));
      const favCar = getCarById(p.favoriteCar || 'c01')?.name || p.favoriteCar || 'Street Coupe';
      body.innerHTML = `
        <div class="profile-header-card">
          <div>
            <div class="car-tag"><span class="status-dot ${escapeHtml(p.status || 'offline')}"></span>${p.status === 'in_race' ? 'In a race' : p.status === 'online' ? 'Online' : 'Offline'} • ${escapeHtml(p.country || 'US')}</div>
            <h2 style="margin:4px 0;">${escapeHtml(p.username)}</h2>
            <div class="car-tag">Level ${p.level || 1} • ${p.xp || 0} XP (${xpInLevel}/250 to Lv.${(p.level || 1) + 1})</div>
            <div class="xp-bar-track"><div class="xp-bar-fill" style="width:${xpPct}%"></div></div>
          </div>
          <div class="profile-uid-box">
            <span class="car-tag">UID:</span>
            <span class="profile-uid-code">${escapeHtml(p.uid)}</span>
            <button id="btn-prof-copy-uid" class="btn btn-secondary btn-sm">📋 Copy UID</button>
          </div>
        </div>
        <div class="profile-stats-grid">
          <div class="profile-stat-card"><div class="profile-stat-label">Races Won</div><div class="profile-stat-val">${p.wins || 0}</div></div>
          <div class="profile-stat-card"><div class="profile-stat-label">Total Races</div><div class="profile-stat-val">${p.racesCompleted || 0}</div></div>
          <div class="profile-stat-card"><div class="profile-stat-label">Best Time</div><div class="profile-stat-val">${p.bestTimeSec ? formatTime(p.bestTimeSec) : '--'}</div></div>
          <div class="profile-stat-card"><div class="profile-stat-label">Total Distance</div><div class="profile-stat-val">${Number(p.totalDistanceKm || 0).toFixed(1)} km</div></div>
          <div class="profile-stat-card"><div class="profile-stat-label">Near Misses</div><div class="profile-stat-val">${p.nearMisses || 0}</div></div>
          <div class="profile-stat-card"><div class="profile-stat-label">Favorite Car</div><div class="profile-stat-val" style="font-size:0.95rem;">${escapeHtml(favCar)}</div></div>
          <div class="profile-stat-card"><div class="profile-stat-label">Friends</div><div class="profile-stat-val">${p.friendCount || 0}</div></div>
        </div>
        <div>
          <button id="btn-prof-back-friends" class="btn btn-secondary">← Back to Friends</button>
        </div>
      `;
      document.getElementById('btn-prof-copy-uid')?.addEventListener('click', () => this.copyUid(p.uid));
      document.getElementById('btn-prof-back-friends')?.addEventListener('click', () => {
        this.viewingProfileUid = null;
        this.openFriendsScreen();
      });
      return;
    }

    const profile = this.save.data.playerProfile || {};
    const stats = this.save.data.stats || {};
    const xp = Number(stats.xp || 0);
    const level = Math.floor(xp / 250) + 1;
    const xpInLevel = xp % 250;
    const xpPct = Math.min(100, Math.round((xpInLevel / 250) * 100));
    const favCar = getCarById(this.save.data.selectedCarId)?.name || 'Apex GT-R';
    const uid = profile.uid || 'Connecting...';
    const friendCount = this.friends.friends.length;

    body.innerHTML = `
      <div class="profile-header-card">
        <div style="flex:1;min-width:240px;">
          <div class="car-tag"><span class="status-dot online"></span>Online • ${escapeHtml(profile.country || 'US')}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0;">
            <input id="profile-name-input" class="ui-input" maxlength="24" value="${escapeHtml(profile.displayName || 'Guest')}" placeholder="Display Name (3-24 chars)" />
            <button id="btn-profile-save-name" class="btn btn-primary btn-sm">Save Name</button>
          </div>
          <div id="profile-name-status" class="car-tag"></div>
          <div class="car-tag" style="margin-top:6px;">Level ${level} • ${xp} XP (${xpInLevel}/250 to Lv.${level + 1})</div>
          <div class="xp-bar-track"><div class="xp-bar-fill" style="width:${xpPct}%"></div></div>
        </div>

        <div class="profile-uid-box">
          <span class="car-tag">UID:</span>
          <span class="profile-uid-code">${escapeHtml(uid)}</span>
          <button id="btn-prof-copy-uid" class="btn btn-secondary btn-sm" ${profile.uid ? '' : 'disabled'}>📋 Copy UID</button>
          <button id="btn-prof-share-uid" class="btn btn-primary btn-sm" ${profile.uid ? '' : 'disabled'}>📤 Share UID</button>
        </div>
      </div>

      <div class="profile-stats-grid">
        <div class="profile-stat-card"><div class="profile-stat-label">Races Won</div><div class="profile-stat-val">${stats.wins || 0}</div></div>
        <div class="profile-stat-card"><div class="profile-stat-label">Total Races</div><div class="profile-stat-val">${stats.racesCompleted || 0}</div></div>
        <div class="profile-stat-card"><div class="profile-stat-label">Best Time</div><div class="profile-stat-val">${stats.bestTimeSec ? formatTime(stats.bestTimeSec) : '--'}</div></div>
        <div class="profile-stat-card"><div class="profile-stat-label">Total Distance</div><div class="profile-stat-val">${Number(stats.totalDistanceKm || 0).toFixed(1)} km</div></div>
        <div class="profile-stat-card"><div class="profile-stat-label">Near Misses</div><div class="profile-stat-val">${stats.nearMisses || 0}</div></div>
        <div class="profile-stat-card"><div class="profile-stat-label">Credits</div><div class="profile-stat-val">${this.save.data.credits || 0} CR</div></div>
        <div class="profile-stat-card"><div class="profile-stat-label">Favorite Car</div><div class="profile-stat-val" style="font-size:0.95rem;">${escapeHtml(favCar)}</div></div>
        <div class="profile-stat-card">
          <div class="profile-stat-label">Friends</div>
          <div class="profile-stat-val">${friendCount}</div>
          <button id="btn-prof-open-friends" class="btn btn-secondary btn-sm" style="margin-top:6px;width:100%;">👥 Open Friends</button>
        </div>
      </div>
    `;

    document.getElementById('btn-prof-copy-uid')?.addEventListener('click', () => this.copyUid(profile.uid));
    document.getElementById('btn-prof-share-uid')?.addEventListener('click', () => this.shareUid(profile.uid));
    document.getElementById('btn-prof-open-friends')?.addEventListener('click', () => this.openFriendsScreen());

    document.getElementById('btn-profile-save-name')?.addEventListener('click', async () => {
      const input = document.getElementById('profile-name-input');
      const status = document.getElementById('profile-name-status');
      const name = input.value.trim();
      if (!/^[a-zA-Z0-9_-]{3,24}$/.test(name)) {
        status.textContent = 'Name must be 3–24 characters (letters, numbers, _ or -).';
        return;
      }
      status.textContent = 'Saving...';
      if (!profile.sessionToken) await this.ensureServerSession();
      const res = await BackendClient.updateUsername(profile.sessionToken || '', name, profile.country || 'US');
      if (!res.ok) {
        status.textContent = res.data?.error || res.error || 'Could not update display name.';
        return;
      }
      this.save.data.playerProfile.displayName = res.data?.username || name;
      this.save.save();
      this.refreshMenuSummary();
      status.textContent = 'Display name updated!';
    });
  }

  renderFriendsScreen() {
    const body = document.getElementById('friends-body');
    if (!body) return;
    this.updateFriendsBadges();

    const myUid = this.save.data.playerProfile?.uid || '';
    const tab = this.activeFriendsTab || 'friends';

    if (this.friends.loading && this.friends.friends.length === 0 && this.friends.incomingRequests.length === 0) {
      body.innerHTML = '<div class="lb-empty">Loading friends &amp; requests...</div>';
      return;
    }

    const errorBanner = this.friends.error
      ? `<div class="lb-empty" style="border-color:#ef4444;color:#fca5a5;">${escapeHtml(this.friends.error)}</div>`
      : '';

    if (tab === 'friends') {
      const list = this.friends.friends;
      body.innerHTML = `
        ${errorBanner}
        ${list.length === 0 ? `
          <div class="lb-empty">
            <p>No friends yet. Share your UID!</p>
            ${myUid ? `<div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:8px;">
              <span class="profile-uid-code">${escapeHtml(myUid)}</span>
              <button id="btn-empty-share-uid" class="btn btn-primary btn-sm">📤 Share UID</button>
            </div>` : ''}
          </div>
        ` : list.map((f) => {
          const statusLabel = f.status === 'in_race' ? 'In a race' : f.status === 'online' ? 'Online' : 'Offline';
          const lastSeen = f.lastActiveAt ? new Date(f.lastActiveAt).toLocaleDateString() : 'Recently';
          return `
            <div class="friend-row">
              <div>
                <div>
                  <span class="status-dot ${escapeHtml(f.status || 'offline')}"></span>
                  <strong>${escapeHtml(f.username)}</strong>
                  <span class="lock-tag">Lv.${f.level || 1}</span>
                  <span class="car-tag">UID: ${escapeHtml(f.uid)}</span>
                </div>
                <div class="car-tag">${statusLabel} • Last seen: ${escapeHtml(lastSeen)}</div>
              </div>
              <div class="friend-actions">
                ${f.currentRoomCode ? `<button class="btn btn-primary btn-sm" data-fr-join="${escapeHtml(f.currentRoomCode)}">🚀 Join Lobby</button>` : ''}
                <button class="btn btn-primary btn-sm" data-fr-invite="${escapeHtml(f.uid)}" ${f.status === 'offline' ? 'disabled' : ''}>🏁 Invite to Race</button>
                <button class="btn btn-secondary btn-sm" data-fr-profile="${escapeHtml(f.uid)}">🪪 View Profile</button>
                <button class="btn btn-danger-outline btn-sm" data-fr-remove="${escapeHtml(f.uid)}" data-fr-name="${escapeHtml(f.username)}">Remove</button>
                <button class="btn btn-ghost btn-sm" data-fr-block="${escapeHtml(f.uid)}" data-fr-name="${escapeHtml(f.username)}">Block</button>
              </div>
            </div>
          `;
        }).join('')}
      `;

      document.getElementById('btn-empty-share-uid')?.addEventListener('click', () => this.shareUid(myUid));

      body.querySelectorAll('[data-fr-join]').forEach((b) => {
        b.addEventListener('click', () => {
          const token = this.save.data.playerProfile?.sessionToken || '';
          if (!token) return;
          this.roomChatMessages = [];
          this.multiplayer.connect(b.dataset.frJoin, token, this.save.data.selectedCarId);
          this.renderOnlineLobby();
          this.showScreen('online');
        });
      });

      body.querySelectorAll('[data-fr-invite]').forEach((b) => {
        b.addEventListener('click', async () => {
          await this.inviteFriendToRace(b.dataset.frInvite);
        });
      });

      body.querySelectorAll('[data-fr-profile]').forEach((b) => {
        b.addEventListener('click', () => {
          this.viewingProfileUid = b.dataset.frProfile;
          this.showScreen('profile');
          this.renderProfileScreen();
        });
      });

      body.querySelectorAll('[data-fr-remove]').forEach((b) => {
        b.addEventListener('click', () => {
          this.openConfirmModal(
            'Remove Friend',
            `Remove ${b.dataset.frName} from your friends list?`,
            async () => {
              const res = await this.friends.removeFriend(b.dataset.frRemove);
              this.onToast(res.ok ? res.notice : res.error);
            }
          );
        });
      });

      body.querySelectorAll('[data-fr-block]').forEach((b) => {
        b.addEventListener('click', () => {
          this.openConfirmModal(
            'Block Player',
            `Block ${b.dataset.frName}? They will be removed from your friends list and cannot send requests or race invites.`,
            async () => {
              const res = await this.friends.blockPlayer(b.dataset.frBlock);
              this.onToast(res.ok ? res.notice : res.error);
            }
          );
        });
      });
      return;
    }

    if (tab === 'requests') {
      const incoming = this.friends.incomingRequests;
      const outgoing = this.friends.outgoingRequests;
      body.innerHTML = `
        ${errorBanner}
        <h3 style="font-size:0.9rem;">Incoming Requests (${incoming.length})</h3>
        ${incoming.length === 0 ? '<div class="lb-empty">No incoming friend requests.</div>' : incoming.map((r) => `
          <div class="friend-row">
            <div>
              <strong>${escapeHtml(r.username)}</strong>
              <span class="lock-tag">Lv.${r.level || 1}</span>
              <span class="car-tag">UID: ${escapeHtml(r.uid)}</span>
            </div>
            <div class="friend-actions">
              <button class="btn btn-primary btn-sm" data-req-acc="${escapeHtml(r.id)}">Accept</button>
              <button class="btn btn-danger-outline btn-sm" data-req-dec="${escapeHtml(r.id)}">Decline</button>
            </div>
          </div>
        `).join('')}

        <h3 style="font-size:0.9rem;margin-top:8px;">Outgoing Requests (${outgoing.length})</h3>
        ${outgoing.length === 0 ? '<div class="lb-empty">No outgoing friend requests.</div>' : outgoing.map((r) => `
          <div class="friend-row">
            <div>
              <strong>${escapeHtml(r.username)}</strong>
              <span class="lock-tag">Pending</span>
              <span class="car-tag">UID: ${escapeHtml(r.uid)}</span>
            </div>
            <div class="friend-actions">
              <button class="btn btn-ghost btn-sm" data-req-cancel="${escapeHtml(r.id)}">Cancel</button>
            </div>
          </div>
        `).join('')}
      `;

      body.querySelectorAll('[data-req-acc]').forEach((b) => {
        b.addEventListener('click', async () => {
          const res = await this.friends.respondToFriendRequest(b.dataset.reqAcc, true);
          this.onToast(res.ok ? res.notice : res.error);
        });
      });
      body.querySelectorAll('[data-req-dec]').forEach((b) => {
        b.addEventListener('click', async () => {
          const res = await this.friends.respondToFriendRequest(b.dataset.reqDec, false);
          this.onToast(res.ok ? res.notice : res.error);
        });
      });
      body.querySelectorAll('[data-req-cancel]').forEach((b) => {
        b.addEventListener('click', async () => {
          const res = await this.friends.cancelFriendRequest(b.dataset.reqCancel);
          this.onToast(res.ok ? res.notice : res.error);
        });
      });
      return;
    }

    // Add Friend tab
    body.innerHTML = `
      ${errorBanner}
      <div class="settings-group">
        <h3>YOUR UID</h3>
        <div class="profile-uid-box">
          <span class="profile-uid-code">${escapeHtml(myUid || 'Connecting...')}</span>
          <button id="btn-addtab-copy-uid" class="btn btn-secondary btn-sm" ${myUid ? '' : 'disabled'}>📋 Copy UID</button>
          <button id="btn-addtab-share-uid" class="btn btn-primary btn-sm" ${myUid ? '' : 'disabled'}>📤 Share UID</button>
        </div>
      </div>
      <div class="settings-group">
        <h3>SEND FRIEND REQUEST BY UID</h3>
        <p class="car-tag">Enter your friend's 8-character UID (e.g. K7M9P2QR).</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <input id="add-friend-uid-input" class="ui-input" maxlength="8" style="text-transform:uppercase;letter-spacing:2px;max-width:200px;" placeholder="8-CHAR UID" />
          <button id="btn-add-friend-send" class="btn btn-primary">Send Request</button>
        </div>
        <div id="add-friend-status" class="car-tag" style="margin-top:8px;"></div>
      </div>
    `;

    document.getElementById('btn-addtab-copy-uid')?.addEventListener('click', () => this.copyUid(myUid));
    document.getElementById('btn-addtab-share-uid')?.addEventListener('click', () => this.shareUid(myUid));
    document.getElementById('btn-add-friend-send')?.addEventListener('click', async () => {
      const input = document.getElementById('add-friend-uid-input');
      const status = document.getElementById('add-friend-status');
      status.textContent = 'Sending request...';
      const res = await this.friends.sendFriendRequest(input.value);
      status.textContent = res.ok ? res.notice : res.error;
      status.style.color = res.ok ? '#86efac' : '#fca5a5';
      if (res.ok) input.value = '';
    });
  }

  async inviteFriendToRace(targetUid) {
    const token = this.save.data.playerProfile?.sessionToken || '';
    if (!token) {
      this.onToast('Connecting to server...');
      return;
    }

    let roomCode = this.multiplayer.connected && this.currentRoomState?.room?.code
      ? this.currentRoomState.room.code
      : '';

    if (!roomCode) {
      const created = await BackendClient.createRoom(token, {
        isPrivate: true,
        trackId: this.save.data.selectedTrackId,
        mode: 'race',
      });
      if (!created.ok || !created.data?.code) {
        this.onToast(created.error || 'Could not create race lobby.');
        return;
      }
      roomCode = created.data.code;
      this.roomChatMessages = [];
      this.multiplayer.connect(roomCode, token, this.save.data.selectedCarId);
    }

    const res = await this.friends.sendRaceInvite(targetUid, roomCode, this.save.data.selectedTrackId);
    this.onToast(res.ok ? `Race invite sent! (Lobby ${roomCode})` : res.error);
  }

  showRaceInviteModal(invite) {
    this.pendingInvite = invite;
    const textEl = document.getElementById('race-invite-text');
    const trackName = getTrackById(invite.trackId || 't01')?.name || 'Circuit Race';
    if (textEl) {
      textEl.textContent = `${invite.fromUsername} (Lv.${invite.fromLevel || 1}) invited you to race on ${trackName} (Room ${invite.roomCode})!`;
    }
    document.getElementById('race-invite-modal')?.classList.add('active');
  }

  openConfirmModal(title, text, onConfirm) {
    document.getElementById('friend-confirm-title').textContent = title;
    document.getElementById('friend-confirm-text').textContent = text;
    this.pendingConfirmAction = onConfirm;
    document.getElementById('friend-confirm-modal')?.classList.add('active');
  }
}
