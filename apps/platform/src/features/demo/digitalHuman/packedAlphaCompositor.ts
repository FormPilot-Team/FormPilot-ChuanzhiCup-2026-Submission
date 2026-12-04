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

/** Returns undefined when WebGL is unavailable (callers then fall back to the opaque MP4). */
export function createPackedAlphaCompositor(video: HTMLVideoElement, canvas: HTMLCanvasElement): PackedAlphaCompositor | undefined {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false })
  if (!gl) return undefined
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('WebGL shader allocation failed')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    return shader
  }
  const program = gl.createProgram()
  if (!program) return undefined
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  const draw = () => {
    if (video.readyState < 2) return
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  // requestVideoFrameCallback: Chromium 83+, Safari 15.4+, Firefox 132+; older browsers fall back to rAF
  const hasFrameCallback = 'requestVideoFrameCallback' in video
  let handle = 0
  let stopped = false
  const loop = () => {
    if (stopped) return
    draw()
    handle = hasFrameCallback ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop)
  }
  loop()
  const redraw = () => requestAnimationFrame(draw)
  video.addEventListener('seeked', redraw)
  video.addEventListener('loadeddata', redraw)

  return {
    draw,
    dispose: () => {
      stopped = true
      if (hasFrameCallback) video.cancelVideoFrameCallback(handle)
      else cancelAnimationFrame(handle)
      video.removeEventListener('seeked', redraw)
      video.removeEventListener('loadeddata', redraw)
    },
  }
}
