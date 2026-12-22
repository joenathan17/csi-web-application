---
name: csi-ui
description: Change CSI React layouts, responsive tables, dialogs, loading feedback, sidebar motion, page navigation, or version/release-history presentation. Use for browser interaction behavior rather than backend business or access policy.
metadata:
  app-version: "0.4.10"
---

# CSI interface and interaction

Read [project status](../../../docs/project-status.md) and follow the root update workflow. Own shared browser components and interaction patterns. Preserve the `/CSI/` base path across navigation and assets.

## Responsive presentation

The shared studio watermark appears once at the bottom right across login, staff, and public pages. Its reference styling uses a plum background, gold/lilac serif wordmark, spaced studio caption, and small decorative stars. Keep the star logo compact at rest, reveal the full badge on hover or keyboard focus, respect reduced motion, reserve footer clearance at narrow widths, and hide it in browser print. It is browser attribution, separate from generated CSI PDF content.

Use [ReflowTable](../../../src/client/ReflowTable.tsx) for staff tables. Column headers provide card labels and accessible header associations. Preserve every value/action at narrow widths and browser zoom; wrap long values. Check wide tables plus 320 CSS pixel reflow using populated browser fixtures.

Use [Modal](../../../src/client/Modal.tsx) inside `ModalPresence`, including release history. Render children as a function so selected records survive exit animation. Keep native focus/inert behavior and scroll locking through exit, restore focus on dismissal, and honor reduced motion, including preference changes mid-animation.

Public CSI inputs use the server-provided snapshot. Keep the Tolling switch and conditional routing fields, side-by-side T/T advance and days/detail with the remaining balance, read-only ocean freight derived from pricing, explicit blank commercial choices, and accessible multi-document checkbox groups in the shared field renderer. On submit, focus the first invalid control and mark every visible missing required field until it is filled. Document recipients remain separate from verified PIC fields. History uses stored labels and formats arrays/zero values without losing meaning. Import lightweight answer-formatting helpers separately; browser presentation must not pull in server-side form registries and validation schemas just to display saved values.

## Loading and motion

Use the authenticated `emailAvailable` capability to explain disabled mail and disable invitation controls; keep the server-side guard authoritative. Do not show development previews in production.

[Activity tracking](../../../src/client/activity.ts) separates busy work, input locking, and visible feedback. Delay the global bar by 350 ms; cancel it for fast work, and remove feedback/locks immediately on completion. Never add minimum display or completion delays or invent percentages for unknown server work.

Routine reads, filtering, and page motion remain interactive. Reads may show a nonblocking bar after the delay. Writes and downloads lock commands immediately to prevent repeats, even before feedback appears. Keep synchronous form guards and the pending API command guard. Release locks on failure and timeout; a concurrent read must not prolong a completed write lock.

Route immediately and start data requests without waiting for an exit animation. Animate the arriving page in menu order without holding input or hiding content until every request finishes. Same-menu/query changes need no directional movement. Sidebar hover/selection motion and page transitions respect reduced motion.

## Release history and verification

The version badge beside CSI reads root changelog data bundled at build time. Keep one history source and rebuild after version synchronization; preserve branding on desktop/mobile/login/public pages.

Build before `test:browser`. Verify fast loads never flash progress, slow reads permit navigation, saves/downloads reject repeats, and failures release locks. Test dialog keyboard/focus behavior and reduced motion. In tests wait for actual content readiness; only writes/downloads need the native input barrier to clear before typing.

Example: opening Settings while two GETs are slow must leave Overview clickable; saving settings must prevent a second submit and unlock as soon as the save finishes.
