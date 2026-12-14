/** three@0.170 ambient types 공백 보완용 로컬 선언 (npm 설치 없이 tsc용). */
declare module "three" {
  export const NoToneMapping: number;
  export const NeutralToneMapping: number;
  export const ACESFilmicToneMapping: number;
  export const AgXToneMapping: number;
  export const PCFSoftShadowMap: number;
  export const SRGBColorSpace: string;
  export const RepeatWrapping: number;
  export const ClampToEdgeWrapping: number;
  export const LinearFilter: number;
  export const NearestFilter: number;
  export const LinearMipmapLinearFilter: number;
  export const DoubleSide: number;
  export const FrontSide: number;

  export class Color {
    constructor(color?: string | number);
    set(color: string | number | Color): this;
    multiplyScalar(s: number): this;
    getHexString(): string;
  }

  export class Vector2 {
    x: number;
    y: number;
    constructor(x?: number, y?: number);
    set(x: number, y: number): this;
  }

  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    normalize(): this;
    project(camera: Camera): this;
  }

  export class Euler {
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number): this;
  }

  export class Vector3Scale {
    x: number;
    y: number;
    z: number;
    setScalar(s: number): void;
    set(x: number, y: number, z: number): void;
  }

  export class Matrix4 {
    elements: number[];
  }

  export class Object3D {
    parent: Object3D | null;
    children: Object3D[];
    userData: Record<string, unknown>;
    position: Vector3;
    rotation: Euler;
    scale: Vector3Scale;
    matrix: Matrix4;
    castShadow: boolean;
    receiveShadow: boolean;
    visible: boolean;
    renderOrder: number;
    add(...objects: Object3D[]): this;
    remove(...objects: Object3D[]): this;
    traverse(fn: (obj: Object3D) => void): void;
    updateMatrix(): void;
    updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void;
    localToWorld(vector: Vector3): Vector3;
  }

  export class Scene extends Object3D {
    environment: Texture | null;
    environmentIntensity: number;
  }
  export class Group extends Object3D {}

  export class Camera extends Object3D {
    lookAt(x: number, y: number, z: number): void;
  }

  export class PerspectiveCamera extends Camera {
    fov: number;
    aspect: number;
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    updateProjectionMatrix(): void;
  }

  export class Light extends Object3D {
    intensity: number;
  }
  export class AmbientLight extends Light {
    constructor(color?: string, intensity?: number);
  }
  export class HemisphereLight extends Light {
    constructor(sky?: string, ground?: string, intensity?: number);
  }
  export class OrthoShadowCamera {
    near: number;
    far: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
  }
  export class DirectionalLight extends Light {
    /** 빛이 비추는 지점. three DirectionalLight.target 과 같음 */
    target: Object3D;
    castShadow: boolean;
    shadow: {
      mapSize: { set(x: number, y: number): void };
      bias: number;
      normalBias: number;
      radius?: number;
      camera: OrthoShadowCamera;
    };
    constructor(color?: string, intensity?: number);
  }

  export class BufferAttribute {
    array: ArrayLike<number>;
    count: number;
    needsUpdate: boolean;
    constructor(array: ArrayLike<number>, itemSize: number);
  }
  export class BufferGeometry {
    attributes: Record<string, BufferAttribute>;
    dispose(): void;
    setAttribute(name: string, attribute: BufferAttribute): this;
    setIndex(indices: number[] | BufferAttribute): this;
    computeBoundingSphere(): void;
    computeBoundingBox(): void;
    computeVertexNormals(): void;
    translate(x: number, y: number, z: number): this;
    rotateX(angle: number): this;
    rotateY(angle: number): this;
    rotateZ(angle: number): this;
  }
  export class BoxGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, depth?: number);
  }
  export class PlaneGeometry extends BufferGeometry {
    constructor(width?: number, height?: number);
  }
  export class Shape {
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    quadraticCurveTo(aCPx: number, aCPy: number, aX: number, aY: number): this;
    absarc(
      aX: number,
      aY: number,
      aRadius: number,
      aStartAngle: number,
      aEndAngle: number,
      aClockwise?: boolean,
    ): this;
  }
  export class ExtrudeGeometry extends BufferGeometry {
    constructor(
      shapes?: Shape | Shape[],
      options?: {
        depth?: number;
        bevelEnabled?: boolean;
        bevelThickness?: number;
        bevelSize?: number;
        bevelSegments?: number;
        curveSegments?: number;
        steps?: number;
      },
    );
  }

  export class Texture {
    image: HTMLCanvasElement | HTMLImageElement | null;
    colorSpace: string;
    anisotropy: number;
    needsUpdate: boolean;
    wrapS: number;
    wrapT: number;
    minFilter: number;
    magFilter: number;
    generateMipmaps: boolean;
    repeat: { set(x: number, y: number): void };
    dispose(): void;
  }
  export class CanvasTexture extends Texture {
    constructor(canvas: HTMLCanvasElement);
  }
  export class TextureLoader {
    load(
      url: string,
      onLoad: (tex: Texture) => void,
      onProgress?: unknown,
      onError?: (err: unknown) => void,
    ): Texture;
  }

  export class Material {
    dispose(): void;
    needsUpdate: boolean;
  }
  export class MeshStandardMaterial extends Material {
    map: Texture | null;
    normalMap: Texture | null;
    roughnessMap: Texture | null;
    metalnessMap: Texture | null;
    emissiveMap: Texture | null;
    emissive: Color;
    emissiveIntensity: number;
    color: Color;
    roughness: number;
    metalness: number;
    normalScale: Vector2;
    side: number;
    transparent?: boolean;
    opacity?: number;
    constructor(params?: Record<string, unknown>);
  }
  export class MeshBasicMaterial extends Material {
    map: Texture | null;
    color: Color;
    depthTest: boolean;
    transparent?: boolean;
    opacity: number;
    depthWrite?: boolean;
    toneMapped: boolean;
    constructor(params?: Record<string, unknown>);
  }
  export class ShadowMaterial extends Material {
    opacity: number;
    constructor(params?: { opacity?: number });
  }

  export class Mesh extends Object3D {
    isMesh: boolean;
    geometry: BufferGeometry;
    material: Material | Material[];
    constructor(geometry: BufferGeometry, material: Material | Material[]);
  }

  export class Raycaster {
    setFromCamera(pointer: Vector2, camera: Camera): void;
    intersectObjects(
      objects: Object3D[],
      recursive?: boolean,
    ): { object: Object3D }[];
  }

  export type ToneMapping = number;

  export class WebGLRenderer {
    outputColorSpace: string;
    toneMapping: ToneMapping;
    toneMappingExposure: number;
    shadowMap: { enabled: boolean; type: number };
    capabilities: { getMaxAnisotropy(): number };
    info: { memory: { geometries: number; textures: number } };
    domElement: HTMLCanvasElement;
    constructor(params?: Record<string, unknown>);
    getContext(): WebGLRenderingContext | WebGL2RenderingContext | null;
    setClearColor(color: Color, alpha?: number): void;
    setPixelRatio(value: number): void;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    render(scene: Scene, camera: Camera): void;
    dispose(): void;
  }

  export class PMREMGenerator {
    constructor(renderer: WebGLRenderer);
    fromScene(scene: Object3D, sigma?: number): { texture: Texture };
    dispose(): void;
  }
}

declare module "three/examples/jsm/environments/RoomEnvironment.js" {
  import type { Scene } from "three";
  export class RoomEnvironment extends Scene {
    constructor();
  }
}

declare module "three/examples/jsm/geometries/RoundedBoxGeometry.js" {
  import type { BufferGeometry } from "three";
  export class RoundedBoxGeometry extends BufferGeometry {
    constructor(
      width?: number,
      height?: number,
      depth?: number,
      segments?: number,
      radius?: number,
    );
  }
}
