---
name: csi-access
description: Change CSI staff authentication, usernames, password policy, sessions, CSRF, role permissions, or account provisioning. Covers access APIs and shared validation, not invitation mailbox verification.
metadata:
  app-version: "0.4.18"
---

# CSI staff access

Read [project status](../../../docs/project-status.md), [shared access rules](../../../src/shared/access.ts), and the root update workflow. Own staff identity and permission decisions across server, shared validation, provisioning CLI, and login/account forms.

- Staff authenticate with active database usernames/passwords. Trim and lowercase usernames; require 3-32 ASCII letters, digits, dots, underscores, or hyphens with an alphanumeric first character. Email is contact information, not a fallback login.
- Use shared 8-128 character bounds for new passwords in UI, APIs, and CLI. Preserve existing secure password hashes; do not silently reset credentials when changing validation.
- Preserve opaque server-side sessions, HttpOnly cookies, CSRF checks, `Sec-Fetch-Site`/Origin enforcement, bounded-concurrency `scrypt` verification, failed-login throttling (per username and address, a higher per-username ceiling that spares addresses which have signed in before, with each attempt counted before its password is checked; see [login throttle](../../../src/server/login-throttle.ts)), and server-side least-privilege roles. Username/access changes and disabling accounts revoke their sessions. Hiding a menu is not authorization.
- Behind the authorized same-host Nginx, trust only loopback and replace forwarded client headers at the proxy so rate limits identify actual clients. Default proxy trust stays false. Production bootstrap credentials use the configured public URL and are kept in a private operator file, never printed or copied from the development database.
- Username migrations preserve account IDs, hashes, roles, history, active state, and sessions; resolve collisions deterministically. CLI provisioning preserves an existing account/password and keeps credentials in ignored restricted local storage.
- Administrative password reset/recovery and MFA are not implemented. Do not imply they exist or add an identity provider as a prerequisite.

Use `test:db` for login normalization, collision migrations, rate limits, session revocation, CLI credential preservation, and permission changes. Check real login/account flows with `test:browser` when changing their UI. Use the UI skill for shared presentation behavior, not for access policy. Never print passwords, hashes, cookies, or CSRF tokens.

Example: renaming a username retains the staff UUID and audit history, ends current sessions, and makes subsequent login use the new normalized name.
