import * as THREE from 'three';

function makeRoadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Asphalt base (natural weathered dark tarmac)
  ctx.fillStyle = '#1e232b';
  ctx.fillRect(0, 0, 512, 512);

  // Fine aggregate asphalt grain
  for (let i = 0; i < 4800; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 24 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle tire wear tracks in lanes
  ctx.fillStyle = 'rgba(10, 12, 16, 0.25)';
  ctx.fillRect(68, 0, 26, 512);
  ctx.fillRect(184, 0, 26, 512);
  ctx.fillRect(302, 0, 26, 512);
  ctx.fillRect(418, 0, 26, 512);

  // Outer edge white lines
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(14, 0, 10, 512);
  ctx.fillRect(488, 0, 10, 512);

  // Double yellow center line
  ctx.fillStyle = '#facc15';
  ctx.fillRect(249, 0, 5, 512);
  ctx.fillRect(258, 0, 5, 512);

  // Dashed lane dividers at 25% and 75% width (4 lanes)
  ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
  for (let y = 16; y < 512; y += 64) {
    ctx.fillRect(131, y, 6, 34);
    ctx.fillRect(375, y, 6, 34);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeCurbTexture(colorA, colorB) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const hexA = '#' + new THREE.Color(colorA).getHexString();
  const hexB = '#' + new THREE.Color(colorB).getHexString();
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? hexA : hexB;
    ctx.fillRect(0, i * 64, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeCheckerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const size = 16;
  for (let y = 0; y < 64; y += size) {
    for (let x = 0; x < 256; x += size) {
      ctx.fillStyle = ((x / size + y / size) % 2 === 0) ? '#ffffff' : '#0f172a';
      ctx.fillRect(x, y, size, size);
    }
  }
  return new THREE.CanvasTexture(canvas);
}

export class TrackBuilder {
  constructor(trackDef, graphicsOptions = {}) {
    this.def = trackDef;
    this.graphicsOptions = graphicsOptions;
    this.roadHalfWidth = trackDef.roadHalfWidth;
    this.samples = [];
    this.totalLength = 0;
    this.group = new THREE.Group();
    this.buildData();
    this.buildMeshes();
  }

  buildData() {
    const vecPoints = this.def.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.curve = new THREE.CatmullRomCurve3(vecPoints, true, 'catmullrom', 0.5);

    const count = 640;
    const rawPts = [];
    for (let i = 0; i < count; i++) {
      rawPts.push(this.curve.getPointAt(i / count));
    }

    let accum = 0;
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      const curr = rawPts[i];
      const next = rawPts[(i + 1) % count];
      const prev = rawPts[(i - 1 + count) % count];
      if (i > 0) {
        accum += curr.distanceTo(prev);
      }
      const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
      // Right vector = tangent x up (in XZ plane, +Z forward -> -X right)
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const yaw = Math.atan2(tangent.x, tangent.z);

      this.samples.push({
        index: i,
        pos: curr,
        tangent,
        right,
        yaw,
        arcLen: accum,
      });
    }
    this.totalLength = accum + rawPts[0].distanceTo(rawPts[count - 1]);
  }

  sampleAtS(s) {
    const wrapped = ((s % this.totalLength) + this.totalLength) % this.totalLength;
    // Binary search on samples[].arcLen
    const arr = this.samples;
    let lo = 0;
    let hi = arr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (arr[mid].arcLen <= wrapped) lo = mid;
      else hi = mid - 1;
    }
    const a = arr[lo];
    const b = arr[(lo + 1) % arr.length];
    const segLen = lo === arr.length - 1 ? this.totalLength - a.arcLen : b.arcLen - a.arcLen;
    const t = segLen > 0.0001 ? (wrapped - a.arcLen) / segLen : 0;

    const pos = new THREE.Vector3().lerpVectors(a.pos, b.pos, t);
    const tangent = new THREE.Vector3().lerpVectors(a.tangent, b.tangent, t).normalize();
    const right = new THREE.Vector3().lerpVectors(a.right, b.right, t).normalize();
    const yaw = Math.atan2(tangent.x, tangent.z);

    return { pos, tangent, right, yaw, s: wrapped, index: lo };
  }

  projectPosition(worldPos, hintIndex = -1) {
    const arr = this.samples;
    const n = arr.length;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex >= 0 && hintIndex < n) {
      const window = 32;
      for (let offset = -window; offset <= window; offset++) {
        const idx = (hintIndex + offset + n) % n;
        const p = arr[idx].pos;
        const dx = worldPos.x - p.x;
        const dz = worldPos.z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
      // Fallback full scan if too far away
      if (bestDistSq > 900) {
        bestDistSq = Infinity;
        for (let i = 0; i < n; i++) {
          const p = arr[i].pos;
          const dx = worldPos.x - p.x;
          const dz = worldPos.z - p.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        const p = arr[i].pos;
        const dx = worldPos.x - p.x;
        const dz = worldPos.z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const sObj = arr[bestIdx];
    const relX = worldPos.x - sObj.pos.x;
    const relZ = worldPos.z - sObj.pos.z;
    const along = relX * sObj.tangent.x + relZ * sObj.tangent.z;
    const lateral = relX * sObj.right.x + relZ * sObj.right.z;
    const s = ((sObj.arcLen + along) % this.totalLength + this.totalLength) % this.totalLength;

    return {
      index: bestIdx,
      s,
      lateral,
      sample: sObj,
    };
  }

  buildMeshes() {
    const n = this.samples.length;
    const hw = this.roadHalfWidth;

    // Ground plane + outer ocean/canyon floor
    const groundGeo = new THREE.PlaneGeometry(2400, 2400);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: this.def.groundColor,
      roughness: 0.95,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.y = -0.08;
    ground.receiveShadow = true;
    this.group.add(ground);

    if (this.def.theme === 'coast') {
      const waterGeo = new THREE.PlaneGeometry(3600, 3600);
      waterGeo.rotateX(-Math.PI / 2);
      const waterMat = new THREE.MeshStandardMaterial({
        color: this.def.outerWaterColor,
        roughness: 0.25,
        metalness: 0.15,
      });
      const water = new THREE.Mesh(waterGeo, waterMat);
      water.position.set(520, -0.25, -180);
      this.group.add(water);
    }

    // Build Road Ribbon & Curbs
    const roadVerts = [];
    const roadUvs = [];
    const roadIndices = [];

    const curbVerts = [];
    const curbUvs = [];
    const curbIndices = [];

    const railVerts = [];
    const railIndices = [];

    const curbWidth = 1.1;
    const barrierOffset = hw + curbWidth + 0.35;

    for (let i = 0; i <= n; i++) {
      const s = this.samples[i % n];
      const vDist = i === n ? this.totalLength : s.arcLen;
      const pL = s.pos.clone().addScaledVector(s.right, -hw);
      const pR = s.pos.clone().addScaledVector(s.right, hw);

      roadVerts.push(pL.x, 0.02, pL.z, pR.x, 0.02, pR.z);
      roadUvs.push(0, vDist / 26, 1, vDist / 26);

      // Left & right curbs
      const cLL = s.pos.clone().addScaledVector(s.right, -(hw + curbWidth));
      const cRR = s.pos.clone().addScaledVector(s.right, hw + curbWidth);
      curbVerts.push(
        cLL.x, 0.03, cLL.z,
        pL.x, 0.03, pL.z,
        pR.x, 0.03, pR.z,
        cRR.x, 0.03, cRR.z
      );
      curbUvs.push(0, vDist / 8, 1, vDist / 8, 0, vDist / 8, 1, vDist / 8);

      // Barrier rail ribbon (left & right vertical strip)
      const bL = s.pos.clone().addScaledVector(s.right, -barrierOffset);
      const bR = s.pos.clone().addScaledVector(s.right, barrierOffset);
      railVerts.push(
        bL.x, 0.45, bL.z,
        bL.x, 1.05, bL.z,
        bR.x, 0.45, bR.z,
        bR.x, 1.05, bR.z
      );

      if (i < n) {
        const ri = i * 2;
        roadIndices.push(ri, ri + 1, ri + 2, ri + 1, ri + 3, ri + 2);

        const ci = i * 4;
        curbIndices.push(ci, ci + 1, ci + 4, ci + 1, ci + 5, ci + 4);
        curbIndices.push(ci + 2, ci + 3, ci + 6, ci + 3, ci + 7, ci + 6);

        railIndices.push(ci, ci + 1, ci + 4, ci + 1, ci + 5, ci + 4);
        railIndices.push(ci + 2, ci + 6, ci + 3, ci + 3, ci + 6, ci + 7);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
    roadGeo.setIndex(roadIndices);
    roadGeo.computeVertexNormals();
    const isWet = ['light_rain', 'heavy_rain', 'thunderstorm'].includes(this.def.weather);
    const roadMesh = new THREE.Mesh(
      roadGeo,
      new THREE.MeshStandardMaterial({
        map: makeRoadTexture(),
        roughness: isWet ? 0.24 : 0.78,
        metalness: isWet ? 0.24 : 0.04,
      })
    );
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbVerts, 3));
    curbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(curbUvs, 2));
    curbGeo.setIndex(curbIndices);
    curbGeo.computeVertexNormals();
    const curbMesh = new THREE.Mesh(
      curbGeo,
      new THREE.MeshStandardMaterial({
        map: makeCurbTexture(this.def.curbColorA, this.def.curbColorB),
        roughness: 0.6,
      })
    );
    this.group.add(curbMesh);

    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railVerts, 3));
    railGeo.setIndex(railIndices);
    railGeo.computeVertexNormals();
    const railMesh = new THREE.Mesh(
      railGeo,
      new THREE.MeshStandardMaterial({
        color: this.def.theme === 'canyon' ? 0x22d3ee : 0xe2e8f0,
        roughness: 0.4,
        metalness: 0.35,
        side: THREE.DoubleSide,
      })
    );
    this.group.add(railMesh);

    // Barrier posts every 8 samples
    const postGeo = new THREE.BoxGeometry(0.28, 1.05, 0.28);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 });
    for (let i = 0; i < n; i += 8) {
      const s = this.samples[i];
      [-barrierOffset, barrierOffset].forEach((offset) => {
        const post = new THREE.Mesh(postGeo, postMat);
        const p = s.pos.clone().addScaledVector(s.right, offset);
        post.position.set(p.x, 0.52, p.z);
        this.group.add(post);
      });
    }

    // Start / Finish Gantry, Grandstand & Checkered Line
    this.buildStartGantry();
    this.buildSkyAndClouds();

    // Scenery props safely outside road + barrier clearance
    this.buildScenery();
  }

  buildSkyAndClouds() {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    if (this.def.theme === 'coast') {
      grad.addColorStop(0.0, '#0284c7');
      grad.addColorStop(0.42, '#38bdf8');
      grad.addColorStop(0.72, '#bae6fd');
      grad.addColorStop(1.0, '#fef3c7');
    } else {
      grad.addColorStop(0.0, '#4c1d95');
      grad.addColorStop(0.38, '#db2777');
      grad.addColorStop(0.7, '#fb923c');
      grad.addColorStop(1.0, '#fde68a');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 256);

    const skyTex = new THREE.CanvasTexture(canvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(950, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    this.group.add(skyDome);

    // Sun disc
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(28, 16, 16),
      new THREE.MeshBasicMaterial({
        color: this.def.theme === 'coast' ? 0xfef08a : 0xfb923c,
        fog: false,
      })
    );
    sun.position.set(380, 190, -520);
    this.group.add(sun);

    // Fluffy stylized clouds
    const cloudMat = new THREE.MeshStandardMaterial({
      color: this.def.theme === 'coast' ? 0xffffff : 0xfed7aa,
      roughness: 0.95,
      emissive: this.def.theme === 'coast' ? 0x38bdf8 : 0x7c2d12,
      emissiveIntensity: 0.12,
    });
    for (let i = 0; i < 16; i++) {
      const cloud = new THREE.Group();
      const angle = (i / 16) * Math.PI * 2;
      const dist = 360 + (i % 3) * 110;
      const puffCount = 3 + (i % 3);
      for (let p = 0; p < puffCount; p++) {
        const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(12 + (p % 2) * 5, 1), cloudMat);
        puff.position.set((p - 1) * 14, (p % 2) * 4, ((p * 7) % 5) - 2);
        puff.scale.set(1.3, 0.72, 1.0);
        cloud.add(puff);
      }
      cloud.position.set(Math.cos(angle) * dist, 95 + (i % 4) * 18, Math.sin(angle) * dist - 160);
      cloud.lookAt(0, cloud.position.y, -160);
      this.group.add(cloud);
    }
  }

  buildStartGantry() {
    const start = this.samples[0];
    const gantry = new THREE.Group();
    gantry.position.copy(start.pos);
    gantry.rotation.y = start.yaw;

    const span = this.roadHalfWidth * 2 + 3.2;
    const pillarGeo = new THREE.BoxGeometry(0.9, 7.5, 0.9);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.4, roughness: 0.5 });

    [-span / 2, span / 2].forEach((px) => {
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(px, 3.75, 0);
      pillar.castShadow = true;
      gantry.add(pillar);
    });

    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(span + 1.0, 1.7, 0.9),
      new THREE.MeshStandardMaterial({
        color: this.def.theme === 'canyon' ? 0xec4899 : 0xf97316,
        emissive: this.def.theme === 'canyon' ? 0x831843 : 0x7c2d12,
        emissiveIntensity: 0.35,
      })
    );
    banner.position.set(0, 7.1, 0);
    gantry.add(banner);

    const checkerStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(this.roadHalfWidth * 2, 3.6),
      new THREE.MeshStandardMaterial({ map: makeCheckerTexture(), roughness: 0.6 })
    );
    checkerStrip.rotation.x = -Math.PI / 2;
    checkerStrip.position.set(0, 0.04, 0);
    gantry.add(checkerStrip);

    this.group.add(gantry);

    // Trackside Spectator Grandstand near Start/Finish
    const standSample = this.samples[10];
    const stand = new THREE.Group();
    const standPos = standSample.pos.clone().addScaledVector(standSample.right, -(this.roadHalfWidth + 14));
    stand.position.copy(standPos);
    stand.rotation.y = standSample.yaw;

    const baseMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
    const tierColors = [0xf97316, 0x38bdf8, 0xfacc15];
    for (let t = 0; t < 3; t++) {
      const tier = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 1.3 + t * 1.1, 28),
        new THREE.MeshStandardMaterial({ color: tierColors[t], roughness: 0.65 })
      );
      tier.position.set(-t * 2.8, (1.3 + t * 1.1) / 2, 0);
      tier.castShadow = true;
      stand.add(tier);
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.4, 29), baseMat);
    canopy.position.set(-2.8, 6.4, 0);
    canopy.castShadow = true;
    stand.add(canopy);
    this.group.add(stand);
  }

  buildScenery() {
    const n = this.samples.length;
    const minClearance = this.roadHalfWidth + 7.5;

    const isClearOfTrack = (x, z) => {
      for (let i = 0; i < n; i += 4) {
        const p = this.samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        if (dx * dx + dz * dz < minClearance * minClearance) return false;
      }
      return true;
    };

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 });
    const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.78 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x7c4a32, roughness: 0.92 });
    const rockTopMat = new THREE.MeshStandardMaterial({ color: 0x925e42, roughness: 0.88 });
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x2f5e35, roughness: 0.82 });
    const winMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e293b,
      roughness: 0.08,
      metalness: 0.2,
      clearcoat: 1.0,
      envMapIntensity: 1.4,
    });

    // Place props along the loop on both sides (scaled by vegetationDensity)
    const density = this.graphicsOptions.vegetationDensity ?? 1.0;
    const step = density < 0.5 ? 14 : density > 1.1 ? 7 : 9;
    const isNight = this.def.timeOfDay === 'night';
    const isUrban = ['city', 'night_neon', 'industrial', 'harbor'].includes(this.def.theme);
    const isForest = ['forest', 'alpine'].includes(this.def.theme);

    for (let i = 6; i < n; i += step) {
      const s = this.samples[i];
      const side = Math.floor(i / step) % 2 === 0 ? 1 : -1;
      const dist = this.roadHalfWidth + 10 + ((i * 17) % 24);
      const px = s.pos.x + s.right.x * side * dist;
      const pz = s.pos.z + s.right.z * side * dist;

      // Streetlights on night / urban / highway tracks
      if ((isNight || isUrban) && i % (step * 2) === 0) {
        const poleX = s.pos.x + s.right.x * side * (this.roadHalfWidth + 2.2);
        const poleZ = s.pos.z + s.right.z * side * (this.roadHalfWidth + 2.2);
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.16, 6.2, 6),
          new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7 })
        );
        pole.position.set(poleX, 3.1, poleZ);
        this.group.add(pole);
        const lamp = new THREE.Mesh(
          new THREE.BoxGeometry(0.8, 0.18, 0.4),
          new THREE.MeshBasicMaterial({ color: isNight ? 0xfef08a : 0xe2e8f0 })
        );
        lamp.position.set(poleX - s.right.x * side * 0.6, 6.15, poleZ - s.right.z * side * 0.6);
        this.group.add(lamp);
      }

      if (!isClearOfTrack(px, pz)) continue;

      if (this.def.theme === 'coast' || this.def.theme === 'harbor') {
        if (i % 27 === 0) {
          // Detailed coastal resort building with illuminated window bands
          const h = 9 + ((i * 7) % 15);
          const color = [0xfef08a, 0x38bdf8, 0xfb7185, 0xf8fafc][i % 4];
          const bldgGroup = new THREE.Group();
          const bldg = new THREE.Mesh(
            new THREE.BoxGeometry(8.5, h, 8.5),
            new THREE.MeshStandardMaterial({ color, roughness: 0.55 })
          );
          bldg.position.y = h / 2;
          bldg.castShadow = true;
          bldgGroup.add(bldg);

          const floors = density < 0.6 ? 0 : Math.floor(h / 3.5);
          for (let f = 1; f < floors; f++) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(8.65, 0.9, 8.65), winMat);
            band.position.y = f * 3.1;
            bldgGroup.add(band);
          }
          bldgGroup.position.set(px, 0, pz);
          this.group.add(bldgGroup);
        } else {
          // Multi-frond palm tree
          const tree = new THREE.Group();
          const h = 6.5 + (i % 4);
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.36, h, 7), trunkMat);
          trunk.position.y = h / 2;
          trunk.castShadow = true;
          tree.add(trunk);

          for (let f = 0; f < 6; f++) {
            const frondPivot = new THREE.Group();
            frondPivot.position.y = h;
            frondPivot.rotation.y = (f * Math.PI) / 3;
            const frond = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.12, 2.8), palmLeafMat);
            frond.position.set(0, 0.1, 1.35);
            frond.rotation.x = 0.28;
            frond.castShadow = true;
            frondPivot.add(frond);
            tree.add(frondPivot);
          }
          tree.position.set(px, 0, pz);
          this.group.add(tree);
        }
      } else if (isUrban) {
        if (i % 28 === 0) {
          const arch = new THREE.Group();
          arch.position.copy(s.pos);
          arch.rotation.y = s.yaw;
          const neonMat = new THREE.MeshBasicMaterial({ color: i % 56 === 0 ? 0x22d3ee : 0xec4899 });
          const span = this.roadHalfWidth * 2 + 2.8;
          const leftP = new THREE.Mesh(new THREE.BoxGeometry(0.48, 6.6, 0.48), neonMat);
          leftP.position.set(-span / 2, 3.3, 0);
          const rightP = leftP.clone();
          rightP.position.x = span / 2;
          const topBar = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 0.48, 0.48), neonMat);
          topBar.position.set(0, 6.6, 0);
          arch.add(leftP, rightP, topBar);
          this.group.add(arch);
        } else {
          const h = 14 + ((i * 13) % 28);
          const w = 8 + (i % 6);
          const tower = new THREE.Group();
          const bldgColor = this.def.theme === 'industrial' ? 0x44403c : 0x1e293b;
          const bldg = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, w),
            new THREE.MeshStandardMaterial({ color: bldgColor, roughness: 0.45, metalness: 0.35 })
          );
          bldg.position.y = h / 2;
          bldg.castShadow = true;
          tower.add(bldg);
          const floors = density < 0.6 ? 0 : Math.floor(h / 4);
          const bandMat = new THREE.MeshBasicMaterial({
            color: this.def.theme === 'night_neon' ? (i % 2 === 0 ? 0x38bdf8 : 0xf472b6) : 0xfef08a,
          });
          for (let f = 1; f < floors; f++) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.15, 0.55, w + 0.15), bandMat);
            band.position.y = f * 3.8;
            tower.add(band);
          }
          tower.position.set(px, 0, pz);
          this.group.add(tower);
        }
      } else if (isForest) {
        const isAlpine = this.def.theme === 'alpine';
        if (i % 24 === 0) {
          const h = 14 + ((i * 9) % 20);
          const peak = new THREE.Mesh(
            new THREE.ConeGeometry(9 + (i % 5), h, 6),
            new THREE.MeshStandardMaterial({ color: isAlpine ? 0xe2e8f0 : 0x475569, roughness: 0.85 })
          );
          peak.position.set(px, h / 2, pz);
          peak.castShadow = true;
          this.group.add(peak);
        } else {
          const tree = new THREE.Group();
          const h = 7 + (i % 5);
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.38, 2.2, 6), trunkMat);
          trunk.position.y = 1.1;
          tree.add(trunk);
          const pine = new THREE.Mesh(
            new THREE.ConeGeometry(2.1, h, 7),
            new THREE.MeshStandardMaterial({ color: isAlpine ? 0x0f766e : 0x166534, roughness: 0.8 })
          );
          pine.position.y = 2.2 + h / 2;
          pine.castShadow = true;
          tree.add(pine);
          tree.position.set(px, 0, pz);
          this.group.add(tree);
        }
      } else {
        // Canyon mesas, cacti, and neon arches
        if (i % 36 === 0) {
          const arch = new THREE.Group();
          arch.position.copy(s.pos);
          arch.rotation.y = s.yaw;
          const neonMat = new THREE.MeshBasicMaterial({ color: i % 72 === 0 ? 0x22d3ee : 0xf472b6 });
          const span = this.roadHalfWidth * 2 + 2.8;
          const leftP = new THREE.Mesh(new THREE.BoxGeometry(0.48, 6.4, 0.48), neonMat);
          leftP.position.set(-span / 2, 3.2, 0);
          const rightP = leftP.clone();
          rightP.position.x = span / 2;
          const topBar = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 0.48, 0.48), neonMat);
          topBar.position.set(0, 6.4, 0);
          arch.add(leftP, rightP, topBar);
          this.group.add(arch);
        } else if (i % 18 === 0) {
          const h = 11 + ((i * 11) % 18);
          const w = 10 + (i % 7);
          const mesa = new THREE.Group();
          const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.72, w, h * 0.65, 7), rockMat);
          tier1.position.y = h * 0.325;
          tier1.castShadow = true;
          mesa.add(tier1);
          const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.45, w * 0.64, h * 0.4, 7), rockTopMat);
          tier2.position.y = h * 0.82;
          tier2.castShadow = true;
          mesa.add(tier2);
          mesa.position.set(px, 0, pz);
          this.group.add(mesa);
        } else {
          const cactus = new THREE.Group();
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 4.4, 8), cactusMat);
          stem.position.y = 2.2;
          stem.castShadow = true;
          cactus.add(stem);
          [-1, 1].forEach((armSide, aIdx) => {
            const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 1.4, 6), cactusMat);
            arm.position.set(armSide * 0.62, 2.1 + aIdx * 0.6, 0);
            arm.rotation.z = -armSide * 0.55;
            cactus.add(arm);
          });
          cactus.position.set(px, 0, pz);
          this.group.add(cactus);
        }
      }
    }
  }
}
