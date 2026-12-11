# Customer Shipping Information Web Application

## Software Requirements Specification

Version 0.2  |  Planning draft  |  29 November 2026


| Purpose | Define the first agreed requirements for collecting, managing, reporting, and retaining distributor CSI information. |
| --- | --- |
| System owner | Exporting company; operational owner is the Logistics Department. |
| Hosting | Public-internet web application at https://www.indofoodinternational.com/CSI/ on an on-premises Windows application server, with a separate database server in Indonesia. |
| Document status | Planning draft updated with stakeholder decisions. CSI form details and API behavior confirmations remain open. |

Document purpose. This draft gives the business, Logistics, IT, and development teams a shared baseline for the CSI web application. It incorporates stakeholder decisions and identifies the remaining form and API details needed for implementation. Infrastructure configuration is handled separately outside the current project scope.

Current product direction. Logistics manages distributor profiles and creates expiring one-time links. The app sends links and verification codes by email through the company email API, while retaining manual link delivery as a fallback. A distributor PIC submits the CSI form through the public website. The app saves each accepted submission as a version, revokes the link after a successful save, generates a PDF, and supports distributor history and active-distributor reports.

## Document control


| Item | Value |
| --- | --- |
| Version | 0.2 |
| Status | Planning draft for review |
| Date | 29 November 2026 |
| Next inputs | Additional translations and validation-policy review; CSI API credentials and remaining provider behavior confirmations |

## Contents

- 1 Purpose and scope
- 2 Product overview
- 3 Users and permissions
- 4 Business workflow
- 5 Functional requirements
- 6 Data requirements
- 7 External interfaces
- 8 Deployment and operations
- 9 Quality requirements
- 10 Security requirements
- 11 Acceptance criteria
- 12 Decision register and pending inputs
- Appendix A References
## 1 Purpose and scope

### 1.1 Purpose

This SRS describes the expected behavior and quality requirements for a web application used by the company’s Logistics Department to request and maintain Customer Shipping Information from export distributors. It is intended to guide detailed design, development, deployment, and stakeholder review.

### 1.2 Product scope

The system will manage distributor records and PIC contacts, create and track submission links, collect CSI form submissions, preserve submission history, generate and store a PDF for each accepted CSI version, and provide the two required reports.

### 1.3 In scope

- Logistics staff manage distributor profiles and create, expire, revoke, replace, or manually deliver distributor-specific submission links.
- The app emails invitation links and verification codes through the company Email Service API by default; Logistics can use manual link delivery when needed. Distributor accounts are not planned for the initial release.
- The CSI form includes distributor profile, PIC, port of discharge, and other fields to be supplied in the approved form.
- Every accepted submission is retained as a version. An edit link creates a new version while preserving previous versions.
- Generate and store a PDF for each accepted version through the company file-storage API.
- Provide a per-distributor history report and a report of all active distributors with their latest CSI status and information.
- Distributor Management list and detail pages; soft deletion by default, with a separately approved hard-delete path.
- On-premises deployment in Indonesia, public internet access, and a separate database server.
### 1.4 Out of scope for this draft

- The user supplied the Customer Shipment Instruction workbook; fields and PDF section order are mapped in [template decisions](docs/csi-template.md). Required/optional validation is initially an application policy because the blank workbook does not mark mandatory fields; additional business review and translations remain open.
- Distributor master-data synchronization with another system unless separately approved.
- Final list of optional interface and CSI template translations; English is the initial default.
- Any country-specific legal conclusion for every distributor jurisdiction. Privacy/legal review is recommended but is not a mandatory launch gate.
## 2 Product overview

### 2.1 Product context

The app will be a public-facing web application operated by Logistics. The application server will run on Windows Server and connect to a separate PostgreSQL database server in Indonesia. The app will use the company’s IOD API Bridge for email and PDF storage.


| Component | Known context |
| --- | --- |
| Web application | Public internet; hosted on-premises on Windows Server in Indonesia. |
| Database | PostgreSQL on a separate server; the company supports PostgreSQL and MySQL, but this product will use PostgreSQL. |
| PDF storage | Company-built API Bridge backed by local file storage and Synology SMB synchronization; app-side PDF limit is 10 MB. |
| Email service | Company-built Email Service API; automated email is the default and manual link delivery remains available. |
| Database dump storage | Separate file storage in the same building; dumps are automatic. |
| Primary operator | Logistics Department; staff accounts stored in the application PostgreSQL database with least-privilege roles; MFA is deferred from the initial scope. |
| External user | Distributor PIC worldwide; no distributor account planned for initial release; verification uses a pre-verified email address. |

### 2.2 Design principles

- Keep the app as a modular web application with clear modules for distributor records, links, CSI submissions, reports, PDFs, and audit history.
- Keep stable distributor and submission data relational and queryable. Final answer storage should follow the actual CSI form and reporting needs.
- Use immutable submission versions for history. The current CSI is the latest accepted version for that distributor, independently of the distributor active or inactive status.
- Treat the invitation link as a limited credential. Store only a protected representation of its secret and enforce expiry, revocation, and single-use behavior on the server.
- Keep API credentials and internal file-storage operations on the server side. Distributor browsers must never receive storage API secrets.
## 3 Users and permissions


| User or role | Expected responsibilities | Status |
| --- | --- | --- |
| Logistics staff | Manage distributor profiles and status; create links; review CSI versions; run reports; access PDFs. | Database-backed staff sign-in; least-privilege roles; MFA deferred |
| Logistics approver | Approve configured workflow actions, including permanent deletion, when assigned an eligible role. | Requester and approver must be different users; two stages are the minimum |
| Distributor PIC | Open an invitation, verify access to the PIC email address recorded by Logistics, complete and submit the CSI form. | Link-based access; no distributor account |
| System process | Expire links, revoke used links, create PDFs, call file API, retry or report failed storage work, and write audit events. | Required system behavior |
| IT support | Operate hosting, database, API credentials, dumps, monitoring, database recovery, and application maintenance. | Operational owner to confirm |

The application shall check permissions on the server for each protected operation. Hiding a button in the user interface is not sufficient authorization.

## 4 Business workflow

### 4.1 Initial CSI collection

1. Logistics creates or selects an active distributor profile. The app generates its immutable internal distributor ID; an external distributor code, if collected, is stored separately. Logistics records the PIC email address and verifies it before issuing the first link.
2. Logistics creates an invitation with an expiry chosen from 1, 3, 7, 14, or 30 days; 7 days is the default. The system creates a high-entropy, single-use link. The app emails the link through the company Email Service API by default; Logistics can copy and send it manually when needed.
3. The distributor opens the link. The app sends a one-time code to the pre-verified PIC email. The code expires after 10 minutes, allows at most five attempts, and is invalidated when a replacement code is sent. This verifies mailbox access, not legal identity.
4. The app checks the link status and expiry, displays the approved CSI form, and validates entries on the server.
5. On valid submission, the app saves one CSI version and marks the invitation used/revoked in the same logical operation. Reuse is rejected.
6. The system generates a PDF for that version and uploads it through the file API. The app rejects generated PDFs above 10 MB. Temporary PDF or API failure must not reopen the invitation or require a second distributor submission.
7. The PIC sees a confirmation that the CSI was received, with a non-sensitive reference. Logistics can then view the submission in the distributor history and active-distributor report.
### 4.2 CSI update

When a distributor’s information needs an update, authorized Logistics staff create a new edit invitation for the same active distributor. The app prefills the latest accepted CSI. Creating the new invitation immediately revokes any prior unused invitation for that distributor. The PIC submits revised information as a new version; earlier data and PDFs remain available in history.

### 4.3 Invitation states


| State | Meaning |
| --- | --- |
| Active | Created and not expired, revoked, or used; eligible for the verification and submission flow. |
| Expired | Current time is later than the configured expiry; submission is blocked. |
| Revoked | Logistics or the system invalidated the link; submission is blocked. |
| Used | A valid CSI submission was saved; the link is automatically revoked and cannot be reused. |

## 5 Functional requirements

Confirmed requirements reflect stakeholder decisions. Items marked Proposed are recommended controls for review; items marked Open need the specific external detail or business input listed in Section 12.

### 5.1 Logistics administration

FR-001  [Confirmed] The system shall authenticate Logistics users before exposing distributor, invitation, submission, report, or PDF-management functions.

FR-002  [Confirmed] The system shall use staff accounts stored in the application PostgreSQL database for the initial release. Login shall validate a unique, case-insensitive username and password against an active staff account, using a securely stored password hash rather than a plaintext or reversibly encrypted password. New staff passwords shall contain 8-128 characters for account creation and password changes. The system shall enforce role-based permissions for distributor management, link creation, CSI/PDF access, reports, settings, deletion requests, and approvals. External identity-provider integration is not required for the initial release. MFA is deferred from the initial release.

FR-003  [Confirmed] The system shall maintain a distributor active/inactive status managed by authorized Logistics staff. Distributor status shall be separate from CSI submission status.

FR-003A  [Confirmed] The system shall prevent link creation for an inactive distributor. When a distributor becomes inactive, the system shall immediately revoke any unused active link. Reactivating the distributor shall not restore a revoked link; Logistics must create a new link.

FR-004  [Confirmed] The system shall record the actor and timestamp for each material administrative action.

FR-004A  [Confirmed] The system shall provide a Distributor Management menu with a searchable list showing distributor ID, name, country, status, and latest CSI date. Selecting a distributor shall open the full profile, latest accepted CSI, version history, and authorized PDF downloads for available versions.

FR-004B  [Confirmed] The system shall allow authorized Logistics staff to create an initial distributor record before the first invitation. The application shall generate an immutable internal distributor ID automatically. Any external distributor identifier shall be stored separately. The profile shall reflect the latest accepted CSI while preserving the submitted values in each immutable CSI version.

FR-004C  [Confirmed] The system shall audit distributor activation and deactivation, including actor, timestamp, old and new status, and reason. Deactivation shall immediately revoke any unused active invitation.

FR-004D  [Confirmed — stakeholder clarification, 2026-11-29] CSI is used before a new distributor is entered in the existing application. An administrator shall initialize distributor business numbering from the last number supplied by that application. CSI shall assign the next number when a distributor is created, display at least three digits with leading zeros, prevent duplicate allocation under concurrency, and retain assigned numbers after permanent deletion. The generated internal UUID remains separate. The same business number is then used when the distributor is entered in the existing application; automatic master-data synchronization is outside the current scope.

### 5.2 Invitation links

FR-005  [Confirmed] Logistics shall be able to create a link only for an active distributor and its pre-verified PIC email contact, with an expiry value selected at creation from 1, 3, 7, 14, or 30 days; 7 days shall be the default. The system shall store expiry in UTC and display it to staff in Jakarta time. At most one unused active link may exist per distributor; creating a replacement immediately revokes the prior unused link.

FR-006  [Proposed] The link shall contain an unguessable secret. The system shall store a non-reversible protected representation of that secret rather than a reusable plaintext token.

FR-007  [Confirmed] The system shall reject an expired, revoked, already-used, unknown, or malformed link without revealing whether a distributor record exists.

FR-008  [Confirmed] Logistics shall be able to revoke an active link at any time and create a replacement link when needed.

FR-008A  [Confirmed] The system shall send invitation links through the company Email Service API by default. Authorized Logistics users shall be able to use a manual delivery fallback. Both paths shall record the delivery method, actor, and timestamp without storing link secrets in logs.

FR-009  [Confirmed] After a valid CSI submission is committed, the system shall automatically mark the associated link used/revoked. A second submission using that link shall be rejected.

FR-010  [Confirmed] Validation errors before a valid submission is saved shall not consume the link. Concurrent requests shall not create multiple accepted submissions for one link.

FR-011  [Confirmed] The system shall issue a new, separate single-use link for an existing distributor update. The new submission shall be related to the distributor and prior CSI history.

FR-012  [Confirmed] The system shall record who created, revoked, or replaced each link, its expiry, its status, and its related distributor and submission, without logging the link secret.

### 5.3 PIC verification and form submission

FR-013  [Confirmed] The identity check shall use the PIC email address verified and stored by Logistics before link creation. The system shall send a one-time verification code to that address after link access is attempted; a visitor-supplied address shall not replace the verified destination.

FR-014  [Confirmed] Verification codes shall expire after 10 minutes, allow at most five attempts, be single-use, be protected at rest, be rate-limited, and be excluded from application logs. Resending a code shall invalidate the prior code.

FR-015  [Confirmed] User-facing wording and audit records shall describe the verification as mailbox-access verification, not legal identity verification. Link and code are delivered to the same pre-verified mailbox and do not provide an independent second factor.

FR-016  [Confirmed; validation-policy review available] The system shall present the fifteen-section Customer Shipment Instruction form supplied in Format CSI New.xls, including parties/addresses, ports, document recipient, payment/pricing/freight/B/L choices, bank information, required documents, shipping marks, and other requirements. It shall apply server-side field validation, typed conditional T/T days, and document-option validation; the initial requiredness policy is documented separately from the blank template. New form versions must preserve older invitations and snapshots.

FR-017  [Confirmed] The system shall validate form data on the server and preserve user entries when validation errors occur, while the link remains active.

FR-018  [Confirmed] The app shall associate every accepted submission with a distributor, PIC/contact, invitation, submission timestamp, and version number.

FR-019  [Confirmed] For an update, the system shall prefill the latest accepted CSI version and store the new response as a separate immutable version without overwriting prior versions.

FR-019A  [Confirmed] After the CSI is successfully saved, the system shall show the PIC a clear confirmation that the submission was received and provide a non-sensitive submission reference. The message shall not imply that the PDF is ready if PDF processing is pending.

### 5.4 PDF and storage API

FR-020  [Confirmed] After each accepted CSI version, the system shall generate a PDF from that version's saved form definition and submitted answers. The Customer Shipment Instruction layout follows the supplied workbook's sections 1-7 on the first page and 8-15 on the second, with continuation pages for long answers. Historical sample PDFs keep their original renderer; English is the initial language.

FR-021  [Confirmed] The app shall upload PDFs from the application server to the company File Storage API over HTTPS using server-side credentials.

FR-021A  [Confirmed] The app shall enforce a 10 MB maximum size for each generated PDF. It shall organize files under the csi subdirectory in a per-distributor folder named from the generated distributor ID and a sanitized initial distributor name. Nested-path support is confirmed; a distributor rename shall not move its existing folder.

FR-022  [Confirmed] The system shall store the file API identifier and relevant metadata against the CSI version. It shall not treat an API file ID as authorization for a user to view a file.

FR-023  [Confirmed] A successfully saved CSI submission shall remain accepted and its link shall remain revoked even when PDF creation, upload, or SMB synchronization is pending or fails.

FR-024  [Proposed] The app shall expose the PDF to authorized Logistics staff through an authenticated server-side flow after checking user permissions and the CSI-to-file relationship.

FR-025  [Confirmed] The system shall record a durable status for every generated PDF: queued, uploading, stored, SMB sync pending, or failed. It shall provide a support-visible way to identify unresolved failures and alert Logistics or IT support when action is needed.

FR-026  [Confirmed; SMB status fields pending] The API shall retain accepted files for scheduled automatic SMB synchronization/retry when SMB storage is unavailable. CSI shall not trigger manual sync, schedule SMB retries, or re-upload an accepted file to recover an SMB failure. The provider does not currently prevent duplicate uploads. CSI shall retain durable request outcomes, keep upload acceptance separate from SMB completion, and avoid blind retries after a lost response or other uncertain request outcome. A valid upload response contains success=true and data.fileId (UUID). Caller-visible SMB status fields remain to be confirmed.

### 5.5 Reports

FR-027  [Confirmed] The system shall provide a historical report for one selected distributor, showing all accepted CSI versions in chronological order.

FR-028  [Confirmed] The distributor history shall identify each version, submission date/time, submitting PIC, current or superseded status, PDF status, and authorized PDF download for every available version.

FR-029  [Confirmed] The system shall provide an all-active-distributors report with one row per active distributor, showing ID, name, country, active status, latest CSI version and submission date, latest PIC contact, and review status. The report shall clearly identify active distributors with no CSI.

FR-029A  [Confirmed] The application shall provide an authorized Logistics settings menu to configure the CSI review interval. If no interval is configured, the report shall show the latest submission date without labeling the CSI as current or review due. When an interval is configured, the report shall calculate review due from the latest accepted submission date and the configured interval; changing the interval shall not modify CSI history. Changes to this setting shall be audited.

FR-030  [Confirmed] The active-distributor report shall use the Logistics-managed distributor active/inactive flag, not infer active status from link validity or CSI recency.

FR-031  [Confirmed] Authorized Logistics users shall be able to search by distributor ID or name and filter the active-distributor report by country, CSI present/missing, and review status. Reports shall support pagination when needed.

FR-032  [Confirmed] Authorized Logistics users shall be able to export history and active-distributor reports in CSV and Excel formats. CSI PDFs shall remain internal to authorized Logistics users and shall not be automatically emailed to distributors in the initial release.

### 5.6 Retention and deletion

FR-033  [Confirmed] The system shall soft-delete records by default and retain them indefinitely unless an approved deletion request authorizes hard deletion.

FR-034  [Confirmed] Hard deletion shall require a request and a separate approval by two different authorized users, followed by explicit confirmation, before the app calls the file API with permanent=true or permanently removes database data. The requester shall not approve their own request.

FR-034A  [Confirmed] The application shall provide an authorized workflow-approval settings menu for selecting applicable actions and eligible approver roles. Every configured workflow shall retain at least two stages, require a different requester and approver, and prohibit self-approval. Configuration shall not reduce this minimum.

FR-035  [Open] The deletion workflow shall account for CSI records, generated PDFs, audit history, and database backup retention. The permitted scope and timing for removing backup copies remain subject to company retention policy.

FR-036  [Proposed] The system shall retain an audit event for deletion requests, approvers, completion, and any failure, subject to the approved privacy and retention policy.

## 6 Data requirements

### 6.1 Conceptual entities


| Entity | Purpose and core relationships |
| --- | --- |
| Staff user | Unique login identifier, display name, secure password hash, active/disabled status, and assigned roles/permissions. Staff user IDs identify administrative actors, deletion requesters, and approvers in audit history. |
| Distributor | Company profile, generated immutable internal ID, active/inactive status, country, and optional external distributor identifier. |
| PIC contact | Named distributor contact and pre-verified email address. Contact ownership and verification timestamps are recorded. |
| Invitation | Distributor and PIC binding, protected token representation, expiry, status, creator, and optional submission reference. |
| CSI version | One accepted CSI snapshot with version number, source invitation, submitter/contact, timestamps, and current/superseded state. |
| CSI field/answer | Versioned field values based on the approved CSI form. Use relational PostgreSQL tables for core entities and reportable fields; use JSONB only when needed for versioned form-response snapshots. |
| Generated document | File API file ID, CSI version, PDF status, generation/upload timestamps, and error/retry information. |
| Audit event | Actor or system process, action, target record, outcome, timestamp, and safe context without secrets. |
| Deletion approval | Deletion target, requester, approver, reason, status, and completion evidence. |

### 6.2 Data design guidance

- Use primary keys and foreign keys so each submission, PDF, invitation, and history entry can be traced to one distributor.
- Keep searchable and reportable CSI fields in typed columns or related tables. Do not select a fully schemaless answer store until the form and reporting requirements are known.
- Preserve a submission snapshot so later changes to a distributor profile do not rewrite past CSI versions or PDFs.
- Store timestamps in UTC. Display invitation expiry to Logistics in Jakarta time; other timestamps should include a clear timezone or locale presentation.
- Use database migrations under source control. PostgreSQL is the selected database for the initial release; MySQL support is not required.
- Generate the distributor ID automatically as an immutable internal key. Keep any business or external distributor code in a separate attribute.
- Use the generated distributor ID plus a sanitized initial distributor name for the human-readable storage folder; nested paths are confirmed accepted and renaming does not move the folder.
## 7 External interfaces

### 7.1 File Storage API

The supplied API documentation identifies the IOD API Bridge Service, version 1.0.0, using OpenAPI 3.1.0. The published server uses HTTPS. Its file-storage operations include upload, manual SMB sync, application-scoped listing, binary streaming, metadata/thumbnail retrieval, and soft or permanent deletion. The Email Service API includes send email, reset failed email logs for retry scheduling, and paginated email audit logs.


| Operation | Documented contract relevant to CSI |
| --- | --- |
| Upload | POST /api/v1/files/upload; multipart file; optional subDir; X-Bridge-Token, X-App-Code, X-App-Secret; API maximum 50 MB; CSI app maximum 10 MB; nested per-distributor csi folder format is confirmed accepted; success=true and data.fileId (UUID) confirm API acceptance. |
| Manual SMB sync | POST /api/v1/files/sync-smb; X-Bridge-Token; documented provider operation, not called by CSI. SMB sync of retained files is scheduled automatically by the API. |
| List | GET /api/v1/files; application-owned non-deleted files; page defaults to 0, size defaults to 20 and is capped at 100; optional thumbnail data. |
| Download | GET /api/v1/files/stream/{fileId}; UUID file ID; returns binary stream; verifies calling-application ownership. |
| Details | GET /api/v1/files/detail/{fileId}; metadata from trs_file_upload and Base64 thumbnail if available; verifies ownership. |
| Delete | DELETE /api/v1/files/{fileId}; default soft delete; permanent=true removes physical file and database row. |

Email API: POST /api/v1/mail/send accepts recipient addresses, subject, HTML or plain-text body, and optional file IDs. It requires X-Bridge-Token, X-App-Code, and X-App-Secret headers and returns a delivery status and log ID. The API also documents failed-email reset for a background retry scheduler and paginated audit-log retrieval. Retry timing, duplicate prevention, status meanings, and whether message bodies or secrets appear in logs must be confirmed with the API team.

The API documentation lists 400, 401, 403, 404, and 500 outcomes for relevant endpoints; upload also documents 413 for files above 50 MB. Upload 400 includes empty file, invalid subDir, or a magic-byte security alert for executable/script content. Upload 500 can indicate storage write or metadata persistence failure.

### 7.2 API integration requirements

- The app shall keep all required API credentials on the application server in protected configuration and shall support rotation without exposing them to distributors.
- The app shall validate that generated output is a PDF and keep CSI uploads within the 10 MB application limit and the API’s documented 50 MB limit.
- The app shall save only the API file ID and required metadata in its own database; it shall not expose raw storage credentials or rely on a permanent public file URL.
- The app shall translate API failures into a support-visible status and a safe user message without leaking stack traces or secret values.
- The app shall keep an outbox or retry record for the PDF work so that accepted CSI data is not lost if the file API is unavailable.
- The app shall call the email and file APIs only from the application server. Bridge token, app code, and app secret shall never be sent to the browser.
- The app shall send invitation links and verification codes to the pre-verified PIC address by default, with manual link delivery available as a fallback.
Confirmed provider behavior: nested per-distributor subDir paths are accepted; upload acceptance is success=true with data.fileId (UUID); duplicate uploads are not currently handled by the API; SMB synchronization/retry is scheduled automatically by the API, with no manual sync needed from CSI. A valid acceptance response and file ID allow CSI to leave subsequent SMB work to the provider. A lost response or HTTP error must not be assumed to prove acceptance. Remaining details are caller-visible SMB status fields and email retry/duplicate-send/delivery behavior. Durable request status and conservative reconciliation remain required; no end-to-end duplicate-free upload guarantee is claimed.

### 7.3 User-facing interfaces

UI-001  [Proposed] The distributor form shall work on common desktop and mobile browsers without requiring a software installation.

UI-002  [Confirmed] English shall be the default language for the application, invite emails, distributor form, and generated PDF. Users shall be able to choose a configured translation where available. The initial additional languages and translated CSI templates will be defined after the approved form is supplied.

## 8 Deployment and operations

Implementation addendum (2026-12-11): the user authorized an alternative Ubuntu VPS deployment alongside an existing application, with an isolated Node runtime, dedicated PostgreSQL roles/database, persistent private filesystem PDF storage, and `/CSI/` routing under the VPS hostname. See [VPS operations](docs/vps-deployment.md). The original company hosting profile below remains a future environment. Mail may be explicitly disabled until real delivery credentials are supplied; that limited mode blocks invitations/OTP creation and does not meet customer-flow acceptance.

### 8.1 Target environment

- Application server: on-premises Windows Server, published at https://www.indofoodinternational.com/CSI/.
- Application base path: support deployment under /CSI/, including application routes, static assets, staff login redirects, and generated distributor invitation links. The public base URL shall be environment-specific configuration.
- Database server: separate from the app server. Database network access is limited to required application services; it is not exposed directly to the public internet.
- Physical geography: app, database, and known file storage are in Indonesia. Both PDF storage and database-dump storage are in the same building as the servers but on separate storage equipment.
- Network: use the company-managed public entry point for the agreed production URL. Infrastructure configuration, including internal server addresses, application ports, reverse proxy setup, routing to the application under /CSI/, and firewall rules, is handled separately by company IT outside the current project scope. These items are not pending application-design decisions. The HTTPS certificate is already maintained through the company's existing process. The target environment shall expose only the public web entry point, keep the Windows app server, database, and storage off direct public ingress, and restrict app-server outbound traffic to approved services, including the email and file APIs. The application shall accept environment-specific connection and public-base-URL settings supplied during deployment.
- Application code is organized by business modules with a clear separation between presentation, application services, domain rules, and persistence/integration adapters.
### 8.2 Backups and recovery

Current state: the database is dumped automatically to separate file storage in the same building. This SRS defines database backup and recovery targets only. PDF storage recovery is outside the current scope.

- Create an automatic database dump at least nightly and retain 30 daily copies and 12 monthly copies.
- Meet a database recovery point objective (RPO) of 24 hours and a database recovery time objective (RTO) of one business day.
- Monitor dump completion and test a database restore quarterly.
- Apply approved hard deletion to primary database records and expire database backup copies according to the approved backup retention schedule and company policy.
### 8.3 Monitoring and support

- Monitor application availability, database connectivity, disk capacity, database dump completion, PDF generation/upload failures, email service failures, and pending SMB sync status where the API exposes it.
- Log operational events with correlation IDs so support can trace one CSI submission from save through PDF storage without logging link tokens, OTPs, secrets, or unnecessary PIC data.
- Provide public form and active-link availability 24 hours a day, 7 days a week, with a provisional monthly availability target of 99%. Logistics operational support follows company business hours in Indonesia. Expected traffic is low; distributor and concurrency estimates remain to be confirmed before final sizing and load testing.
- Document the owner and escalation route for app, database, email API, and file API incidents.
## 9 Quality requirements

### 9.1 Reliability

NFR-REL-001  [Confirmed] Saving an accepted CSI and consuming its invitation shall be atomic from the business perspective. A retry of the submission request shall not create a second accepted CSI version.

NFR-REL-002  [Confirmed] Failure of PDF generation, upload, or SMB synchronization shall not invalidate or lose an already committed CSI version. The system shall retain enough status to resume or reconcile work.

NFR-REL-003  [Proposed] The system shall detect inconsistent states such as a CSI version without a PDF reference, a stored PDF without an associated CSI version, or a file API record whose physical file is missing.

### 9.2 Performance and capacity

NFR-PERF-001  [Partially open] The application shall support low expected traffic. Final active-distributor counts, annual submission volume, and peak concurrency shall be confirmed before production sizing and load testing.

NFR-PERF-002  [Proposed] The active-distributor report shall use indexed/filterable data and pagination if the distributor population requires it.

### 9.3 Maintainability

NFR-MNT-001  [Confirmed] The application shall use version-controlled database migrations and environment-specific configuration. Secrets shall be provided outside source control.

NFR-MNT-002  [Proposed] The codebase shall separate link security, CSI validation, version creation, PDF generation, reporting, and file API integration so each can be changed without coupling all business rules into one handler.

NFR-MNT-003  [Confirmed] Application source, configuration templates, database migrations, and project guidance shall be maintained in Git. The application shall have a semantic version and a human-readable changelog. Secrets, database files, generated documents, local email previews, downloaded tools, and operational logs shall remain outside source control.

NFR-MNT-004  [Confirmed] Every application source or configuration update shall include review and synchronization of the project agent instructions and relevant project skills. Update existing guidance when behavior changes, keep version review markers synchronized, and expand skills only for reusable project-specific knowledge. Automated consistency checks shall detect stale versions or review markers; they do not replace semantic review or behavioral testing.

### 9.4 Usability and compatibility

NFR-USE-001  [Confirmed] The distributor flow shall be short and usable without a distributor account. It shall clearly explain link expiry, verification, submission success, and what to do if the link has expired.

NFR-USE-002  [Proposed] The app shall handle international names, addresses, phone numbers, countries, ports, and time-zone displays according to the approved CSI form.

NFR-USE-003  [Confirmed] English shall be the default interface language. Users shall be able to choose from configured language translations. The application shall support the current and previous major versions of Chrome, Edge, Firefox, and Safari on desktop and mobile browsers.

NFR-USE-004  [Confirmed] The application shall target WCAG 2.2 Level AA for accessibility.

## 10 Security requirements

The requested OWASP Top 10:2026 edition is not currently published. As of this SRS date, OWASP lists Top 10:2025 as its latest released Web Application Top 10; this draft therefore uses 2025 for risk coverage and shall be reviewed against a newer release if one is published before implementation or security acceptance. The Top 10 is not a certification checklist. Recommendation: set OWASP ASVS v5.0.0 Level 2 as the verification target. Level 2 is intended for applications handling data that requires protection and provides testable controls. The security owner should confirm the target, record evidence for each applicable requirement, document justified exceptions, and require remediation of all unresolved critical or high-severity findings before production release.


| OWASP Top 10:2025 area | CSI app requirements and design response |
| --- | --- |
| A01 Broken Access Control | Enforce server-side Logistics roles, distributor/link scope, PDF authorization, record ownership, and deny-by-default access. Test direct-object reference changes. |
| A02 Security Misconfiguration | Harden application framework, CORS, cookies, error handling, and application production configuration. Windows hardening, network/firewall rules, public routing, reverse proxy configuration, and TLS infrastructure are handled separately by company IT outside the current project scope; certificate maintenance is already handled. The target environment keeps the database off public ingress. |
| A03 Software Supply Chain Failures | Maintain dependency inventory, use trusted sources, scan and update dependencies, protect build/release credentials, and review application/API changes. |
| A04 Cryptographic Failures | Use HTTPS; protect secrets; hash invitation tokens; protect OTPs; encrypt sensitive data and backups where supported; manage keys separately. |
| A05 Injection | Use parameterized database access, server-side validation, contextual output encoding, and safe PDF template rendering. |
| A06 Insecure Design | Threat-model bearer links, replay, forwarding, brute force, scraping, spam submissions, race conditions, and API/storage failure. Add expiry, revocation, single-use enforcement, rate limits, and request-size bounds. |
| A07 Authentication Failures | Authenticate Logistics staff against active accounts in the application database using secure password-hash verification and least-privilege roles. Exclude passwords and password hashes from logs and API responses. MFA is deferred from the initial release. For distributors, use the expiring single-use link plus a code sent to the pre-verified PIC mailbox, with a 10-minute TTL, five-attempt limit, and rate controls. The code and link share one mailbox and are not independent factors. |
| A08 Software or Data Integrity Failures | Version CSI data; use reviewed migrations; generate PDFs server-side; validate PDF output; correlate file IDs; protect the release pipeline and retry processing. |
| A09 Logging and Alerting Failures | Audit administrative and security-relevant events; alert on repeated failed verification, suspicious link use, API failures, and backup failures; exclude tokens and credentials from logs. |
| A10 Mishandling of Exceptional Conditions | Return safe errors; fail closed on invalid or expired links; preserve committed data; avoid duplicate submission on retry; monitor exceptions and test recovery paths. |

### 10.1 Public access controls

- Use TLS for all public and service-to-service traffic. Set secure session cookies, content security controls, and protective response headers appropriate to the chosen framework.
- Apply rate limits to link lookup, OTP requests and verification attempts, form submission, and report sign-in. Add automated-abuse controls based on observed risk.
- Use anti-CSRF protections for authenticated administrative actions. Ensure public submission endpoints cannot invoke administration or file-management operations.
- Prevent open redirects, link-token leakage through application logs, analytics, browser referrers, or third-party assets. Remove the secret from the visible URL after validation when feasible.
- Keep app-to-database communication on restricted network paths and use a least-privilege database account.
### 10.2 Security verification

NFR-SEC-001  [Proposed] The security owner shall approve the recommended ASVS v5.0.0 Level 2 target and maintain a verification record for each applicable requirement. Any exception shall include a reason and an approved risk owner.

NFR-SEC-002  [Proposed] Before production release, the team shall complete security verification of public link flows, internal administrative access, access-control boundaries, and the deployed configuration. No unresolved critical or high-severity security findings may remain unless an authorized risk owner approves a documented exception.

### 10.3 Privacy and retention

The company is based in Indonesia and distributors may be worldwide. CSI data will include business information and PIC personal contact details. The app and currently described file stores are in Indonesia. The business has requested indefinite retention, soft deletion, and an approved hard-delete path. Recommendation: the company privacy/legal owner should review the lawful purpose, form notice, data-subject processes, access, indefinite retention, deletion, email delivery, and international disclosure or transfer scenarios. This is an advisory recommendation and not a mandatory launch gate. This SRS does not determine legal compliance for each distributor country.

## 11 Acceptance criteria

These criteria define observable outcomes for later implementation verification. They are not a statement that implementation or security testing has already occurred.

- Staff can sign in using a unique login identifier and password checked against an active account in the application database. Invalid credentials and disabled accounts are rejected; staff permissions follow assigned roles. Passwords are stored only as secure hashes and are excluded, together with their hashes, from logs and API responses.
- Logistics can create a distributor record with an automatically generated internal ID and a pre-verified PIC email, then create a link with one of the allowed expiry choices.
- The app sends invitation links and verification codes through the email API by default, and authorized Logistics staff can choose manual link delivery as a fallback.
- A distributor can complete PIC email verification and submit valid form data while the link is active. The code expires after 10 minutes, permits five attempts, and is invalidated by a resend.
- After a successful save, the link is marked used/revoked, a replay is rejected, and concurrent submission attempts create no duplicate CSI version.
- The PIC sees a saved-submission confirmation and reference after a successful save, even if the PDF is still processing.
- Only one unused active link exists per distributor. Creating a replacement revokes the prior link; deactivating the distributor revokes its unused link; reactivation does not revive it.
- A validation error leaves the invitation usable so the PIC can correct the form and submit.
- A new edit link creates a new version for the same distributor and does not overwrite earlier CSI data or PDF history.
- The Distributor Management list displays basic profile details; selecting a distributor opens the latest accepted CSI, full version history, and authorized per-version PDF downloads.
- The distributor history report displays all accepted versions in order, including submission date, PIC, PDF status, and available PDFs.
- The all-active-distributors report shows profile and latest CSI information, includes active distributors without CSI, and supports the agreed search, filters, and CSV/Excel export. Review status follows the Logistics-configured interval.
- A temporary file API outage leaves the CSI committed, the link revoked, and PDF work visibly queued, retrying, sync-pending, or failed for reconciliation.
- Each generated CSI PDF is limited to 10 MB and is placed in the confirmed nested distributor folder under csi.
- The app is reachable at https://www.indofoodinternational.com/CSI/ through the company-managed public HTTPS entry point 24 hours a day, 7 days a week, with a provisional 99% monthly availability target. Application routes, static assets, staff login redirects, and generated invitation links work under /CSI/.
- Unauthorized users cannot read reports or PDFs by changing IDs in a URL or API request.
- Soft deletion preserves the record for authorized recovery. Permanent deletion cannot execute until the required approval is recorded.
- Permanent deletion is blocked when the requester attempts to approve their own request; an authorized configuration menu cannot weaken the two-person minimum.
- Automatic nightly database dumps are retained for 30 daily and 12 monthly copies, and a database restore is demonstrated quarterly.
- English is the default language; configured translations can be selected. Supported browser versions and WCAG 2.2 Level AA are verified during acceptance.
- Applicable ASVS v5.0.0 Level 2 requirements are verified and recorded, exceptions are approved, and no unresolved critical or high-severity issue remains without an approved exception.
## 12 Decision register and pending inputs

The table records stakeholder decisions and the remaining inputs needed to complete detailed design. Agreed items are part of the current scope. A form or API dependency remains open only for the detail identified.


| ID | Status | Agreed direction or remaining input |
| --- | --- | --- |
| OD-01 | Supplied and implemented; validation-policy/translation review remains | Format CSI New.xls supplies the fifteen-section Customer Shipment Instruction. The csi-excel-1 field mapping, typed persistence, input policy, choices, conditional T/T days, and PDF section order are documented in docs/csi-template.md. Retain supported sample-1 invitations and historical snapshots/PDFs. Additional translations and any refinements of app-selected requiredness remain open. |
| OD-02 | Agreed | No distributor accounts. Logistics verifies and records the PIC email before link creation. Send a single-use code to that address after link opening; 10-minute validity, five attempts, and resend invalidates the prior code. This verifies mailbox access, not legal identity. |
| OD-03 | Agreed | Use staff accounts stored in the application PostgreSQL database for the initial release. Login checks a unique login identifier and password against an active account using secure password-hash verification, with least-privilege roles. External identity-provider integration is not required. MFA is deferred from initial scope. Workflow approval settings shall have a two-stage minimum with different requester and approver; no self-approval. |
| OD-04 | Agreed; API details pending | Send invite links and verification codes using the company Email Service API by default. Keep manual link delivery available as a fallback. Confirm email retry, duplicate-send, delivery-status, and audit-log behavior with the API team. |
| OD-05 | Agreed | Link expiry choices: 1, 3, 7, 14, or 30 days; default 7 days. Store timestamps in UTC and display expiry to staff in Jakarta time. Replacing a link immediately revokes the previous unused link. |
| OD-06 | Agreed | Authorized Logistics staff may issue an edit link for an active distributor. Prefill the latest accepted CSI; accepted updates create a new immutable version and PDF. |
| OD-07 | Agreed; SMB status visibility pending | The API saves accepted files and schedules SMB synchronization/retry automatically; CSI does not trigger manual sync or re-upload to recover SMB failure. Provider duplicate prevention is absent. Keep durable request outcomes and conservative reconciliation for uncertain uploads. Upload acceptance is success=true with data.fileId (UUID); caller-visible SMB status fields remain unconfirmed. |
| OD-08 | Agreed; path support confirmed | Enforce a 10 MB app limit. Store each distributor’s PDFs under csi in a folder named from the generated distributor ID and sanitized initial distributor name; preserve the folder on renaming. Nested subDir support and the proposed format are accepted. API documents a 50 MB maximum. |
| OD-09 | Agreed | Use PostgreSQL for the first release; MySQL runtime support is not required. |
| OD-10 | Agreed | Provide per-distributor CSI history and an all-active-distributor report. Include agreed profile, latest CSI, PIC, PDF status, review status, search/filter, and CSV/Excel export fields. PDFs remain internal to authorized Logistics users. Logistics configures the review interval in a settings menu. |
| OD-11 | Agreed; database only | Nightly automatic database dumps; retain 30 daily and 12 monthly copies; RPO 24 hours; RTO one business day; test database restore quarterly. PDF storage recovery is outside current scope. |
| OD-12 | Agreed; volume estimates pending | Public forms and active links available 24/7; provisional 99% monthly availability. Expected traffic is low. Confirm distributor count, annual submissions, and peak concurrency before final sizing and load testing. Logistics support follows Indonesian company business hours. |
| OD-13 | Agreed; infrastructure configuration outside current project scope | Publish at https://www.indofoodinternational.com/CSI/ and support the /CSI/ application base path. Internal server addresses, application ports, routing, reverse proxy setup, and firewall configuration are handled separately by company IT and are not pending application-design decisions. The HTTPS certificate is already maintained through the existing company process. The target environment exposes only the web entry point and restricts outbound calls to approved APIs. The application accepts deployment-specific connection and public-base-URL settings. |
| OD-14 | Advisory; not a launch gate | Recommend company Legal/Privacy review of purpose, form notice, PIC data, indefinite retention, deletion, data-subject requests, email delivery, and international disclosure/transfer scenarios. This is not a mandatory release condition and is not a legal conclusion. |
| OD-15 | Agreed; translations pending | English is the default, with a selector for configured translations. Additional languages and CSI/PDF translations will be decided when the form is supplied. Support current and previous major Chrome, Edge, Firefox, and Safari versions on desktop/mobile. Target WCAG 2.2 Level AA. |

## Appendix A References


| Ref | Source | URL |
| --- | --- | --- |
| A1 | OWASP Top 10:2025 | [https://owasp.org/projects/Top-Ten](https://owasp.org/projects/Top-Ten) |
| A2 | OWASP Top 10:2025 release pages | [https://top10.owasp.org/2025/0x00_2025-Introduction/](https://top10.owasp.org/2025/0x00_2025-Introduction/) |
| A3 | OWASP Application Security Verification Standard 5.0.0 | [https://asvs.owasp.org/](https://asvs.owasp.org/) |
| A4 | IOD API Bridge Service API Reference, Utility File Storage | [https://backend.indofoodinternational.com/iod-api-bridge/docs#tag/utility-file-storage](https://backend.indofoodinternational.com/iod-api-bridge/docs#tag/utility-file-storage) |
| A5 | IOD API Bridge Service API Reference, Utility Email Service | [https://backend.indofoodinternational.com/iod-api-bridge/docs#tag/utility-email-service](https://backend.indofoodinternational.com/iod-api-bridge/docs#tag/utility-email-service) |
| A6 | Indonesia Law No. 27 of 2022 on Personal Data Protection | [https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%2Bnomor%2B27%2Btahun%2B2022](https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%2Bnomor%2B27%2Btahun%2B2022) |
| A7 | W3C Web Content Accessibility Guidelines 2.2 | [https://www.w3.org/TR/wcag/](https://www.w3.org/TR/wcag/) |

External web sources reviewed on 28–29 November 2026. The OWASP Top 10 reference organizes security requirements; ASVS is the recommended verification checklist. WCAG 2.2 Level AA is the adopted accessibility target. The Indonesia PDP Law reference supports an advisory privacy/legal review recommendation and is not a legal opinion.
