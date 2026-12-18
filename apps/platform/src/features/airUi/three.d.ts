declare module 'three' {
  export const NormalBlending: number
  export const AdditiveBlending: number

  export class Color {
    r: number
    g: number
    b: number
    constructor(color?: string | number)
    set(color: string | number): this
  }

  export class Vector3 {
    x: number
    y: number
    z: number
    constructor(x?: number, y?: number, z?: number)
    set(x: number, y: number, z: number): this
  }

  export class Euler {
    x: number
    y: number
    z: number
  }

  export class Object3D {
    position: Vector3
    rotation: Euler
    scale: Vector3
    add(...objects: Object3D[]): this
    remove(...objects: Object3D[]): this
  }

  export class Group extends Object3D {}

  export class Scene extends Object3D {}

  export class PerspectiveCamera extends Object3D {
    aspect: number
    constructor(fov?: number, aspect?: number, near?: number, far?: number)
    updateProjectionMatrix(): void
    lookAt(x: number, y: number, z: number): void
  }

  export class BufferAttribute {
    array: Float32Array
    needsUpdate: boolean
    constructor(array: Float32Array, itemSize: number)
  }

  export class BufferGeometry {
    setAttribute(name: string, attribute: BufferAttribute): this
    getAttribute(name: string): BufferAttribute
    dispose(): void
  }

  export class CanvasTexture {
    needsUpdate: boolean
    constructor(canvas: HTMLCanvasElement)
    dispose(): void
  }

  export interface PointsMaterialParameters {
    size?: number
    sizeAttenuation?: boolean
    map?: CanvasTexture
    transparent?: boolean
    opacity?: number
    depthWrite?: boolean
    vertexColors?: boolean
    blending?: number
  }

  export class PointsMaterial {
    size: number
    opacity: number
    constructor(parameters?: PointsMaterialParameters)
    dispose(): void
  }

  export class Points extends Object3D {
    geometry: BufferGeometry
    material: PointsMaterial
    constructor(geometry?: BufferGeometry, material?: PointsMaterial)
  }

  export interface WebGLRendererParameters {
    canvas?: HTMLCanvasElement
    alpha?: boolean
    antialias?: boolean
    powerPreference?: 'default' | 'high-performance' | 'low-power'
  }

  export class WebGLRenderer {
    domElement: HTMLCanvasElement
    constructor(parameters?: WebGLRendererParameters)
    setPixelRatio(value: number): void
    setSize(width: number, height: number, updateStyle?: boolean): void
    setClearColor(color: number, alpha?: number): void
    render(scene: Scene, camera: PerspectiveCamera): void
    dispose(): void
  }
}
