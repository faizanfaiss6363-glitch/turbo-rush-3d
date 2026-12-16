import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CARS, TRACKS, getEffectiveCarStats } from '../data/catalog.js';
import { DISTANCE_SCORING_RULES } from '../data/rulesRegistry.js';
import { ECONOMY_CONFIG, getNearMissRaceCap } from '../data/economyConfig.js';
import { TrackBuilder } from './TrackBuilder.js';
import { PlayerCar } from './PlayerCar.js';
import { TrafficManager } from './TrafficManager.js';
import { RivalManager } from './RivalManager.js';
import { OpenWorldSystem } from './OpenWorldSystem.js';
import { DistanceModeEngine } from './DistanceModeEngine.js';
import { createSimpleVehicle } from './CarFactory.js';
import { SentinelMonitor } from '../security/SentinelMonitor.js';

export class GameEngine {
  constructor(canvas, minimapCanvas, saveManager, soundManager, callbacks) {
    this.canvas = canvas;
    this.minimapCanvas = minimapCanvas;
    this.minimapCtx = minimapCanvas.getContext('2d');
    this.save = saveManager;
    this.sound = soundManager;
    this.callbacks = callbacks;

    this.state = 'menu'; // 'menu' | 'countdown' | 'racing' | 'distance' | 'openworld' | 'paused' | 'finished'
    this.prevActiveState = 'racing';
    this.cameraMode = 'chase'; // 'chase' | 'cockpit'
    this.gameMode = 'career'; // 'career' | 'distance' | 'online' | 'openworld'
    this.sentinel = new SentinelMonitor();
    this.openWorld = null;
    this.distanceEngine = null;
    this.multiplayer = null;
    this.remoteCarVisuals = new Map();
    this.weatherParticles = null;
    this.lightningTimer = 0;
    this.sentinelTickAcc = 0;
    this.distanceMeters = 0;
    this.distanceScore = 0;
    this.cleanDriveTimer = 0;
    this.fpsLastFrame = 0;

    this.input = {
      up: false,
      down: false,
      left: false,
      right: false,
      handbrake: false,
      shift: false,
      crouch: false,
      lookLeft: false,
      lookRight: false,
      lookBack: false,
      mouseDragging: false,
    };
    this.keyInput = {
      up: false,
      down: false,
      left: false,
      right: false,
      handbrake: false,
      shift: false,
      crouch: false,
      lookLeft: false,
      lookRight: false,
      lookBack: false,
    };
    this.touchInput = {
      up: false,
      down: false,
      left: false,
      right: false,
      handbrake: false,
      shift: false,
      crouch: false,
      lookLeft: false,
      lookRight: false,
      lookBack: false,
    };
    this.dragPointerId = null;
    this.dragStartX = 0;
    this.dragStartY = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.2, 1200);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.save.data.graphics?.antialias !== false,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = this.save.data.graphics?.shadows !== false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Generate realistic PBR environment reflections for clearcoat paint, glass & chrome
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.save.data.graphics?.reflections !== false ? this.envMap : null;
    pmrem.dispose();
    this.smokeGeo = new THREE.SphereGeometry(0.28, 6, 6);
    this.lastMenuRenderTime = 0;
    this.composer = null;
    this.bloomPass = null;
    this.skyGroup = null;
    this.clouds = [];
    this.fpsFrames = 0;
    this.fpsAccum = 0;
    this.lowFpsStreak = 0;

    this.initPostProcessing();
    this.applyGraphicsSettings();

    this.setupLights();

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.initEffectPools();
    this.smokeSpawnAcc = 0;

    this.track = null;
    this.trackDef = null;
    this.player = null;
    this.traffic = null;
    this.rivals = null;

    this.raceTime = 0;
    this.countdownTimer = 0;
    this.lastCountdownDigit = -1;
    this.nearMissCount = 0;
    this.nearMissCredits = 0;
    this.nearMissCombo = 0;
    this.comboTimer = 0;
    this.menuOrbitAngle = 0;

    this.minimapBounds = null;
    this.lastTime = performance.now();

    this.bindEvents();
    this.loadPreviewWorld();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  setupLights() {
    this.hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0xfde68a, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.45);
    this.sunLight.position.set(70, 110, 45);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 320;
    const d = 85;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  updateSunFollow() {
    if (!this.player) return;
    const p = this.player.pos;
    this.sunLight.position.set(p.x + 65, 115, p.z + 45);
    this.sunLight.target.position.set(p.x, 0, p.z);
    this.sunLight.target.updateMatrixWorld();
  }

  initPostProcessing() {
    try {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        0.34, // subtle arcade bloom strength
        0.55,
        0.86
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }
  }

  renderFrame() {
    const useBloom = Boolean(this.composer && this.save.data.graphics?.postProcessing);
    if (useBloom) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  captureScreenshot() {
    this.renderFrame();
    try {
      const dataUrl = this.canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `turbo-rush-3d-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return true;
    } catch {
      return false;
    }
  }

  initEffectPools() {
    this.effectGroup = new THREE.Group();
    this.scene.add(this.effectGroup);

    // 1. Pooled Tire Smoke (28 slots)
    this.smokePool = [];
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0 });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      mesh.visible = false;
      this.effectGroup.add(mesh);
      this.smokePool.push({ mesh, active: false, age: 0, life: 0.42, vy: 1.5 });
    }
    this.smokeCursor = 0;

    // 2. Pooled Collision Sparks (24 slots)
    const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.34);
    this.sparkPool = [];
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0 });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      this.effectGroup.add(mesh);
      this.sparkPool.push({ mesh, active: false, age: 0, life: 0.32, vx: 0, vy: 0, vz: 0 });
    }
    this.sparkCursor = 0;

    // 3. Pooled Tire Skid Marks (48 decals)
    const skidGeo = new THREE.PlaneGeometry(0.32, 1.5);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x090d16,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.skidPool = [];
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(skidGeo, skidMat);
      mesh.visible = false;
      this.effectGroup.add(mesh);
      this.skidPool.push({ mesh });
    }
    this.skidCursor = 0;
  }

  spawnSmokePuff(x, z) {
    if (!this.smokePool) return;
    const sp = this.smokePool[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.smokePool.length;
    sp.active = true;
    sp.age = 0;
    sp.life = 0.42;
    sp.vy = 1.4 + Math.random() * 0.7;
    sp.mesh.position.set(x, 0.22, z);
    sp.mesh.scale.set(1, 1, 1);
    sp.mesh.material.opacity = 0.5;
    sp.mesh.visible = true;
  }

  spawnSkidMark(x, z, yaw) {
    if (!this.skidPool) return;
    const sk = this.skidPool[this.skidCursor];
    this.skidCursor = (this.skidCursor + 1) % this.skidPool.length;
    sk.mesh.position.set(x, 0.035, z);
    sk.mesh.rotation.y = yaw;
    sk.mesh.visible = true;
  }

  spawnSparkBurst(x, z, count = 8) {
    if (!this.sparkPool) return;
    for (let i = 0; i < count; i++) {
      const sp = this.sparkPool[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % this.sparkPool.length;
      const angle = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 10;
      sp.active = true;
      sp.age = 0;
      sp.life = 0.24 + Math.random() * 0.14;
      sp.vx = Math.cos(angle) * spd;
      sp.vy = 3.5 + Math.random() * 5.0;
      sp.vz = Math.sin(angle) * spd;
      sp.mesh.position.set(x, 0.65, z);
      sp.mesh.rotation.set(Math.random(), angle, 0);
      sp.mesh.material.opacity = 1;
      sp.mesh.visible = true;
    }
  }

  updateSmoke(dt) {
    if (this.smokePool) {
      for (const sp of this.smokePool) {
        if (!sp.active) continue;
        sp.age += dt;
        if (sp.age >= sp.life) {
          sp.active = false;
          sp.mesh.visible = false;
          continue;
        }
        const t = sp.age / sp.life;
        sp.mesh.position.y += sp.vy * dt;
        const s = 1 + t * 2.4;
        sp.mesh.scale.set(s, s, s);
        sp.mesh.material.opacity = 0.5 * (1 - t);
      }
    }
    if (this.sparkPool) {
      for (const sp of this.sparkPool) {
        if (!sp.active) continue;
        sp.age += dt;
        if (sp.age >= sp.life) {
          sp.active = false;
          sp.mesh.visible = false;
          continue;
        }
        sp.vy -= 18 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y = Math.max(0.05, sp.mesh.position.y + sp.vy * dt);
        sp.mesh.position.z += sp.vz * dt;
        sp.mesh.material.opacity = 1 - sp.age / sp.life;
      }
    }
  }

  syncCombinedInput() {
    for (const key of Object.keys(this.keyInput)) {
      this.input[key] = Boolean(this.keyInput[key] || this.touchInput[key]);
    }
  }

  setTouchAction(action, active) {
    if (action in this.touchInput) {
      this.touchInput[action] = Boolean(active);
      this.syncCombinedInput();
    }
  }

  bindEvents() {
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
      this.applyGraphicsSettings();
      const isPortrait = h > w;
      document.body.classList.toggle('orientation-portrait', isPortrait);
      document.body.classList.toggle('orientation-landscape', !isPortrait);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', () => {
      handleResize();
      setTimeout(handleResize, 150);
    });
    screen.orientation?.addEventListener?.('change', () => {
      handleResize();
      setTimeout(handleResize, 150);
    });

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') this.keyInput.up = true;
      if (code === 'KeyS' || code === 'ArrowDown') this.keyInput.down = true;
      if (code === 'KeyA' || code === 'ArrowLeft') this.keyInput.left = true;
      if (code === 'KeyD' || code === 'ArrowRight') this.keyInput.right = true;
      if (code === 'KeyQ') this.keyInput.lookLeft = true;
      if (code === 'KeyE') this.keyInput.lookRight = true;
      if (code === 'KeyB') this.keyInput.lookBack = true;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.keyInput.shift = true;
      if (code === 'KeyC') this.keyInput.crouch = true;
      if (code === 'KeyF' && this.state === 'openworld' && this.openWorld) {
        this.openWorld.toggleVehicleEntry();
      }
      if (code === 'Space') {
        this.keyInput.handbrake = true;
        if (this.state === 'racing' || this.state === 'countdown' || this.state === 'distance' || this.state === 'openworld') {
          e.preventDefault();
        }
      }
      this.syncCombinedInput();

      if (e.repeat) return;

      if (code === 'KeyV' && (this.state === 'racing' || this.state === 'countdown' || this.state === 'distance')) {
        this.toggleCamera();
      }
      if ((code === 'Escape' || code === 'KeyP') && (this.state === 'racing' || this.state === 'distance' || this.state === 'openworld' || this.state === 'paused')) {
        this.togglePause();
      }
      if (code === 'KeyM') {
        this.callbacks.onToggleMute?.();
      }
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') this.keyInput.up = false;
      if (code === 'KeyS' || code === 'ArrowDown') this.keyInput.down = false;
      if (code === 'KeyA' || code === 'ArrowLeft') this.keyInput.left = false;
      if (code === 'KeyD' || code === 'ArrowRight') this.keyInput.right = false;
      if (code === 'KeyQ') this.keyInput.lookLeft = false;
      if (code === 'KeyE') this.keyInput.lookRight = false;
      if (code === 'KeyB') this.keyInput.lookBack = false;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.keyInput.shift = false;
      if (code === 'KeyC') this.keyInput.crouch = false;
      if (code === 'Space') this.keyInput.handbrake = false;
      this.syncCombinedInput();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.target !== this.canvas) return;
      this.dragPointerId = e.pointerId;
      this.input.mouseDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.input.mouseDragging || e.pointerId !== this.dragPointerId) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      // Dynamic FPS auto-downgrade monitor (drops 1 preset if FPS < 30 for 4s)
    this.fpsFrames += 1;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 1.0) {
      const avgFps = this.fpsFrames / this.fpsAccum;
      this.fpsFrames = 0;
      this.fpsAccum = 0;
      const preset = this.save.data.graphics?.preset || 'high';
      if (this.state !== 'menu' && avgFps < 30 && preset !== 'low') {
        this.lowFpsStreak += 1;
        if (this.lowFpsStreak >= 4) {
          this.lowFpsStreak = 0;
          const next = preset === 'ultra' ? 'high' : preset === 'high' ? 'medium' : 'low';
          this.save.applyGraphicsPreset(next);
          this.applyGraphicsSettings();
          this.callbacks.onToast?.(`Auto-Quality: Switched to ${next.toUpperCase()} for smoother FPS`, 'nearmiss');
        }
      } else {
        this.lowFpsStreak = 0;
      }
    }

    if (this.skyGroup && this.player) {
      this.skyGroup.position.set(this.player.pos.x, 0, this.player.pos.z);
    }
    if (this.clouds.length > 0) {
      for (const c of this.clouds) {
        c.mesh.position.x += c.speed * rawDt;
        if (c.mesh.position.x > 550) c.mesh.position.x = -550;
      }
    }

    if (this.state === 'menu') {
        this.menuOrbitAngle -= dx * 0.008;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
      } else if (this.player) {
        this.player.targetLookYaw = Math.max(-Math.PI, Math.min(Math.PI, -dx * 0.009));
        this.player.targetLookPitch = Math.max(-0.4, Math.min(0.6, dy * 0.004));
      }
    });

    const endDrag = (e) => {
      if (e.pointerId !== this.dragPointerId) return;
      this.dragPointerId = null;
      this.input.mouseDragging = false;
      if (this.player) {
        this.player.targetLookYaw = 0;
        this.player.targetLookPitch = 0;
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    window.addEventListener('blur', () => {
      this.clearInputs();
    });
  }

  clearInputs() {
    for (const key of Object.keys(this.keyInput)) {
      this.keyInput[key] = false;
      this.touchInput[key] = false;
      this.input[key] = false;
    }
    this.dragPointerId = null;
    this.input.mouseDragging = false;
    this.callbacks.onInputsCleared?.();
  }

  applyGraphicsSettings() {
    const gfx = this.save.data.graphics || {};
    const isMobile = this.save.getControlMode() === 'mobile';
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isPortrait = h > w;
    const inGameplay = this.state !== 'menu';
    const isDualActive = isMobile && isPortrait && this.save.isDualMode() && inGameplay;
    const renderH = isDualActive ? Math.max(220, Math.round(h * 0.6)) : h;

    const maxDpr = isMobile ? 1.15 : 2.0;
    const pr = Math.min(window.devicePixelRatio || 1, maxDpr) * (gfx.renderScale ?? 1.0);
    this.renderer.setPixelRatio(Math.max(0.5, pr));
    this.renderer.setSize(w, renderH, true);
    this.canvas.style.width = '100vw';
    this.canvas.style.height = isDualActive ? '60dvh' : '100vh';
    this.camera.aspect = w / Math.max(1, renderH);

    const useShadows = gfx.shadows !== false;
    this.renderer.shadowMap.enabled = useShadows;
    if (this.sunLight) {
      this.sunLight.castShadow = useShadows;
      const sz = isMobile ? Math.min(1024, gfx.shadowMapSize || 1024) : (gfx.shadowMapSize || 2048);
      if (this.sunLight.shadow.mapSize.width !== sz) {
        this.sunLight.shadow.mapSize.set(sz, sz);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
    }
    this.scene.environment = gfx.reflections !== false ? this.envMap : null;
    this.camera.far = gfx.drawDistance || (isMobile ? 500 : 1200);
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(Math.max(0.5, pr));
      this.composer.setSize(w, renderH);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(w, renderH);
    }
  }

  buildSkyDome(trackDef) {
    if (this.skyGroup) {
      this.worldGroup.remove(this.skyGroup);
      this.skyGroup = null;
      this.clouds = [];
    }
    const tod = trackDef.timeOfDay || 'day';
    const isNight = tod === 'night';
    const isSunset = tod === 'sunset';

    const skyGroup = new THREE.Group();
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 128;
    const ctx = skyCanvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    if (isNight) {
      grad.addColorStop(0, '#020617');
      grad.addColorStop(0.55, '#0f172a');
      grad.addColorStop(1, '#1e1b4b');
    } else if (isSunset) {
      grad.addColorStop(0, '#1e3a8a');
      grad.addColorStop(0.45, '#db2777');
      grad.addColorStop(0.75, '#f97316');
      grad.addColorStop(1, '#fde047');
    } else {
      grad.addColorStop(0, '#0284c7');
      grad.addColorStop(0.55, '#7dd3fc');
      grad.addColorStop(1, '#e0f2fe');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 4, 128);

    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(950, 20, 14),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    skyGroup.add(dome);

    // Sun or Moon disc
    const celestialColor = isNight ? 0xe2e8f0 : isSunset ? 0xfb923c : 0xfef08a;
    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(isNight ? 28 : 42, 24),
      new THREE.MeshBasicMaterial({ color: celestialColor, fog: false })
    );
    sunDisc.position.set(280, isSunset ? 110 : 260, -520);
    sunDisc.lookAt(0, 0, 0);
    skyGroup.add(sunDisc);

    // Lightweight drifting clouds (fewer on Low quality)
    const cloudCount = this.save.data.graphics?.preset === 'low' ? 6 : 14;
    const cloudMat = new THREE.MeshBasicMaterial({
      color: isNight ? 0x334155 : isSunset ? 0xfdba74 : 0xf8fafc,
      transparent: true,
      opacity: isNight ? 0.35 : 0.72,
      fog: false,
    });
    const cloudGeo = new THREE.BoxGeometry(36, 6, 18);
    for (let i = 0; i < cloudCount; i++) {
      const c = new THREE.Mesh(cloudGeo, cloudMat);
      const ang = (i / cloudCount) * Math.PI * 2;
      const dist = 260 + (i % 3) * 110;
      c.position.set(Math.cos(ang) * dist, 115 + (i % 4) * 18, Math.sin(ang) * dist);
      c.scale.set(0.8 + (i % 3) * 0.45, 1, 0.8 + (i % 2) * 0.4);
      skyGroup.add(c);
      this.clouds.push({ mesh: c, speed: 3 + (i % 4) * 1.2 });
    }

    this.skyGroup = skyGroup;
    this.worldGroup.add(skyGroup);
  }

  applyWeatherAndLighting(trackDef) {
    if (this.weatherParticles) {
      this.worldGroup.remove(this.weatherParticles);
      this.weatherParticles = null;
    }

    const tod = trackDef.timeOfDay || 'day';
    const weather = trackDef.weather || 'sunny';
    const isNight = tod === 'night';
    const isSunset = tod === 'sunset';

    this.scene.background = new THREE.Color(trackDef.skyColor);
    const fogFar = weather === 'fog' ? 280 : weather === 'heavy_rain' || weather === 'thunderstorm' ? 380 : (this.save.data.graphics?.drawDistance || 700);
    this.scene.fog = new THREE.Fog(trackDef.fogColor, isNight ? 90 : 160, fogFar);
    this.buildSkyDome(trackDef);

    if (isNight) {
      this.hemiLight.intensity = 0.42;
      this.sunLight.intensity = 0.45;
      this.sunLight.color.setHex(0x93c5fd);
    } else if (isSunset) {
      this.hemiLight.intensity = 0.75;
      this.sunLight.intensity = 1.25;
      this.sunLight.color.setHex(0xfdba74);
    } else {
      this.hemiLight.intensity = 0.92;
      this.sunLight.intensity = 1.45;
      this.sunLight.color.setHex(0xfffbeb);
    }

    if (this.player) {
      const lightsOn = isNight || weather === 'heavy_rain' || weather === 'thunderstorm' || weather === 'fog';
      this.player.setHeadlights(lightsOn);
    }

    if (weather === 'light_rain' || weather === 'heavy_rain' || weather === 'thunderstorm') {
      const count = weather === 'light_rain' ? 350 : 750;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 90;
        positions[i * 3 + 1] = Math.random() * 28;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 90;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({ color: 0xcbd5e1, size: 0.24, transparent: true, opacity: 0.65 });
      this.weatherParticles = new THREE.Points(geo, mat);
      this.worldGroup.add(this.weatherParticles);
    }
  }

  updateWeatherParticles(dt) {
    if (!this.weatherParticles || !this.player) return;
    const p = this.player.pos;
    this.weatherParticles.position.set(p.x, 0, p.z);
    const posAttr = this.weatherParticles.geometry.getAttribute('position');
    for (let i = 0; i < posAttr.count; i++) {
      let y = posAttr.getY(i) - 34 * dt;
      if (y < 0) y = 28;
      posAttr.setY(i, y);
    }
    posAttr.needsUpdate = true;

    if (this.trackDef?.weather === 'thunderstorm') {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 4 + Math.random() * 7;
        this.sunLight.intensity = 3.4;
        this.sound.playThunder();
      } else if (this.sunLight.intensity > 0.6) {
        this.sunLight.intensity = Math.max(0.45, this.sunLight.intensity - dt * 8);
      }
    }
  }

  attachMultiplayer(mpClient) {
    this.multiplayer = mpClient;
  }

  syncRemoteCars(dt) {
    if (!this.multiplayer || !this.multiplayer.connected) return;
    this.multiplayer.interpolateRemotePlayers(dt);
    const activeIds = new Set();

    for (const [pid, rp] of this.multiplayer.remotePlayers.entries()) {
      activeIds.add(pid);
      let vis = this.remoteCarVisuals.get(pid);
      if (!vis) {
        const carDef = CARS.find((c) => c.id === rp.carId) || CARS[0];
        vis = createSimpleVehicle({ type: 'racer', color: carDef.color, stripeColor: carDef.stripeColor });
        this.worldGroup.add(vis.group);
        this.remoteCarVisuals.set(pid, vis);
      }
      vis.group.position.set(rp.currX, 0, rp.currZ);
      vis.group.rotation.y = rp.currYaw;
      const spin = (rp.speed * dt) / 0.36;
      vis.wheels.forEach((w) => {
        w.spinGroup.rotation.x += spin;
      });

      // Solid car-to-car collision with local player
      if (this.player && this.gameMode === 'online') {
        const dx = this.player.pos.x - rp.currX;
        const dz = this.player.pos.z - rp.currZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.01 && dist < 3.2) {
          const push = (3.2 - dist) * 0.5;
          this.player.pos.x += (dx / dist) * push;
          this.player.pos.z += (dz / dist) * push;
          this.player.speed *= 0.94;
        }
      }
    }

    for (const [pid, vis] of this.remoteCarVisuals.entries()) {
      if (!activeIds.has(pid)) {
        this.worldGroup.remove(vis.group);
        this.remoteCarVisuals.delete(pid);
      }
    }
  }
  buildWorld(trackId, carId, overrideTrafficScale = null) {
    this.remoteCarVisuals.clear();
    this.applyGraphicsSettings();
    if (this.openWorld) {
      this.openWorld.cleanup();
      this.openWorld = null;
    }
    if (this.distanceEngine) {
      this.distanceEngine.cleanup();
      this.distanceEngine = null;
    }
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }

    const baseTrack = TRACKS.find((t) => t.id === trackId) || TRACKS[0];
    const trackDef = overrideTrafficScale
      ? {
          ...baseTrack,
          trafficCount: Math.min(44, Math.round(baseTrack.trafficCount * overrideTrafficScale)),
          rivalPace: baseTrack.rivalPace * 0.98,
        }
      : baseTrack;
    const carDef = CARS.find((c) => c.id === carId) || CARS[0];
    const condPct = this.save.getCarCondition(carDef.id);
    const effectiveStats = getEffectiveCarStats(
      carDef,
      this.save.data.upgrades,
      trackDef.id,
      trackDef.weather || 'sunny',
      condPct / 100
    );

    this.trackDef = trackDef;
    this.sound.setCarClass(carDef.carClass);
    this.sound.setCarProfile(carDef.id);

    this.track = new TrackBuilder(trackDef, this.save.data.graphics);
    this.worldGroup.add(this.track.group);

    this.traffic = new TrafficManager(this.track, trackDef);
    this.worldGroup.add(this.traffic.group);

    this.rivals = new RivalManager(this.track, trackDef);
    this.worldGroup.add(this.rivals.group);

    this.player = new PlayerCar(carDef, effectiveStats, this.track, {
      customColor: this.save.getCarColor(carDef),
      initialCondition: condPct,
    });
    this.player.setCameraMode(this.cameraMode);
    this.worldGroup.add(this.player.mesh);

    this.applyWeatherAndLighting(trackDef);
    this.computeMinimapBounds();
  }

  loadPreviewWorld() {
    this.state = 'menu';
    this.gameMode = 'career';
    this.sound.stopEngine();
    this.sound.stopSiren();
    this.buildWorld(this.save.data.selectedTrackId, this.save.data.selectedCarId);
  }

  startRace(mode = 'career') {
    this.gameMode = mode;
    this.clearInputs();
    this.sentinel.resetSession();
    this.buildWorld(this.save.data.selectedTrackId, this.save.data.selectedCarId);
    this.player.setCameraMode(this.cameraMode);

    this.raceTime = 0;
    this.nearMissCount = 0;
    this.nearMissCredits = 0;
    this.nearMissCombo = 0;
    this.comboTimer = 0;

    this.state = 'countdown';
    this.prevActiveState = 'racing';
    const tag = document.querySelector('.minimap-tag');
    if (tag) tag.textContent = 'TRACK MAP';
    this.countdownTimer = 3.2;
    this.lastCountdownDigit = -1;
    this.sound.startEngine();
    this.sound.playEngineStartup();
    this.sound.startMusic();
    this.callbacks.onRaceStarted?.(this.trackDef, this.cameraMode, mode);
    if (mode === 'career' && this.trackDef.level <= 3) {
      const isMob = this.save.getControlMode() === 'mobile';
      const hint = isMob
        ? `Tutorial Lv.${this.trackDef.level}: Tap GAS/BRAKE, ◀/▶ Steer, DRIFT to slide!`
        : `Tutorial Lv.${this.trackDef.level}: W/S Drive • A/D Steer • Space Drift • V Camera`;
      setTimeout(() => this.callbacks.onToast?.(hint, 'nearmiss'), 3400);
    }
  }

  startDistanceMode() {
    this.gameMode = 'distance';
    this.clearInputs();
    this.sentinel.resetSession();
    if (this.openWorld) {
      this.openWorld.cleanup();
      this.openWorld = null;
    }
    if (this.distanceEngine) {
      this.distanceEngine.cleanup();
      this.distanceEngine = null;
    }
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }

    const carDef = CARS.find((c) => c.id === this.save.data.selectedCarId) || CARS[0];
    const effectiveStats = getEffectiveCarStats(carDef, this.save.data.upgrades, null, 'sunny', 1.0);

    this.scene.background = new THREE.Color(0x0f172a);
    this.scene.fog = new THREE.Fog(0x1e293b, 140, 420);
    this.hemiLight.intensity = 0.85;
    this.sunLight.intensity = 1.25;
    this.buildSkyDome({ timeOfDay: 'sunset', weather: 'sunny' });
    const tag = document.querySelector('.minimap-tag');
    if (tag) tag.textContent = 'HIGHWAY MAP';

    this.distanceEngine = new DistanceModeEngine(
      this.scene,
      carDef,
      effectiveStats,
      this.save,
      this.sound,
      {
        ...this.callbacks,
        onDistanceRunEnded: (summary) => this.finishDistanceRun(summary),
      }
    );
    this.distanceEngine.start(this.cameraMode);

    this.state = 'distance';
    this.prevActiveState = 'distance';
    this.callbacks.onRaceStarted?.({ name: 'Endless Highway — Distance Mode' }, this.cameraMode, 'distance');
  }

  startOpenWorld() {
    this.gameMode = 'openworld';
    this.clearInputs();
    this.sentinel.resetSession();
    if (this.openWorld) {
      this.openWorld.cleanup();
      this.openWorld = null;
    }
    if (this.distanceEngine) {
      this.distanceEngine.cleanup();
      this.distanceEngine = null;
    }
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }
    this.scene.background = new THREE.Color(0x0f172a);
    this.scene.fog = new THREE.Fog(0x1e293b, 140, 620);
    this.hemiLight.intensity = 0.85;
    this.sunLight.intensity = 1.25;

    this.openWorld = new OpenWorldSystem(this.scene, this.save, this.sound, this.callbacks);
    this.openWorld.start();
    this.state = 'openworld';
    this.prevActiveState = 'openworld';
    this.callbacks.onOpenWorldStarted?.();
  }

  toggleCamera() {
    this.cameraMode = this.cameraMode === 'chase' ? 'cockpit' : 'chase';
    if (this.player) {
      this.player.setCameraMode(this.cameraMode);
    }
    if (this.distanceEngine) {
      this.distanceEngine.setCameraMode(this.cameraMode);
    }
    this.callbacks.onCameraChanged?.(this.cameraMode);
    return this.cameraMode;
  }

  togglePause() {
    if (this.state === 'racing' || this.state === 'distance' || this.state === 'openworld') {
      this.prevActiveState = this.state;
      this.state = 'paused';
      this.clearInputs();
      this.sound.updateEngine(0, false);
      this.callbacks.onPauseChanged?.(true);
    } else if (this.state === 'paused') {
      this.state = this.prevActiveState || 'racing';
      this.lastTime = performance.now();
      this.callbacks.onPauseChanged?.(false);
    }
  }

  quitToMenu() {
    this.clearInputs();
    this.loadPreviewWorld();
    this.callbacks.onQuitToMenu?.();
  }

  computeMinimapBounds() {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of this.track.samples) {
      if (s.pos.x < minX) minX = s.pos.x;
      if (s.pos.x > maxX) maxX = s.pos.x;
      if (s.pos.z < minZ) minZ = s.pos.z;
      if (s.pos.z > maxZ) maxZ = s.pos.z;
    }
    this.minimapBounds = { minX, maxX, minZ, maxZ };
  }

  renderMinimap() {
    if (!this.minimapBounds || !this.track || !this.player) return;
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const pad = 16;

    ctx.clearRect(0, 0, w, h);

    const { minX, maxX, minZ, maxZ } = this.minimapBounds;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);

    const offX = (w - spanX * scale) * 0.5;
    const offY = (h - spanZ * scale) * 0.5;
    const toMap = (x, z) => [offX + (x - minX) * scale, offY + (z - minZ) * scale];

    // Track loop
    ctx.beginPath();
    this.track.samples.forEach((s, idx) => {
      const [mx, my] = toMap(s.pos.x, s.pos.z);
      if (idx === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Start line marker
    const [sx, sy] = toMap(this.track.samples[0].pos.x, this.track.samples[0].pos.z);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 3, sy - 3, 6, 6);

    // Rivals
    for (const r of this.rivals.rivals) {
      const [rx, ry] = toMap(r.pos.x, r.pos.z);
      ctx.beginPath();
      ctx.arc(rx, ry, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
    }

    // Player
    const [px, py] = toMap(this.player.pos.x, this.player.pos.z);
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#f97316';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  renderDistanceMinimap() {
    if (!this.distanceEngine || !this.minimapCtx) return;
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const eng = this.distanceEngine;

    ctx.clearRect(0, 0, w, h);

    const roadLeft = 22;
    const roadW = w - 44;
    const roadHalf = 11.2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(roadLeft, 4, roadW, h - 8);

    // Shoulder lines
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(roadLeft, 4, 2, h - 8);
    ctx.fillRect(roadLeft + roadW - 2, 4, 2, h - 8);

    // Center double yellow
    ctx.fillStyle = '#eab308';
    ctx.fillRect(w * 0.5 - 2, 4, 1.5, h - 8);
    ctx.fillRect(w * 0.5 + 0.5, 4, 1.5, h - 8);

    // Scrolling dashed lane dividers
    const viewAhead = 220;
    const viewBehind = 25;
    const totalRange = viewAhead + viewBehind;
    const toY = (dz) => h - 10 - ((dz + viewBehind) / totalRange) * (h - 18);
    const toX = (worldX) => roadLeft + ((worldX + roadHalf) / (roadHalf * 2)) * roadW;

    const scrollOffset = eng.pos.z % 24;
    ctx.fillStyle = 'rgba(248, 250, 252, 0.45)';
    for (let dz = -24 - scrollOffset; dz < viewAhead; dz += 24) {
      const y = toY(dz);
      ctx.fillRect(roadLeft + roadW * 0.25 - 1, y, 2, 7);
      ctx.fillRect(roadLeft + roadW * 0.75 - 1, y, 2, 7);
    }

    // Next 1 km milestone line
    const nextKmZ = (Math.floor(eng.pos.z / 1000) + 1) * 1000;
    const kmDz = nextKmZ - eng.pos.z;
    if (kmDz >= -viewBehind && kmDz <= viewAhead) {
      const ky = toY(kmDz);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.85)';
      ctx.fillRect(roadLeft, ky - 1, roadW, 2);
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText(`${Math.round(nextKmZ / 1000)}KM`, 2, ky + 3);
    }

    // Upcoming obstacles & traffic
    for (const obs of eng.obstacles) {
      const dz = obs.z - eng.pos.z;
      if (dz < -viewBehind || dz > viewAhead) continue;
      const oy = toY(dz);
      const ox = toX(obs.x);
      const ow = Math.max(6, (obs.hw * 2 / (roadHalf * 2)) * roadW);
      const oh = Math.max(4, (obs.hd * 2 / totalRange) * (h - 18));

      if (obs.type === 'traffic') {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(ox - ow * 0.5, oy - oh * 0.5, ow, oh);
      } else if (obs.type === 'barrier') {
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(ox - ow * 0.5, oy - 3, ow, 6);
      } else {
        ctx.fillStyle = '#f97316';
        ctx.fillRect(ox - ow * 0.5, oy - 3, ow, 6);
      }
    }

    // Player car marker
    const px = toX(eng.pos.x);
    const py = toY(0);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-eng.yaw * 0.7);
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(5, 5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  finishRace() {
    this.state = 'finished';
    this.clearInputs();
    this.sound.updateEngine(0, false);
    this.sound.playFinish();

    const pos = this.rivals.getPlayerPosition(this.player.unwrappedS);
    const consolation = this.trackDef.prizes[this.trackDef.prizes.length - 1] ?? ECONOMY_CONFIG.minConsolationCredits;
    const prize = this.trackDef.prizes[pos - 1] ?? consolation;
    const totalEarned = prize + this.nearMissCredits;

    this.save.addCredits(totalEarned);
    this.save.setCarCondition(this.player.carDef.id, this.player.getConditionPercent());
    const isBest = this.save.recordTrackResult(this.trackDef, pos, this.raceTime);

    this.callbacks.onRaceFinished?.({
      mode: this.gameMode,
      position: pos,
      totalRacers: this.rivals.rivals.length + 1,
      time: this.raceTime,
      nearMisses: this.nearMissCount,
      nearMissBonus: this.nearMissCredits,
      prize,
      totalEarned,
      isBest,
      trackName: this.trackDef.name,
      trackLevel: this.trackDef.level,
      highestLevel: this.save.data.highestCompletedLevel,
      carCondition: this.player.getConditionPercent(),
    });
  }

  finishDistanceRun(summary = null) {
    this.state = 'finished';
    this.clearInputs();
    this.sound.updateEngine(0, false);
    this.sound.playFinish();

    const data = summary || {
      crashed: false,
      distanceMeters: this.distanceEngine?.distanceMeters || 0,
      elapsedSec: this.distanceEngine?.elapsedSec || 0,
      nearMisses: this.distanceEngine?.nearMissCount || 0,
      score: Math.round(this.distanceEngine?.score || 0),
    };
    const carDef = this.distanceEngine?.carDef || CARS[0];

    const km = Math.round((data.distanceMeters / 1000) * 100) / 100;
    const prevBestKm = this.save.data.distanceStats.bestKm || 0;
    const score = Math.round(data.score);
    const rawCredits = Math.floor((score / 1000) * DISTANCE_SCORING_RULES.creditsPer1000Score);
    const earned = Math.min(DISTANCE_SCORING_RULES.maxCreditsPerRun, rawCredits);

    const validation = this.sentinel.validateDistanceRunPayload({
      carId: carDef.id,
      upgrades: this.save.data.upgrades,
      distanceMeters: data.distanceMeters,
      elapsedSec: data.elapsedSec,
      nearMisses: data.nearMisses,
      score,
    });

    const isNewBest = validation.valid && km > prevBestKm;
    if (validation.valid) {
      this.save.addCredits(earned);
      this.save.recordDistanceRun(km, score);
    }
    if (this.distanceEngine) {
      this.distanceEngine.cleanup();
      this.distanceEngine = null;
    }

    this.callbacks.onDistanceFinished?.({
      crashed: Boolean(data.crashed),
      km,
      bestKm: Math.max(prevBestKm, km),
      isNewBest,
      score,
      time: data.elapsedSec,
      nearMisses: data.nearMisses,
      earned: validation.valid ? earned : 0,
      valid: validation.valid,
      reason: validation.reason,
      carId: carDef.id,
      carName: carDef.name,
      upgrades: this.save.data.upgrades,
    });
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    const fpsLimit = this.save.data.graphics?.fpsLimit || 0;
    if (fpsLimit > 0 && now - this.fpsLastFrame < 1000 / fpsLimit - 1.5) {
      return;
    }
    this.fpsLastFrame = now;
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    // Dynamic FPS auto-downgrade monitor (drops 1 preset if FPS < 30 for 4s)
    this.fpsFrames += 1;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 1.0) {
      const avgFps = this.fpsFrames / this.fpsAccum;
      this.fpsFrames = 0;
      this.fpsAccum = 0;
      const preset = this.save.data.graphics?.preset || 'high';
      if (this.state !== 'menu' && avgFps < 30 && preset !== 'low') {
        this.lowFpsStreak += 1;
        if (this.lowFpsStreak >= 4) {
          this.lowFpsStreak = 0;
          const next = preset === 'ultra' ? 'high' : preset === 'high' ? 'medium' : 'low';
          this.save.applyGraphicsPreset(next);
          this.applyGraphicsSettings();
          this.callbacks.onToast?.(`Auto-Quality: Switched to ${next.toUpperCase()} for smoother FPS`, 'nearmiss');
        }
      } else {
        this.lowFpsStreak = 0;
      }
    }

    if (this.skyGroup && this.player) {
      this.skyGroup.position.set(this.player.pos.x, 0, this.player.pos.z);
    }
    if (this.clouds.length > 0) {
      for (const c of this.clouds) {
        c.mesh.position.x += c.speed * rawDt;
        if (c.mesh.position.x > 550) c.mesh.position.x = -550;
      }
    }

    if (this.state === 'menu') {
      // Throttle background 3D preview on mobile/low-end so UI scrolling & taps stay instant
      const isMobile = this.save.getControlMode() === 'mobile';
      if (isMobile && now - this.lastMenuRenderTime < 55) {
        return;
      }
      this.lastMenuRenderTime = now;
      if (!this.input.mouseDragging) {
        this.menuOrbitAngle += dt * 0.28;
      }
      if (this.traffic) this.traffic.update(dt * 0.7);
      if (this.player) {
        const p = this.player.pos;
        this.camera.position.set(
          p.x + Math.cos(this.menuOrbitAngle) * 8.6,
          2.9,
          p.z + Math.sin(this.menuOrbitAngle) * 8.6
        );
        this.camera.lookAt(p.x, 0.85, p.z);
        this.updateSunFollow();
      }
      this.renderFrame();
      return;
    }

    if (this.state === 'openworld' && this.openWorld) {
      this.openWorld.update(dt, this.input, this.camera);
      if (this.multiplayer?.connected && !this.openWorld.onFoot && this.openWorld.currentVehicle) {
        const v = this.openWorld.currentVehicle;
        this.multiplayer.sendPosition({
          x: v.pos.x,
          z: v.pos.z,
          yaw: this.openWorld.vehicleYaw,
          speed: this.openWorld.vehicleSpeed,
          lap: 1,
          prog: 0,
        });
        this.syncRemoteCars(dt);
      }
      this.renderFrame();
      return;
    }

    if (this.state === 'distance' && this.distanceEngine) {
      this.distanceEngine.update(dt, this.input, this.camera);
      if (this.skyGroup) {
        this.skyGroup.position.set(this.distanceEngine.pos.x, 0, this.distanceEngine.pos.z);
      }
      this.renderDistanceMinimap();
      this.renderFrame();
      return;
    }

    if (this.state === 'paused' || this.state === 'finished') {
      this.renderFrame();
      return;
    }

    if (this.state === 'countdown') {
      this.countdownTimer -= dt;
      const digit = Math.ceil(this.countdownTimer);
      if (digit !== this.lastCountdownDigit && digit >= 1 && digit <= 3) {
        this.lastCountdownDigit = digit;
        this.sound.playCountdown(false);
        this.callbacks.onCountdownTick?.(String(digit));
      }
      if (this.countdownTimer <= 0.35) {
        this.state = 'racing';
        this.sound.playCountdown(true);
        this.callbacks.onCountdownTick?.('GO!');
      }
      this.player.update(dt, this.input, false);
      this.traffic.update(dt);
      this.player.updateCamera(this.camera, dt, this.input);
      this.updateSunFollow();
      this.renderMinimap();
      this.renderFrame();
      return;
    }

    // Racing state
    this.raceTime += dt;

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.nearMissCombo = 0;
    }

    const playerStep = this.player.update(dt, this.input, true);
    this.traffic.update(dt);
    this.rivals.update(dt, this.player.unwrappedS, this.traffic.vehicles);

    if (this.player.drifting) {
      this.smokeSpawnAcc += dt;
      if (this.smokeSpawnAcc >= 0.04) {
        this.smokeSpawnAcc = 0;
        const fwd = new THREE.Vector3(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
        const rgt = new THREE.Vector3(-Math.cos(this.player.yaw), 0, Math.sin(this.player.yaw));
        [-0.95, 0.95].forEach((side) => {
          const sp = this.player.pos.clone().addScaledVector(fwd, -1.35).addScaledVector(rgt, side);
          this.spawnSmokePuff(sp.x, sp.z);
          this.spawnSkidMark(sp.x, sp.z, this.player.yaw);
        });
      }
    }
    this.updateSmoke(dt);

    const trafficEvents = this.traffic.checkPlayerInteractions(this.player);
    const rivalBumped = this.rivals.checkPlayerBump(this.player);

    const allowShake = this.save.data.graphics?.cameraShake !== false;
    if (trafficEvents.collided || rivalBumped || playerStep.hitBarrier) {
      this.spawnSparkBurst(this.player.pos.x, this.player.pos.z, trafficEvents.collided ? 12 : 6);
      if (trafficEvents.collided) {
        this.nearMissCombo = 0;
        this.cleanDriveTimer = 0;
        this.player.applyDamage(12, allowShake);
        this.sound.playCrash();
        this.callbacks.onToast?.('TRAFFIC IMPACT!', 'crash');
      } else if (rivalBumped) {
        this.player.applyDamage(4, allowShake);
        this.sound.playCrash();
      } else if (playerStep.hitBarrier) {
        this.player.applyDamage(3, allowShake);
      }
    }

    if (trafficEvents.nearMisses > 0) {
      for (let i = 0; i < trafficEvents.nearMisses; i++) {
        this.nearMissCount += 1;
        this.nearMissCombo = Math.min(ECONOMY_CONFIG.nearMiss.maxCombo, this.nearMissCombo + 1);
        this.comboTimer = 4.0;
        if (this.state === 'distance') {
          this.distanceScore += DISTANCE_SCORING_RULES.nearMissPoints * this.nearMissCombo;
          this.sound.playNearMiss();
          this.callbacks.onToast?.(`NEAR MISS x${this.nearMissCombo}! +${DISTANCE_SCORING_RULES.nearMissPoints * this.nearMissCombo} PTS`, 'nearmiss');
        } else {
          const cap = getNearMissRaceCap(this.trackDef.prizes[0]);
          const rawBonus =
            ECONOMY_CONFIG.nearMiss.baseCredits +
            (this.nearMissCombo - 1) * ECONOMY_CONFIG.nearMiss.comboStepCredits;
          const remaining = Math.max(0, cap - this.nearMissCredits);
          const bonus = Math.min(rawBonus, remaining);
          this.nearMissCredits += bonus;
          this.sound.playNearMiss();
          const label = bonus > 0
            ? (this.nearMissCombo > 1 ? `NEAR MISS x${this.nearMissCombo}! +${bonus} CR` : `NEAR MISS! +${bonus} CR`)
            : `NEAR MISS x${this.nearMissCombo}! (Max ${cap} CR cap reached)`;
          this.callbacks.onToast?.(label, 'nearmiss');
        }
      }
    }

    this.updateWeatherParticles(dt);
    this.sound.updateEngine(
      this.player.speed / this.player.stats.topSpeed,
      true,
      this.cameraMode === 'cockpit',
      {
        throttle: this.input.up,
        braking: this.input.down || this.input.handbrake,
        drifting: this.player.drifting,
        rearView: this.input.lookBack,
      }
    );
    this.player.updateCamera(this.camera, dt, { ...this.input, allowShake });
    this.updateSunFollow();
    this.renderMinimap();

    if (this.gameMode === 'online' && this.multiplayer?.connected) {
      this.syncRemoteCars(dt);
    }

    // Project Sentinel telemetry tick
    this.sentinelTickAcc += dt;
    if (this.sentinelTickAcc >= 0.35) {
      this.sentinelTickAcc = 0;
      this.sentinel.recordTelemetry({
        timestamp: now,
        mode: this.gameMode,
        carId: this.player.carDef.id,
        upgrades: this.save.data.upgrades,
        trackId: this.trackDef.id,
        weather: this.trackDef.weather || 'sunny',
        speedMs: Math.abs(this.player.speed),
        x: this.player.pos.x,
        z: this.player.pos.z,
        onFoot: false,
      });
    }

    if (this.state === 'distance') {
      const ds = Math.max(0, this.player.speed) * dt;
      this.distanceMeters += ds;
      this.cleanDriveTimer += dt;
      this.distanceScore += ds * DISTANCE_SCORING_RULES.basePointsPerMeter;
      if (this.cleanDriveTimer > 3) {
        this.distanceScore += DISTANCE_SCORING_RULES.cleanDriveBonusPerSec * dt;
      }
      const km = (this.distanceMeters / 1000).toFixed(2);
      this.callbacks.onHudUpdate?.({
        mode: 'distance',
        speedKmh: Math.round(Math.abs(this.player.speed) * 3.6),
        speedRatio: Math.min(1, Math.abs(this.player.speed) / this.player.stats.topSpeed),
        lap: 1,
        totalLaps: 1,
        progressPct: 0,
        distanceKm: km,
        distanceScore: Math.round(this.distanceScore),
        position: 1,
        totalRacers: 1,
        time: this.raceTime,
        raceCredits: Math.min(DISTANCE_SCORING_RULES.maxCreditsPerRun, Math.floor((this.distanceScore / 1000) * DISTANCE_SCORING_RULES.creditsPer1000Score)),
        drifting: this.player.drifting,
        conditionPct: this.player.getConditionPercent(),
      });
      this.renderFrame();
      return;
    }

    // Lap & progress
    const totalLen = this.track.totalLength;
    const totalTarget = totalLen * this.trackDef.laps;
    const clampedProgress = Math.max(0, this.player.unwrappedS);
    const currentLap = Math.min(this.trackDef.laps, Math.floor(clampedProgress / totalLen) + 1);
    const overallPct = Math.min(100, Math.floor((clampedProgress / totalTarget) * 100));
    const position = this.rivals.getPlayerPosition(this.player.unwrappedS);

    if (this.gameMode === 'online' && this.multiplayer?.connected) {
      this.multiplayer.sendPosition({
        x: this.player.pos.x,
        z: this.player.pos.z,
        yaw: this.player.yaw,
        speed: this.player.speed,
        lap: currentLap,
        prog: overallPct,
      });
    }

    this.callbacks.onHudUpdate?.({
      mode: this.gameMode,
      speedKmh: Math.round(Math.abs(this.player.speed) * 3.6),
      speedRatio: Math.min(1, Math.abs(this.player.speed) / this.player.stats.topSpeed),
      lap: currentLap,
      totalLaps: this.trackDef.laps,
      progressPct: overallPct,
      position,
      totalRacers: this.rivals.rivals.length + 1,
      time: this.raceTime,
      raceCredits: this.nearMissCredits,
      drifting: this.player.drifting,
      conditionPct: this.player.getConditionPercent(),
    });

    if (clampedProgress >= totalTarget) {
      if (this.gameMode === 'online' && this.multiplayer?.connected) {
        this.multiplayer.sendFinish();
      }
      this.finishRace();
    }

    this.renderFrame();
  }
}
