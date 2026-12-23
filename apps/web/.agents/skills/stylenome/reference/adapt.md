# Compare the same evidence at every width

Start with a report containing a long page path, a CSS shadow and a component with several states. At desktop width, keep each sample beside its measured value and source. On a phone, stack those three items in that order. Keep the viewport label next to the value so a desktop measurement cannot be mistaken for a phone measurement.

At 320 CSS pixels and at 200% zoom, check that a long token wraps or scrolls locally. The report should stay within the viewport. Copy the token and compare it with the unwrapped export. Open the same inspector by touch and keyboard, then close it and check that focus returns to the originating sample.

_Modified for Stylenome. See the [license](../LICENSE) and [project notices](../../../../../../THIRD_PARTY_NOTICES.md#design-analysis-and-development)._
