/**
 * WebGL compositor for the packed-alpha MP4 (width x 2*height: colour premultiplied by alpha on top, alpha as luma
 * below). Draws every presented video frame into a transparent canvas, so browsers without WebM alpha (Safari / iOS)
 * still show the coach without a background.
 *
 * The browser already converts the decoded video to full-range RGB when it is uploaded as a texture: do not apply a
 * 16–235 range expansion in the shader.
 */

const VERTEX = 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2((p.x+1.)*.5,1.-(p.y+1.)*.5);gl_Position=vec4(p,0.,1.);}'
const FRAGMENT = [
  'precision mediump float;varying vec2 uv;uniform sampler2D t;',
  'void main(){',
  '  vec3 c=texture2D(t,vec2(uv.x,uv.y*.5)).rgb;',      // premultiplied colour, top half
  '  float a=texture2D(t,vec2(uv.x,.5+uv.y*.5)).r;',     // alpha, bottom half
  '  gl_FragColor=vec4(min(c,vec3(a)),a);',               // premultiplied output (compression can push c above a)
  '}',
].join('')

export interface PackedAlphaCompositor {
  /** Draw the current frame now (e.g. after a paused seek). */
  draw: () => void
  dispose: () => void
}

export interface PackedAlphaCompositorOptions {
  /** Keep the video-frame loop in this helper. Set false when the owner already tracks decoded frames. */
  autoRender?: boolean
}

/** Returns undefined when WebGL is unavailable (callers then fall back to the opaque MP4). */
export function createPackedAlphaCompositor(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  options: PackedAlphaCompositorOptions = {},
): PackedAlphaCompositor | undefined {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false })
  if (!gl) return undefined
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('WebGL shader allocation failed')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const reason = gl.getShaderInfoLog(shader) ?? 'shader compilation failed'
      gl.deleteShader(shader)
      throw new Error(reason)
    }
    return shader
  }
  const vertex = compile(gl.VERTEX_SHADER, VERTEX)
  const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT)
  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    return undefined
  }
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return undefined
  }
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  const texture = gl.createTexture()
  if (!buffer || !texture) {
    if (buffer) gl.deleteBuffer(buffer)
    if (texture) gl.deleteTexture(texture)
    gl.deleteProgram(program)
    return undefined
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  const draw = () => {
    if (video.readyState < 2 || video.videoHeight % 2 !== 0 || canvas.height * 2 !== video.videoHeight || canvas.width !== video.videoWidth) return
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  const autoRender = options.autoRender ?? true
  const hasFrameCallback = 'requestVideoFrameCallback' in video
  let frameCallbackId: number | undefined
  let animationFrameId: number | undefined
  let stopped = false
  const loop = () => {
    if (stopped) return
    draw()
    if (hasFrameCallback) frameCallbackId = video.requestVideoFrameCallback(loop)
    else animationFrameId = requestAnimationFrame(loop)
  }
  const redraw = () => { animationFrameId = requestAnimationFrame(draw) }
  if (autoRender) {
    loop()
    video.addEventListener('seeked', redraw)
    video.addEventListener('loadeddata', redraw)
  }
  const contextLost = (event: Event) => event.preventDefault()
  canvas.addEventListener('webglcontextlost', contextLost)

  return {
    draw,
    dispose: () => {
      stopped = true
      if (frameCallbackId !== undefined) video.cancelVideoFrameCallback(frameCallbackId)
      if (animationFrameId !== undefined) cancelAnimationFrame(animationFrameId)
      if (autoRender) {
        video.removeEventListener('seeked', redraw)
        video.removeEventListener('loadeddata', redraw)
      }
      canvas.removeEventListener('webglcontextlost', contextLost)
      gl.deleteTexture(texture)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}
