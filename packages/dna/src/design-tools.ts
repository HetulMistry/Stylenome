import { componentCss } from "./render.js";
import { designTokens, semanticTokens, type Token } from "./tokens.js";
import { origin } from "./reports.js";
import type { SiteDna } from "./model.js";

type Tree = Record<string, Record<string, unknown>>;

function tree(tokens: Token[], convert: (token: Token) => object | null) {
  const groups: Tree = {};
  for (const token of tokens) {
    const value = token.value === null ? null : convert(token);
    if (value) (groups[token.path[0]] ??= {})[token.path[1]] = value;
  }
  return groups;
}

/** The dark colors under the names of the light ones, so a mode replaces them. */
const asMode = (tokens: Token[]) =>
  tokens.map((token) => ({
    ...token,
    path: ["color", token.path[1]] as Token["path"],
  }));

function figmaToken({ type, value }: Token) {
  switch (type) {
    case "color":
    case "dimension":
    case "number":
      return { $type: type, $value: value };
    // Figma variables have no weight type and take one family, not a stack.
    case "fontWeight":
      return { $type: "number", $value: value };
    case "fontFamily":
      return { $type: type, $value: (value as string[])[0] };
    case "duration":
      return {
        $type: type,
        $value: { value: (value as { value: number }).value / 1000, unit: "s" },
      };
    default:
      return null;
  }
}

/**
 * Figma imports one file per mode, and creates only the variables that every
 * file has. A color without a dark value keeps its light one in both.
 */
export function figmaTokens(dna: SiteDna) {
  const { base, dark } = designTokens(dna);
  const light = tree(base, figmaToken);
  const names = new Set(Object.keys(light.color ?? {}));
  const changed = tree(
    asMode(dark).filter(({ path }) => names.has(path[1])),
    figmaToken,
  );
  const json = (value: Tree) => JSON.stringify(value, null, 2) + "\n";
  return {
    light: json(light),
    dark: dark.length
      ? json({ ...light, color: { ...light.color, ...changed.color } })
      : null,
  };
}

const penpotTypes: Record<string, string> = {
  text: "fontSizes",
  tracking: "letterSpacing",
  weight: "fontWeights",
  font: "fontFamilies",
  radius: "borderRadius",
  space: "spacing",
  leading: "number",
  color: "color",
};
function penpotToken({ path, css, type, value }: Token) {
  if (type === "shadow")
    return {
      $type: type,
      $value: [value].flat().map((layer) => {
        const { color, inset, ...sizes } = layer as {
          color: { hex: string; alpha?: number };
          inset?: boolean;
        } & Record<string, { value: number }>;
        const alpha = Math.round((color.alpha ?? 1) * 255);
        return {
          ...Object.fromEntries(
            Object.entries(sizes).map(([name, size]) => [
              name,
              String(size.value),
            ]),
          ),
          color: color.hex + alpha.toString(16).padStart(2, "0"),
          inset: Boolean(inset),
        };
      }),
    };
  const kind = penpotTypes[path[0]];
  return (
    (kind && {
      $type: kind,
      $value: type === "fontFamily" ? value : css,
    }) ||
    null
  );
}

/** One file with a set for every token, and one that replaces the colors. */
export function penpotTokens(dna: SiteDna) {
  const { base, dark } = designTokens(dna);
  const sets = {
    Base: tree(base, penpotToken),
    ...(dark.length ? { Dark: tree(asMode(dark), penpotToken) } : {}),
  };
  const theme = (name: string, enabled: string[]) => ({
    id: name.toLowerCase(),
    name,
    group: "Mode",
    selectedTokenSets: Object.fromEntries(
      enabled.map((set) => [set, "enabled"]),
    ),
  });
  return (
    JSON.stringify(
      {
        ...sets,
        $themes: dark.length
          ? [theme("Light", ["Base"]), theme("Dark", ["Base", "Dark"])]
          : [],
        $metadata: { tokenSetOrder: Object.keys(sets) },
      },
      null,
      2,
    ) + "\n"
  );
}

/** The markup of one variant. Kinds come from the scanner's own list. */
function markup(kind: string, name: string) {
  const tags: Record<string, string> = {
    button: `<button type="button" class="${name}">Get started</button>`,
    input: `<input class="${name}" aria-label="Email" placeholder="name@example.com">`,
    tab: `<button type="button" role="tab" aria-selected="true" class="${name}">Overview</button>`,
    badge: `<span class="${name}">New</span>`,
  };
  return (
    tags[kind] ?? `<div class="${name}">Sample content for a ${kind}</div>`
  );
}

/** Files for a Storybook that uses the HTML renderer. */
export function storybookFiles(dna: SiteDna) {
  const { base } = designTokens(dna);
  const of = (group: string) => base.filter(({ path }) => path[0] === group);
  const literal = (value: unknown) => JSON.stringify(value, null, 2);
  const { components } = dna.components;
  const files: Record<string, string> = {
    "tokens.css": semanticTokens(dna).css,
    "components.css":
      [
        ".stylenome-sample { font-family: var(--font-body, sans-serif); padding: 24px; }",
        ".stylenome-sample :is(button, input) { font-family: inherit; }",
        ...components.map(componentCss),
      ].join("\n\n") + "\n",
    "Foundations.stories.js": `import "./tokens.css";

export default { title: "Foundations" };

const sample = (rows) => \`<div style="font-family: var(--font-body, sans-serif); display: grid; gap: 12px">\${rows.join("")}</div>\`;

const colors = ${literal(of("color").map(({ name, css }) => ({ name, value: css })))};
export const Colors = {
  render: () =>
    sample(
      colors.map(
        ({ name, value }) =>
          \`<div style="display: flex; gap: 12px; align-items: center"><span style="width: 48px; height: 48px; border: 1px solid #8888; background: var(--\${name})"></span><code>--\${name}</code> \${value}</div>\`,
      ),
    ),
};

const steps = ${literal(of("text").map(({ path }) => path[1]))};
export const Typography = {
  render: () =>
    sample(
      steps.map(
        (step) =>
          \`<div style="font-size: var(--text-\${step}); font-weight: var(--weight-\${step}); line-height: var(--leading-\${step}, normal); letter-spacing: var(--tracking-\${step}, normal)">\${step}: The quick brown fox</div>\`,
      ),
    ),
};

const spaces = ${literal(of("space").map(({ name, css }) => ({ name, value: css })))};
export const Spacing = {
  render: () =>
    sample(
      spaces.map(
        ({ name, value }) =>
          \`<div><code>--\${name}</code> \${value}<div style="height: 12px; background: var(--color-accent, currentColor); width: min(100%, var(--\${name}))"></div></div>\`,
      ),
    ),
};
`,
    "README.md": `# Stylenome stories

Copy this folder into the \`stories\` folder of a Storybook that uses the HTML renderer, such as \`@storybook/html-vite\`. The stories import their own CSS and need no other package.

- \`tokens.css\` has every token as a CSS variable.
- \`components.css\` has the measured component recipes with their states.
- \`Foundations.stories.js\` shows colors, type and spacing.
- Every other story file shows one component with its measured variants.

In a React or Vue Storybook, keep the two CSS files and use the same class names in your own components.

${origin(dna)} Sample text is a placeholder.
`,
  };
  for (const { kind, count, variants } of components) {
    const title = kind[0]!.toUpperCase() + kind.slice(1);
    files[`${title}.stories.js`] = `import "./tokens.css";
import "./components.css";

// Seen ${count} times in the scan.
export default { title: ${JSON.stringify(`Components/${title}`)} };

const sample = (html) => \`<div class="stylenome-sample">\${html}</div>\`;
${variants
  .map(
    (variant, i) => `
// Used ${variant.count} times.
export const ${i ? `Variant${i + 1}` : "Primary"} = {
  render: () => sample(${JSON.stringify(markup(kind, `${kind}${i ? `--${i + 1}` : ""}`))}),
};
`,
  )
  .join("")}`;
  }
  return files;
}
