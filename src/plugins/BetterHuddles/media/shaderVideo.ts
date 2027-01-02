// Your video as a MediaStream: the camera, then a background (backgrounds.ts),
// then an effect (a user-editable fragment shader, WebGL 2), drawn onto a canvas
// and captured. A shader that calls `camera(uv)` gets the camera, background
// applied, as a texture; one that doesn't replaces the camera entirely.

import type ChimeLogger from 'amazon-chime-sdk-js/build/logger/Logger.js';
import { createBackgroundProcessor, type BackgroundProcessor } from './backgrounds.ts';
import { mediaDeviceError } from './mediaSession.ts';
import { ShaderCompileError, shaderErrorLines, VERTEX_SHADER, wrapShaderSource } from './shaderSource.ts';
import { isPlainCamera, samePlan, type BackgroundPlan, type VideoPlan } from './videoEffects.ts';

// 4:3 like most webcams; the stage shows it at this shape, uncropped.
export const SHADER_OUTPUT_SIZE = { width: 640, height: 480 };
// Without an effect the camera keeps its own shape, up to this.
const MAX_CAMERA_OUTPUT = { width: 1280, height: 720 };
const FRAMES_PER_SECOND = 24;
const FULL_SCREEN_QUAD = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
const PASSTHROUGH =
  'void mainImage(out vec4 fragColor, in vec2 fragCoord) { fragColor = camera(fragCoord / iResolution.xy); }';

function createCanvas(width: number, height: number): HTMLCanvasElement {
  return Object.assign(document.createElement('canvas'), { width, height });
}

function createContext(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  // preserveDrawingBuffer: the canvas isn't on the page, so captureStream reads it between our draws.
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
  if (!gl) throw new Error("Couldn't start the video effect: this browser doesn't support WebGL 2.");
  return gl;
}

function releaseContext(gl: WebGL2RenderingContext): void {
  // Browsers cap live WebGL contexts per page; don't wait for garbage collection to free ours.
  gl.getExtension('WEBGL_lose_context')?.loseContext();
}

function compileStage(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Couldn't start the video effect: WebGL refused to create a shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  const lines = shaderErrorLines(gl.getShaderInfoLog(shader) ?? '');
  gl.deleteShader(shader);
  throw new ShaderCompileError(lines.length ? lines : ['unknown compile error']);
}

/** Compiles and links a user shader; throws ShaderCompileError with the user's line numbers. */
function linkShaderProgram(gl: WebGL2RenderingContext, userSource: string): WebGLProgram {
  const vertex = compileStage(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  let fragment: WebGLShader;
  try {
    fragment = compileStage(gl, gl.FRAGMENT_SHADER, wrapShaderSource(userSource));
  } catch (error) {
    gl.deleteShader(vertex);
    throw error;
  }
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  const lines = shaderErrorLines(gl.getProgramInfoLog(program) ?? '');
  gl.deleteProgram(program);
  throw new ShaderCompileError(lines.length ? lines : ['the shader failed to link']);
}

/** Compiles a shader without running it, for the editor. Returns its errors; empty means it's fine. */
export function checkShaderSource(userSource: string): string[] {
  let gl: WebGL2RenderingContext;
  try {
    gl = createContext(createCanvas(1, 1));
  } catch (error) {
    return [(error as Error).message];
  }
  try {
    gl.deleteProgram(linkShaderProgram(gl, userSource));
    return [];
  } catch (error) {
    if (error instanceof ShaderCompileError) return error.lines;
    return [(error as Error).message];
  } finally {
    releaseContext(gl);
  }
}

/** The camera's constraints with a device: the chosen one, or (if it's gone) whichever the browser picks. */
async function openCamera(constraints: MediaTrackConstraints, deviceId: string, signal: AbortSignal) {
  signal.throwIfAborted();
  let stream: MediaStream;
  const open = (video: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ video, audio: false });
  try {
    if (deviceId === 'default') stream = await open(constraints);
    else {
      try {
        stream = await open({ ...constraints, deviceId: { exact: deviceId } });
      } catch (error) {
        const name = (error as DOMException)?.name;
        if (name !== 'NotFoundError' && name !== 'OverconstrainedError') throw error;
        signal.throwIfAborted();
        stream = await open(constraints);
      }
    }
  } catch (error) {
    signal.throwIfAborted();
    throw mediaDeviceError('camera', error);
  }
  const stop = () => {
    signal.removeEventListener('abort', stop);
    for (const track of stream.getTracks()) track.stop();
  };
  if (signal.aborted) {
    stop();
    signal.throwIfAborted();
  }
  signal.addEventListener('abort', stop, { once: true });
  return { stream, stop };
}

interface CameraFeed {
  video: HTMLVideoElement;
  stop: () => void;
}

async function openCameraFeed(
  constraints: MediaTrackConstraints,
  deviceId: string,
  signal: AbortSignal,
): Promise<CameraFeed> {
  const { stream, stop } = await openCamera(constraints, deviceId, signal);
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
  try {
    await video.play();
    signal.throwIfAborted();
  } catch (error) {
    stop();
    signal.throwIfAborted();
    throw new Error(`Couldn't play your camera into the video effect: ${(error as Error).message}`, { cause: error });
  }
  return { video, stop };
}

interface CameraImage {
  image: TexImageSource;
  width: number;
  height: number;
}

/** Draws frames of one linked program, the camera image (if any) as texture unit 0. */
function createRenderer(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const buffer = gl.createBuffer();
  const texture = gl.createTexture();
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, FULL_SCREEN_QUAD, gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // Video rows start at the top; GL's texture coordinates start at the bottom.
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const black = new Uint8Array([0, 0, 0, 255]);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, black);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const locations = {
    resolution: uniform('iResolution'),
    time: uniform('iTime'),
    frame: uniform('iFrame'),
    camera: uniform('iCamera'),
    cameraResolution: uniform('iCameraResolution'),
  };
  gl.uniform1i(locations.camera, 0);
  const startedAt = performance.now();
  let frame = 0;

  return {
    draw(camera: CameraImage | null): void {
      if (camera) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, camera.image);
        gl.uniform2f(locations.cameraResolution, camera.width, camera.height);
      }
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform3f(locations.resolution, gl.drawingBufferWidth, gl.drawingBufferHeight, 1);
      gl.uniform1f(locations.time, (performance.now() - startedAt) / 1000);
      gl.uniform1i(locations.frame, frame++);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    delete() {
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
      gl.deleteTexture(texture);
    },
  };
}

export interface VideoPipeline {
  stream: MediaStream;
  /**
   * Switches to another plan without a new stream: background and effect change in place.
   * Resolves false when the plan needs a new pipeline (another camera, or the camera on↔off).
   * Rejects (ShaderCompileError, BackgroundUnavailable…) leaving the current video running.
   */
  update: (plan: VideoPlan) => Promise<boolean>;
  stop: () => void;
}

function outputSize(hasEffect: boolean, camera: HTMLVideoElement | null) {
  if (hasEffect || !camera?.videoWidth) return SHADER_OUTPUT_SIZE;
  const scale = Math.min(1, MAX_CAMERA_OUTPUT.width / camera.videoWidth, MAX_CAMERA_OUTPUT.height / camera.videoHeight);
  return { width: Math.round(camera.videoWidth * scale), height: Math.round(camera.videoHeight * scale) };
}

/**
 * Starts a plan as a camera-like MediaStream. Each call makes a new stream:
 * Chime stops the tracks of a video input when it's swapped out.
 * `cameraConstraints` are only used when the plan reads the camera.
 */
export async function startVideoPipeline(
  plan: VideoPlan,
  cameraConstraints: MediaTrackConstraints,
  signal: AbortSignal,
  logger?: ChimeLogger,
): Promise<VideoPipeline> {
  signal.throwIfAborted();
  if (isPlainCamera(plan)) {
    const camera = await openCamera(cameraConstraints, plan.deviceId, signal);
    return { ...camera, update: async (next) => samePlan(plan, next) };
  }
  const canvas = createCanvas(SHADER_OUTPUT_SIZE.width, SHADER_OUTPUT_SIZE.height);
  const gl = createContext(canvas);
  const input = createCanvas(1, 1);
  let feed: CameraFeed | null = null;
  let renderer: ReturnType<typeof createRenderer> | null = null;
  let background: BackgroundProcessor | null = null;
  let current = plan;
  let stopped = false;
  let drawing: Promise<void> | null = null;

  const startBackground = (next: BackgroundPlan) =>
    next.kind === 'none' ? Promise.resolve(null) : createBackgroundProcessor(next, logger);

  async function cameraImage(): Promise<CameraImage | null> {
    const video = feed?.video;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    const { videoWidth: width, videoHeight: height } = video;
    if (!background) return { image: video, width, height };
    if (input.width !== width || input.height !== height) Object.assign(input, { width, height });
    input.getContext('2d')!.drawImage(video, 0, 0);
    const image = await background.process(input, FRAMES_PER_SECOND);
    return { image, width: image.width, height: image.height };
  }

  async function drawFrame(): Promise<void> {
    const camera = await cameraImage();
    if (stopped || !renderer) return;
    const size = outputSize(current.effect !== null, feed?.video ?? null);
    if (canvas.width !== size.width || canvas.height !== size.height) Object.assign(canvas, size);
    renderer.draw(camera);
  }

  const tick = () => {
    if (drawing || stopped) return;
    drawing = drawFrame()
      .catch((error: Error) => logger?.warn(`Drawing a video frame failed: ${error.message}`))
      .finally(() => (drawing = null));
  };

  try {
    renderer = createRenderer(gl, linkShaderProgram(gl, plan.effect?.source ?? PASSTHROUGH));
    background = await startBackground(plan.background);
    signal.throwIfAborted();
    if (plan.camera) feed = await openCameraFeed(cameraConstraints, plan.deviceId, signal);
    await drawFrame();
    signal.throwIfAborted();
  } catch (error) {
    feed?.stop();
    await background?.destroy();
    releaseContext(gl);
    throw error;
  }

  // setInterval rather than requestAnimationFrame so the video keeps moving while this tab is in the background.
  const timer = setInterval(tick, 1000 / FRAMES_PER_SECOND);
  const stream = canvas.captureStream(FRAMES_PER_SECOND);
  // Keep edges sharp rather than smoothing motion: pixel-art effects stay crisp.
  for (const track of stream.getVideoTracks()) track.contentHint = 'detail';

  return {
    stream,
    async update(next) {
      if (stopped) return false;
      if (isPlainCamera(next) || next.camera !== current.camera || (next.camera && next.deviceId !== current.deviceId))
        return false;
      if (samePlan(current, next)) return true;
      const effectChanged = (next.effect?.source ?? null) !== (current.effect?.source ?? null);
      const program = effectChanged ? linkShaderProgram(gl, next.effect?.source ?? PASSTHROUGH) : null;
      const backgroundChanged = !samePlan({ ...current, effect: null }, { ...next, effect: null });
      let nextBackground: BackgroundProcessor | null = null;
      try {
        if (backgroundChanged) nextBackground = await startBackground(next.background);
        await drawing;
      } catch (error) {
        if (program) gl.deleteProgram(program);
        throw error;
      }
      if (stopped) {
        if (program) gl.deleteProgram(program);
        await nextBackground?.destroy();
        return false;
      }
      if (program) {
        const previous = renderer;
        renderer = createRenderer(gl, program);
        previous?.delete();
      }
      if (backgroundChanged) {
        const previous = background;
        background = nextBackground;
        await previous?.destroy();
      }
      current = next;
      return true;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      for (const track of stream.getTracks()) track.stop();
      feed?.stop();
      void (drawing ?? Promise.resolve()).then(() => background?.destroy());
      releaseContext(gl);
    },
  };
}
