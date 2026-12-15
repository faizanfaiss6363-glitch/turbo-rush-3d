import { SaveManager } from './storage/SaveManager.js';
import { GoogleAuthManager } from './auth/GoogleAuthManager.js';
import { SoundManager } from './audio/SoundManager.js';
import { GameEngine } from './game/GameEngine.js';
import { UIManager } from './ui/UIManager.js';

const canvas = document.getElementById('game-canvas');
const minimapCanvas = document.getElementById('minimap-canvas');

let uiManager = null;
const authManager = new GoogleAuthManager((user) => {
  saveManager.switchAccount(authManager.getAccountKey());
  if (uiManager) {
    uiManager.onAccountChanged(user);
  }
});

const saveManager = new SaveManager(authManager.getAccountKey(), (status) => {
  if (!status.ok && uiManager) {
    uiManager.onToast(`SAVE FAILED: ${status.error}`, 'crash');
  }
});

const soundManager = new SoundManager(saveManager.data.muted, saveManager.data.audio);
uiManager = new UIManager(saveManager, soundManager, authManager);

const engine = new GameEngine(canvas, minimapCanvas, saveManager, soundManager, {
  onRaceStarted: (trackDef, cameraMode, mode) => uiManager.onRaceStarted(trackDef, cameraMode, mode),
  onOpenWorldStarted: () => uiManager.onOpenWorldStarted(),
  onOpenWorldHud: (data) => uiManager.onOpenWorldHud(data),
  onCameraChanged: (mode) => uiManager.onCameraChanged(mode),
  onCountdownTick: (label) => uiManager.onCountdownTick(label),
  onPauseChanged: (paused) => uiManager.onPauseChanged(paused),
  onToast: (text, kind) => uiManager.onToast(text, kind),
  onHudUpdate: (hud) => uiManager.onHudUpdate(hud),
  onRaceFinished: (res) => uiManager.onRaceFinished(res),
  onDistanceFinished: (res) => uiManager.onDistanceFinished(res),
  onQuitToMenu: () => uiManager.showScreen('menu'),
  onToggleMute: () => uiManager.toggleMute(),
  onInputsCleared: () => uiManager.clearTouchControls(),
});

uiManager.attachEngine(engine);
uiManager.renderSignInScreen();
uiManager.showScreen('signin');
