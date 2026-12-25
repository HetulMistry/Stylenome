/**
 * Reads the 3D scene a page draws. Like collect.ts, the function is sent to the
 * page by Playwright, so it must not reference anything outside its own body.
 *
 * Two readings are taken. The WebGL2 state of whole frames is read back from the
 * GPU, which works for every library and can be replayed. The scene graph comes
 * from the hook three.js offers to its developer tools, and says what is there.
 */

export type TakeKind = "time" | "scroll" | "pointer" | "drag";
type Values = Record<string, number[]>;
/** One GPU command of a frame. Resources are named by their index. */
export interface StageOp {
  kind: "draw" | "clear" | "blit" | "mipmap" | "copy";
  /** Index into `targets`, or -1 for the canvas. */
  target: number;
  program?: number;
  /** Mode, count, first or offset, instances, and the index type or 0. */
  call?: number[];
  /** Many draws in one: firsts or offsets, counts and perhaps instances. */
  multi?: number[][];
  index?: number;
  /** Location, buffer (-1: constant), size, type, normalized, stride, offset, divisor, integer, then the constant. */
  attributes?: number[][];
  uniforms?: Values;
  /** Texture and its min, mag, wrap s, t, r and compare mode, by sampler name. */
  textures?: Record<string, number[]>;
  state?: number[];
  args?: number[];
}
export interface StageTake {
  kind: TakeKind;
  /** Seconds, scroll progress, or the pointer from -1 to 1. */
  at: [number, number];
  /** An op and what differs from its first appearance. */
  ops: [
    number,
    Pick<StageOp, "uniforms" | "textures" | "attributes" | "multi">?,
  ][];
}
export interface StageRecording {
  width: number;
  height: number;
  background: string;
  context: { alpha: boolean; premultipliedAlpha: boolean };
  programs: {
    vertex: string;
    fragment: string;
    attributes: [string, number][];
    uniforms: Record<string, number>;
  }[];
  /** Base64. */
  buffers: string[];
  textures: {
    target: number;
    format: number;
    width: number;
    height: number;
    depth: number;
    mipmaps: boolean;
    /** One entry per face or layer. Empty when the frame itself draws it. */
    encoding: "webp" | "rgba" | "float" | "integer" | "none";
    data: string[];
  }[];
  renderbuffers: {
    format: number;
    width: number;
    height: number;
    samples: number;
  }[];
  /** Attachment point, texture or renderbuffer, index, level and layer or face. */
  targets: { attachments: number[][]; draw: number[] }[];
  ops: StageOp[];
  takes: StageTake[];
  /** By op, uniform and input, the components that follow it. Added after the recording. */
  answers?: Record<number, Record<string, Partial<Record<TakeKind, number[]>>>>;
  missed: number;
}
/** What the canvas showed when a take was recorded. */
export interface StageFrame {
  kind: TakeKind;
  at: [number, number];
  /** Scene time since the first frame. */
  seconds: number;
  /** Red, green and blue of a small copy, to compare frames with. */
  pixels: number[];
  /** JPEG as a data URL. */
  image: string;
}
/** Size of the copies in `pixels`. */
export const frameSample: [number, number] = [64, 40];
export interface RawStage {
  engine: string | null;
  canvases: { kind: string; width: number; height: number; position: string }[];
  draws: number;
  triangles: number;
  passes: number;
  scene: RawScene | null;
  recording: StageRecording | null;
  /** The page asked for WebGL and the browser could not open it. */
  refused?: boolean;
  frames?: StageFrame[];
}
export interface RawScene {
  camera: {
    type: string;
    fov: number | null;
    near: number;
    far: number;
    position: number[];
    rotation: number[];
  } | null;
  path: {
    kind: TakeKind;
    at: [number, number];
    position: number[];
    rotation: number[];
    matrix: number[];
  }[];
  background: string | null;
  fog: string | null;
  toneMapping: string;
  shadows: boolean;
  lights: {
    type: string;
    color: string;
    intensity: number;
    position: number[];
  }[];
  objects: {
    name: string;
    type: string;
    geometry: string;
    vertices: number;
    material: string;
    properties: Record<string, string>;
    instances: number;
    position: number[];
    size: number;
    /** One per camera pose, or null where the object was not shown. */
    matrices: (number[] | null)[];
  }[];
  objectCount: number;
}
export interface Stage {
  /** The area of the largest WebGL2 canvas that is being drawn, or 0. */
  begin(): Promise<number>;
  /** Waits until the scene draws the same amount from second to second. */
  ready(limit?: number): Promise<void>;
  frames(count: number, limit?: number): Promise<number>;
  take(kind: TakeKind, at: [number, number]): Promise<boolean>;
  finish(): RawStage;
}

/** Installed before the page's own scripts, because contexts cannot be found later. */
export function installStage() {
  if (window.top !== window || !("WebGL2RenderingContext" in window)) return;
  /* eslint-disable @typescript-eslint/no-explicit-any -- GL wrappers and foreign three.js objects have no usable types here. */
  type GL = WebGL2RenderingContext;
  type Fn = (this: any, ...args: any[]) => any;
  const proto = WebGL2RenderingContext.prototype as unknown as Record<
    string,
    Fn
  >;
  const raw: Record<string, Fn> = {};
  const contexts: { canvas: HTMLCanvasElement; kind: string; gl: GL | null }[] =
    [];

  let refused = false;
  const getContext = HTMLCanvasElement.prototype.getContext as Fn;
  HTMLCanvasElement.prototype.getContext = function (
    this: HTMLCanvasElement,
    ...args: any[]
  ) {
    const drawing = /webgl/.test(String(args[0]));
    // Keeps each frame readable after it is shown, for the before and after pictures.
    if (drawing) args[1] = { ...args[1], preserveDrawingBuffer: true };
    const context = getContext.apply(this, args);
    if (drawing && !context) refused = true;
    if (
      context &&
      contexts.length < 40 &&
      !contexts.some((c) => c.canvas === this)
    )
      contexts.push({
        canvas: this,
        kind: String(args[0]),
        gl: context instanceof WebGL2RenderingContext ? context : null,
      });
    return context;
  } as typeof HTMLCanvasElement.prototype.getContext;

  // three.js reports every scene and renderer to this object when it exists.
  const renderers: any[] = [];
  let rendered: { scene: any; camera: any }[] = [];
  if (!("__THREE_DEVTOOLS__" in window)) {
    const hook = new EventTarget();
    hook.addEventListener("observe", (event) => {
      const found = (event as CustomEvent).detail;
      if (
        !found ||
        !(found.isWebGLRenderer || found.isWebGPURenderer || found.isRenderer)
      )
        return;
      renderers.push(found);
      queueMicrotask(() => {
        const render = found.render;
        if (typeof render !== "function") return;
        found.render = function (scene: any, camera: any, ...rest: any[]) {
          if (scene?.isScene && camera?.isCamera && rendered.length < 60)
            rendered.push({ scene, camera });
          return render.call(this, scene, camera, ...rest);
        };
      });
    });
    Reflect.set(window, "__THREE_DEVTOOLS__", hook);
  }

  // Reading a frame back is slow. While recording, the page's clock advances by
  // a fixed step per frame, so that slowness does not show up as motion.
  const step = 1000 / 30;
  let clock: number | null = null;
  let skew = 0;
  const now = performance.now.bind(performance);
  const date = Date.now;
  const time = () => clock ?? now() - skew;
  performance.now = time;
  Date.now = () => Math.round(date() - now() + time());
  const nextFrame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) =>
    nextFrame(() => callback(time()));

  // What cannot be asked from the GPU afterwards: sizes, formats and changes.
  interface Size {
    target: number;
    format: number;
    width: number;
    height: number;
    depth: number;
    type: number;
  }
  const sizes = new WeakMap<object, Size>();
  const versions = new WeakMap<object, number>();
  const sources = new WeakMap<object, [string, string]>();
  const storage = new WeakMap<object, number[]>();
  const touch = (object: object | null) =>
    object && versions.set(object, (versions.get(object) ?? 0) + 1);
  const bindings: Record<number, number> = {
    0x0de1: 0x8069,
    0x8513: 0x8514,
    0x806f: 0x806a,
    0x8c1a: 0x8c1d,
  };
  const bufferBindings: Record<number, number> = {
    0x8892: 0x8894,
    0x8893: 0x8895,
    0x8a11: 0x8a28,
    0x88eb: 0x88ed,
    0x88ec: 0x88ef,
    0x8c8e: 0x8c8f,
  };
  const face = (target: number) =>
    target >= 0x8515 && target <= 0x851a ? 0x8513 : target;
  const bound = (gl: GL, target: number) =>
    raw.getParameter!.call(gl, bindings[face(target)]!) as object | null;

  let recording: GL | null = null;
  let busy = false;
  const on = (
    name: string,
    before: ((gl: GL, args: any[]) => void) | null,
    after?: (gl: GL, args: any[]) => void,
  ) => {
    const original = proto[name];
    if (!original) return;
    proto[name] = function (this: GL, ...args: any[]) {
      if (!busy) before?.(this, args);
      const result = original.apply(this, args);
      if (!busy) after?.(this, args);
      return result;
    };
  };
  for (
    let at: any = proto;
    at && at !== Object.prototype;
    at = Object.getPrototypeOf(at)
  )
    for (const name of Object.getOwnPropertyNames(at)) {
      const value = Object.getOwnPropertyDescriptor(at, name)?.value;
      if (typeof value === "function") raw[name] ??= value;
    }
  const sized = (
    gl: GL,
    target: number,
    level: number,
    size: Omit<Size, "target">,
  ) => {
    const texture = bound(gl, target);
    if (texture && level === 0)
      sizes.set(texture, { target: face(target), ...size });
    touch(texture);
  };
  on("texStorage2D", null, (gl, [target, , format, width, height]) =>
    sized(gl, target, 0, { format, width, height, depth: 1, type: 0 }),
  );
  on("texStorage3D", null, (gl, [target, , format, width, height, depth]) =>
    sized(gl, target, 0, { format, width, height, depth, type: 0 }),
  );
  on("texImage2D", null, (gl, args) => {
    const [target, level, format] = args;
    const source = args[5];
    const long = args.length > 6;
    sized(gl, target, level, {
      format,
      width: long
        ? args[3]
        : source?.videoWidth ||
          source?.naturalWidth ||
          source?.displayWidth ||
          source?.width ||
          0,
      height: long
        ? args[4]
        : source?.videoHeight ||
          source?.naturalHeight ||
          source?.displayHeight ||
          source?.height ||
          0,
      depth: 1,
      type: long ? args[7] : args[4],
    });
  });
  on(
    "texImage3D",
    null,
    (gl, [target, level, format, width, height, depth, , , type]) =>
      sized(gl, target, level, { format, width, height, depth, type }),
  );
  on(
    "compressedTexImage2D",
    null,
    (gl, [target, level, format, width, height]) =>
      sized(gl, target, level, { format, width, height, depth: 1, type: 0 }),
  );
  on(
    "compressedTexImage3D",
    null,
    (gl, [target, level, format, width, height, depth]) =>
      sized(gl, target, level, { format, width, height, depth, type: 0 }),
  );
  on("copyTexImage2D", null, (gl, [target, level, format, , , width, height]) =>
    sized(gl, target, level, { format, width, height, depth: 1, type: 0 }),
  );
  for (const name of [
    "texSubImage2D",
    "texSubImage3D",
    "compressedTexSubImage2D",
    "compressedTexSubImage3D",
  ])
    on(name, null, (gl, [target]) => touch(bound(gl, target)));
  for (const name of ["bufferData", "bufferSubData"])
    on(name, null, (gl, [target]) =>
      touch(
        raw.getParameter!.call(gl, bufferBindings[target] ?? target) as
          object | null,
      ),
    );
  on("copyBufferSubData", null, (gl, [, target]) =>
    touch(
      raw.getParameter!.call(gl, bufferBindings[target] ?? target) as
        object | null,
    ),
  );
  on("renderbufferStorage", null, (gl, [, format, width, height]) => {
    const buffer = raw.getParameter!.call(gl, 0x8ca7) as object | null;
    if (buffer) storage.set(buffer, [format, width, height, 0]);
  });
  on(
    "renderbufferStorageMultisample",
    null,
    (gl, [, samples, format, width, height]) => {
      const buffer = raw.getParameter!.call(gl, 0x8ca7) as object | null;
      if (buffer) storage.set(buffer, [format, width, height, samples]);
    },
  );
  on("linkProgram", (gl, [program]) => {
    const text = ["", ""] as [string, string];
    for (const shader of (raw.getAttachedShaders!.call(gl, program) ??
      []) as WebGLShader[])
      text[
        raw.getShaderParameter!.call(gl, shader, 0x8b4f) === 0x8b31 ? 0 : 1
      ] = raw.getShaderSource!.call(gl, shader) ?? "";
    sources.set(program, text);
  });

  // ---- Recording ----
  // Sizes are before compression. A scene over the limit is described only.
  const maxBytes = 28_000_000;
  const maxOps = 700;
  let bytes = 0;
  let missed = 0;
  let store: StageRecording;
  let ids = new Map<object, Map<number, number>>();
  let targetIds = new Map<string, number>();
  let opIds = new Map<string, number>();
  let current: StageTake["ops"] | null = null;
  /** Draws by any scene, recorded or not. */
  let drawn = 0;
  let seen = new Map<string, number>();
  let written = new Set<object>();
  let infos = new WeakMap<object, ProgramInfo>();
  interface ProgramInfo {
    id: number;
    uniforms: { name: string; type: number; at: WebGLUniformLocation | null }[];
    blocks: { name: string; index: number }[];
    attributes: [string, number][];
  }

  const base64 = (data: Uint8Array) => {
    let text = "";
    for (let at = 0; at < data.length; at += 0x8000)
      text += String.fromCharCode(...data.subarray(at, at + 0x8000));
    return btoa(text);
  };
  /** The index of this version of a resource, storing it the first time. */
  const keep = (object: object, save: () => number) => {
    const version = versions.get(object) ?? 0;
    let known = ids.get(object);
    if (!known) ids.set(object, (known = new Map()));
    let id = known.get(version);
    if (id === undefined) known.set(version, (id = save()));
    return id;
  };

  const readBuffer = (gl: GL, buffer: WebGLBuffer) => {
    const previous = gl.getParameter(0x8f36) as WebGLBuffer | null;
    raw.bindBuffer!.call(gl, 0x8f36, buffer);
    const size = gl.getBufferParameter(0x8f36, 0x8764) as number;
    const data = new Uint8Array(size);
    if (bytes + size <= maxBytes)
      raw.getBufferSubData!.call(gl, 0x8f36, 0, data);
    raw.bindBuffer!.call(gl, 0x8f36, previous);
    return data;
  };
  const bufferId = (gl: GL, buffer: WebGLBuffer | null) =>
    !buffer
      ? -1
      : keep(buffer, () => {
          const data = readBuffer(gl, buffer);
          if (bytes + data.length > maxBytes) return -2;
          bytes += data.length;
          return store.buffers.push(base64(data)) - 1;
        });

  const floats = new Set([
    0x881a, 0x881b, 0x8814, 0x8815, 0x822d, 0x822e, 0x822f, 0x8230, 0x8c3a,
    0x8c3d,
  ]);
  const depths = new Set([
    0x81a5, 0x81a6, 0x8cac, 0x88f0, 0x8cad, 0x1902, 0x84f9,
  ]);
  const srgb = new Set([
    0x8c43, 0x8c41, 0x8c4d, 0x8c4e, 0x8c4f, 0x8e8d, 0x9279, 0x93d0,
  ]);
  let copier: {
    gl: GL;
    programs: Map<number, WebGLProgram>;
    vao: WebGLVertexArrayObject;
    framebuffer: WebGLFramebuffer;
    sampler: WebGLSampler;
  } | null = null;

  /**
   * Draws each layer of a texture into a small picture and reads it back. Only
   * sampling works for all formats, including compressed ones.
   */
  const readTexture = (
    gl: GL,
    texture: WebGLTexture,
    size: Size,
    integer: number,
  ) => {
    const isFloat =
      floats.has(size.format) || size.type === 0x1406 || size.type === 0x140b;
    if (depths.has(size.format)) return null;
    const cube = size.target === 0x8513;
    const layers = cube ? 6 : Math.min(size.depth, 64);
    const parameter = (name: number) => {
      raw.bindTexture!.call(gl, size.target, texture);
      return raw.getTexParameter!.call(gl, size.target, name) as number;
    };
    const state = {
      program: gl.getParameter(0x8b8d) as WebGLProgram | null,
      vao: gl.getParameter(0x85b5) as WebGLVertexArrayObject | null,
      draw: gl.getParameter(0x8ca6) as WebGLFramebuffer | null,
      read: gl.getParameter(0x8caa) as WebGLFramebuffer | null,
      unit: gl.getParameter(0x84e0) as number,
      viewport: gl.getParameter(0x0ba2) as Int32Array,
      mask: gl.getParameter(0x0c23) as boolean[],
      pack: gl.getParameter(0x88ed) as WebGLBuffer | null,
      unpack: gl.getParameter(0x88ef) as WebGLBuffer | null,
      caps: [0x0be2, 0x0b71, 0x0b44, 0x0c11, 0x0b90, 0x8c89].map(
        (cap) => [cap, gl.isEnabled(cap)] as const,
      ),
    };
    raw.activeTexture!.call(gl, 0x84c0);
    const unit0 = gl.getParameter(
      bindings[size.target]!,
    ) as WebGLTexture | null;
    const flat = gl.getParameter(0x8069) as WebGLTexture | null;
    const sampler0 = gl.getParameter(0x8919) as WebGLSampler | null;
    const pictures: {
      data: string[];
      encoding: "webp" | "rgba" | "float" | "integer";
      width: number;
      height: number;
    } = { data: [], encoding: "webp", width: 0, height: 0 };
    let scratch: WebGLTexture | null = null;
    try {
      const mag = parameter(0x2800);
      const min = parameter(0x2801);
      // Data stored in a picture, such as bone positions, must keep its size.
      const exact = !!integer || (mag === 0x2600 && min === 0x2600);
      const limit = exact
        ? 1024
        : isFloat
          ? 384
          : cube
            ? 256
            : bytes > maxBytes / 2
              ? 256
              : 768;
      const scale = Math.min(1, limit / Math.max(size.width, size.height));
      const width = Math.max(1, Math.round(size.width * scale));
      const height = Math.max(1, Math.round(size.height * scale));
      if (!width || !height || (exact && scale < 1)) return null;
      if (isFloat && !gl.getExtension("EXT_color_buffer_float")) return null;
      if (!copier || copier.gl !== gl) {
        const sampler = gl.createSampler()!;
        copier = {
          gl,
          programs: new Map(),
          vao: gl.createVertexArray()!,
          framebuffer: gl.createFramebuffer()!,
          sampler,
        };
      }
      let program = copier.programs.get(size.target + integer);
      if (!program) {
        const prefix = integer ? (integer === 0x8d70 ? "u" : "i") : "";
        const sampler = {
          0x0de1: "sampler2D",
          0x8513: "samplerCube",
          0x806f: "sampler3D",
          0x8c1a: "sampler2DArray",
        }[size.target];
        const kind = prefix + sampler;
        const where = {
          0x0de1: "uv",
          0x8513: "direction(uv * 2. - 1.)",
          0x806f: "vec3(uv, (layer + .5) / depth)",
          0x8c1a: "vec3(uv, layer)",
        }[size.target];
        const compile = (type: number, text: string) => {
          const shader = gl.createShader(type)!;
          raw.shaderSource!.call(
            gl,
            shader,
            `#version 300 es\nprecision highp float;precision highp ${kind};${text}`,
          );
          raw.compileShader!.call(gl, shader);
          return shader;
        };
        program = gl.createProgram()!;
        raw.attachShader!.call(
          gl,
          program,
          compile(
            0x8b31,
            "out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}",
          ),
        );
        raw.attachShader!.call(
          gl,
          program,
          compile(
            0x8b30,
            `in vec2 uv;out ${prefix}vec4 color;uniform ${kind} source;uniform float layer,depth,lod;
vec3 direction(vec2 p){return layer<.5?vec3(1,-p.y,-p.x):layer<1.5?vec3(-1,-p.y,p.x):layer<2.5?vec3(p.x,1,p.y):layer<3.5?vec3(p.x,-1,-p.y):layer<4.5?vec3(p.x,-p.y,1):vec3(-p.x,-p.y,-1);}
void main(){color=textureLod(source,${where},lod);}`,
          ),
        );
        raw.linkProgram!.call(gl, program);
        copier.programs.set(size.target + integer, program);
      }
      for (const [cap] of state.caps) raw.disable!.call(gl, cap);
      raw.colorMask!.call(gl, true, true, true, true);
      raw.bindBuffer!.call(gl, 0x88eb, null);
      raw.bindBuffer!.call(gl, 0x88ec, null);
      raw.bindFramebuffer!.call(gl, 0x8d40, copier.framebuffer);
      scratch = gl.createTexture();
      raw.bindTexture!.call(gl, 0x0de1, scratch);
      raw.texStorage2D!.call(
        gl,
        0x0de1,
        1,
        integer || (isFloat ? 0x8814 : srgb.has(size.format) ? 0x8c43 : 0x8058),
        width,
        height,
      );
      raw.framebufferTexture2D!.call(gl, 0x8d40, 0x8ce0, 0x0de1, scratch, 0);
      const mipped = min >= 0x2700;
      // A smaller stored level avoids the noise of skipping most pixels.
      const lod = mipped ? Math.max(0, Math.floor(-Math.log2(scale))) : 0;
      const linear =
        !exact && (!isFloat || !!gl.getExtension("OES_texture_float_linear"));
      raw.samplerParameteri!.call(
        gl,
        copier.sampler,
        0x2800,
        linear ? 0x2601 : 0x2600,
      );
      raw.samplerParameteri!.call(
        gl,
        copier.sampler,
        0x2801,
        mipped ? 0x2700 : linear ? 0x2601 : 0x2600,
      );
      for (const wrap of [0x2802, 0x2803, 0x8072])
        raw.samplerParameteri!.call(gl, copier.sampler, wrap, 0x812f);
      raw.bindTexture!.call(gl, size.target, texture);
      raw.bindSampler!.call(gl, 0, copier.sampler);
      raw.useProgram!.call(gl, program);
      raw.bindVertexArray!.call(gl, copier.vao);
      raw.viewport!.call(gl, 0, 0, width, height);
      const uniform = (name: string, value: number) =>
        raw.uniform1f!.call(gl, gl.getUniformLocation(program, name), value);
      uniform("depth", size.depth);
      uniform("lod", lod);
      Object.assign(pictures, { width, height });
      const read: (Uint8Array | Uint32Array | Int32Array | Float32Array)[] = [];
      for (let layer = 0; layer < layers; layer++) {
        uniform("layer", layer);
        raw.drawArrays!.call(gl, 4, 0, 3);
        const length = width * height * 4;
        const pixels = isFloat
          ? new Float32Array(length)
          : integer
            ? new (integer === 0x8d70 ? Uint32Array : Int32Array)(length)
            : new Uint8Array(length);
        raw.readPixels!.call(
          gl,
          0,
          0,
          width,
          height,
          integer ? 0x8d99 : 0x1908,
          isFloat
            ? 0x1406
            : integer
              ? integer === 0x8d70
                ? 0x1405
                : 0x1404
              : 0x1401,
          pixels,
        );
        read.push(pixels);
      }
      // A 2D canvas would change the colors of see-through pixels.
      const opaque =
        !isFloat &&
        !integer &&
        read.every((pixels) =>
          pixels.every((value, i) => i % 4 !== 3 || value === 255),
        );
      pictures.encoding = isFloat
        ? "float"
        : integer
          ? "integer"
          : // Lossy colors show when a few pixels are stretched over a model.
            opaque && !exact && width * height > 4096
            ? "webp"
            : "rgba";
      for (const pixels of read) {
        let data: string;
        if (pictures.encoding === "webp") {
          const canvas = document.createElement("canvas");
          Object.assign(canvas, { width, height });
          (
            getContext.call(canvas, "2d") as CanvasRenderingContext2D
          ).putImageData(
            new ImageData(new Uint8ClampedArray(pixels), width, height),
            0,
            0,
          );
          data = canvas.toDataURL("image/webp", 0.86).split(",")[1] ?? "";
        } else data = base64(new Uint8Array(pixels.buffer));
        bytes += data.length * 0.75;
        if (bytes > maxBytes) return null;
        pictures.data.push(data);
      }
      return pictures;
    } finally {
      raw.bindSampler!.call(gl, 0, sampler0);
      raw.bindTexture!.call(gl, 0x0de1, flat);
      raw.bindTexture!.call(gl, size.target, unit0);
      raw.activeTexture!.call(gl, state.unit);
      raw.bindFramebuffer!.call(gl, 0x8ca9, state.draw);
      raw.bindFramebuffer!.call(gl, 0x8ca8, state.read);
      raw.useProgram!.call(gl, state.program);
      raw.bindVertexArray!.call(gl, state.vao);
      raw.viewport!.call(gl, ...state.viewport);
      raw.colorMask!.call(gl, ...state.mask);
      raw.bindBuffer!.call(gl, 0x88eb, state.pack);
      raw.bindBuffer!.call(gl, 0x88ec, state.unpack);
      for (const [cap, enabled] of state.caps)
        if (enabled) raw.enable!.call(gl, cap);
      raw.deleteTexture!.call(gl, scratch);
    }
  };
  const textureId = (
    gl: GL,
    texture: WebGLTexture,
    sampled: boolean,
    /** RGBA32UI or RGBA32I when the shader reads whole numbers. */
    integer = 0,
  ) =>
    keep(texture, () => {
      const size = sizes.get(texture);
      if (!size?.width || !size.height) return -1;
      const content =
        sampled && !written.has(texture)
          ? readTexture(gl, texture, size, integer)
          : null;
      if (
        sampled &&
        !written.has(texture) &&
        !content &&
        !depths.has(size.format)
      )
        missed++;
      return (
        store.textures.push({
          target: size.target,
          format:
            integer ||
            (floats.has(size.format) ||
            depths.has(size.format) ||
            srgb.has(size.format)
              ? size.format
              : size.type === 0x1406
                ? 0x8814
                : size.type === 0x140b
                  ? 0x881a
                  : 0x8058),
          width: content?.width ?? size.width,
          height: content?.height ?? size.height,
          depth: size.target === 0x8513 ? 1 : Math.min(size.depth, 64),
          mipmaps: false,
          encoding: content?.encoding ?? "none",
          data: content?.data ?? [],
        }) - 1
      );
    });

  const targetId = (gl: GL, binding: number) => {
    const framebuffer = gl.getParameter(
      binding === 0x8ca9 ? 0x8ca6 : 0x8caa,
    ) as WebGLFramebuffer | null;
    if (!framebuffer) return -1;
    const attachments: number[][] = [];
    const ask = (point: number, name: number) =>
      raw.getFramebufferAttachmentParameter!.call(gl, binding, point, name);
    for (const point of [
      0x8ce0, 0x8ce1, 0x8ce2, 0x8ce3, 0x8ce4, 0x8ce5, 0x8d00, 0x8d20,
    ]) {
      const type = ask(point, 0x8cd0);
      if (!type) continue;
      const object = ask(point, 0x8cd1) as object;
      if (type === 0x1702) {
        const id = textureId(gl, object, false);
        written.add(object);
        attachments.push([
          point,
          0,
          id,
          ask(point, 0x8cd2),
          ask(point, 0x8cd3) || ask(point, 0x8cd4) || 0,
        ]);
      } else {
        const id = keep(object, () => {
          const [format = 0x8058, width = 1, height = 1, samples = 0] =
            storage.get(object) ?? [];
          return (
            store.renderbuffers.push({ format, width, height, samples }) - 1
          );
        });
        attachments.push([point, 1, id, 0, 0]);
      }
    }
    const draw =
      binding === 0x8ca9
        ? Array.from(
            { length: 6 },
            (_, i) => gl.getParameter(0x8825 + i) as number,
          )
        : [];
    const key = JSON.stringify([attachments, draw]);
    let id = targetIds.get(key);
    if (id === undefined)
      targetIds.set(key, (id = store.targets.push({ attachments, draw }) - 1));
    return id;
  };

  const list = (value: unknown): number[] =>
    (typeof value === "object" && value !== null
      ? Array.from(value as ArrayLike<number>)
      : [value as number]
    ).map((item) => {
      const number = Number(item);
      return Number.isInteger(number) ? number : Number(number.toPrecision(7));
    });
  const describeProgram = (gl: GL, program: WebGLProgram): ProgramInfo => {
    const uniforms: ProgramInfo["uniforms"] = [];
    const types: Record<string, number> = {};
    for (let i = 0; i < gl.getProgramParameter(program, 0x8b86); i++) {
      const { name, type, size } = gl.getActiveUniform(program, i)!;
      for (let k = 0; k < Math.min(size, 128); k++) {
        const own = size > 1 ? name.replace(/\[0\]$/, `[${k}]`) : name;
        const at = gl.getUniformLocation(program, own);
        if (at) {
          uniforms.push({ name: own, type, at });
          types[own] = type;
        }
      }
    }
    const blocks = Array.from(
      { length: gl.getProgramParameter(program, 0x8a36) as number },
      (_, index) => ({
        name: gl.getActiveUniformBlockName(program, index)!,
        index,
      }),
    );
    const attributes: [string, number][] = [];
    for (let i = 0; i < gl.getProgramParameter(program, 0x8b89); i++) {
      const { name } = gl.getActiveAttrib(program, i)!;
      const at = gl.getAttribLocation(program, name);
      if (at >= 0) attributes.push([name, at]);
    }
    const [vertex, fragment] = sources.get(program) ?? ["", ""];
    return {
      id:
        store.programs.push({ vertex, fragment, attributes, uniforms: types }) -
        1,
      uniforms,
      blocks,
      attributes,
    };
  };

  const renderState = (gl: GL) =>
    [
      0x0be2, 0x8009, 0x883d, 0x80c9, 0x80c8, 0x80cb, 0x80ca, 0x0b71, 0x0b74,
      0x0b72, 0x0b44, 0x0b45, 0x0b46, 0x8037, 0x8038, 0x2a00, 0x0c11, 0x809e,
    ]
      .map((name) => Number(gl.getParameter(name)))
      .concat(
        list(gl.getParameter(0x0c23)),
        list(gl.getParameter(0x0c10)),
        list(gl.getParameter(0x0ba2)),
        list(gl.getParameter(0x8005)),
      );

  const add = (op: StageOp) => {
    if (!current || current.length >= maxOps) {
      missed++;
      return;
    }
    const base = JSON.stringify([
      op.kind,
      op.target,
      op.program,
      // Culling changes what is in the list. It stays the same command.
      op.multi ? [op.call![0], op.call![4]] : op.call,
      op.kind === "draw" ? op.state : op.args,
    ]);
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    const key = `${base}#${nth}`;
    const known = opIds.get(key);
    if (known === undefined) {
      opIds.set(key, store.ops.length);
      current.push([store.ops.length]);
      store.ops.push(op);
      return;
    }
    // Only what changed since the op was first seen.
    const first = store.ops[known]!;
    const changed: NonNullable<StageTake["ops"][number][1]> = {};
    const differ = (from: Values | undefined, to: Values | undefined) =>
      Object.fromEntries(
        Object.entries(to ?? {}).filter(
          ([name, value]) => String(from?.[name]) !== String(value),
        ),
      );
    const uniforms = differ(first.uniforms, op.uniforms);
    const textures = differ(first.textures, op.textures);
    if (Object.keys(uniforms).length) changed.uniforms = uniforms;
    if (Object.keys(textures).length) changed.textures = textures;
    if (
      op.attributes &&
      JSON.stringify(op.attributes) !== JSON.stringify(first.attributes)
    )
      changed.attributes = op.attributes;
    if (op.multi && JSON.stringify(op.multi) !== JSON.stringify(first.multi))
      changed.multi = op.multi;
    current.push(Object.keys(changed).length ? [known, changed] : [known]);
  };

  const units: Record<number, number> = {
    0x8b5e: 0x8069,
    0x8b60: 0x8514,
    0x8b5f: 0x806a,
    0x8b62: 0x8069,
    0x8dc1: 0x8c1d,
    0x8dc4: 0x8c1d,
    0x8dc5: 0x8514,
    0x8dca: 0x8069,
    0x8dcb: 0x806a,
    0x8dcc: 0x8514,
    0x8dcf: 0x8c1d,
    0x8dd2: 0x8069,
    0x8dd3: 0x806a,
    0x8dd4: 0x8514,
    0x8dd7: 0x8c1d,
  };
  const draw = (gl: GL, call: number[], multi?: number[][]) => {
    if (!busy) drawn++;
    if (gl !== recording || !current || !(call[1]! > 0)) return;
    busy = true;
    try {
      const program = gl.getParameter(0x8b8d) as WebGLProgram | null;
      if (!program || gl.isEnabled(0x8c89)) return void missed++;
      let info = infos.get(program);
      if (!info) infos.set(program, (info = describeProgram(gl, program)));
      const uniforms: Values = {};
      const textures: Record<string, number[]> = {};
      const active = gl.getParameter(0x84e0) as number;
      for (const { name, type, at } of info.uniforms) {
        const value = raw.getUniform!.call(gl, program, at);
        const binding = units[type];
        if (binding === undefined) {
          uniforms[name] = list(value);
          continue;
        }
        raw.activeTexture!.call(gl, 0x84c0 + Number(value));
        const texture = gl.getParameter(binding) as WebGLTexture | null;
        const sampler = gl.getParameter(0x8919) as WebGLSampler | null;
        const target = Number(
          Object.keys(bindings).find(
            (key) => bindings[Number(key)] === binding,
          ),
        );
        const parameters = texture
          ? [0x2801, 0x2800, 0x2802, 0x2803, 0x8072, 0x884c].map((name) =>
              Number(
                sampler
                  ? raw.getSamplerParameter!.call(gl, sampler, name)
                  : raw.getTexParameter!.call(gl, target, name),
              ),
            )
          : [];
        raw.activeTexture!.call(gl, active);
        const id = texture
          ? textureId(
              gl,
              texture,
              true,
              type >= 0x8dd2 ? 0x8d70 : type >= 0x8dca ? 0x8d82 : 0,
            )
          : -1;
        if (id >= 0 && parameters[0]! >= 0x2700)
          store.textures[id]!.mipmaps = true;
        textures[name] = [id, ...parameters];
      }
      for (const { name, index } of info.blocks) {
        const slot = gl.getActiveUniformBlockParameter(
          program,
          index,
          0x8a3f,
        ) as number;
        const buffer = gl.getIndexedParameter(
          0x8a28,
          slot,
        ) as WebGLBuffer | null;
        if (!buffer) continue;
        const start = Number(gl.getIndexedParameter(0x8a29, slot));
        const size = gl.getActiveUniformBlockParameter(
          program,
          index,
          0x8a40,
        ) as number;
        const data = readBuffer(gl, buffer).slice(start, start + size);
        const words = new Float32Array(data.buffer, 0, data.length >> 2);
        // Whole numbers can look like invalid floats. They are kept as they are.
        uniforms[
          words.every(Number.isFinite) ? `block ${name}` : `words ${name}`
        ] = words.every(Number.isFinite)
          ? list(words)
          : Array.from(new Int32Array(data.buffer, 0, data.length >> 2));
      }
      const attributes: number[][] = [];
      for (const [name, location] of info.attributes) {
        const slots = Array.from(
          { length: gl.getProgramParameter(program, 0x8b89) as number },
          (_, i) => gl.getActiveAttrib(program, i)!,
        ).find((a) => a.name === name);
        const columns =
          slots?.type === 0x8b5c
            ? 4
            : slots?.type === 0x8b5b
              ? 3
              : slots?.type === 0x8b5a
                ? 2
                : 1;
        for (let at = location; at < location + columns; at++) {
          const ask = (parameter: number) =>
            raw.getVertexAttrib!.call(gl, at, parameter);
          if (!ask(0x8622)) {
            attributes.push([
              at,
              -1,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              ...list(ask(0x8626)),
            ]);
            continue;
          }
          const id = bufferId(gl, ask(0x889f));
          if (id < 0) return void missed++;
          attributes.push([
            at,
            id,
            ask(0x8623),
            ask(0x8625),
            Number(ask(0x886a)),
            ask(0x8624),
            raw.getVertexAttribOffset!.call(gl, at, 0x8645),
            ask(0x88fe),
            Number(ask(0x88fd)),
          ]);
        }
      }
      const index = call[4] ? bufferId(gl, gl.getParameter(0x8895)) : -1;
      if (call[4] && index < 0) return void missed++;
      add({
        kind: "draw",
        target: targetId(gl, 0x8ca9),
        program: info.id,
        call,
        ...(multi && { multi }),
        index,
        attributes,
        uniforms,
        textures,
        state: renderState(gl),
      });
    } catch {
      missed++;
    } finally {
      busy = false;
    }
  };
  on("drawArrays", (gl, [mode, first, count]) =>
    draw(gl, [mode, count, first, 0, 0]),
  );
  on("drawArraysInstanced", (gl, [mode, first, count, instances]) =>
    draw(gl, [mode, instances ? count : 0, first, instances, 0]),
  );
  on("drawElements", (gl, [mode, count, type, offset]) =>
    draw(gl, [mode, count, offset, 0, type]),
  );
  on("drawRangeElements", (gl, [mode, , , count, type, offset]) =>
    draw(gl, [mode, count, offset, 0, type]),
  );
  on("drawElementsInstanced", (gl, [mode, count, type, offset, instances]) =>
    draw(gl, [mode, instances ? count : 0, offset, instances, type]),
  );
  // Extensions keep their methods to themselves, so they are wrapped when asked for.
  const wrapped = new WeakSet<object>();
  const getExtension = raw.getExtension!;
  proto.getExtension = function (this: GL, ...args: any[]) {
    const extension = getExtension.apply(this, args);
    if (
      !extension ||
      wrapped.has(extension) ||
      String(args[0]).toLowerCase() !== "webgl_multi_draw"
    )
      return extension;
    wrapped.add(extension);
    const wrap = (
      name: string,
      read: (args: any[]) => [number, any[], number],
    ) => {
      const original = extension[name] as Fn;
      extension[name] = (...args: any[]) => {
        if (!busy) {
          // The lists come as pairs of an array and where to start in it.
          const [type, pairs, count] = read(args);
          const lists = Array.from({ length: pairs.length / 2 }, (_, i) =>
            list(pairs[i * 2]).slice(
              pairs[i * 2 + 1],
              pairs[i * 2 + 1] + count,
            ),
          );
          const total = lists[1]!.reduce((sum, value) => sum + value, 0);
          draw(this, [args[0], total, 0, 0, type], lists);
        }
        return original.apply(extension, args);
      };
    };
    wrap("multiDrawArraysWEBGL", (a) => [0, a.slice(1, 5), a[5]]);
    wrap("multiDrawArraysInstancedWEBGL", (a) => [0, a.slice(1, 7), a[7]]);
    wrap("multiDrawElementsWEBGL", (a) => [
      a[3],
      [a[4], a[5], a[1], a[2]],
      a[6],
    ]);
    wrap("multiDrawElementsInstancedWEBGL", (a) => [
      a[3],
      [a[4], a[5], a[1], a[2], a[6], a[7]],
      a[8],
    ]);
    return extension;
  };
  const other =
    (kind: StageOp["kind"], args: (gl: GL, args: any[]) => number[]) =>
    (gl: GL, given: any[]) => {
      if (gl !== recording || !current) return;
      busy = true;
      try {
        add({ kind, target: targetId(gl, 0x8ca9), args: args(gl, given) });
      } catch {
        missed++;
      } finally {
        busy = false;
      }
    };
  const cleared = (gl: GL) => [
    Number(gl.isEnabled(0x0c11)),
    ...list(gl.getParameter(0x0c10)),
    ...list(gl.getParameter(0x0c23)),
    Number(gl.getParameter(0x0b72)),
  ];
  on(
    "clear",
    other("clear", (gl, [bits]) => [
      bits,
      ...list(gl.getParameter(0x0c22)),
      Number(gl.getParameter(0x0b73)),
      ...cleared(gl),
    ]),
  );
  on(
    "clearBufferfv",
    other("clear", (gl, [buffer, , values]) =>
      buffer === 0x1800
        ? [0x4000, ...list(values).slice(0, 4), 1, ...cleared(gl)]
        : [0x0100, 0, 0, 0, 0, Number(values[0]), ...cleared(gl)],
    ),
  );
  on(
    "clearBufferfi",
    other("clear", (gl, [, , depth]) => [
      0x0100,
      0,
      0,
      0,
      0,
      depth,
      ...cleared(gl),
    ]),
  );
  on(
    "blitFramebuffer",
    other("blit", (gl, args) => [targetId(gl, 0x8ca8), ...args.map(Number)]),
  );
  on(
    "generateMipmap",
    other("mipmap", (gl, [target]) => {
      const texture = bound(gl, target);
      return [texture ? textureId(gl, texture, false) : -1];
    }),
  );
  const copied = other("copy", (gl, args) => {
    const texture = bound(gl, args[0]);
    if (texture) written.add(texture);
    return [
      texture ? textureId(gl, texture, false) : -1,
      targetId(gl, 0x8ca8),
      ...args.slice(-4).map(Number),
    ];
  });
  on("copyTexSubImage2D", null, copied);

  // ---- The scene graph ----
  const poses: {
    kind: TakeKind;
    at: [number, number];
    camera: number[];
    objects: Map<any, number[]>;
  }[] = [];
  let main: { scene: any; camera: any } | null = null;
  const matrix = (object: any): number[] =>
    list(object?.matrixWorld?.elements ?? []);
  const meshes = (scene: any) => {
    const found: any[] = [];
    scene.traverseVisible?.((object: any) => {
      if (
        found.length < 400 &&
        (object.isMesh || object.isPoints || object.isLine || object.isSprite)
      )
        found.push(object);
    });
    return found;
  };
  // Some pages leave NaN in the matrices of what they do not show.
  const round = (value: number) =>
    Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0;
  const place = (m: number[]) => [12, 13, 14].map((i) => round(m[i] ?? 0));
  const turn = (m: number[]) => {
    const [x, y, z] = [0, 4, 8].map(
      (at) => Math.hypot(m[at]!, m[at + 1]!, m[at + 2]!) || 1,
    ) as [number, number, number];
    const r = (i: number) => m[i]! / (i < 3 ? x : i < 7 ? y : z);
    const pitch = Math.asin(Math.max(-1, Math.min(1, r(8))));
    return (
      Math.abs(r(8)) < 0.99999
        ? [Math.atan2(-r(9), r(10)), pitch, Math.atan2(-r(4), r(0))]
        : [Math.atan2(r(6), r(5)), pitch, 0]
    ).map((angle) => Math.round(((angle * 180) / Math.PI) * 10) / 10);
  };
  const hex = (color: any) =>
    typeof color?.getHexString === "function" ? `#${color.getHexString()}` : "";
  const describeScene = (): RawScene | null => {
    if (!main) return null;
    const { scene, camera } = main;
    // Scenes swap their objects while the page scrolls, so all of them count.
    const all = [
      ...new Set(poses.flatMap(({ objects }) => [...objects.keys()])),
    ];
    const lights: RawScene["lights"] = [];
    scene.traverseVisible?.((light: any) => {
      if (light.isLight && lights.length < 24)
        lights.push({
          type: String(light.type),
          color: hex(light.color),
          intensity: round(Number(light.intensity)),
          position: place(matrix(light)),
        });
    });
    const home = poses.find(({ kind }) => kind === "time") ?? poses[0];
    const matricesOf = (object: any) =>
      poses.map((pose) => pose.objects.get(object)?.map(round) ?? null);
    const moving = (matrices: (number[] | null)[]) =>
      new Set(matrices.flatMap((entry) => (entry ? [entry.join()] : []))).size >
      1;
    const materialOf = (material: any) => {
      const properties: Record<string, string> = {};
      for (const name of [
        "color",
        "emissive",
        "attenuationColor",
        "sheenColor",
        "specularColor",
      ]) {
        const value = hex(material?.[name]);
        if (value && !(name !== "color" && value === "#000000"))
          properties[name] = value;
      }
      for (const name of [
        "roughness",
        "metalness",
        "transmission",
        "thickness",
        "ior",
        "clearcoat",
        "iridescence",
        "opacity",
        "emissiveIntensity",
        "size",
      ])
        if (
          typeof material?.[name] === "number" &&
          !(name === "opacity" && material[name] === 1) &&
          !(
            ["transmission", "clearcoat", "iridescence", "thickness"].includes(
              name,
            ) && !material[name]
          )
        )
          properties[name] = String(round(material[name]));
      if (material?.wireframe) properties.wireframe = "true";
      const maps = Object.keys(material ?? {}).filter(
        (key) => /map$/i.test(key) && material[key]?.isTexture,
      );
      if (maps.length) properties.maps = maps.join(" ");
      if (material?.uniforms)
        properties.uniforms = Object.keys(material.uniforms)
          .slice(0, 24)
          .join(" ");
      if (material?.blending === 2) properties.blending = "additive";
      return properties;
    };
    const objects = all.map((object) => {
      const { geometry } = object;
      const material = Array.isArray(object.material)
        ? object.material[0]
        : object.material;
      const parameters = Object.entries(geometry?.parameters ?? {})
        .filter(([, value]) => typeof value === "number")
        .slice(0, 8)
        .map(([key, value]) => `${key} ${round(value as number)}`)
        .join(", ");
      const m = matrix(object);
      const scale = Math.max(
        ...[0, 4, 8].map((at) =>
          Math.hypot(m[at] ?? 0, m[at + 1] ?? 0, m[at + 2] ?? 0),
        ),
      );
      const type = String(geometry?.type ?? "");
      return {
        name: String(object.name || object.parent?.name || ""),
        type: object.isInstancedMesh
          ? "InstancedMesh"
          : object.isSkinnedMesh
            ? "SkinnedMesh"
            : String(object.type),
        geometry: parameters ? `${type} (${parameters})` : type,
        vertices: Number(geometry?.attributes?.position?.count ?? 0),
        material: String(material?.type ?? ""),
        properties: materialOf(material),
        instances: Number(object.isInstancedMesh ? object.count : 1),
        position: place(m),
        size: round((geometry?.boundingSphere?.radius ?? 0) * 2 * scale) || 0,
        matrices: matricesOf(object),
      };
    });
    const rendererOf = renderers[0];
    const tones = [
      "none",
      "linear",
      "Reinhard",
      "Cineon",
      "ACES filmic",
      "custom",
      "AgX",
      "neutral",
    ];
    return {
      camera: home
        ? {
            type: String(camera.type),
            fov: typeof camera.fov === "number" ? round(camera.fov) : null,
            near: round(camera.near),
            far: round(camera.far),
            position: place(home.camera),
            rotation: turn(home.camera),
          }
        : null,
      path: poses.map(({ kind, at, camera }) => ({
        kind,
        at,
        position: place(camera),
        rotation: turn(camera),
        matrix: camera.map(round),
      })),
      background: scene.background?.isColor
        ? hex(scene.background)
        : scene.background
          ? "texture"
          : null,
      fog: scene.fog
        ? `${hex(scene.fog.color)} ${scene.fog.isFogExp2 ? `density ${round(scene.fog.density)}` : `from ${round(scene.fog.near)} to ${round(scene.fog.far)}`}`
        : null,
      toneMapping: tones[Number(rendererOf?.toneMapping)] ?? "none",
      shadows: Boolean(rendererOf?.shadowMap?.enabled),
      lights,
      // Moving and large objects say the most about a scene.
      objects: objects
        .sort(
          (a, b) =>
            Number(moving(b.matrices)) - Number(moving(a.matrices)) ||
            b.vertices * b.instances - a.vertices * a.instances,
        )
        .slice(0, 40),
      objectCount: all.length,
    };
  };

  /** Hands the clock back without a jump. */
  const release = () => {
    if (clock !== null) skew = now() - clock;
    clock = null;
  };
  const frame = () => new Promise<void>((done) => nextFrame(() => done()));
  const area = ({ canvas }: { canvas: HTMLCanvasElement }) => {
    const box = canvas.getBoundingClientRect();
    return canvas.isConnected &&
      canvas.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      })
      ? box.width * box.height
      : 0;
  };
  let subject: (typeof contexts)[number] | undefined;
  let frames: StageFrame[] = [];
  let began = 0;
  /** Copies what the canvas shows now. */
  const photograph = async (kind: TakeKind, at: [number, number]) => {
    const { width, height } = subject!.canvas;
    const copy = (width: number, height: number) => {
      const pen = new OffscreenCanvas(width, height).getContext("2d")!;
      pen.fillStyle = store.background || "#fff";
      pen.fillRect(0, 0, width, height);
      pen.drawImage(subject!.canvas, 0, 0, width, height);
      return pen;
    };
    const small = copy(64, 40).getImageData(0, 0, 64, 40).data;
    const scale = Math.min(1, 640 / Math.max(width, height));
    const blob = await copy(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
    ).canvas.convertToBlob({ type: "image/jpeg", quality: 0.7 });
    if (!frames.length) began = time();
    frames.push({
      kind,
      at,
      seconds: (time() - began) / 1000,
      pixels: Array.from(small).filter((_, i) => i % 4 !== 3),
      image: await new Promise<string>((done) => {
        const reader = new FileReader();
        reader.onload = () => done(String(reader.result));
        reader.readAsDataURL(blob);
      }),
    });
  };
  const stage: Stage = {
    async ready(limit = 20_000) {
      release();
      // A loading screen can hold back the first draw for much longer.
      const patience = now() + 60_000;
      while (!drawn && now() < patience) await frame();
      const start = now();
      let before = 0;
      let steady = 0;
      // Scenes load for seconds behind their canvas, and gain objects as they do.
      while (steady < 2 && now() - start < limit) {
        const from = drawn;
        const began = now();
        let frames = 0;
        while (now() - began < 1000) {
          await frame();
          frames++;
        }
        const each = (drawn - from) / frames;
        steady =
          each && Math.abs(each - before) <= before * 0.1 ? steady + 1 : 0;
        before = each;
      }
    },
    async begin() {
      subject = contexts
        .filter(({ gl }) => gl && !gl.isContextLost())
        .sort((a, b) => area(b) - area(a))[0];
      clock = time();
      if (!subject?.gl || !area(subject)) return 0;
      const { gl, canvas } = subject;
      const attributes = gl.getContextAttributes();
      bytes = missed = 0;
      frames = [];
      ids = new Map();
      targetIds = new Map();
      opIds = new Map();
      infos = new WeakMap();
      store = {
        width: canvas.width,
        height: canvas.height,
        background: "",
        context: {
          alpha: attributes?.alpha ?? true,
          premultipliedAlpha: attributes?.premultipliedAlpha ?? true,
        },
        programs: [],
        buffers: [],
        textures: [],
        renderbuffers: [],
        targets: [],
        ops: [],
        takes: [],
        missed: 0,
      };
      for (let at: Element | null = canvas; at; at = at.parentElement) {
        const color = getComputedStyle(at).backgroundColor;
        if (color !== "transparent" && !/, 0\)$/.test(color)) {
          store.background = color;
          break;
        }
      }
      return area(subject);
    },
    async frames(count, limit = 2500) {
      const start = now();
      let ran = 0;
      while (ran < count && now() - start < limit) {
        await frame();
        if (clock !== null) clock += step;
        ran++;
      }
      return (now() - start) / Math.max(1, ran);
    },
    async take(kind, at) {
      const gl = subject?.gl;
      if (!gl) return false;
      // A scene that only draws on demand gets a few chances to do so.
      for (let attempt = 0; attempt < 4; attempt++) {
        await frame();
        current = [];
        seen = new Map();
        written = new Set();
        rendered = [];
        recording = gl;
        if (clock !== null) clock += step;
        await frame();
        recording = null;
        const ops = current;
        current = null;
        if (rendered.length) {
          main = rendered.reduce((best, entry) =>
            meshes(entry.scene).length > meshes(best.scene).length
              ? entry
              : best,
          );
          poses.push({
            kind,
            at,
            camera: matrix(main.camera),
            objects: new Map(
              meshes(main.scene).map((object) => [object, matrix(object)]),
            ),
          });
        }
        if (!ops.some(([id]) => store.ops[id]!.kind === "draw")) continue;
        store.takes.push({ kind, at, ops });
        // A picture that cannot be read does not cost the recording.
        await photograph(kind, at).catch(() => {});
        return true;
      }
      return false;
    },
    finish() {
      const takes = store?.takes ?? [];
      const first = takes[0]?.ops.map(([id]) => store.ops[id]!) ?? [];
      const draws = first.filter((op) => op.kind === "draw");
      const revision = Reflect.get(window, "__THREE__");
      const report: RawStage = {
        engine: revision ? `three.js r${String(revision).slice(0, 12)}` : null,
        canvases: contexts
          .filter((entry) => area(entry) > 2500)
          .map(({ canvas, kind }) => ({
            kind,
            width: canvas.clientWidth,
            height: canvas.clientHeight,
            position: getComputedStyle(canvas).position,
          })),
        draws: draws.length,
        triangles: Math.round(
          draws.reduce(
            (sum, { call = [] }) =>
              sum +
              (call[0] === 4
                ? call[1]! / 3
                : call[0] === 5 || call[0] === 6
                  ? call[1]! - 2
                  : 0) *
                Math.max(1, call[3] ?? 1),
            0,
          ),
        ),
        passes: new Set(draws.map((op) => op.target)).size,
        scene: describeScene(),
        recording: draws.length ? { ...store, missed } : null,
        refused: refused && !contexts.some(({ gl }) => gl),
        frames,
      };
      release();
      poses.length = 0;
      return report;
    },
  };
  /* eslint-enable @typescript-eslint/no-explicit-any */
  Reflect.set(window, "__snStage", stage);
}
