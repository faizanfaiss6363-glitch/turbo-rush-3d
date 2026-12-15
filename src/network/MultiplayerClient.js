export class MultiplayerClient {
  constructor(wsBaseUrl, callbacks = {}) {
    this.wsBaseUrl = wsBaseUrl.replace(/\/$/, '');
    this.callbacks = callbacks;
    this.ws = null;
    this.roomCode = null;
    this.token = null;
    this.carId = 'apex_gt';
    this.connected = false;
    this.intentionalClose = false;
    this.reconnectAttempts = 0;
    this.heartbeatTimer = null;
    this.lastSendAt = 0;
    this.sendIntervalMs = 66; // ~15 updates/sec (10-20 Hz target)
    this.remotePlayers = new Map();
  }

  connect(roomCode, token, carId = 'apex_gt') {
    this.disconnect();
    this.roomCode = roomCode.toUpperCase();
    this.token = token;
    this.carId = carId;
    this.intentionalClose = false;
    this.openSocket();
  }

  openSocket() {
    if (!this.roomCode || !this.token) return;
    const url = `${this.wsBaseUrl}/ws/room/${encodeURIComponent(this.roomCode)}?token=${encodeURIComponent(this.token)}&carId=${encodeURIComponent(this.carId)}`;
    this.ws = new WebSocket(url);

    this.ws.onopen = () => {
      this.connected = true;
      this.reconnectAttempts = 0;
      this.startHeartbeat();
      this.callbacks.onConnected?.(this.roomCode);
    };

    this.ws.onmessage = (ev) => {
      let msg = null;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.t === 'pong') return;
      if (msg.t === 'room_state') {
        this.callbacks.onRoomState?.(msg);
      } else if (msg.t === 'race_countdown') {
        this.callbacks.onRaceCountdown?.(msg);
      } else if (msg.t === 'pos') {
        this.updateRemoteTarget(msg);
      } else if (msg.t === 'chat') {
        this.callbacks.onChat?.(msg);
      } else if (msg.t === 'chat_err') {
        this.callbacks.onChatError?.(msg.error);
      } else if (msg.t === 'race_results') {
        this.callbacks.onRaceResults?.(msg.results || []);
      } else if (msg.t === 'player_left') {
        this.remotePlayers.delete(msg.playerId);
        this.callbacks.onPlayerLeft?.(msg);
      }
    };

    this.ws.onclose = (ev) => {
      this.connected = false;
      this.stopHeartbeat();
      this.callbacks.onDisconnected?.(ev.code, ev.reason);
      if (!this.intentionalClose && ev.code !== 4001 && this.reconnectAttempts < 5) {
        this.reconnectAttempts += 1;
        setTimeout(() => this.openSocket(), Math.min(8000, this.reconnectAttempts * 1500));
      }
    };
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ t: 'ping', ts: Date.now() }));
      }
    }, 15_000);
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  disconnect() {
    this.intentionalClose = true;
    this.stopHeartbeat();
    this.remotePlayers.clear();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client left');
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.connected = false;
  }

  sendReady(ready, carId) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'ready', ready: Boolean(ready), carId }));
    }
  }

  sendStartRace() {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'start_race' }));
    }
  }

  sendChat(text) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'chat', text }));
    }
  }

  sendPosition({ x, z, yaw, speed, lap, prog }) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now - this.lastSendAt < this.sendIntervalMs) return;
    this.lastSendAt = now;
    this.ws.send(JSON.stringify({ t: 'pos', x, z, yaw, speed, lap, prog }));
  }

  sendFinish() {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'finish' }));
    }
  }

  updateRemoteTarget(msg) {
    const existing = this.remotePlayers.get(msg.id);
    if (!existing) {
      this.remotePlayers.set(msg.id, {
        playerId: msg.id,
        username: msg.u,
        carId: msg.c,
        currX: msg.x,
        currZ: msg.z,
        currYaw: msg.y,
        targetX: msg.x,
        targetZ: msg.z,
        targetYaw: msg.y,
        speed: msg.s || 0,
        lap: msg.l || 1,
        prog: msg.p || 0,
      });
    } else {
      existing.targetX = msg.x;
      existing.targetZ = msg.z;
      existing.targetYaw = msg.y;
      existing.speed = msg.s || 0;
      existing.lap = msg.l || 1;
      existing.prog = msg.p || 0;
    }
  }

  interpolateRemotePlayers(dt) {
    const alpha = Math.min(1, dt * 14);
    for (const p of this.remotePlayers.values()) {
      // Dead-reckoning prediction + smooth exponential interpolation
      const predX = p.targetX + Math.sin(p.targetYaw) * p.speed * 0.035;
      const predZ = p.targetZ + Math.cos(p.targetYaw) * p.speed * 0.035;
      p.currX += (predX - p.currX) * alpha;
      p.currZ += (predZ - p.currZ) * alpha;

      let dy = p.targetYaw - p.currYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      p.currYaw += dy * alpha;
    }
  }
}
