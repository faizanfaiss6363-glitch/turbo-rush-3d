import * as THREE from 'three';

function makeWheel(radius = 0.37, width = 0.28, caliperColor = 0xef4444, isLeft = false) {
  const pivotGroup = new THREE.Group();
  const spinGroup = new THREE.Group();
  pivotGroup.add(spinGroup);

  // Tire tread
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x161c26,
    roughness: 0.88,
    metalness: 0.08,
  });
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  spinGroup.add(tire);

  // Sidewall bevel lip
  const wallGeo = new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, width + 0.015, 20);
  wallGeo.rotateZ(Math.PI / 2);
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.55,
    metalness: 0.35,
  });
  spinGroup.add(new THREE.Mesh(wallGeo, wallMat));

  // Alloy rim outer barrel & inner dish
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.22,
    metalness: 0.85,
  });
  const outerSide = isLeft ? 1 : -1;
  const barrelGeo = new THREE.TorusGeometry(radius * 0.62, 0.028, 8, 20);
  barrelGeo.rotateY(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, rimMat);
  barrel.position.x = outerSide * (width * 0.45);
  spinGroup.add(barrel);

  // 5-spoke star pattern so wheel rotation is super crisp
  const spokeGeo = new THREE.BoxGeometry(0.032, radius * 1.18, 0.048);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.x = outerSide * (width * 0.42);
    spoke.rotation.x = (i * Math.PI) / 2.5;
    spinGroup.add(spoke);
  }

  // Center lug hub
  const hubGeo = new THREE.CylinderGeometry(0.075, 0.075, width + 0.03, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(
    hubGeo,
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.8 })
  );
  spinGroup.add(hub);

  // Non-spinning brake rotor + caliper attached to pivotGroup
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, 0.04, 16);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(
    rotorGeo,
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.85 })
  );
  rotor.position.x = -outerSide * 0.03;
  pivotGroup.add(rotor);

  const caliper = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.14, 0.11),
    new THREE.MeshStandardMaterial({ color: caliperColor, roughness: 0.35, metalness: 0.4 })
  );
  caliper.position.set(-outerSide * 0.02, 0.06, -0.11);
  pivotGroup.add(caliper);

  return { pivotGroup, spinGroup };
}

export function createPlayerCar(carDef, customColor = null) {
  const root = new THREE.Group();

  // Exterior group (shown in chase view)
  const exterior = new THREE.Group();
  root.add(exterior);

  // Chassis group tilts/bounces with suspension while wheels stay grounded
  const chassisGroup = new THREE.Group();
  exterior.add(chassisGroup);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: customColor ?? carDef.color,
    roughness: 0.18,
    metalness: 0.65,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.35,
  });
  const stripeMat = new THREE.MeshPhysicalMaterial({
    color: carDef.stripeColor,
    roughness: 0.24,
    metalness: 0.35,
    clearcoat: 0.8,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x141820,
    roughness: 0.58,
    metalness: 0.18,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a131f,
    roughness: 0.04,
    metalness: 0.1,
    transparent: true,
    opacity: 0.78,
    clearcoat: 1.0,
    envMapIntensity: 1.5,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.12,
    metalness: 0.95,
    envMapIntensity: 1.4,
  });

  const style = carDef.bodyStyle || 'coupe';
  const isSuper = style === 'super' || style === 'hyper' || style === 'openwheel';
  const isHatch = style === 'hatch' || style === 'rally';
  const isTall = style === 'suv' || style === 'truck';
  const isMuscle = style === 'muscle';
  const isOpenWheel = style === 'openwheel';
  const bodyHeight = isOpenWheel ? 0.34 : isSuper ? 0.44 : isTall ? 0.68 : 0.5;
  const bodyWidth = isOpenWheel ? 1.56 : isTall ? 2.08 : 1.94;

  // Main sculpted lower body
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(bodyWidth, bodyHeight, 4.38), paintMat);
  mainBody.position.y = isTall ? 0.62 : 0.52;
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  chassisGroup.add(mainBody);

  // Muscle hood blower / Rally roof lights / Hypercar fin
  if (isMuscle) {
    const blower = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.64), chromeMat);
    blower.position.set(0, 0.84, 1.45);
    chassisGroup.add(blower);
  } else if (style === 'hyper') {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 1.05), carbonMat);
    fin.position.set(0, 1.24, -1.18);
    chassisGroup.add(fin);
  } else if (isOpenWheel) {
    const frontWing = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.06, 0.46), carbonMat);
    frontWing.position.set(0, 0.24, 2.18);
    chassisGroup.add(frontWing);
  }

  // Side skirts
  [-0.98, 0.98].forEach((sx) => {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 2.3), carbonMat);
    skirt.position.set(sx, 0.27, 0);
    chassisGroup.add(skirt);

    // Flared front & rear wheel arch haunches
    [1.36, -1.36].forEach((wz) => {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.92), paintMat);
      arch.position.set(sx * 0.98, 0.56, wz);
      chassisGroup.add(arch);
    });
  });

  // Sloped front nose & splitter
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.24, 1.35), paintMat);
  nose.position.set(0, 0.58, 1.56);
  nose.rotation.x = 0.12;
  nose.castShadow = true;
  chassisGroup.add(nose);

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.08, 0.52), carbonMat);
  splitter.position.set(0, 0.23, 2.08);
  chassisGroup.add(splitter);

  // Front grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.18, 0.08), carbonMat);
  grille.position.set(0, 0.39, 2.21);
  chassisGroup.add(grille);

  // Cabin & angled windshield / rear glass
  const cabinLen = isHatch ? 1.85 : 1.55;
  const cabinZ = isHatch ? -0.32 : -0.18;

  // Cabin interior seats & dashboard (visible through tinted glass)
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.75 });
  [-0.36, 0.36].forEach((sx) => {
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.12), seatMat);
    seatBack.position.set(sx, 0.78, cabinZ - 0.18);
    seatBack.rotation.x = -0.15;
    chassisGroup.add(seatBack);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.1), seatMat);
    headrest.position.set(sx, 1.08, cabinZ - 0.22);
    chassisGroup.add(headrest);
  });

  // Cabin glass & pillars
  const cabinCore = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.44, cabinLen), glassMat);
  cabinCore.position.set(0, 0.96, cabinZ);
  cabinCore.castShadow = true;
  chassisGroup.add(cabinCore);

  // Realistic A/B/C pillars
  [-0.76, 0.76].forEach((px) => {
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 0.12), carbonMat);
    bPillar.position.set(px, 0.96, cabinZ);
    chassisGroup.add(bPillar);
  });

  // Angled windshield
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.06, 0.78), glassMat);
  windshield.position.set(0, 0.98, cabinZ + cabinLen / 2 + 0.22);
  windshield.rotation.x = 0.52;
  chassisGroup.add(windshield);

  // Angled rear window
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.06, isHatch ? 0.6 : 0.82), glassMat);
  rearGlass.position.set(0, 0.98, cabinZ - cabinLen / 2 - 0.2);
  rearGlass.rotation.x = isHatch ? -0.68 : -0.46;
  chassisGroup.add(rearGlass);

  // Painted roof cap + roof scoop
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.08, cabinLen - 0.2), paintMat);
  roof.position.set(0, 1.2, cabinZ);
  roof.castShadow = true;
  chassisGroup.add(roof);

  if (isSuper) {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.68), carbonMat);
    scoop.position.set(0, 1.28, cabinZ - 0.1);
    chassisGroup.add(scoop);
  }

  // Side mirrors
  [-0.94, 0.94].forEach((mx) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.16), paintMat);
    mirror.position.set(mx, 0.88, 0.62);
    chassisGroup.add(mirror);
  });

  // Racing stripes
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.025, 1.48), stripeMat);
  hoodStripe.position.set(0, 0.72, 1.54);
  hoodStripe.rotation.x = 0.12;
  chassisGroup.add(hoodStripe);

  const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, cabinLen - 0.2), stripeMat);
  roofStripe.position.set(0, 1.25, cabinZ);
  chassisGroup.add(roofStripe);

  // Rear wing + endplates
  const wingY = isSuper ? 1.09 : 0.98;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.07, 0.36), carbonMat);
  wing.position.set(0, wingY, -2.04);
  wing.castShadow = true;
  chassisGroup.add(wing);

  [-0.96, 0.96].forEach((ex) => {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.42), paintMat);
    plate.position.set(ex, wingY - 0.02, -2.04);
    chassisGroup.add(plate);
  });
  [-0.58, 0.58].forEach((px) => {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.28, 0.18), carbonMat);
    strut.position.set(px, wingY - 0.16, -2.04);
    chassisGroup.add(strut);
  });

  // Rear diffuser & dual exhausts with turbo flame glow
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.16, 0.24), carbonMat);
  diffuser.position.set(0, 0.29, -2.18);
  chassisGroup.add(diffuser);

  const exhaustFlames = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.0 });
  [-0.52, 0.52].forEach((ex) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 12), chromeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(ex, 0.32, -2.22);
    chassisGroup.add(pipe);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.42, 10), flameMat);
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(ex, 0.32, -2.44);
    chassisGroup.add(flame);
    exhaustFlames.push(flame);
  });

  // Headlights (+Z front) with projector housing & DRLs
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xfef9c3,
    emissiveIntensity: 1.4,
    roughness: 0.1,
  });
  const turnLeftMat = new THREE.MeshStandardMaterial({
    color: 0x3b1a04,
    emissive: 0xff9f0a,
    emissiveIntensity: 0.05,
    roughness: 0.2,
  });
  const turnRightMat = new THREE.MeshStandardMaterial({
    color: 0x3b1a04,
    emissive: 0xff9f0a,
    emissiveIntensity: 0.05,
    roughness: 0.2,
  });

  [-0.68, 0.68].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.08), headMat);
    hl.position.set(hx, 0.56, 2.2);
    chassisGroup.add(hl);

    // Front amber turn signal
    const ts = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.08, 0.09),
      hx > 0 ? turnLeftMat : turnRightMat
    );
    ts.position.set(hx + (hx > 0 ? 0.2 : -0.2), 0.56, 2.19);
    chassisGroup.add(ts);
  });

  // License plate (rear)
  const plateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.52, 0.14, 0.03),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 })
  );
  plateMesh.position.set(0, 0.44, -2.21);
  chassisGroup.add(plateMesh);

  // LED Taillight bar (-Z rear) + rear turn signals
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 1.0,
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.1, 0.08), tailMat);
  tailBar.position.set(0, 0.62, -2.2);
  chassisGroup.add(tailBar);

  [-0.82, 0.82].forEach((tx) => {
    const rts = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.1, 0.085),
      tx > 0 ? turnLeftMat : turnRightMat
    );
    rts.position.set(tx, 0.62, -2.2);
    chassisGroup.add(rts);
  });

  // Grounded Wheels with separate steer pivot + spin mesh
  const wheelCoords = [
    { pos: [-0.97, 0.37, 1.36], isLeft: false },  // Front Right (-X)
    { pos: [0.97, 0.37, 1.36], isLeft: true },    // Front Left (+X)
    { pos: [-0.97, 0.37, -1.36], isLeft: false }, // Rear Right
    { pos: [0.97, 0.37, -1.36], isLeft: true },   // Rear Left
  ];
  const wheels = wheelCoords.map(({ pos, isLeft }) => {
    const w = makeWheel(0.37, 0.28, carDef.color, isLeft);
    w.pivotGroup.position.set(pos[0], pos[1], pos[2]);
    exterior.add(w.pivotGroup);
    return w;
  });

  // Cockpit interior group (shown in first-person cockpit view)
  const cockpit = new THREE.Group();
  cockpit.visible = false;
  root.add(cockpit);

  const fpHood = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.2, 1.65), paintMat);
  fpHood.position.set(0, 0.72, 1.46);
  fpHood.rotation.x = 0.08;
  cockpit.add(fpHood);

  const fpStripe = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 1.6), stripeMat);
  fpStripe.position.set(0, 0.83, 1.46);
  fpStripe.rotation.x = 0.08;
  cockpit.add(fpStripe);

  // Side mirrors visible in cockpit peripheral vision
  [-0.96, 0.96].forEach((mx) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.11, 0.14), paintMat);
    m.position.set(mx, 0.96, 0.66);
    cockpit.add(m);
  });

  // Carbon dashboard cowl
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.34, 0.56), carbonMat);
  dash.position.set(0, 0.85, 0.62);
  cockpit.add(dash);

  const gaugeBg = new THREE.Mesh(
    new THREE.BoxGeometry(0.58, 0.17, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x060b14 })
  );
  gaugeBg.position.set(0.22, 1.0, 0.42);
  cockpit.add(gaugeBg);

  const speedFillMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  const speedFillBar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.055, 0.05), speedFillMat);
  speedFillBar.position.set(0.22, 1.0, 0.41);
  cockpit.add(speedFillBar);

  // Windshield A-pillars & visor
  [-0.84, 0.84].forEach((px) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 0.08), carbonMat);
    pillar.position.set(px, 1.25, 0.66);
    pillar.rotation.x = 0.38;
    cockpit.add(pillar);
  });
  const topHeader = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.1, 0.16), carbonMat);
  topHeader.position.set(0, 1.53, 0.52);
  cockpit.add(topHeader);

  // Steering wheel
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.22, 0.94, 0.34);
  steeringWheel.rotation.x = -0.32;
  cockpit.add(steeringWheel);

  const wheelRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.165, 0.025, 12, 28),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.42 })
  );
  steeringWheel.add(wheelRim);

  const wheelHub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.04, 14),
    new THREE.MeshStandardMaterial({ color: carDef.color, metalness: 0.55, roughness: 0.25 })
  );
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelHub);

  steeringWheel.add(new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.028, 0.02), carbonMat));
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.155, 0.02), carbonMat);
  spokeV.position.y = -0.075;
  steeringWheel.add(spokeV);

  const topMarker = new THREE.Mesh(
    new THREE.BoxGeometry(0.036, 0.055, 0.055),
    new THREE.MeshBasicMaterial({ color: 0xfacc15 })
  );
  topMarker.position.y = 0.165;
  steeringWheel.add(topMarker);

  // Neon underglow strip for premium / GT / Hyper cars
  let underglowMat = null;
  if ((carDef.ratings?.speed || 0) >= 82 || carDef.bodyStyle === 'hyper' || carDef.bodyStyle === 'gt') {
    const glowColor = carDef.stripeColor || carDef.color || 0x22d3ee;
    underglowMat = new THREE.MeshBasicMaterial({
      color: glowColor,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    });
    const underglow = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 3.6), underglowMat);
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.set(0, 0.05, 0);
    exterior.add(underglow);
  }

  return {
    root,
    exterior,
    chassisGroup,
    cockpit,
    steeringWheel,
    speedFillBar,
    paintMat,
    tailMat,
    turnLeftMat,
    turnRightMat,
    flameMat,
    exhaustFlames,
    underglowMat,
    wheels,
  };
}

export function createSimpleVehicle(options = {}) {
  const {
    color = 0x3b82f6,
    type = 'sedan', // 'sedan' | 'van' | 'truck' | 'racer'
    stripeColor = 0xffffff,
  } = options;

  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.35,
    metalness: 0.32,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1322, roughness: 0.1, metalness: 0.85 });

  let length = 4.25;
  let width = 1.92;

  if (type === 'van') {
    length = 4.75;
    width = 2.06;
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, 1.32, length), bodyMat);
    body.position.y = 0.92;
    body.castShadow = true;
    group.add(body);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(width - 0.22, 0.52, 0.1), glassMat);
    windshield.position.set(0, 1.2, length / 2 + 0.01);
    group.add(windshield);
  } else if (type === 'truck') {
    length = 5.65;
    width = 2.16;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(width, 1.38, 1.72), bodyMat);
    cab.position.set(0, 0.96, 1.82);
    cab.castShadow = true;
    group.add(cab);

    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, 1.64, 3.62),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6 })
    );
    cargo.position.set(0, 1.1, -0.95);
    cargo.castShadow = true;
    group.add(cargo);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(width - 0.24, 0.52, 0.08), glassMat);
    windshield.position.set(0, 1.25, 2.68);
    group.add(windshield);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, 0.54, length), bodyMat);
    body.position.y = 0.52;
    body.castShadow = true;
    group.add(body);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(width - 0.34, 0.46, 1.78), glassMat);
    cabin.position.set(0, 0.96, -0.16);
    cabin.castShadow = true;
    group.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(width - 0.42, 0.08, 1.4), bodyMat);
    roof.position.set(0, 1.22, -0.18);
    group.add(roof);

    if (type === 'racer') {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.03, length - 0.15),
        new THREE.MeshStandardMaterial({ color: stripeColor, roughness: 0.3 })
      );
      stripe.position.set(0, 0.8, 0);
      group.add(stripe);

      const wing = new THREE.Mesh(new THREE.BoxGeometry(width - 0.04, 0.08, 0.34), darkMat);
      wing.position.set(0, 0.98, -length / 2 + 0.22);
      group.add(wing);
    }
  }

  // Headlights & Taillights
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const tlMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  [-width * 0.34, width * 0.34].forEach((lx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.13, 0.08), hlMat);
    hl.position.set(lx, 0.58, length / 2 + 0.02);
    group.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, 0.08), tlMat);
    tl.position.set(lx, 0.62, -length / 2 - 0.02);
    group.add(tl);
  });

  // Wheels with spinGroup returned for spinning animation
  const wheelZ = length * 0.32;
  const wheelCoords = [
    { x: -width / 2 - 0.03, z: wheelZ, isLeft: false },
    { x: width / 2 + 0.03, z: wheelZ, isLeft: true },
    { x: -width / 2 - 0.03, z: -wheelZ, isLeft: false },
    { x: width / 2 + 0.03, z: -wheelZ, isLeft: true },
  ];
  const wheels = wheelCoords.map(({ x, z, isLeft }) => {
    const w = makeWheel(0.36, 0.24, color, isLeft);
    w.pivotGroup.position.set(x, 0.36, z);
    group.add(w.pivotGroup);
    return w;
  });

  return { group, length, width, wheels };
}

export function createPoliceCar() {
  const res = createSimpleVehicle({ type: 'racer', color: 0x0f172a, stripeColor: 0xf8fafc });
  const { group } = res;
  // White doors/roof panel
  const doorPanel = new THREE.Mesh(
    new THREE.BoxGeometry(1.92, 0.48, 1.8),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
  );
  doorPanel.position.set(0, 0.53, 0.05);
  group.add(doorPanel);

  // Police Lightbar
  const barBase = new THREE.Mesh(
    new THREE.BoxGeometry(1.25, 0.1, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 })
  );
  barBase.position.set(0, 1.31, -0.18);
  group.add(barBase);

  const redLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.12, 0.24),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  redLight.position.set(-0.32, 1.35, -0.18);
  group.add(redLight);

  const blueLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.12, 0.24),
    new THREE.MeshBasicMaterial({ color: 0x3b82f6 })
  );
  blueLight.position.set(0.32, 1.35, -0.18);
  group.add(blueLight);

  return { ...res, redLight, blueLight };
}
