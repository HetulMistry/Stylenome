# Keep product styles and scanned styles separate

A token found in a scan belongs to the source design. Keep its role, value, theme and evidence together. Use the shared token list in `packages/dna/src/tokens.ts` for exports. Check that a recommended CSS variable resolves to the same measured value in the stylesheet.

A reusable workspace control belongs in the existing web UI layer. Check for an existing control before extracting one. Keep the Stylenome theme on the control and scope the source colors to the specimen inside it.

Use a fixture with a source accent close to the workspace background. Switch the workspace theme, copy the accent, then export it. The source value must remain identical and the control must remain visible.

_Modified for Stylenome. See the [license](../LICENSE) and [project notices](../../../../../../THIRD_PARTY_NOTICES.md#design-analysis-and-development)._
