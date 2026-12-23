import type { CoachLook, HeadMove } from './pose'

/**
 * Draws the coach's portrait on the graphics card. The pictures and the grids between them come from scripts/coach/portrait.py:
 * the hair behind the face, the neck, the shirt and the face with the fringe are layers of their own, and a grid says for every
 * place in one key picture where it is in the next one. In between, both pictures are bent to the same moment and one fades into the other.
 */

type Box = readonly [number, number, number, number]
interface PortraitInfo {
  size: number; head: Box; neck: Box; face: Box; body: Box; lids: Box; headStep: number; bodyStep: number; neckStep: number; gap: number; unit: number
  keys: string[]
  moves: Record<HeadMove, { keys: string[]; at: number[] }>
  edges: Record<string, { head: number; back?: number; body?: number }>
  /** How far the collar has gone up in this picture, and the two outlines of the neck row by row. */
  necks: Record<string, { raised: number; sides: Array<[number, number]> }>
}

/** What the picture shows, in places of the 1254-pixel key pictures: the middle, the top and the lower edge. */
export const FRAME = { middle: 643, top: 84, bottom: 1116, narrowest: 760 } as const

const VERTEX = `#version 300 es
precision highp float;
in vec2 a;
in vec2 b;
uniform float uAt;
uniform vec3 uView;
uniform vec2 uScale;
uniform vec4 uSway;
uniform vec4 uBox;
uniform vec2 uUp;
out vec2 vA;
out vec2 vB;
out vec2 vPlace;
void main() {
  vec2 p = mix(a, b, uAt);
  vec2 arm = p - uSway.xy;
  p = uSway.xy + mat2(cos(uSway.z), sin(uSway.z), -sin(uSway.z), cos(uSway.z)) * arm + vec2(0.0, uSway.w);
  gl_Position = vec4((p.x - uView.x) * uScale.x, (uView.y - p.y) * uScale.y, 0.0, 1.0);
  vA = (a - uBox.xy + vec2(0.0, uUp.x)) / uBox.zw;
  vB = (b - uBox.xy + vec2(0.0, uUp.y)) / uBox.zw;
  vPlace = a;
}`

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vA;
in vec2 vB;
in vec2 vPlace;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uLids;
uniform float uMix;
uniform vec4 uPart;
uniform vec4 uLidBox;
uniform vec2 uFace;
uniform vec4 uMinePart;
uniform vec4 uMineBox;
uniform float uSide;
out vec4 color;
vec4 pick(sampler2D s, vec2 uv) {
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  return texture(s, uPart.xy + uv * uPart.zw, -0.6) * inside.x * inside.y;
}
// The stored mask: alpha = belongs to the face layer, red = the face itself. Behind the face there is dark hair.
vec4 look(sampler2D s, vec2 uv) {
  vec4 seen = pick(s, uv);
  if (uSide == 0.0) return seen;
  vec2 near = (uv - uMineBox.xy) / uMineBox.zw;
  vec4 mine = textureLod(s, uMinePart.xy + clamp(near, 0.004, 0.996) * uMinePart.zw, 0.0);
  if (near.y > 1.0 || near.x < 0.0 || near.x > 1.0) mine = near.y < 0.0 ? vec4(0.0, 0.0, 0.0, 1.0) : near.y > 1.0 ? vec4(0.0) : vec4(0.0, 0.0, 0.0, mine.a);
  else if (near.y < 0.0) mine = vec4(0.0, 0.0, 0.0, 1.0);
  return uSide > 0.0 ? seen * mine.a : mix(seen, vec4(0.1, 0.082, 0.094, 1.0) * seen.a, mine.r);
}
// Closing eyes: the upper lid comes down and the lower one up until they meet on the line of the closed lashes. t runs from the outer
// corner of an eye (-1) to the inner one (1); the picture of the closed face shows where a lid has already been.
vec4 lidded(vec4 seen) {
  vec2 p = vPlace, uv = (p - uLidBox.xy) / uLidBox.zw;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return seen;
  vec4 closed = texture(uLids, uv, -0.6);
  if (p.y > 545.0) { closed *= uFace.y; return closed * seen.a + seen * (1.0 - closed.a); }
  float t = (p.x < 639.0 ? p.x - 549.0 : 729.0 - p.x) / 50.0;
  float line = 484.5 + 3.5 * t + 8.5 * t * t, up = 454.0 + 22.0 * t * t, low = max(line + 3.0, 511.0 - 13.0 * t * t);
  float edge = mix(1.0, -0.1, uFace.x), begun = smoothstep(0.0, 0.14, uFace.x);
  float away = p.y < line ? (line - p.y) / max(line - up, 6.0) : (p.y - line) / (low - line);
  closed *= smoothstep(edge - 0.1, edge + 0.1, away) * begun;
  vec4 now = closed * seen.a + seen * (1.0 - closed.a);
  float lash = exp(-pow((p.y - mix(line, up, max(edge, 0.0)) - 1.0) / 4.4, 2.0)) * smoothstep(1.06, 0.9, abs(t)) * begun * smoothstep(1.0, 0.86, uFace.x);
  return mix(now, vec4(0.15, 0.09, 0.1, 1.0) * seen.a, lash * 0.94);
}
void main() {
  vec4 from = look(uA, vA);
  if (uFace.x + uFace.y > 0.0) from = lidded(from);
  color = uMix <= 0.0 ? from : mix(from, look(uB, vB), uMix);
}`

const smooth = (from: number, to: number, value: number) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t) }

interface Grid { vao: WebGLVertexArrayObject; count: number }

export interface PortraitMoment extends CoachLook {
  /** Lids down for a blink, 0–1. */
  blink?: number
  /** A very small lean of the whole head, in degrees. */
  sway?: number
}

export class PortraitStage {
  private readonly gl: WebGL2RenderingContext
  private info?: PortraitInfo
  private program?: WebGLProgram
  private readonly at: Record<string, WebGLUniformLocation | null> = {}
  private readonly pictures = new Map<string, WebGLTexture>()
  private readonly grids = new Map<string, Grid>()
  private readonly buffers: WebGLBuffer[] = []
  private gone = false
  /** The first picture can be drawn. */
  ready = false

  constructor(private readonly canvas: HTMLCanvasElement, private readonly base: string) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'low-power' })
    if (!gl) throw new Error('WebGL2 unavailable')
    this.gl = gl
  }

  async load(first: readonly HeadMove[] = []): Promise<void> {
    const [info, bytes] = await Promise.all([
      fetch(`${this.base}portrait.json`).then((answer) => answer.json() as Promise<PortraitInfo>),
      fetch(`${this.base}grids.bin`).then((answer) => answer.arrayBuffer()),
    ])
    if (this.gone) return
    this.info = info
    this.prepare(info, new Int16Array(bytes))
    await Promise.all(['front', 'shirt-front', 'closed'].map((name) => this.picture(name)))
    if (this.gone) return
    this.ready = true
    // The other poses follow in the order the lesson needs them.
    const moves = [...new Set([...first, ...(Object.keys(info.moves) as HeadMove[])])]
    for (const move of moves) {
      await Promise.all([...info.moves[move].keys.slice(1), ...(move === 'shrug' ? ['shirt-shrug2', 'shirt-shrug'] : [])].map((name) => this.picture(name)))
      if (this.gone) return
    }
  }

  private async picture(name: string): Promise<void> {
    if (this.pictures.has(name)) return
    const image = new Image()
    image.src = `${this.base}${name}.webp`
    await image.decode()
    if (this.gone || this.pictures.has(name)) return
    const { gl } = this
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.pictures.set(name, texture)
  }

  private prepare(info: PortraitInfo, offsets: Int16Array) {
    const { gl } = this
    const shader = (type: number, source: string) => {
      const made = gl.createShader(type)
      if (!made) throw new Error('shader')
      gl.shaderSource(made, source)
      gl.compileShader(made)
      if (!gl.getShaderParameter(made, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(made) ?? 'shader')
      return made
    }
    const program = gl.createProgram()
    const parts = [shader(gl.VERTEX_SHADER, VERTEX), shader(gl.FRAGMENT_SHADER, FRAGMENT)]
    for (const part of parts) gl.attachShader(program, part)
    gl.bindAttribLocation(program, 0, 'a')
    gl.bindAttribLocation(program, 1, 'b')
    gl.linkProgram(program)
    for (const part of parts) gl.deleteShader(part)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program')
    this.program = program
    for (const name of ['uAt', 'uView', 'uScale', 'uSway', 'uBox', 'uPart', 'uUp', 'uA', 'uB', 'uLids', 'uMix', 'uLidBox', 'uFace', 'uMinePart', 'uMineBox', 'uSide']) this.at[name] = gl.getUniformLocation(program, name)
    const weave = (wide: number, high: number) => {
      const order = new Uint16Array((wide - 1) * (high - 1) * 6)
      let n = 0
      for (let y = 0; y < high - 1; y += 1) for (let x = 0; x < wide - 1; x += 1) {
        const i = y * wide + x
        order.set([i, i + 1, i + wide, i + 1, i + wide + 1, i + wide], n)
        n += 6
      }
      return order
    }
    const net = (box: Box, step: number) => {
      const wide = Math.round((box[2] - box[0]) / step) + 1, high = Math.round((box[3] - box[1]) / step) + 1
      const places = new Float32Array(wide * high * 2)
      for (let i = 0; i < wide * high; i += 1) { places[i * 2] = box[0] + (i % wide) * step; places[i * 2 + 1] = box[1] + Math.floor(i / wide) * step }
      return { places, order: weave(wide, high) }
    }
    const buffer = (target: number, data: Float32Array | Uint16Array) => {
      const made = gl.createBuffer()
      gl.bindBuffer(target, made)
      gl.bufferData(target, data, gl.STATIC_DRAW)
      this.buffers.push(made)
    }
    const keep = (name: string, from: Float32Array, to: Float32Array, order: Uint16Array) => {
      const vao = gl.createVertexArray()
      gl.bindVertexArray(vao)
      for (const [slot, data] of [from, to].entries()) {
        buffer(gl.ARRAY_BUFFER, data)
        gl.enableVertexAttribArray(slot)
        gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0)
      }
      buffer(gl.ELEMENT_ARRAY_BUFFER, order)
      gl.bindVertexArray(null)
      this.grids.set(name, { vao, count: order.length })
    }
    const nets = { head: net(info.head, info.headStep), body: net(info.body, info.bodyStep) }
    // The neck: two outlines that meet from picture to picture, and a margin on both sides.
    const neck = (key: string) => {
      const { raised, sides } = info.necks[key]
      return new Float32Array(sides.flatMap(([left, right], row) => [info.neck[0], left, right, info.neck[2]].flatMap((x) => [x, info.neck[1] + row * info.neckStep - raised])))
    }
    for (const [edge, starts] of Object.entries(info.edges)) {
      const [from, to] = edge.split('>')
      keep(`neck:${edge}`, neck(from), neck(to), weave(4, info.necks[from].sides.length))
      for (const part of ['head', 'back', 'body'] as const) {
        const start = starts[part]
        if (start === undefined) continue
        const { places, order } = nets[part === 'body' ? 'body' : 'head']
        keep(`${part}:${edge}`, places, places.map((place, i) => place + offsets[start / 2 + i] / info.unit), order)
      }
    }
  }

  /** The two key pictures around a share of a movement, and how far between them. Waits at the last picture that has arrived. */
  private between(move: HeadMove, share: number): { from: string; to: string; at: number } {
    const { keys, at } = this.info!.moves[move]
    let part = keys.length - 2
    while (part > 0 && share <= at[part]) part -= 1
    const there = (name: string) => this.pictures.has(name) && (move !== 'shrug' || name === 'front' || this.pictures.has(`shirt-${name}`))
    if (part > 0 && !there(keys[part + 1])) part = 0
    if (!there(keys[1])) return { from: keys[0], to: keys[1], at: 0 }
    return { from: keys[part], to: keys[part + 1], at: Math.max(0, Math.min(1, (share - at[part]) / (at[part + 1] - at[part]))) }
  }

  draw(moment: PortraitMoment, width: number, height: number): void {
    const { gl, info, program, canvas } = this
    if (!info || !program || !this.ready || width < 2 || height < 2) return
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
    // The figure stands on the lower edge; its size follows the height, or the width where the place is very narrow.
    const scale = Math.max(Math.min(height / (FRAME.bottom - FRAME.top), width / FRAME.narrowest), 0.05)
    const middleY = FRAME.bottom - height / 2 / scale
    gl.viewport(0, 0, width, height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.useProgram(program)
    gl.uniform3f(this.at.uView, FRAME.middle, middleY, 0)
    gl.uniform2f(this.at.uScale, (scale * 2) / width, (scale * 2) / height)
    const step = this.between(moment.move, moment.share)
    const mix = smooth(0.2, 0.8, step.at)
    const shrugging = moment.move === 'shrug'
    // Breathing in lifts the shoulders a little: the first part of the way to the lifted picture.
    const lift = shrugging ? step : { from: 'front', to: 'shrug2', at: moment.breath * 0.13 }
    const liftMix = shrugging ? mix : 0
    const rise = -2.4 * moment.breath
    const [hx, hy, hx1, hy1] = info.head, [nx, ny, nx1, ny1] = info.neck, [bx, by, bx1, by1] = info.body
    const sheetWide = hx1 - hx, sheetHigh = hy1 - hy + info.gap + ny1 - ny
    const bind = (slot: number, name: string) => { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, this.pictures.get(name) ?? this.pictures.get('front')!) }
    gl.uniform1i(this.at.uA, 0)
    gl.uniform1i(this.at.uB, 1)
    gl.uniform1i(this.at.uLids, 2)
    const layer = (part: 'head' | 'back' | 'neck' | 'body', edge: string, at: number, from: string, to: string, amount: number, box: Box, place: readonly [number, number, number, number]) => {
      const grid = this.grids.get(`${part}:${edge}`) ?? this.grids.get(`head:${edge}`)
      if (!grid) return
      bind(0, from)
      bind(1, to)
      gl.uniform1f(this.at.uAt, at)
      gl.uniform1f(this.at.uMix, amount)
      gl.uniform2f(this.at.uUp, part === 'neck' ? info.necks[from].raised : 0, part === 'neck' ? info.necks[to].raised : 0)
      gl.uniform4f(this.at.uBox, box[0], box[1], box[2] - box[0], box[3] - box[1])
      gl.uniform4f(this.at.uPart, ...place)
      gl.bindVertexArray(grid.vao)
      gl.drawElements(gl.TRIANGLES, grid.count, gl.UNSIGNED_SHORT, 0)
    }
    const [fx, fy, fx1, fy1] = info.face
    gl.uniform4f(this.at.uMineBox, (fx - hx) / (hx1 - hx), (fy - hy) / (hy1 - hy), (fx1 - fx) / (hx1 - hx), (fy1 - fy) / (hy1 - hy))
    gl.uniform4f(this.at.uMinePart, (sheetWide - (fx1 - fx) / 2) / sheetWide, (hy1 - hy + info.gap) / sheetHigh, (fx1 - fx) / 2 / sheetWide, (fy1 - fy) / 2 / sheetHigh)
    const ahead = step.from === 'front' ? 1 - smooth(0.18, 0.42, step.at) : 0
    bind(2, 'closed')
    gl.uniform4f(this.at.uLidBox, info.lids[0], info.lids[1], info.lids[2] - info.lids[0], info.lids[3] - info.lids[1])
    /** side: −1 the hair behind, 1 the face with the fringe, 0 the whole head at once. */
    const head = (side: -1 | 0 | 1) => {
      gl.uniform1f(this.at.uSide, side)
      gl.uniform2f(this.at.uFace, side < 0 ? 0 : Math.max(moment.blink ?? 0, moment.calm) * ahead, side < 0 ? 0 : moment.calm * ahead)
      gl.uniform4f(this.at.uSway, FRAME.middle, 730, ((moment.sway ?? 0) * Math.PI) / 180, rise)
      layer(side < 0 ? 'back' : 'head', `${step.from}>${step.to}`, step.at, step.from, step.to, mix, [hx, hy, hx1, hy1], [0, 0, 1, (hy1 - hy) / sheetHigh])
    }
    // With lifted shoulders the ends of the hair lie on the shirt, so then the whole head comes last.
    if (!shrugging) head(-1)
    gl.uniform1f(this.at.uSide, 0)
    gl.uniform2f(this.at.uFace, 0, 0)
    const lifted = `${lift.from}>${lift.to}`
    gl.uniform4f(this.at.uSway, FRAME.middle, 730, 0, shrugging ? 0 : -info.necks.shrug2.raised * lift.at)
    layer('neck', `${step.from}>${step.to}`, step.at, step.from, step.to, mix, [nx, ny, nx1, ny1], [0, (hy1 - hy + info.gap) / sheetHigh, (nx1 - nx) / sheetWide, (ny1 - ny) / sheetHigh])
    gl.uniform4f(this.at.uSway, FRAME.middle, 730, 0, 0)
    layer('body', lifted, lift.at, `shirt-${lift.from}`, `shirt-${lift.to}`, liftMix, [bx, by, bx1, by1], [0, 0, 1, 1])
    head(shrugging ? 0 : 1)
    gl.bindVertexArray(null)
  }

  dispose(): void {
    this.gone = true
    const { gl } = this
    for (const texture of this.pictures.values()) gl.deleteTexture(texture)
    for (const { vao } of this.grids.values()) gl.deleteVertexArray(vao)
    for (const buffer of this.buffers) gl.deleteBuffer(buffer)
    if (this.program) gl.deleteProgram(this.program)
    this.pictures.clear()
    this.grids.clear()
  }
}
