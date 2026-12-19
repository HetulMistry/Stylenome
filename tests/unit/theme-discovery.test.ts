import { expect, it } from "vitest";
import { themeTargets } from "../../packages/dna/src/themes.js";

it("finds named theme switches in CSS order without duplicates or commented rules", () => {
  expect(
    themeTargets(`/* .dark {} */ .theme-button:hover {} 
 @layer themes { :root[data-theme='forest'], html[data-theme=forest] { color: green } body.night-theme .card{} }
 :where(.dark) a {} [data-bs-theme="dusk"]{} .dark-mode-toggle{} [data-theme^="x"]{}`),
  ).toEqual([
    { element: "html", attribute: "class", value: "theme-button" },
    { element: "html", attribute: "data-theme", value: "forest" },
    { element: "body", attribute: "class", value: "night-theme" },
    { element: "html", attribute: "class", value: "dark" },
    { element: "html", attribute: "data-bs-theme", value: "dusk" },
  ]);
});
it("bounds candidate discovery with a single overflow marker", () => {
  expect(
    themeTargets(
      Array.from({ length: 100 }, (_, i) => ".theme-t" + i + " {}").join(""),
    ),
  ).toHaveLength(13);
});
