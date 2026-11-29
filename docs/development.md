# Development workflow

## Repository and versions

Use local Git and Conventional Commit subjects, such as `feat: add distributor management` or `fix: prevent invitation replay`. Never commit `.env`, `.local`, `.tools`, dependencies, generated PDFs/mail, or operational logs. The initial application baseline is `0.1.0`; no remote repository is configured by this setup.

If no personal Git identity is configured, the initial setup commit uses `CSI Project <csi-project@localhost>` for that commit only. Configure your own Git author identity before subsequent personal commits; setup does not change global identity settings.

Application versions use `major.minor.patch`. Increment patch for fixes/small implementation changes, minor for substantial compatible capabilities, and major for breaking contracts. The SRS's `0.2` is its document version and is independent of the application version.

## Updating application code

1. Read `AGENTS.md` and the relevant skills. Inspect current Git status.
2. Implement and verify the requested behavior. Update project status and relevant references when behavior or limitations change.
3. Review agent and skill guidance. Edit the existing relevant section when behavior changes. If guidance is still accurate, updating its version marker is enough to record review.
4. Run:

   ```powershell
   npm.cmd run project:update -- --bump patch --summary "Add distributor profile search" --reviewed
   npm.cmd run check
   ```

   `project:update` changes package and lock versions, adds a changelog entry, refreshes agent/skill review markers, and records the source fingerprint in `.agent`. It does not stage, commit, or publish. Use `--bump minor` or `--bump major` when appropriate. Read and refine the generated changelog entry if needed.

5. Run `npm.cmd run test:db` when changing database behavior. Run additional feature checks as implemented. Stage/commit only within the user's authorization.

For the initial baseline only, `npm.cmd run project:sync -- --reviewed` records the current version without incrementing it. After the first commit it refuses changed application source at the same version. Documentation-only fixes do not require a new application version.

## Guardrails and limits

`npm.cmd run project:check` validates the working tree. The pre-commit hook validates the staged index independently, so unstaged edits cannot mask an outdated staged version or guidance marker. Source changes require a version increase, a matching changelog entry, synchronized package/lock/agent/skill versions, and a matching source fingerprint. It also rejects staged secrets/generated files. The check is local, not a substitute for review or a test report.

The `.agent` file is a small machine-readable project index, while `AGENTS.md` is the automatic agent entrypoint. Skills are discovered in `.agents/skills/`; add new ones to `.agent`. Keep instructions concise and move substantial conditional detail to linked references. Do not duplicate requirements or create one skill per small feature.

## Fresh checkout

Provide Node.js and Git, run `npm.cmd ci`, then `npm.cmd run repo:setup` to enable the repository's hook. The hook can use Node on PATH or this project's portable Node installation. Tool binaries and database files are deliberately not stored in Git. See the root README for this machine's local runtime activation and database lifecycle.

For a configured database, run `npm.cmd run db:migrate` before application/database integration checks. Migration files are ordered SQL files with stored checksums; never rewrite one already applied. Add a forward migration instead.
