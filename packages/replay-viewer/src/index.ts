import { PLAYBACK_RATES, loadReplay, selectFrameIndexForElapsedMs, type PlaybackRate, type ReplayFrame } from './loader.js';

export interface ReplayViewerOptions {
  clipId: string;
  baseUrl: string;
  replayKey?: string;
  replayUrl?: string;
  autoplay?: boolean;
  initialRate?: PlaybackRate;
}

export interface ReplayViewerHandle {
  play(): void;
  pause(): void;
  setPlaybackRate(rate: PlaybackRate): void;
  getPlaybackRate(): PlaybackRate;
  destroy(): void;
}

function makeControl(label: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.style.cssText = 'font:12px system-ui;padding:4px 8px;border:1px solid #475569;background:#0f172a;color:#e2e8f0;border-radius:4px;cursor:pointer';
  return button;
}

function resolveReplayUrl(options: ReplayViewerOptions): string {
  if (options.replayUrl) return options.replayUrl;
  const trimmedBase = options.baseUrl.replace(/\/$/, '');
  if (options.replayKey) return `${trimmedBase}/${options.replayKey.replace(/^\//, '')}`;
  return `${trimmedBase}/${encodeURIComponent(options.clipId)}.scrp`;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to allocate WebGL shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || 'unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`WebGL shader failed: ${message}`);
  }
  return shader;
}

function createWebGlRenderer(canvas: HTMLCanvasElement): (frame: ReplayFrame) => void {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
  if (!gl) throw new Error('WebGL rendering is unavailable.');

  const vertex = compileShader(
    gl,
    gl.VERTEX_SHADER,
    `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = vec2((a_position.x + 1.0) * 0.5, (a_position.y + 1.0) * 0.5);
  gl_Position = vec4(a_position, 0.0, 1.0);
}`,
  );
  const fragment = compileShader(
    gl,
    gl.FRAGMENT_SHADER,
    `
precision mediump float;
uniform sampler2D u_frame;
varying vec2 v_uv;
void main() {
  gl_FragColor = texture2D(u_frame, v_uv);
}`,
  );
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to allocate WebGL program.');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`WebGL program failed: ${gl.getProgramInfoLog(program) || 'unknown link error'}`);
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a_position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  if (!texture) throw new Error('Unable to allocate WebGL texture.');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);

  return (frame: ReplayFrame) => {
    if (canvas.width !== frame.width) canvas.width = frame.width;
    if (canvas.height !== frame.height) canvas.height = frame.height;
    gl.viewport(0, 0, frame.width, frame.height);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, frame.width, frame.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame.rgba);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

/** Mounts the dependency-free WebGL replay player into an element owned by the host application. */
export async function mountReplayViewer(container: HTMLElement, options: ReplayViewerOptions): Promise<ReplayViewerHandle> {
  const canvas = document.createElement('canvas');
  const controls = document.createElement('div');
  const playButton = makeControl('Play');
  let playbackRate: PlaybackRate = options.initialRate ?? 1;
  const speedButton = makeControl(`${playbackRate}x`);
  const scrub = document.createElement('input');
  const status = document.createElement('span');
  const renderFrame = createWebGlRenderer(canvas);

  canvas.style.cssText = 'display:block;width:100%;aspect-ratio:16/9;background:#020617;border-radius:8px';
  controls.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:8px;font:12px system-ui;color:#e2e8f0';
  scrub.type = 'range';
  scrub.min = '0';
  scrub.max = '1000';
  scrub.value = '0';
  scrub.style.flex = '1';
  status.textContent = 'Loading replay…';
  controls.append(playButton, speedButton, scrub, status);
  container.replaceChildren(canvas, controls);

  const payload = await loadReplay(resolveReplayUrl(options));
  let playing = false;
  let frameIndex = 0;
  let raf = 0;
  let elapsedMediaMs = 0;
  let lastTick = 0;

  canvas.width = payload.frames[0]?.width ?? 640;
  canvas.height = payload.frames[0]?.height ?? 360;
  status.textContent = `${payload.frameCount} frames`;

  function paint(index: number): void {
    const frame = payload.frames[Math.max(0, Math.min(index, payload.frames.length - 1))];
    if (!frame) return;
    renderFrame(frame);
    scrub.value = payload.durationMs === 0 ? '0' : String(Math.round((frame.timestampMs / payload.durationMs) * 1000));
  }

  function loop(time: number): void {
    if (!playing) return;
    if (lastTick > 0) {
      elapsedMediaMs += (time - lastTick) * playbackRate;
    }
    lastTick = time;
    const nextIndex = selectFrameIndexForElapsedMs(payload.frames, elapsedMediaMs, 1);
    if (nextIndex !== frameIndex) {
      frameIndex = nextIndex;
      paint(frameIndex);
    }
    raf = requestAnimationFrame(loop);
  }

  function play(): void {
    if (playing || payload.frames.length === 0) return;
    playing = true;
    lastTick = 0;
    playButton.textContent = 'Pause';
    raf = requestAnimationFrame(loop);
  }

  function pause(): void {
    playing = false;
    lastTick = 0;
    playButton.textContent = 'Play';
    cancelAnimationFrame(raf);
  }

  function setPlaybackRate(rate: PlaybackRate): void {
    playbackRate = rate;
    speedButton.textContent = `${rate}x`;
  }

  playButton.addEventListener('click', () => (playing ? pause() : play()));
  speedButton.addEventListener('click', () => {
    const idx = PLAYBACK_RATES.indexOf(playbackRate);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length] ?? 1;
    setPlaybackRate(next);
  });
  scrub.addEventListener('input', () => {
    pause();
    const ratio = Number(scrub.value) / 1000;
    frameIndex = Math.min(payload.frames.length - 1, Math.floor(ratio * payload.frames.length));
    elapsedMediaMs = payload.frames[frameIndex]?.timestampMs ?? 0;
    paint(frameIndex);
  });

  paint(0);
  if (options.autoplay !== false) play();

  return {
    play,
    pause,
    setPlaybackRate,
    getPlaybackRate: () => playbackRate,
    destroy() {
      pause();
      container.replaceChildren();
    },
  };
}

export { PLAYBACK_RATES, decodeReplayPayload, loadReplay, selectFrameIndexForElapsedMs } from './loader.js';
export type { PlaybackRate, ReplayPayload } from './loader.js';
