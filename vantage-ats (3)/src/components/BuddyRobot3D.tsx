import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

interface BuddyRobot3DProps {
  onWaveFinished?: () => void;
  compact?: boolean;
  isSpeaking?: boolean;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function hasWebGLSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function createRoundedCapsuleBody(): THREE.Group {
  const robot = new THREE.Group();

  // Glossy pearl-white shell
  const whiteShellMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.14,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  // Soft sky-blue glossy accent (matching the Buddy mascot chest, ear mounts & shoulder trim)
  const skyBlueMat = new THREE.MeshPhysicalMaterial({
    color: 0x67b8ff,
    roughness: 0.2,
    metalness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });

  const deeperBlueMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.28,
    metalness: 0.35,
  });

  // Deep obsidian glossy visor face screen
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x060b14,
    roughness: 0.08,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });

  // Glowing cyan-teal HUD elements (happy crescent eyes, corner brackets, equalizer)
  const cyanHudGlowMat = new THREE.MeshStandardMaterial({
    color: 0x5eead4,
    emissive: 0x22d3ee,
    emissiveIntensity: 2.0,
    roughness: 0.18,
  });

  // Radiant chest core orb
  const chestCoreMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x38bdf8,
    emissiveIntensity: 2.3,
    roughness: 0.15,
  });

  const jointMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.5,
  });

  // ---------------- HEAD GROUP (Wide rounded squircle cushion + visor + corner brackets + side ear fins) ----------------
  const headGroup = new THREE.Group();
  headGroup.name = 'HeadGroup';
  headGroup.position.set(0, 0.72, 0);

  // Glossy white rounded-rectangle cushion head
  const headShellGeo = new RoundedBoxGeometry(1.36, 0.96, 0.84, 8, 0.28);
  const headMesh = new THREE.Mesh(headShellGeo, whiteShellMat);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Dark rounded visor screen on front
  const visorGeo = new RoundedBoxGeometry(1.06, 0.70, 0.12, 6, 0.16);
  const visorMesh = new THREE.Mesh(visorGeo, visorMat);
  visorMesh.position.set(0, 0, 0.385);
  headGroup.add(visorMesh);

  // Subtle sky-blue bezel rim framing the visor
  const bezelGeo = new RoundedBoxGeometry(1.11, 0.75, 0.06, 6, 0.18);
  const bezelMesh = new THREE.Mesh(bezelGeo, skyBlueMat);
  bezelMesh.position.set(0, 0, 0.365);
  headGroup.add(bezelMesh);

  // Four glowing cyan corner brackets inside the dark visor (┌ ┐ └ ┘)
  const bracketThickness = 0.018;
  const bracketLen = 0.095;
  const bracketDepth = 0.014;
  const cornerCoords: Array<{ x: number; y: number; sx: number; sy: number }> = [
    { x: -0.41, y: 0.24, sx: 1, sy: -1 }, // top-left ┌
    { x: 0.41, y: 0.24, sx: -1, sy: -1 }, // top-right ┐
    { x: -0.41, y: -0.24, sx: 1, sy: 1 }, // bottom-left └
    { x: 0.41, y: -0.24, sx: -1, sy: 1 }, // bottom-right ┘
  ];

  const hStripGeo = new THREE.BoxGeometry(bracketLen, bracketThickness, bracketDepth);
  const vStripGeo = new THREE.BoxGeometry(bracketThickness, bracketLen, bracketDepth);
  cornerCoords.forEach(({ x, y, sx, sy }) => {
    const hStrip = new THREE.Mesh(hStripGeo, cyanHudGlowMat);
    hStrip.position.set(x + sx * (bracketLen * 0.5 - bracketThickness * 0.5), y, 0.45);
    headGroup.add(hStrip);

    const vStrip = new THREE.Mesh(vStripGeo, cyanHudGlowMat);
    vStrip.position.set(x, y + sy * (bracketLen * 0.5 - bracketThickness * 0.5), 0.45);
    headGroup.add(vStrip);
  });

  // Two signature glowing arched crescent eyes (◠  ◠)
  const createCrescentEye = (name: string, xPos: number) => {
    const eyePivot = new THREE.Group();
    eyePivot.name = name;
    eyePivot.position.set(xPos, 0.01, 0.452);

    const arcGeo = new THREE.TorusGeometry(0.09, 0.024, 14, 28, Math.PI);
    const arcMesh = new THREE.Mesh(arcGeo, cyanHudGlowMat);
    eyePivot.add(arcMesh);

    const capGeo = new THREE.SphereGeometry(0.024, 12, 12);
    const leftCap = new THREE.Mesh(capGeo, cyanHudGlowMat);
    leftCap.position.set(-0.09, 0, 0);
    eyePivot.add(leftCap);

    const rightCap = new THREE.Mesh(capGeo, cyanHudGlowMat);
    rightCap.position.set(0.09, 0, 0);
    eyePivot.add(rightCap);

    return eyePivot;
  };

  headGroup.add(createCrescentEye('SmileEyeLeft', -0.19));
  headGroup.add(createCrescentEye('SmileEyeRight', 0.19));

  // Voice equalizer bars shown below the eyes while Buddy speaks a welcome greeting
  const voiceBarGroup = new THREE.Group();
  voiceBarGroup.name = 'VoiceBarGroup';
  voiceBarGroup.position.set(0, -0.165, 0.452);
  voiceBarGroup.visible = false;
  [-0.065, 0, 0.065].forEach((xOffset, idx) => {
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.028, 6, 12), cyanHudGlowMat);
    bar.name = `VoiceBar${idx}`;
    bar.position.set(xOffset, 0, 0);
    voiceBarGroup.add(bar);
  });
  headGroup.add(voiceBarGroup);

  // Side ear mounts + tilted fin/rabbit antennae (\   /)
  const createSideEar = (side: -1 | 1) => {
    const earMount = new THREE.Group();
    earMount.position.set(side * 0.70, 0.0, 0);

    // Inner white collar ring
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.06, 24), whiteShellMat);
    ring.rotation.z = Math.PI / 2;
    earMount.add(ring);

    // Soft sky-blue outer ear dome
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 20), skyBlueMat);
    dome.scale.set(0.68, 1, 1);
    dome.position.set(side * 0.03, 0, 0);
    earMount.add(dome);

    // Tilted tapered ear-fin antenna
    const finGroup = new THREE.Group();
    finGroup.position.set(side * 0.02, 0.12, 0);
    finGroup.rotation.z = -side * 0.40; // tilts outward on both sides

    const finCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.08, 16), deeperBlueMat);
    finCollar.position.set(0, 0.04, 0);
    finGroup.add(finCollar);

    const finBlade = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.24, 10, 18), whiteShellMat);
    finBlade.scale.set(0.82, 1.0, 0.62);
    finBlade.position.set(0, 0.21, 0);
    finGroup.add(finBlade);

    // Subtle glowing blue tip accent on inner ear fin
    const finAccent = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.12, 8, 12), skyBlueMat);
    finAccent.scale.set(0.7, 1.0, 0.55);
    finAccent.position.set(-side * 0.018, 0.22, 0.015);
    finGroup.add(finAccent);

    earMount.add(finGroup);
    return earMount;
  };

  headGroup.add(createSideEar(-1));
  headGroup.add(createSideEar(1));
  robot.add(headGroup);

  // ---------------- NECK & TWO-TONE HOVERING TORSO ----------------
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.14, 24), jointMat);
  neck.position.set(0, 0.20, 0);
  robot.add(neck);

  // Glossy white lower/main rounded body (legless hover-bot)
  const bodyGeo = new THREE.CapsuleGeometry(0.42, 0.28, 18, 32);
  bodyGeo.scale(1.06, 0.98, 0.90);
  const bodyMesh = new THREE.Mesh(bodyGeo, whiteShellMat);
  bodyMesh.position.set(0, -0.28, 0);
  bodyMesh.castShadow = true;
  robot.add(bodyMesh);

  // Sky-blue upper torso chest band / vest
  const chestVestGeo = new THREE.SphereGeometry(0.435, 32, 24, 0, Math.PI * 2, Math.PI * 0.18, Math.PI * 0.44);
  chestVestGeo.scale(1.06, 0.96, 0.91);
  const chestVestMesh = new THREE.Mesh(chestVestGeo, skyBlueMat);
  chestVestMesh.position.set(0, -0.22, 0.015);
  robot.add(chestVestMesh);

  // White collar rim around top of torso
  const collarRim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.032, 12, 28), whiteShellMat);
  collarRim.rotation.x = Math.PI / 2;
  collarRim.position.set(0, 0.11, 0);
  robot.add(collarRim);

  // Glowing circular chest core + outer sky-blue halo ring
  const chestRing = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.024, 16, 32), deeperBlueMat);
  chestRing.position.set(0, -0.17, 0.405);
  robot.add(chestRing);

  const chestCore = new THREE.Mesh(new THREE.SphereGeometry(0.105, 24, 24), chestCoreMat);
  chestCore.name = 'ChestCore';
  chestCore.scale.set(1, 1, 0.48);
  chestCore.position.set(0, -0.17, 0.40);
  robot.add(chestCore);

  // ---------------- ARMS (Viewer-left arm waves cheerfully; viewer-right arm rests gently out) ----------------
  const createArm = (name: string, xPos: number, side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(xPos, -0.06, 0.02);

    // Sky-blue shoulder cap
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.125, 18, 18), skyBlueMat);
    pivot.add(shoulder);

    // Tapered glossy white capsule arm/mitten
    const armGeo = new THREE.CapsuleGeometry(0.11, 0.28, 12, 20);
    const armMesh = new THREE.Mesh(armGeo, whiteShellMat);
    armMesh.position.set(0, -0.20, 0);
    pivot.add(armMesh);

    const handTip = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 18), whiteShellMat);
    handTip.position.set(0, -0.35, 0);
    pivot.add(handTip);

    pivot.rotation.z = side * 0.26;
    return pivot;
  };

  // Viewer-left arm (-x) is the waving arm, matching the attached Buddy illustration
  robot.add(createArm('WaveArmPivot', -0.53, -1));
  robot.add(createArm('IdleArmPivot', 0.53, 1));

  return robot;
}

export function BuddyRobot3D({
  onWaveFinished,
  compact = false,
  isSpeaking = false,
}: BuddyRobot3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onWaveFinishedRef = useRef(onWaveFinished);
  onWaveFinishedRef.current = onWaveFinished;
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;

  const [webglOk, setWebglOk] = useState(true);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!hasWebGLSupport()) {
      setWebglOk(false);
      onWaveFinishedRef.current?.();
      return;
    }

    const mountEl = containerRef.current;
    if (!mountEl) return;

    let disposed = false;
    let frameId = 0;
    let renderer: THREE.WebGLRenderer;
    let pmremGenerator: THREE.PMREMGenerator;
    let envTex: THREE.Texture;

    try {
      const isSoftwareGl = detectSoftwareGl();
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(mountEl.clientWidth || 320, mountEl.clientHeight || 320);

      mountEl.innerHTML = '';
      mountEl.appendChild(renderer.domElement);

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setWebglOk(false);
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(
        38,
        (mountEl.clientWidth || 320) / (mountEl.clientHeight || 320),
        0.1,
        50
      );
      camera.position.set(0, 0.22, 4.25);
      camera.lookAt(0, 0.14, 0);

      pmremGenerator = new THREE.PMREMGenerator(renderer);
      envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmremGenerator.dispose();

      // Balanced studio lighting (teal/cyan rim + warm key)
      const hemi = new THREE.HemisphereLight(0x99f6e4, 0x0b0f17, 0.85);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff8f0, 1.55);
      keyLight.position.set(3, 5, 4);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x2dd4bf, 1.35);
      rimLight.position.set(-3, 2, -3);
      scene.add(rimLight);

      // Soft contact shadow disc
      const shadowGeo = new THREE.CircleGeometry(0.7, 32);
      const shadowMat = new THREE.MeshBasicMaterial({
        color: 0x04070c,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = -0.98;
      scene.add(shadowPlane);

      const buddyRoot = new THREE.Group();
      scene.add(buddyRoot);

      const proceduralRobot = createRoundedCapsuleBody();
      buddyRoot.add(proceduralRobot);

      let gltfMixer: THREE.AnimationMixer | null = null;
      let usingGltf = false;

      // Optional GLB override if public/buddy.glb exists
      fetch('/buddy.glb', { method: 'HEAD' })
        .then((res) => {
          if (!res.ok || disposed) return;
          const contentType = res.headers.get('content-type') ?? '';
          if (contentType.includes('text/html')) return;
          const loader = new GLTFLoader();
          loader.load('/buddy.glb', (gltf) => {
            if (disposed) return;
            buddyRoot.remove(proceduralRobot);
            const model = gltf.scene;
            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z) || 1;
            model.scale.setScalar(1.8 / maxDim);
            model.position.sub(center.multiplyScalar(1.8 / maxDim));
            buddyRoot.add(model);
            usingGltf = true;
            if (gltf.animations.length > 0) {
              gltfMixer = new THREE.AnimationMixer(model);
              gltfMixer.clipAction(gltf.animations[0]).play();
            }
          });
        })
        .catch(() => {
          // Keep procedural robot cleanly
        });

      const clock = new THREE.Clock();
      let waveSignaled = prefersReducedMotion;
      if (prefersReducedMotion) {
        onWaveFinishedRef.current?.();
      }

      const afterDraw = (cb: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      };

      const animate = () => {
        if (disposed) return;
        const delta = clock.getDelta();
        const t = clock.getElapsedTime();

        if (gltfMixer) {
          gltfMixer.update(delta);
        }

        if (prefersReducedMotion) {
          buddyRoot.position.y = 0;
          buddyRoot.rotation.y = 0.14;
          const waveArm = proceduralRobot.getObjectByName('WaveArmPivot');
          if (waveArm) waveArm.rotation.z = -2.25;
          renderer.render(scene, camera);
          return;
        }

        // Gentle idle float & friendly angle toward viewer/form
        buddyRoot.position.y = Math.sin(t * 2.0) * 0.06;
        buddyRoot.rotation.y = 0.12 + Math.sin(t * 0.8) * 0.08;
        shadowPlane.scale.setScalar(1 - Math.sin(t * 2.0) * 0.04);

        const speakingNow = isSpeakingRef.current;

        if (!usingGltf) {
          const waveArm = proceduralRobot.getObjectByName('WaveArmPivot');
          const idleArm = proceduralRobot.getObjectByName('IdleArmPivot');
          const headGroup = proceduralRobot.getObjectByName('HeadGroup');
          const smileL = proceduralRobot.getObjectByName('SmileEyeLeft');
          const smileR = proceduralRobot.getObjectByName('SmileEyeRight');
          const voiceBarGroup = proceduralRobot.getObjectByName('VoiceBarGroup');
          const chestCore = proceduralRobot.getObjectByName('ChestCore');

          if (voiceBarGroup) {
            voiceBarGroup.visible = speakingNow;
            if (speakingNow) {
              for (let i = 0; i < 3; i++) {
                const bar = voiceBarGroup.getObjectByName(`VoiceBar${i}`);
                if (bar) {
                  bar.scale.y = 0.8 + Math.abs(Math.sin(t * 14 + i * 1.35)) * 1.9;
                }
              }
            }
          }

          if (chestCore) {
            const pulse = speakingNow ? 1 + Math.sin(t * 9) * 0.16 : 1 + Math.sin(t * 2.5) * 0.04;
            chestCore.scale.set(pulse, pulse, 0.48);
          }

          if (waveArm && idleArm && headGroup && smileL && smileR) {
            const speakGesture = speakingNow ? Math.sin(t * 5.2) * 0.09 : 0;
            // Viewer-right arm (+x) subtle sway
            idleArm.rotation.z = 0.28 + Math.sin(t * 1.8) * 0.04 + speakGesture;

            if (t < 0.8) {
              // Raise viewer-left arm (-x) up to wave!
              const p = THREE.MathUtils.smoothstep(t / 0.8, 0, 1);
              waveArm.rotation.z = THREE.MathUtils.lerp(-0.26, -2.35, p);
              headGroup.rotation.z = THREE.MathUtils.lerp(0, 0.08, p);
              headGroup.rotation.x = speakingNow ? Math.sin(t * 6) * 0.04 : 0;
            } else if (t < 3.5) {
              // Cheerful wave side-to-side
              const wave = Math.sin((t - 0.8) * 9.5) * 0.30;
              waveArm.rotation.z = -2.35 + wave;
              headGroup.rotation.z = 0.08 + Math.sin((t - 0.8) * 4.75) * 0.04;
              headGroup.rotation.x = speakingNow ? Math.sin(t * 6) * 0.05 : 0;
            } else if (t < 4.2) {
              // Smoothly lower arm into relaxed welcoming pose
              const p = THREE.MathUtils.smoothstep((t - 3.5) / 0.7, 0, 1);
              const restingWaveAngle = speakingNow ? -0.95 : -0.32;
              waveArm.rotation.z = THREE.MathUtils.lerp(-2.35, restingWaveAngle, p);
              headGroup.rotation.z = THREE.MathUtils.lerp(0.08, 0, p);
              headGroup.rotation.x = speakingNow ? Math.sin(t * 5.5) * 0.045 : 0;
              if (!waveSignaled) {
                waveSignaled = true;
                onWaveFinishedRef.current?.();
              }
            } else {
              if (!waveSignaled) {
                waveSignaled = true;
                onWaveFinishedRef.current?.();
              }
              // Keep subtle expressive gesture on waving arm while speaking
              const targetWaveIdle = speakingNow
                ? -1.15 + Math.sin(t * 5.0) * 0.16
                : -0.32 - Math.sin(t * 1.8) * 0.04;
              waveArm.rotation.z = THREE.MathUtils.lerp(waveArm.rotation.z, targetWaveIdle, 0.12);
              headGroup.rotation.z =
                Math.sin(t * 0.9) * 0.03 + (speakingNow ? Math.sin(t * 3.1) * 0.04 : 0);
              headGroup.rotation.x = speakingNow ? Math.sin(t * 5.5) * 0.055 : 0;

              // Friendly blink every ~4.2s on crescent eyes
              const blinkCycle = (t - 4.2) % 4.2;
              const isBlinking = blinkCycle > 4.02;
              const eyeScaleY = isBlinking ? 0.18 : speakingNow ? 1.06 + Math.sin(t * 8) * 0.05 : 1;
              smileL.scale.y = eyeScaleY;
              smileR.scale.y = eyeScaleY;
            }
          }
        } else if (t >= 3.5 && !waveSignaled) {
          waveSignaled = true;
          onWaveFinishedRef.current?.();
        }

        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(animate);
        } else {
          frameId = requestAnimationFrame(animate);
        }
      };

      animate();

      const handleResize = () => {
        if (!mountEl || disposed) return;
        const w = mountEl.clientWidth || 320;
        const h = mountEl.clientHeight || 320;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener('resize', handleResize);

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        window.removeEventListener('resize', handleResize);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        envTex?.dispose();
        renderer.dispose();
      };
    } catch {
      setWebglOk(false);
      onWaveFinishedRef.current?.();
    }
  }, []);

  if (!webglOk) {
    return (
      <div className={`flex items-center justify-center ${compact ? 'h-48' : 'h-72 md:h-80'}`}>
        <svg viewBox="0 0 220 220" className="w-52 h-52 drop-shadow-xl" aria-label="Buddy robot">
          {/* Tilted side ear-fin antennae */}
          <rect x="38" y="34" width="14" height="38" rx="7" transform="rotate(-24 45 53)" fill="#F8FAFC" />
          <rect x="168" y="34" width="14" height="38" rx="7" transform="rotate(24 175 53)" fill="#F8FAFC" />
          {/* Side blue ear mounts */}
          <circle cx="44" cy="84" r="14" fill="#67B8FF" />
          <circle cx="176" cy="84" r="14" fill="#67B8FF" />
          {/* Squircle white head + dark visor */}
          <rect x="44" y="42" width="132" height="84" rx="28" fill="#F8FAFC" />
          <rect x="58" y="54" width="104" height="60" rx="18" fill="#060B14" />
          {/* Corner HUD brackets */}
          <path d="M 67 70 L 67 63 L 74 63" stroke="#5EEAD4" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M 153 70 L 153 63 L 146 63" stroke="#5EEAD4" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M 67 98 L 67 105 L 74 105" stroke="#5EEAD4" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M 153 98 L 153 105 L 146 105" stroke="#5EEAD4" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          {/* Crescent eyes */}
          <path d="M 78 86 Q 90 74 102 86" stroke="#5EEAD4" strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M 118 86 Q 130 74 142 86" stroke="#5EEAD4" strokeWidth="5" fill="none" strokeLinecap="round" />
          {isSpeaking && (
            <path d="M 96 98 Q 110 104 124 98" stroke="#5EEAD4" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          )}
          {/* Waving left arm */}
          <ellipse cx="42" cy="116" rx="14" ry="26" transform="rotate(-38 42 116)" fill="#F8FAFC" />
          {/* Right arm */}
          <ellipse cx="164" cy="166" rx="13" ry="24" transform="rotate(-18 164 166)" fill="#F8FAFC" />
          {/* White + sky blue torso with glowing core */}
          <rect x="66" y="132" width="88" height="68" rx="32" fill="#F8FAFC" />
          <path d="M 68 148 Q 110 134 152 148 L 148 174 Q 110 184 72 174 Z" fill="#67B8FF" />
          <circle cx="110" cy="160" r="14" fill="#2563EB" />
          <circle cx="110" cy="160" r="9" fill="#E0F2FE" />
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`w-full select-none ${compact ? 'h-52 md:h-64' : 'h-64 md:h-80'}`}
      aria-label="Buddy 3D Robot"
    />
  );
}
