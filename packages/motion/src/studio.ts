import type { MotionReport } from "./model.js";
import type { createSequence } from "./sequence.js";

/** The offline replay and the dashboard iframe use this same controller. */
export function mountStudio(
  report: MotionReport,
  create: typeof createSequence,
) {
  if (report.schemaVersion !== "2" || !report.scenes.length) return;
  const scenes = report.scenes;
  const get = (id: string) => document.getElementById(id)!;
  const list = get("sequence") as HTMLSelectElement;
  const seek = get("seek") as HTMLInputElement;
  const speed = get("speed") as HTMLInputElement;
  const play = get("play");
  const trigger = get("trigger");
  const stage = get("scene");
  const board = get("board");
  const lanes = get("lanes");
  const clock = get("clock");
  const labels = {
    hover: "Hover",
    click: "Click",
    focus: "Focus",
    load: "Page load",
    scroll: "Scroll",
  };
  scenes.forEach((scene, index) => {
    const title = [
      scene.page,
      scene.linked ? "Scroll progress" : labels[scene.trigger],
      scene.control,
    ]
      .filter(Boolean)
      .join(" / ");
    list.add(new Option(index + 1 + ". " + title, String(index)));
  });
  let active: ReturnType<typeof create>;
  let base: ReturnType<typeof create>;
  let nodes: HTMLElement[] = [];

  let playing = false;
  let opened = false;
  let width = 1,
    height = 1;
  const fit = () =>
    (board.style.transform =
      "translate(-50%, -50%) scale(" +
      Math.min(
        1,
        (stage.clientWidth - 32) / width,
        (stage.clientHeight - 32) / height,
      ) +
      ")");
  new ResizeObserver(fit).observe(stage);
  function update(time: number, done: boolean) {
    seek.value = String(time);
    clock.textContent =
      Math.round(time) + " / " + Math.round(active.duration) + " ms";
    lanes.style.setProperty("--progress", (time / active.duration) * 100 + "%");
    playing = !done;
    play.textContent = playing ? "Pause" : "Play";
  }
  function show(exit: boolean) {
    active.pause();
    if (active !== base) active.dispose();

    base.seek(exit ? base.duration : 0);
    active = exit ? create(report, list.selectedIndex, nodes, true) : base;
    seek.max = String(active.duration);
    lanes.replaceChildren();
    for (const lane of active.lanes) {
      const row = document.createElement("div");
      const label = document.createElement("span");
      label.textContent =
        scenes[list.selectedIndex]!.targets[lane.target]!.selector;
      row.title =
        label.textContent +
        " · " +
        lane.track +
        " · " +
        lane.start +
        " to " +
        lane.end +
        " ms";
      const rail = document.createElement("div");
      const bar = document.createElement("i");
      bar.style.left = (100 * lane.start) / active.duration + "%";
      bar.style.width =
        (100 * Math.max(0, lane.end - lane.start)) / active.duration + "%";
      rail.append(bar);
      row.append(label, rail);
      lanes.append(row);
    }
    get("phase").textContent =
      (exit ? "Exit" : "Entry") +
      " · " +
      active.lanes.length +
      " effects" +
      (active.skipped ? " · " + active.skipped + " unavailable" : "");
    update(0, true);
  }
  function run(reverse = false) {
    active.play(reverse, update, () => Number(speed.value));
  }
  function toggle(on: boolean) {
    const scene = scenes[list.selectedIndex]!;
    opened = on;
    if (scene.trigger === "click")
      trigger.setAttribute("aria-pressed", String(on));
    if (!on && !scene.exit.length) {
      run(true);
      return;
    }
    show(!on);
    run();
  }
  function select() {
    if (active !== base) active?.dispose();
    base?.dispose();
    const scene = scenes[list.selectedIndex]!;
    const targets = scene.targets;
    const left = Math.min(...targets.map((t) => t.x)),
      top = Math.min(...targets.map((t) => t.y));
    width = height = 1;
    nodes = targets.map((t) => {
      const node = document.createElement("div");
      node.textContent = t.text || t.tag;
      node.title = t.selector;
      for (const [key, value] of Object.entries(t.style))
        node.style.setProperty(key, value);
      if (t.image) {
        const picture = new Image();
        picture.src = t.image;
        picture.alt = t.text;
        node.replaceChildren(picture);
        node.style.padding = "0";
      }
      const w = Math.max(24, Math.min(t.width, 4096)),
        h = Math.max(24, Math.min(t.height, 4096));
      Object.assign(node.style, {
        left: t.x - left + "px",
        top: t.y - top + "px",
        width: w + "px",
        height: h + "px",
      });
      width = Math.max(width, t.x - left + w);
      height = Math.max(height, t.y - top + h);
      return node;
    });
    board.replaceChildren(...nodes);
    const containers = new Set<number>();
    scene.targets.forEach((target, index) => {
      if (target.parent === null) return;
      const parent = nodes[target.parent];
      const bounds = scene.targets[target.parent];
      const child = nodes[index]!;
      if (!parent || !bounds || child.contains(parent)) return;
      if (!containers.has(target.parent)) {
        parent.textContent = "";
        parent.style.overflow = "visible";
        containers.add(target.parent);
      }
      child.style.left = target.x - bounds.x + "px";
      child.style.top = target.y - bounds.y + "px";
      parent.append(child);
    });
    board.style.width = width + "px";
    board.style.height = height + "px";
    fit();
    opened = false;
    trigger.removeAttribute("aria-pressed");
    if (scene.trigger === "click")
      trigger.setAttribute("aria-pressed", "false");
    trigger.textContent = {
      load: "Replay entry",
      hover: "Hover here",
      focus: "Focus here",
      click: "Toggle state",
      scroll: "Replay scroll",
    }[scene.trigger];
    trigger.onpointerenter =
      scene.trigger === "hover" ? () => toggle(true) : null;
    trigger.onpointerleave =
      scene.trigger === "hover" ? () => toggle(false) : null;
    trigger.onfocus = scene.trigger === "focus" ? () => toggle(true) : null;
    trigger.onblur = scene.trigger === "focus" ? () => toggle(false) : null;
    trigger.onclick =
      scene.trigger === "click"
        ? () => toggle(!opened)
        : scene.trigger === "focus"
          ? null
          : () => toggle(true);
    get("exit").hidden = !scene.exit.length;
    stage.onwheel = scene.linked
      ? (event) => {
          const next = Math.max(
            0,
            Math.min(active.duration, active.time + event.deltaY),
          );
          if (next === active.time) return;
          event.preventDefault();
          active.pause();
          active.seek(next);
          update(active.time, true);
        }
      : null;
    get("scroll-help").hidden = !scene.linked;
    active = base = create(report, list.selectedIndex, nodes);
    show(false);
  }
  list.onchange = select;
  play.onclick = () => {
    if (playing) {
      active.pause();
      update(active.time, true);
    } else run();
  };
  get("restart").onclick = () => toggle(true);
  get("exit").onclick = () => toggle(false);
  seek.oninput = () => {
    active.pause();
    active.seek(Number(seek.value));
    update(active.time, true);
  };
  select();
}
