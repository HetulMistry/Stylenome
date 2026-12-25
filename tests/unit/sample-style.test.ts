import { expect, test } from "vitest";
import { applied } from "../../apps/web/app/dashboard/[id]/sample-style.js";

test("a component sample takes looks from a website and nothing else", () => {
  expect(
    applied(
      {
        background: "var(--color-accent)",
        "border-radius": "8px",
        position: "fixed",
        "box-shadow": "0 0 4px var(--their-color)",
      },
      [
        "color: #fff !important; transform: scale(9); border-color: red",
        "background: url(https://example.test/pixel)",
        "background: \\75rl(https://example.test/pixel)",
        "background: IMAGE-SET('https://example.test/pixel' 1x)",
      ],
    ),
  ).toEqual({
    background: "var(--color-accent)",
    borderRadius: "8px",
    color: "#fff",
    borderColor: "red",
  });
});
