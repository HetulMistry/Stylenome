import type { StageOp, StageRecording, StageTake, TakeKind } from "./stage.js";

/** Serialized into scene.html. Keep this function self-contained and DOM-only. */
export async function playStage(
  canvas: HTMLCanvasElement,
  recording: StageRecording,
) {
  canvas.width = recording.width;
  canvas.height = recording.height;
  const gl = canvas.getContext("webgl2", {
    ...recording.context,
    antialias: true,
    depth: true,
    stencil: true,
  });
  if (!gl) throw new Error("This browser cannot open WebGL2.");
  const linearFloats = !!gl.getExtension("OES_texture_float_linear");
  gl.getExtension("EXT_color_buffer_float");
  gl.getExtension("EXT_float_blend");
  gl.getExtension("WEBGL_clip_cull_distance");
  const many = gl.getExtension("WEBGL_multi_draw") as Record<
    string,
    (...args: unknown[]) => void
  > | null;
  const bytes = (text: string) =>
    Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

  // ---- Resources ----
  const buffers = recording.buffers.map((data) => ({
    data: bytes(data),
    made: new Map<number, WebGLBuffer>(),
  }));
  /** WebGL keeps index buffers apart from all others. */
  const buffer = (id: number, target: number) => {
    const entry = buffers[id]!;
    let made = entry.made.get(target);
    if (!made) {
      entry.made.set(target, (made = gl.createBuffer()!));
      gl.bindVertexArray(null);
      gl.bindBuffer(target, made);
      gl.bufferData(target, entry.data, gl.STATIC_DRAW);
    }
    return made;
  };
  const programs = recording.programs.map((source) => {
    const program = gl.createProgram()!;
    for (const [type, text] of [
      [gl.VERTEX_SHADER, source.vertex],
      [gl.FRAGMENT_SHADER, source.fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    for (const [name, at] of source.attributes)
      gl.bindAttribLocation(program, at, name);
    gl.linkProgram(program);
    const blocks = Array.from(
      {
        length: gl.getProgramParameter(
          program,
          gl.ACTIVE_UNIFORM_BLOCKS,
        ) as number,
      },
      (_, index) => {
        gl.uniformBlockBinding(program, index, index);
        return {
          name: gl.getActiveUniformBlockName(program, index)!,
          buffer: gl.createBuffer()!,
        };
      },
    );
    return {
      program,
      blocks,
      types: source.uniforms,
      at: new Map<string, WebGLUniformLocation | null>(),
      linked: gl.getProgramParameter(program, gl.LINK_STATUS) as boolean,
    };
  });

  const half = new Set([0x881a, 0x881b, 0x822d, 0x822f, 0x8c3a, 0x8c3d]);
  const depth: Record<number, [number, number]> = {
    0x81a5: [0x1902, 0x1403],
    0x81a6: [0x1902, 0x1405],
    0x8cac: [0x1902, 0x1406],
    0x1902: [0x1902, 0x1405],
    0x88f0: [0x84f9, 0x84fa],
    0x8cad: [0x84f9, 0x8dad],
    0x84f9: [0x84f9, 0x84fa],
  };
  const textures = await Promise.all(
    recording.textures.map(async (item) => {
      const texture = gl.createTexture()!;
      const pictures = await Promise.all(
        item.data.map(async (data) =>
          item.encoding === "webp"
            ? createImageBitmap(
                new Blob([bytes(data)], { type: "image/webp" }),
                { premultiplyAlpha: "none", colorSpaceConversion: "none" },
              )
            : item.encoding === "float"
              ? new Float32Array(bytes(data).buffer)
              : item.encoding === "integer"
                ? new (item.format === 0x8d70 ? Uint32Array : Int32Array)(
                    bytes(data).buffer,
                  )
                : bytes(data),
        ),
      );
      gl.bindTexture(item.target, texture);
      const known = depth[item.format];
      const float =
        item.encoding === "float" ||
        half.has(item.format) ||
        [0x8814, 0x8815, 0x822e, 0x8230].includes(item.format);
      const integer = item.encoding === "integer";
      const internal = integer
        ? item.format
        : known
          ? ({ 0x1902: 0x81a6, 0x84f9: 0x88f0 }[item.format] ?? item.format)
          : float
            ? half.has(item.format)
              ? 0x881a
              : 0x8814
            : item.format === 0x8058
              ? 0x8058
              : 0x8c43;
      const levels = item.mipmaps
        ? Math.floor(Math.log2(Math.max(item.width, item.height))) + 1
        : 1;
      const deep = item.target === 0x806f || item.target === 0x8c1a;
      if (deep)
        gl.texStorage3D(
          item.target,
          levels,
          internal,
          item.width,
          item.height,
          item.depth,
        );
      else
        gl.texStorage2D(item.target, levels, internal, item.width, item.height);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      pictures.forEach((picture, layer) => {
        const type = integer
          ? item.format === 0x8d70
            ? gl.UNSIGNED_INT
            : gl.INT
          : float
            ? gl.FLOAT
            : gl.UNSIGNED_BYTE;
        const layout = integer ? gl.RGBA_INTEGER : gl.RGBA;
        const target = item.target === 0x8513 ? 0x8515 + layer : item.target;
        const size = [item.width, item.height] as const;
        if (deep)
          gl.texSubImage3D(
            target,
            0,
            0,
            0,
            layer,
            ...size,
            1,
            layout,
            type,
            picture as Uint8Array,
          );
        else
          gl.texSubImage2D(
            target,
            0,
            0,
            0,
            ...size,
            layout,
            type,
            picture as Uint8Array,
          );
      });
      if (item.mipmaps && pictures.length) gl.generateMipmap(item.target);
      // Large floats cannot be blended between pixels everywhere.
      return {
        texture,
        exact: float && !half.has(item.format) && !linearFloats,
      };
    }),
  );
  const renderbuffers = recording.renderbuffers.map(
    ({ format, width, height, samples }) => {
      const made = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, made);
      const most = gl.getParameter(gl.MAX_SAMPLES) as number;
      gl.renderbufferStorageMultisample(
        gl.RENDERBUFFER,
        Math.min(samples, most),
        format,
        width,
        height,
      );
      return made;
    },
  );
  const targets = recording.targets.map(({ attachments, draw }) => {
    const made = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, made);
    for (const [point, kind, id, level, layer] of attachments as [
      number,
      number,
      number,
      number,
      number,
    ][]) {
      if (kind === 1)
        gl.framebufferRenderbuffer(
          gl.FRAMEBUFFER,
          point,
          gl.RENDERBUFFER,
          renderbuffers[id] ?? null,
        );
      else {
        const item = recording.textures[id];
        if (!item) continue;
        const { texture } = textures[id]!;
        if (item.target === 0x806f || item.target === 0x8c1a)
          gl.framebufferTextureLayer(
            gl.FRAMEBUFFER,
            point,
            texture,
            level,
            layer,
          );
        else
          gl.framebufferTexture2D(
            gl.FRAMEBUFFER,
            point,
            item.target === 0x8513 ? layer : item.target,
            texture,
            level,
          );
      }
    }
    while (draw.length && !draw.at(-1)) draw.pop();
    if (draw.length) gl.drawBuffers(draw);
    return made;
  });
  const samplers = new Map<string, WebGLSampler>();
  const sampler = (
    [, min, mag, s, t, r, compare]: number[],
    exact: boolean,
  ) => {
    const key = [min, mag, s, t, r, compare, exact].join();
    let made = samplers.get(key);
    if (!made) {
      samplers.set(key, (made = gl.createSampler()!));
      const nearest = (filter: number) => (exact ? gl.NEAREST : filter);
      gl.samplerParameteri(made, gl.TEXTURE_MIN_FILTER, nearest(min!));
      gl.samplerParameteri(made, gl.TEXTURE_MAG_FILTER, nearest(mag!));
      gl.samplerParameteri(made, gl.TEXTURE_WRAP_S, s!);
      gl.samplerParameteri(made, gl.TEXTURE_WRAP_T, t!);
      gl.samplerParameteri(made, gl.TEXTURE_WRAP_R, r!);
      gl.samplerParameteri(made, gl.TEXTURE_COMPARE_MODE, compare!);
    }
    return made;
  };
  const arrays = new Map<string, WebGLVertexArrayObject>();
  const vertexArray = (attributes: number[][], index: number) => {
    const key = JSON.stringify([attributes, index]);
    let made = arrays.get(key);
    if (!made) {
      for (const [, id] of attributes)
        if (id! >= 0) buffer(id!, gl.ARRAY_BUFFER);
      if (index >= 0) buffer(index, gl.ELEMENT_ARRAY_BUFFER);
      arrays.set(key, (made = gl.createVertexArray()!));
      gl.bindVertexArray(made);
      for (const [
        at,
        id,
        size,
        type,
        normalized,
        stride,
        offset,
        divisor,
        integer,
      ] of attributes as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ][]) {
        if (id < 0) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[id]!.made.get(gl.ARRAY_BUFFER)!);
        gl.enableVertexAttribArray(at);
        if (integer) gl.vertexAttribIPointer(at, size, type, stride, offset);
        else
          gl.vertexAttribPointer(at, size, type, !!normalized, stride, offset);
        gl.vertexAttribDivisor(at, divisor);
      }
      if (index >= 0)
        gl.bindBuffer(
          gl.ELEMENT_ARRAY_BUFFER,
          buffers[index]!.made.get(gl.ELEMENT_ARRAY_BUFFER)!,
        );
    }
    return made;
  };

  // ---- What each value answers to ----
  const of = (kind: TakeKind) =>
    recording.takes
      .filter((take) => take.kind === kind)
      .sort((a, b) => (kind === "scroll" ? a.at[0] - b.at[0] : 0));
  const idle = of("time");
  // Later visits to a position only served to tell what follows the input.
  const visited = new Set<number>();
  const path = of("scroll").filter(
    ({ at }) => !visited.has(at[0]) && visited.add(at[0]),
  );
  const pointed = of("pointer");
  const dragged = of("drag");
  const drawnIn = new Map<
    StageTake,
    Map<number, StageTake["ops"][number][1]>
  >();
  for (const take of recording.takes)
    drawnIn.set(take, new Map(take.ops.map(([id, change]) => [id, change])));
  /** The value of a uniform in one take, or undefined when it was not drawn. */
  const valueIn = (take: StageTake, id: number, name: string) => {
    const drawn = drawnIn.get(take)!;
    return drawn.has(id)
      ? (drawn.get(id)?.uniforms?.[name] ?? recording.ops[id]!.uniforms?.[name])
      : undefined;
  };
  interface Reaction {
    idle: number[][];
    /** Grows evenly, like a clock, so it can go on after the recording. */
    steady: boolean;
    path: (number[] | undefined)[];
    pointed: number[][];
    dragged: number[][];
    /** The components that follow each input. The rest only change by themselves. */
    parts: Partial<Record<TakeKind, number[]>>;
  }
  const reactions = new Map<number, Map<string, Reaction>>();
  recording.ops.forEach((_, id) => {
    const names = new Set(
      recording.takes.flatMap((take) =>
        Object.keys(drawnIn.get(take)!.get(id)?.uniforms ?? {}),
      ),
    );
    const own = new Map<string, Reaction>();
    for (const name of names) {
      if (name.startsWith("words ")) continue;
      const read = (takes: StageTake[]) =>
        takes.flatMap((take) => {
          const value = valueIn(take, id, name);
          return value ? [value] : [];
        });
      const range = (values: number[][]) =>
        values.length < 2
          ? 0
          : Math.max(
              ...values[0]!.map(
                (_, i) =>
                  Math.max(...values.map((v) => v[i]!)) -
                  Math.min(...values.map((v) => v[i]!)),
              ),
            );
      const alone = read(idle);
      const byItself = range(alone);
      const pointing = read(pointed);
      const dragging = read(dragged);
      const answers = recording.answers?.[id]?.[name] ?? {};
      const steps = alone.slice(1).map((v, i) => v[0]! - alone[i]![0]!);
      own.set(name, {
        idle: byItself && alone.length === idle.length ? alone : [],
        steady:
          alone[0]?.length === 1 &&
          steps.length > 2 &&
          steps.every(
            (value) =>
              Math.abs(value - steps[0]!) < Math.abs(steps[0]!) * 0.02 + 1e-9,
          ),
        path: answers.scroll ? path.map((take) => valueIn(take, id, name)) : [],
        pointed:
          answers.pointer && pointing.length === pointed.length ? pointing : [],
        dragged:
          answers.drag && dragging.length === dragged.length ? dragging : [],
        parts: answers,
      });
    }
    if (own.size) reactions.set(id, own);
  });

  const mix = (a: number[], b: number[], t: number) =>
    a.map((value, i) => value + (b[i]! - value) * t);
  /** Distance-weighted blend of the pointer samples around a position. */
  const weights = (x: number, y: number) => {
    const raw = pointed.map(
      ({ at }) =>
        Math.max(0, 1 - Math.abs(at[0] - x) / 0.8) *
        Math.max(0, 1 - Math.abs(at[1] - y) / 0.8),
    );
    const total = raw.reduce((sum, value) => sum + value, 0) || 1;
    return raw.map((value) => value / total);
  };
  const middle = pointed.findIndex(({ at }) => !at[0] && !at[1]);
  const span = idle.length > 1 ? idle.at(-1)!.at[0] - idle[0]!.at[0] : 0;

  function uniformsOf(
    id: number,
    change: StageTake["ops"][number][1],
    seconds: number,
    progress: number,
    weight: number[],
    drag: number,
  ) {
    const op = recording.ops[id]!;
    const values = { ...op.uniforms, ...change?.uniforms };
    for (const [name, reaction] of reactions.get(id) ?? []) {
      const recorded = values[name];
      // A take can draw the same thing without this uniform.
      if (!recorded) continue;
      const { parts } = reaction;
      let value = recorded;
      if (reaction.path.length) {
        const place = progress * (path.length - 1);
        const from = Math.floor(place);
        const a = reaction.path[from];
        const b = reaction.path[Math.min(path.length - 1, from + 1)];
        const there = a && b ? mix(a, b, place - from) : (a ?? b);
        if (there)
          value = value.map((v, i) =>
            parts.scroll!.includes(i) ? there[i]! : v,
          );
      }
      const { idle: loop } = reaction;
      if (loop.length > 1 && span) {
        const first = loop[0]!;
        let now: number[];
        if (reaction.steady)
          now = [first[0]! + ((loop.at(-1)![0]! - first[0]!) * seconds) / span];
        else {
          // There and back, because most loops do not end where they start.
          const phase = (seconds / span) % 2;
          const place = (phase > 1 ? 2 - phase : phase) * (loop.length - 1);
          const from = Math.floor(place);
          now = mix(
            loop[from]!,
            loop[Math.min(loop.length - 1, from + 1)]!,
            place - from,
          );
        }
        value = value.map((v, i) =>
          reaction.path.length && parts.scroll!.includes(i)
            ? v + now[i]! - first[i]!
            : now[i]!,
        );
      }
      if (reaction.pointed.length && middle >= 0) {
        const rest = reaction.pointed[middle]!;
        value = value.map((v, i) =>
          parts.pointer!.includes(i)
            ? v +
              weight.reduce(
                (sum, w, k) => sum + w * (reaction.pointed[k]![i]! - rest[i]!),
                0,
              )
            : v,
        );
      }
      if (reaction.dragged.length) {
        const place = drag * (reaction.dragged.length - 1);
        const from = Math.floor(place);
        const held = mix(
          reaction.dragged[from]!,
          reaction.dragged[Math.ceil(place)]!,
          place - from,
        );
        value = value.map((v, i) =>
          parts.drag!.includes(i) ? v + held[i]! - reaction.dragged[0]![i]! : v,
        );
      }
      values[name] = value;
    }
    return values;
  }

  const setUniform = (
    entry: (typeof programs)[number],
    name: string,
    value: number[],
  ) => {
    if (!entry.at.has(name))
      entry.at.set(name, gl.getUniformLocation(entry.program, name));
    const at = entry.at.get(name);
    if (!at) return;
    const type = entry.types[name];
    const matrix = {
      0x8b5a: "uniformMatrix2fv",
      0x8b5b: "uniformMatrix3fv",
      0x8b5c: "uniformMatrix4fv",
    }[type!] as "uniformMatrix4fv" | undefined;
    if (matrix) gl[matrix](at, false, value);
    else if ([0x1406, 0x8b50, 0x8b51, 0x8b52].includes(type!))
      gl[`uniform${value.length as 1 | 2 | 3 | 4}fv`](at, value);
    else if ([0x1405, 0x8dc6, 0x8dc7, 0x8dc8].includes(type!))
      gl[`uniform${value.length as 1 | 2 | 3 | 4}uiv`](at, value);
    else gl[`uniform${value.length as 1 | 2 | 3 | 4}iv`](at, value);
  };
  const toggle = (cap: number, on: number) =>
    on ? gl.enable(cap) : gl.disable(cap);
  const framebuffer = (id: number) => (id < 0 ? null : (targets[id] ?? null));

  function run(
    op: StageOp,
    change: StageTake["ops"][number][1],
    values: Record<string, number[]>,
  ) {
    const args = (op.args ?? []) as [
      number,
      number,
      number,
      number,
      number,
      number,
      ...number[],
    ];
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, framebuffer(op.target));
    if (op.kind === "clear") {
      const [bits, r, g, b, a, far, scissor, x, y, w, h, cr, cg, cb, ca, mask] =
        op.args as number[];
      toggle(gl!.SCISSOR_TEST, scissor!);
      gl!.scissor(x!, y!, w!, h!);
      gl!.colorMask(!!cr, !!cg, !!cb, !!ca);
      gl!.depthMask(!!mask);
      gl!.clearColor(r!, g!, b!, a!);
      gl!.clearDepth(far!);
      gl!.clear(bits!);
      return;
    }
    if (op.kind === "blit") {
      gl!.disable(gl!.SCISSOR_TEST);
      gl!.bindFramebuffer(gl!.READ_FRAMEBUFFER, framebuffer(args[0]));
      gl!.blitFramebuffer(
        ...(args.slice(1) as Parameters<
          WebGL2RenderingContext["blitFramebuffer"]
        >),
      );
      return;
    }
    if (op.kind === "mipmap" || op.kind === "copy") {
      const item = recording.textures[args[0]];
      if (!item) return;
      gl!.activeTexture(gl!.TEXTURE0);
      gl!.bindTexture(item.target, textures[args[0]]!.texture);
      if (op.kind === "mipmap") {
        if (item.mipmaps) gl!.generateMipmap(item.target);
        return;
      }
      gl!.bindFramebuffer(gl!.READ_FRAMEBUFFER, framebuffer(args[1]));
      gl!.copyTexSubImage2D(
        item.target,
        0,
        0,
        0,
        args[2],
        args[3],
        args[4],
        args[5],
      );
      return;
    }
    const entry = programs[op.program!]!;
    if (!entry.linked) return;
    const s = op.state!;
    toggle(gl!.BLEND, s[0]!);
    gl!.blendEquationSeparate(s[1]!, s[2]!);
    gl!.blendFuncSeparate(s[3]!, s[4]!, s[5]!, s[6]!);
    toggle(gl!.DEPTH_TEST, s[7]!);
    gl!.depthFunc(s[8]!);
    gl!.depthMask(!!s[9]);
    toggle(gl!.CULL_FACE, s[10]!);
    gl!.cullFace(s[11]!);
    gl!.frontFace(s[12]!);
    toggle(gl!.POLYGON_OFFSET_FILL, s[13]!);
    gl!.polygonOffset(s[14]!, s[15]!);
    toggle(gl!.SCISSOR_TEST, s[16]!);
    toggle(gl!.SAMPLE_ALPHA_TO_COVERAGE, s[17]!);
    gl!.colorMask(!!s[18], !!s[19], !!s[20], !!s[21]);
    gl!.scissor(s[22]!, s[23]!, s[24]!, s[25]!);
    gl!.viewport(s[26]!, s[27]!, s[28]!, s[29]!);
    gl!.blendColor(s[30]!, s[31]!, s[32]!, s[33]!);
    gl!.useProgram(entry.program);
    entry.blocks.forEach((block, index) => {
      const floats = values[`block ${block.name}`];
      const words = values[`words ${block.name}`];
      if (!floats && !words) return;
      gl!.bindBufferBase(gl!.UNIFORM_BUFFER, index, block.buffer);
      gl!.bufferData(
        gl!.UNIFORM_BUFFER,
        floats ? new Float32Array(floats) : new Int32Array(words!),
        gl!.DYNAMIC_DRAW,
      );
    });
    for (const [name, value] of Object.entries(values))
      if (!name.includes(" ")) setUniform(entry, name, value);
    let unit = 0;
    for (const [name, value] of Object.entries({
      ...op.textures,
      ...change?.textures,
    })) {
      const item = recording.textures[value[0]!];
      const made = textures[value[0]!];
      gl!.activeTexture(gl!.TEXTURE0 + unit);
      if (item && made) {
        gl!.bindTexture(item.target, made.texture);
        gl!.bindSampler(unit, sampler(value, made.exact));
      }
      setUniform(entry, name, [unit++]);
    }
    const attributes = change?.attributes ?? op.attributes!;
    gl!.bindVertexArray(vertexArray(attributes, op.index!));
    for (const [at, id, , , , , , , , ...constant] of attributes)
      if (id! < 0)
        gl!.vertexAttrib4fv(at!, constant as [number, number, number, number]);
    const [mode, count, first, instances, type] = op.call as [
      number,
      number,
      number,
      number,
      number,
    ];
    const multi = change?.multi ?? op.multi;
    if (multi) {
      const [firsts, counts, copies] = multi;
      const more = copies ? [copies, 0] : [];
      const suffix = copies ? "InstancedWEBGL" : "WEBGL";
      if (type)
        many?.[`multiDrawElements${suffix}`]!(
          ...[mode, counts, 0, type, firsts, 0, ...more, counts!.length],
        );
      else
        many?.[`multiDrawArrays${suffix}`]!(
          ...[mode, firsts, 0, counts, 0, ...more, counts!.length],
        );
    } else if (type && instances)
      gl!.drawElementsInstanced(mode, count, type, first, instances);
    else if (type) gl!.drawElements(mode, count, type, first);
    else if (instances) gl!.drawArraysInstanced(mode, first, count, instances);
    else gl!.drawArrays(mode, first, count);
  }

  const follows = (input: "path" | "pointed" | "dragged") =>
    [...reactions.values()].some((own) =>
      [...own.values()].some((reaction) => reaction[input].length > 1),
    );
  const scrolls = follows("path");
  /** Progress runs from 0 to 1 and the pointer from -1 to 1. */
  function draw(seconds: number, progress = 0, x = 0, y = 0, drag = 0) {
    const take =
      scrolls && path.length && (progress > 0 || !idle.length)
        ? path[Math.round(progress * (path.length - 1))]
        : (idle[0] ?? recording.takes[0]);
    if (!take) return;
    const weight = weights(x, y);
    for (const [id, change] of take.ops) {
      run(
        recording.ops[id]!,
        change,
        uniformsOf(id, change, seconds, progress, weight, drag),
      );
    }
  }
  return {
    draw,
    scrolls,
    points: follows("pointed"),
    drags: follows("dragged"),
    loops: [...reactions.values()].some((own) =>
      [...own.values()].some((reaction) => reaction.idle.length > 1),
    ),
    unreadable: programs.filter(({ linked }) => !linked).length,
  };
}
