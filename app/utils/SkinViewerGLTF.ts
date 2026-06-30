import * as THREE from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";

interface ModelData {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

interface AnimationConfig {
  baseAnimation: string;
  randomAnimations: string[];
  randomAnimationInterval: number;
  transitionDuration: number;
}

type SkinModel = "classic" | "slim";

export interface SkinViewerOptions {
  canvas: HTMLCanvasElement;
  width?: number;
  height?: number;
  skin?: string;
  skinUrl?: string;
  cape?: string | null;
  model?: SkinModel;
  animationConfig?: Partial<AnimationConfig>;
  autoRotate?: boolean;
  autoRotateSpeed?: number;
  initialRotation?: number;
  preserveDrawingBuffer?: boolean;
  /** Inclinación vertical de la cámara en radianes (positivo = mira hacia arriba desde abajo). Default 0. */
  cameraTilt?: number;
}

const modelCache = new Map<string, ModelData>();
const textureCache = new Map<string, THREE.Texture>();
const MODEL_CACHE_MAX = 10;
const TEXTURE_CACHE_MAX = 50;

function lruGet<K, V>(cache: Map<K, V>, key: K): V | undefined {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key)!;
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function lruSet<K, V>(
  cache: Map<K, V>,
  key: K,
  value: V,
  maxSize: number,
  onEvict: ((value: V) => void) | null,
): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  if (cache.size > maxSize) {
    const oldest = cache.keys().next().value as K;
    const evicted = cache.get(oldest);
    cache.delete(oldest);
    if (onEvict && evicted) onEvict(evicted);
  }
}

const DEFAULT_ANIMATION_CONFIG: AnimationConfig = {
  baseAnimation: "idle",
  randomAnimations: ["idle_sub_1", "idle_sub_2", "idle_sub_3"],
  randomAnimationInterval: 8000,
  transitionDuration: 0.2,
};

function disposeMaterial(material: THREE.Material): void {
  const std = material as THREE.MeshStandardMaterial;
  if (std.map) std.map.dispose();
  material.dispose();
}

async function loadModel(modelPath: string): Promise<ModelData> {
  const cached = lruGet(modelCache, modelPath);
  if (cached) {
    return {
      scene: cached.scene.clone(true),
      animations: cached.animations.map((clip) => clip.clone()),
    };
  }

  return new Promise<ModelData>((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      modelPath,
      (gltf: GLTF) => {
        gltf.scene.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          const materials = Array.isArray(child.material)
            ? child.material
            : [child.material];
          materials.forEach((mat: THREE.Material) => {
            const std = mat as THREE.MeshStandardMaterial;
            if (std.map) {
              std.map.dispose();
              std.map = null;
            }
            mat.needsUpdate = true;
          });
        });

        lruSet(
          modelCache,
          modelPath,
          { scene: gltf.scene, animations: gltf.animations },
          MODEL_CACHE_MAX,
          null,
        );

        resolve({
          scene: gltf.scene.clone(true),
          animations: gltf.animations.map((c) => c.clone()),
        });
      },
      undefined,
      (error) => reject(error),
    );
  });
}

async function loadSkinTexture(
  url: string | null | undefined,
): Promise<THREE.Texture | null> {
  if (!url || typeof url !== "string") {
    console.warn("[SkinGLTF] textura inválida:", url);
    return null;
  }

  const cachedTexture = lruGet(textureCache, url);
  if (cachedTexture) {
    return cachedTexture.clone();
  }

  try {
    const img = new Image();
    img.crossOrigin = "anonymous";

    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = reject;
      img.src = url;
    });

    const texture = new THREE.Texture(img);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;

    lruSet(textureCache, url, texture, TEXTURE_CACHE_MAX, (t) => t.dispose());
    return texture;
  } catch (error) {
    console.error("[SkinGLTF] error textura:", error);
    return null;
  }
}

function applySkinTexture(
  model: THREE.Object3D,
  texture: THREE.Texture,
  hasCape = false,
): void {
  model.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;

    const name = child.name.toLowerCase();
    if (name.includes("cape")) {
      child.visible = hasCape;
      return;
    }

    if (Array.isArray(child.material)) {
      child.material.forEach(disposeMaterial);
    } else if (child.material) {
      disposeMaterial(child.material);
    }

    child.material = new THREE.MeshStandardMaterial({
      map: texture,
      alphaTest: 0.1,
      transparent: true,
      side: THREE.FrontSide,
      roughness: 0.8,
      metalness: 0.1,
    });
    child.material.needsUpdate = true;
  });
}

function applyCapeTexture(model: THREE.Object3D, texture: THREE.Texture): void {
  model.traverse((child) => {
    if (child instanceof THREE.Mesh && child.name.toLowerCase().includes("cape")) {
      child.material = new THREE.MeshStandardMaterial({
        map: texture,
        alphaTest: 0.1,
        transparent: true,
        side: THREE.DoubleSide,
        roughness: 0.8,
        metalness: 0.1,
      });
    }
  });
}

export class SkinViewerGLTF {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  skinUrl?: string;
  capeUrl?: string | null;
  model: SkinModel;
  animationConfig: AnimationConfig;
  scene!: THREE.Scene;
  camera!: THREE.PerspectiveCamera;
  renderer!: THREE.WebGLRenderer;
  mixer: THREE.AnimationMixer | null = null;
  actions: Record<string, THREE.AnimationAction> = {};
  currentAnimation = "";
  clock = new THREE.Clock();
  randomAnimationTimer: ReturnType<typeof setTimeout> | null = null;
  lastRandomAnimation = "";
  isDisposed = false;
  autoRotate: boolean;
  autoRotateSpeed: number;
  modelRotation: number;
  preserveDrawingBuffer: boolean;
  cameraTilt: number;
  isDragging = false;
  previousX = 0;
  playerModel?: THREE.Group;

  constructor(options: SkinViewerOptions) {
    this.canvas = options.canvas;
    this.width = options.width || 300;
    this.height = options.height || 400;
    this.skinUrl = options.skin || options.skinUrl;
    this.capeUrl = options.cape;
    this.model = options.model || "classic";
    this.animationConfig = {
      ...DEFAULT_ANIMATION_CONFIG,
      ...(options.animationConfig || {}),
    };
    this.autoRotate = options.autoRotate !== false;
    this.autoRotateSpeed = options.autoRotateSpeed || 0.5;
    this.modelRotation = options.initialRotation || 0;
    this.preserveDrawingBuffer = options.preserveDrawingBuffer === true;
    this.cameraTilt = options.cameraTilt ?? 0;
    this._init();
  }

  private _init(): void {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, this.width / this.height, 0.1, 100);
    const lookAtY = 1;
    const relY = 0.5;
    const relZ = 4.0;
    const tilt = this.cameraTilt ?? 0;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    this.camera.position.set(
      0,
      lookAtY + relY * cosT - relZ * sinT,
      relY * sinT + relZ * cosT,
    );
    this.camera.lookAt(0, lookAtY, 0);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: this.preserveDrawingBuffer,
    });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const ambientLight = new THREE.AmbientLight(0xffffff, 1.0);
    this.scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 1.2);
    directionalLight.position.set(2, 3, 2);
    this.scene.add(directionalLight);
    const backLight = new THREE.DirectionalLight(0xffffff, 0.6);
    backLight.position.set(-2, 2, -2);
    this.scene.add(backLight);
    const topLight = new THREE.DirectionalLight(0xffffff, 0.5);
    topLight.position.set(0, 5, 0);
    this.scene.add(topLight);

    this._setupControls();
    this._animate();
  }

  private _setupControls(): void {
    const canvas = this.canvas;
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.previousX = e.clientX;
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!this.isDragging) return;
      const deltaX = e.clientX - this.previousX;
      this.modelRotation += deltaX * 0.01;
      this.previousX = e.clientX;
    });
    canvas.addEventListener("pointerup", (e) => {
      this.isDragging = false;
      canvas.releasePointerCapture(e.pointerId);
    });
  }

  async loadSkin(skinUrl: string, model: SkinModel | null = null): Promise<void> {
    if (model) this.model = model;
    this.skinUrl = skinUrl;
    const modelPath =
      this.model === "slim"
        ? "/models/slim-player.gltf"
        : "/models/classic-player.gltf";

    try {
      const [modelData, texture] = await Promise.all([
        loadModel(modelPath),
        loadSkinTexture(skinUrl),
      ]);
      if (this.playerModel) {
        this.scene.remove(this.playerModel);
      }
      this.playerModel = modelData.scene;
      const capeUrl = this.capeUrl;
      const hasCape = !!capeUrl && capeUrl !== "" && capeUrl !== "null";
      if (texture) {
        applySkinTexture(this.playerModel, texture, hasCape);
      }
      if (hasCape) {
        try {
          const capeTexture = await loadSkinTexture(capeUrl);
          if (capeTexture) applyCapeTexture(this.playerModel, capeTexture);
        } catch {
          /* ignore cape failures */
        }
      }
      this.scene.add(this.playerModel);
      this._initAnimations(modelData.animations);
    } catch (error) {
      console.error("[SkinGLTF] Error cargando modelo:", error);
    }
  }

  async loadCape(capeUrl: string): Promise<void> {
    this.capeUrl = capeUrl;
    if (this.playerModel && capeUrl) {
      const capeTexture = await loadSkinTexture(capeUrl);
      if (capeTexture) applyCapeTexture(this.playerModel, capeTexture);
    }
  }

  private _initAnimations(animations: THREE.AnimationClip[]): void {
    if (!animations || animations.length === 0 || !this.playerModel) return;

    this.mixer = new THREE.AnimationMixer(this.playerModel);
    this.actions = {};
    animations.forEach((clip) => {
      const action = this.mixer!.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      this.actions[clip.name] = action;
    });

    const baseAnim = this.animationConfig.baseAnimation;
    if (this.actions[baseAnim]) {
      this.actions[baseAnim].setLoop(THREE.LoopRepeat, Infinity);
      this._playAnimation(baseAnim);
      this._setupRandomAnimationLoop();
    } else {
      const firstAnim = Object.keys(this.actions)[0];
      if (firstAnim) {
        this.actions[firstAnim].setLoop(THREE.LoopRepeat, Infinity);
        this._playAnimation(firstAnim);
      }
    }
  }

  private _playAnimation(
    name: string,
    transitionDuration = this.animationConfig.transitionDuration,
  ): boolean {
    if (!this.actions[name]) return false;
    const action = this.actions[name];
    if (this.currentAnimation === name && action.isRunning()) return false;
    Object.entries(this.actions).forEach(([animName, animAction]) => {
      if (animName !== name && animAction.isRunning()) {
        animAction.fadeOut(transitionDuration);
      }
    });
    action.reset();
    if (name === this.animationConfig.baseAnimation) {
      action.setLoop(THREE.LoopRepeat, Infinity);
    } else {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    action.fadeIn(transitionDuration);
    action.play();
    this.currentAnimation = name;
    return true;
  }

  private _setupRandomAnimationLoop(): void {
    const interval = this.animationConfig.randomAnimationInterval;
    const scheduleNext = () => {
      if (this.isDisposed) return;
      this.randomAnimationTimer = setTimeout(() => {
        if (this.currentAnimation === this.animationConfig.baseAnimation) {
          const randomAnims = this.animationConfig.randomAnimations;
          const available = randomAnims.filter(
            (a) => a !== this.lastRandomAnimation,
          );
          const pool = available.length > 0 ? available : randomAnims;
          const randomAnim = pool[Math.floor(Math.random() * pool.length)];
          if (this.actions[randomAnim]) {
            this.lastRandomAnimation = randomAnim;
            this._playRandomAnimation(randomAnim);
          }
        } else {
          scheduleNext();
        }
      }, interval);
    };
    scheduleNext();
  }

  private _playRandomAnimation(name: string): void {
    if (!this.actions[name]) return;
    const action = this.actions[name];
    const transitionDuration = this.animationConfig.transitionDuration;
    if (this.actions[this.animationConfig.baseAnimation]?.isRunning()) {
      this.actions[this.animationConfig.baseAnimation].fadeOut(transitionDuration);
    }
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.fadeIn(transitionDuration);
    action.play();
    this.currentAnimation = name;
    const onFinished = (event: { action: THREE.AnimationAction }) => {
      if (event.action === action) {
        this.mixer?.removeEventListener("finished", onFinished);
        const baseAction = this.actions[this.animationConfig.baseAnimation];
        if (baseAction) {
          action.fadeOut(transitionDuration);
          baseAction.reset();
          baseAction.fadeIn(transitionDuration);
          baseAction.play();
          this.currentAnimation = this.animationConfig.baseAnimation;
        }
        this._setupRandomAnimationLoop();
      }
    };
    this.mixer?.addEventListener("finished", onFinished);
  }

  private _animate(): void {
    if (this.isDisposed) return;
    requestAnimationFrame(() => this._animate());
    const delta = this.clock.getDelta();
    if (this.mixer) this.mixer.update(delta);
    if (this.autoRotate && !this.isDragging && this.playerModel) {
      this.modelRotation += this.autoRotateSpeed * delta;
    }
    if (this.playerModel) {
      this.playerModel.rotation.y = this.modelRotation;
    }
    this.renderer.render(this.scene, this.camera);
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  playAnimationByName(name: string): boolean {
    if (!this.actions[name]) return false;
    if (this.randomAnimationTimer) {
      clearTimeout(this.randomAnimationTimer);
      this.randomAnimationTimer = null;
    }
    this._playAnimation(name);
    return true;
  }

  getAvailableAnimations(): string[] {
    return Object.keys(this.actions);
  }

  resumeRandomAnimations(): void {
    if (this.currentAnimation === this.animationConfig.baseAnimation) {
      this._setupRandomAnimationLoop();
    }
  }

  dispose(): void {
    this.isDisposed = true;
    if (this.randomAnimationTimer) clearTimeout(this.randomAnimationTimer);
    if (this.mixer) this.mixer.stopAllAction();
    if (this.playerModel) {
      this.scene.remove(this.playerModel);
      this.playerModel.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (child.geometry) child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach(disposeMaterial);
          } else if (child.material) {
            disposeMaterial(child.material);
          }
        }
      });
    }
    if (this.renderer) this.renderer.dispose();
  }
}

export async function createSkinViewerGLTF(
  containerId: string,
  skinUrl: string,
  model: SkinModel = "classic",
  capeUrl: string | null = null,
): Promise<SkinViewerGLTF | null> {
  const container = document.getElementById(containerId);
  if (!container) return null;

  let canvas = container.querySelector("canvas");
  if (!canvas) {
    canvas = document.createElement("canvas");
    container.innerHTML = "";
    container.appendChild(canvas);
  }

  const viewer = new SkinViewerGLTF({
    canvas,
    width: container.clientWidth || 300,
    height: container.clientHeight || 400,
    skin: skinUrl,
    model,
    cape: capeUrl,
  });

  await viewer.loadSkin(skinUrl, model);
  if (capeUrl) await viewer.loadCape(capeUrl);

  return viewer;
}
