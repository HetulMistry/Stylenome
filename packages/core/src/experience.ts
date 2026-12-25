/** Says in words how a site behaves, from what the motion capture recorded. */
import type { Experience } from "@stylenome/dna";
import { describeStage, matrixOf } from "@stylenome/motion";
import type { Link, MotionReport, Style, Track } from "@stylenome/motion";

const nouns: [RegExp, string][] = [
  [/^h[1-6]$/, "heading"],
  [/^(button|summary)$/, "button"],
  [/^a$/, "link"],
  [/^(img|picture|video|canvas|figure)$/, "picture"],
  [/^(svg|path|circle|rect|line|g)$/, "drawing"],
  [/^(p|span|small|strong|em|li|label)$/, "text"],
  [/^(nav|header)$/, "header"],
  [/^(section|main|article)$/, "section"],
];
const noun = ({ tag, width, height }: Track["element"]) =>
  nouns.find(([pattern]) => pattern.test(tag))?.[1] ??
  (width > 900 && height > 400 ? "section" : height < 60 ? "label" : "block");

const amount = (value: number) => String(Math.round(value * 100) / 100);

/** "fades in, rises 24px" instead of two style objects. */
export function describeChange(from: Style, to: Style) {
  const said: string[] = [];
  const number = (style: Style, name: string) =>
    style[name] === undefined ? null : parseFloat(style[name]);
  const [a, b] = [number(from, "opacity"), number(to, "opacity")];
  if (a !== null && b !== null && Math.abs(b - a) > 0.02)
    said.push(
      b < 0.02
        ? "fades out"
        : a < 0.02
          ? "fades in"
          : `goes from ${Math.round(a * 100)}% to ${Math.round(b * 100)}% opacity`,
    );
  const start = placeOf(from);
  const end = placeOf(to);
  const [x, y] = [end.x - start.x, end.y - start.y];
  if (Math.abs(y) >= 1)
    said.push(`${y < 0 ? "rises" : "drops"} ${amount(Math.abs(y))}${end.unit}`);
  if (Math.abs(x) >= 1)
    said.push(
      `slides ${amount(Math.abs(x))}${end.unit} ${x < 0 ? "left" : "right"}`,
    );
  if (Math.abs(end.scale - start.scale) > 0.005)
    said.push(
      `${end.scale > start.scale ? "grows" : "shrinks"} from ${amount(start.scale)} to ${amount(end.scale)}`,
    );
  if (Math.abs(end.turn - start.turn) > 0.5)
    said.push(`turns ${amount(end.turn - start.turn)} degrees`);
  if (start.deep !== end.deep) said.push("tilts in perspective");
  const changed = (name: string) =>
    from[name] !== undefined &&
    to[name] !== undefined &&
    from[name] !== to[name];
  if (changed("clip-path")) said.push("is uncovered by a moving mask");
  if (changed("filter"))
    said.push(
      /blur/.test(`${from.filter}${to.filter}`)
        ? "comes into or out of focus"
        : "changes its filter",
    );
  if (changed("background-color") || changed("background"))
    said.push("changes its fill");
  if (changed("color")) said.push("changes its text color");
  if (changed("box-shadow")) said.push("changes its shadow");
  if (changed("border-radius")) said.push("changes its corners");
  if (changed("width") || changed("height")) said.push("changes its size");
  if (changed("background-position")) said.push("moves its background");
  if (changed("stroke-dashoffset")) said.push("draws its outline");
  return said.join(", ");
}

/** Reads plain transform functions and computed matrices alike. */
function placeOf(style: Style) {
  const css = `${style.transform ?? ""} ${style.translate && style.translate !== "none" ? `translate(${style.translate.replace(/ +/g, ",")})` : ""} ${style.scale && style.scale !== "none" ? `scale(${style.scale})` : ""} ${style.rotate && style.rotate !== "none" ? `rotate(${style.rotate})` : ""}`;
  const place = { x: 0, y: 0, scale: 1, turn: 0, unit: "px", deep: false };
  for (const [, name, inner] of css.matchAll(/([a-z0-9]+)\(([^)]*)\)/gi)) {
    const args = inner!.split(",").map((value) => parseFloat(value) || 0);
    const unit = /%/.test(inner!)
      ? "%"
      : (/(r?em|vw|vh)/.exec(inner!)?.[1] ?? "px");
    if (/^matrix/.test(name!)) {
      const m = matrixOf(`${name}(${inner})`);
      place.x += m[12]!;
      place.y += m[13]!;
      place.scale *= Math.hypot(m[0]!, m[1]!, m[2]!);
      place.turn += (Math.atan2(m[1]!, m[0]!) * 180) / Math.PI;
      place.deep ||= Math.abs(m[2]!) + Math.abs(m[6]!) > 0.001;
    } else if (/^translate/i.test(name!)) {
      const axis = name!.slice(9).toLowerCase();
      if (axis === "y") place.y += args[0]!;
      else if (axis !== "z") {
        place.x += args[0]!;
        place.y += axis === "x" ? 0 : (args[1] ?? 0);
      }
      place.unit = unit;
    } else if (/^scale/i.test(name!)) place.scale *= args[0]!;
    else if (/^(rotate|rotatez)$/i.test(name!))
      place.turn += /turn/.test(inner!) ? args[0]! * 360 : args[0]!;
    else if (/^rotate[xy3]/i.test(name!)) place.deep ||= args[0] !== 0;
  }
  return place;
}

const triggerWords = {
  load: "When the page opens",
  scroll: "When scrolled into view",
  hover: "On hover",
  focus: "On keyboard focus",
  click: "On press",
} as const;

function sentence(track: Track) {
  const change = describeChange(
    track.keyframes[0]!.style,
    track.keyframes.at(-1)!.style,
  );
  // A loop ends where it starts, so its farthest point says what it does.
  const middle =
    change ||
    describeChange(
      track.keyframes[0]!.style,
      track.keyframes[Math.floor(track.keyframes.length / 2)]!.style,
    );
  if (!middle) return null;
  const easing = track.keyframes[0]!.easing ?? track.easing;
  const time = track.duration
    ? ` over ${track.duration}ms${easing === "linear" ? "" : ` with ${easing}`}`
    : " at once";
  return `the ${noun(track.element)} ${middle}${time}${track.delay > 0 ? `, ${track.delay}ms later` : ""}${track.iterations === null ? ", in a loop" : ""}`;
}

function linkSentence(link: Link) {
  const what = noun(link.element);
  if (link.cursor) return `a ${what} follows the cursor`;
  if (link.response) {
    const [x, y] = [link.response.x[12]!, link.response.y[13]!].map(
      Math.abs,
    ) as [number, number];
    const far = Math.max(x, y);
    return `the ${what} ${far >= 0.5 ? `shifts up to ${amount(far)}px` : "tilts"} with the pointer`;
  }
  const change = link.keyframes.length
    ? describeChange(link.keyframes[0]!.style, link.keyframes.at(-1)!.style)
    : "";
  const pin = link.pinned
    ? `stays pinned for ${link.pinned[1] - link.pinned[0]}px of scrolling`
    : "";
  if (!change && !pin) return null;
  return `the ${what} ${[pin, change && `${change}${link.range ? ` between ${link.range[0]}px and ${link.range[1]}px` : ""}`].filter(Boolean).join(" and ")}`;
}

export function describeExperience(report: MotionReport): Experience {
  const { tracks } = report;
  const links = report.schemaVersion === "2" ? (report.links ?? []) : [];
  const stage = report.schemaVersion === "2" ? report.stage : undefined;
  const on = (trigger: Track["trigger"]) =>
    tracks.filter((track) => track.trigger === trigger);
  const scrolled = links.filter(({ input }) => input === "scroll");
  const pointed = links.filter(({ input }) => input === "pointer");
  const pinned = scrolled.filter((link) => link.pinned);
  const times = tracks
    .filter(({ duration, iterations }) => duration > 0 && iterations !== null)
    .map(({ duration }) => duration)
    .sort((a, b) => a - b);
  const counted = new Map<string, number>();
  for (const track of tracks) {
    const easing = track.keyframes[0]!.easing ?? track.easing;
    if (easing !== "linear")
      counted.set(easing, (counted.get(easing) ?? 0) + track.uses);
  }

  const traits = [
    stage?.scene || stage?.replay ? "built around a 3D scene" : "",
    pinned.length ? "tells its story in pinned scenes" : "",
    scrolled.length - pinned.length > 2
      ? "ties movement to scrolling"
      : on("scroll").length > 2
        ? "reveals content as it comes into view"
        : "",
    pointed.length ? "answers to the pointer" : "",
    on("load").some(({ iterations }) => iterations !== null)
      ? "makes an entrance"
      : "",
    on("load").some(({ iterations }) => iterations === null)
      ? "keeps something moving while idle"
      : "",
    on("hover").length > 2 ? "gives controls clear hover feedback" : "",
  ].filter(Boolean);
  const typical = times[Math.floor(times.length / 2)];
  const pace =
    typical === undefined
      ? ""
      : ` Its pace is ${typical < 200 ? "quick" : typical < 500 ? "measured" : "slow and cinematic"}, around ${Math.round(typical)}ms.`;

  // The most repeated and largest effects are what a visitor remembers.
  const weight = (track: Track) =>
    track.uses * 40_000 + track.element.width * track.element.height;
  const moments = (
    ["load", "scroll", "hover", "focus", "click"] as const
  ).flatMap((trigger) => {
    const said = new Set<string>();
    return on(trigger)
      .sort((a, b) => weight(b) - weight(a))
      .flatMap((track) => {
        const text = sentence(track);
        if (!text || said.has(text) || said.size >= 4) return [];
        said.add(text);
        return [{ when: triggerWords[trigger], what: text, ref: track.id }];
      });
  });
  const followed = [...pinned, ...scrolled.filter((l) => !l.pinned), ...pointed]
    .flatMap((link) => {
      const what = linkSentence(link);
      return what
        ? [
            {
              when:
                link.input === "scroll" ? "While scrolling" : "While pointing",
              what,
              ref: link.id,
            },
          ]
        : [];
    })
    .filter(
      (entry, i, all) => all.findIndex((e) => e.what === entry.what) === i,
    );
  return {
    version: 1,
    character: traits.length
      ? `The site ${traits.length > 1 ? `${traits.slice(0, -1).join(", ")} and ${traits.at(-1)}` : traits[0]}.${pace}`.replace(
          "The site built",
          "The site is built",
        )
      : `The site is mostly still.${pace}`,
    moments: [...moments, ...followed.slice(0, 12)],
    timing: times.length
      ? {
          shortest: Math.round(times[0]!),
          typical: Math.round(typical!),
          longest: Math.round(times.at(-1)!),
        }
      : null,
    easings: [...counted]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([easing]) => easing),
    counts: {
      entrances: on("load").length,
      reveals: on("scroll").length,
      scrollLinked: scrolled.length,
      pinned: pinned.length,
      pointer: pointed.length,
      hover: on("hover").length,
      press: on("click").length,
    },
    scene: stage
      ? {
          summary: describeStage(stage),
          camera: stage.scene?.camera?.moves ?? [],
          materials: [
            ...new Set(stage.scene?.objects.map(({ material }) => material)),
          ]
            .filter(Boolean)
            .slice(0, 8),
          replay: stage.replay !== null,
          preview: Boolean(stage.preview),
          interactions: (stage.interactions ?? []).map(({ input, status }) => ({
            input,
            status,
          })),
        }
      : null,
    libraries: report.libraries,
  };
}
