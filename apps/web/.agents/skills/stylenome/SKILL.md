---
name: stylenome
description: Use during Stylenome frontend implementation for responsive layout, typography, UI copy, resilience, performance and reusable design tokens.
---

# Stylenome development guides

Use the relevant playbook while implementing the direction established with Unslop. Keep the scope of the requested change and preserve existing behavior. The [frontend ADR](../../../../../docs/adr/0014-frontend.md) governs design and review. Finish with Unslop Anything.

- [Adapt layouts](reference/adapt.md) for narrow screens, different input methods and zoom.
- [Set type](reference/typeset.md) for legible measurements, dense reports and headings.
- [Clarify copy](reference/clarify.md) for actions, scan progress and recovery.
- [Harden flows](reference/harden.md) against missing results, long names and failures.
- [Optimize](reference/optimize.md) after measuring the affected interaction.
- [Extract shared components and tokens](reference/extract.md) when patterns recur in the product.

For reports and exports, distinguish measured values from interpretation. Check sparse fixture data and verify that evidence survives export. Keep scanned styles separate from Stylenome's own UI tokens.

For licensing and attribution, see the [project notices](../../../../../THIRD_PARTY_NOTICES.md#design-analysis-and-development).
