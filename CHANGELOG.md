# Changelog

Application versions follow semantic versioning. The SRS has a separate document version.

## [0.4.18] - 2026-12-24

### Changed

- Separate the Reconcile file and Upload again actions for an uncertain PDF

## [0.4.17] - 2026-12-23

### Changed

- Survive database restarts, give customers four hours to finish, allow cancelling approved deletions and resolving uncertain jobs, and stop stale code emails and repeat uploads

## [0.4.16] - 2026-12-23

### Changed

- Confirm remote PDF deletion, count simultaneous sign-in guesses, and update the unzip and minimatch libraries

## [0.4.15] - 2026-12-23

### Changed

- Restrict supplied distributor numbers to administrators, keep the same browser session when a link is reopened, hide receipts from unverified visitors, protect sign-in counters from flooding, and isolate installer credentials from build code

## [0.4.14] - 2026-12-23

### Changed

- Restore five job attempts and PDF status repair, limit failed sign-ins per address, keep other verification tabs, reload on a new invitation link, and run the installer without root or the service account

## [0.4.13] - 2026-12-23

### Changed

- Auto-retry pre-connect IOD unreachable failures, raise mail timeout to 60s and file timeout to 30s, and document verified IOD storage/mail behavior

## [0.4.12] - 2026-12-22

### Changed

- Harden scrypt concurrency, login throttling, origin/cache headers, fragment invitation URLs, verify-DB role isolation, non-transactional file deletion, and search/session guards

## [0.4.11] - 2026-12-22

### Changed

- Fix UI/API bugs, optimize PostgreSQL queries/indexes and worker polling, add immutable asset caching and CSI Nginx gzip, and skip redundant edit numbering fetch

## [0.4.10] - 2026-12-22

### Changed

- Allow administrators to advance distributor numbering repeatedly

## [0.4.9] - 2026-12-22

### Changed

- Expand the studio logo into its full badge on hover or focus

## [0.4.8] - 2026-12-22

### Changed

- Show the T/T remaining balance and allow payment detail instead of days

## [0.4.7] - 2026-12-22

### Changed

- Add distributor regional contacts and list shipping documents in CSI PDFs

## [0.4.6] - 2026-12-22

### Changed

- Set ocean freight automatically from the pricing term

## [0.4.5] - 2026-12-22

### Changed

- Add optional T/T Advanced deposit percentage

## [0.4.4] - 2026-12-22

### Changed

- Upgrade valid invitations and highlight missing required shipment fields

## [0.4.3] - 2026-12-22

### Changed

- Pair discharge ports with final destinations and add Tolling routing

## [0.4.2] - 2026-12-15

### Changed

- Restyle the compact studio watermark with the supplied plum, gold, lilac and star reference

## [0.4.1] - 2026-12-15

### Changed

- Add a compact bottom-right chaoslume studio watermark across the web application

## [0.4.0] - 2026-12-11

### Changed

- Add isolated Ubuntu VPS deployment, private production filesystem storage, explicit disabled mail, and trusted local proxy support

## [0.3.0] - 2026-12-01

### Changed

- Implement the supplied 15-section CSI Excel template across typed storage, public inputs, versioned PDFs and exports; use confirmed IOD upload response and folders

## [0.2.9] - 2026-11-30

### Changed

- Show loading feedback only for noticeable waits, keep reads and navigation interactive, and separate project skills by responsibility

## [0.2.8] - 2026-11-30

### Changed

- Add global loading progress and repeat-action protection, magnetic sidebar feedback, and directional page transitions

## [0.2.7] - 2026-11-30

### Changed

- Add shared expanding-card modal transitions with smooth exits, mobile layouts, focus restoration, and reduced-motion support

## [0.2.6] - 2026-11-29

### Changed

- Show a clickable version badge beside CSI with dated release history from the application changelog

## [0.2.5] - 2026-11-29

### Changed

- Make overview metrics clickable with matching distributor, CSI presence, and processing attention filters

## [0.2.4] - 2026-11-29

### Changed

- Allow staff passwords of at least 8 characters consistently across account creation, password changes, and provisioning

## [0.2.3] - 2026-11-29

### Changed

- Use unique case-insensitive usernames for staff sign-in and account management while preserving existing passwords and account history

## [0.2.2] - 2026-11-29

### Changed

- Reflow staff tables into accessible labeled cards for narrow windows, mobile screens, and zoomed layouts

## [0.2.1] - 2026-11-29

### Changed

- Continue distributor numbering from the existing app with atomic allocation, immutable codes, and permanent number reservations

## [0.2.0] - 2026-11-29

### Changed

- Build the staff workspace, verified CSI submissions, durable PDF and email processing, reports, and separate deletion approval

## [0.1.0] - 2026-11-29

### Added

- Development environment with project-local Node.js/PostgreSQL, application dependencies, and database lifecycle helpers.
- SRS baseline with database-backed staff accounts, agreed production URL, sample-form direction, and external infrastructure responsibilities.
- Git version-control setup, source-consistency hook, changelog, and synchronized agent/skill review workflow.
- Structured operational logging and a transaction-bound audit foundation with versioned database migrations.

### Status

- This is an application foundation. Staff/UI/business workflows and live company API adapters are still to be implemented.
