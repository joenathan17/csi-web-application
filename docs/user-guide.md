# CSI App User Guide

**Desktop walkthrough · Version 0.4.18 · 24 December 2026**

Follow the steps in order to set up CSI, invite a distributor’s PIC, receive a Customer Shipment Instruction (CSI), and manage the resulting record. This guide describes the desktop workspace. It uses the menu names shown in the 0.4.18 interface; available actions depend on your access role. Dates use Jakarta time (UTC+7).


## Step 1 — Sign in and find your way around

1. Open the [CSI production workspace](https://apps.intlops.digital/CSI/). Local development uses a separate address.
2. Enter your staff **username** and password, then select **Sign in**. Email is stored as contact information; use the username to log in.
3. Check the name and role at the top right. If you cannot sign in, ask a CSI administrator for help. The app does not provide administrator password resets.
4. Use the left sidebar to open **Overview**, **Distributors**, **Active CSI report**, **Processing**, **Deletion approvals**, or **Settings**. Administrators also see **Staff accounts** and **Audit trail**. Development builds may also show **Development mail**.
5. Select **Overview** at any time to return to the dashboard. Click a summary card to open its related list.

![Desktop Overview dashboard](guide-step-01-overview.png)

*Figure 1. Desktop Overview with summary cards, latest submissions, and navigation.*

## Step 2 — Set up distributor numbering and review settings (administrator)

1. Select **Settings** in the sidebar.
2. In **Distributor numbering**, enter the last number used in the existing system. For example, enter `127` to make the next CSI number `128`; enter `0` to start at `001`.
3. Check this value against the existing system. Select **Initialize numbering** only after it is correct. To move an initialized counter forward, enter the new last number and select **Update numbering**. The counter cannot go backward. CSI reserves an assigned number even if the distributor is later deleted.
4. When you create a distributor in CSI, also create or update that distributor in the existing system with the same number. CSI does not synchronize distributor master data.
5. In **CSI review interval**, optionally enter the number of days before a submission is due for review. Leave the field blank if review timing is not in use.
6. Under **Permanent deletion approval**, select at least one eligible role. A requester and approver must always be two different people.
7. Select **Save settings** and wait for the saved confirmation.

![Desktop workspace settings](guide-step-02-settings.png)

*Figure 2. Workspace settings for numbering, review timing, and deletion approval.*

## Step 3 — Add a staff account (administrator)

1. Select **Staff accounts** in the sidebar, then select **Add staff account**.
2. Enter the staff member’s username, full name, contact email, and an initial password of at least eight characters.
3. Select the role that matches the work:
   - **Admin** can manage staff, settings, records, audits, and deletion workflows.
   - **Logistics** can manage distributors and invitations, review CSIs, and retry failed processing jobs.
   - **Approver** can read records and review deletion requests when eligible.
   - **Viewer** can read records, reports, and exports.
4. Select **Create account**. Confirm the account appears with the correct role and active status.
5. To change access later, select **Manage access**, edit the username, role, or active status, then select **Update access**. Changing a username or access ends that account’s active sessions. Keep at least one active administrator account.

![Desktop staff accounts](guide-step-03-staff.png)

*Figure 3. Staff accounts with usernames, roles, and active status.*

---PAGEBREAK---

## Step 4 — Add a distributor

1. Select **Distributors** in the sidebar.
2. Select **Add distributor**.
3. Enter the company name, country, PIC name, and PIC email. Add phone and shipping address details when available.
4. Verify the PIC’s email address using your approved business process. Check **I have verified this PIC email**. The PIC will separately prove mailbox access with a one-time code.
5. Confirm the distributor is **Active**, then select **Create distributor**.
6. Open the new profile. Check the assigned CSI business number, company details, contact, and email-verification status. Carry the assigned number into the existing system.

![Desktop add distributor form](guide-step-04-add-distributor.png)

*Figure 4. Add distributor form with verified PIC contact details.*

## Step 5 — Find and maintain a distributor

1. On **Distributors**, type a company name, business number, or ID in the search field and select **Search**.
2. Use the filters to narrow the list by distributor status, CSI presence, or review status. Select the matching profile to open it.
3. To correct company or PIC details, select **Edit profile**. Enter the corrected values and a clear reason for the change, then save.
4. If a contact email changes, verify the new address before inviting the PIC. Contact changes invalidate unused invitations.
5. To suspend active work, select **Deactivate**, enter a reason, and confirm. Reactivate only after checking the record and contact details.
6. Use **Archive** to remove a record from normal active work. Archiving revokes unused invitations but preserves CSI history. To bring it back, open the archived record and select **Restore**; the restored record is inactive until you reactivate it.

![Desktop distributor directory](guide-step-05-directory.png)

*Figure 5. Distributor directory with search and status filters.*

## Step 6 — Create and deliver an invitation

1. Open the active distributor profile. Confirm the PIC contact is verified.
2. Select **Create invitation**.
3. Choose an expiry of 1, 3, 7, 14, or 30 days. The default is 7 days.
4. Choose **Email to verified PIC** to queue an email through the configured service, or **Copy link for manual delivery** to display the invitation link once.
5. For manual delivery, copy the link and send it only to the verified PIC through an approved channel. Treat the link as a credential.
6. Check **Invitations** on the profile for expiry, delivery method, and status. Select **Revoke** to cancel an active link.
7. If you create a replacement, CSI revokes the previous unused invitation. If delivery is unavailable, contact the CSI administrator. Development mail previews are for local testing and are not customer email.

![Desktop distributor invitation status](guide-step-06-invitation.png)

*Figure 6. Distributor profile and invitation section after the invitation is created.*

## Step 7 — PIC verifies email and completes the CSI

1. The PIC opens the invitation before it expires. If the link has expired or was revoked, ask Logistics for a replacement.
2. The PIC retrieves the six-digit code sent to the verified email address, enters it on **Check your inbox**, and selects **Verify email**. Codes expire after ten minutes and allow five attempts. Selecting **Send a new code** invalidates the earlier code. After verification, submit the form within four hours; later, reopen the invitation link and verify again.
3. On **Customer Shipment Instruction**, work through the form from top to bottom. Complete every field marked with an asterisk and check each party, address, port, and shipment detail.
4. Fill in the fifteen template sections: bill-to party; consignee; first and second notify parties; ports and destination; forwarder; document recipient; payment term; pricing term; buyer bank information; ocean freight; bill of lading; shipping documents; shipping mark; and other requirements. (The form has fifteen sections; follow the displayed section headings if the template wording changes.)
5. For **T/T**, enter the number of days after the invoice date. For **L/C**, no T/T days are needed. Select the required shipping documents and enter additional document names when applicable.
6. Review the document recipient separately from the PIC email; they may be different contacts.
7. Confirm the accuracy checkbox and select **Submit shipping information** once. Wait for the receipt page and record the reference and version. Contact Logistics if a correction is needed; do not resubmit a second time to work around a processing delay.

![Desktop customer shipment form](guide-step-07-customer-form.png)

*Figure 7. Desktop Customer Shipment Instruction form, showing the first required section.*

![Desktop CSI submission receipt](guide-step-07-receipt.png)

*Figure 8. Desktop receipt confirms that CSI saved the submission and shows its reference.*

## Step 8 — Review a submission and retrieve its PDF

1. In the staff workspace, open **Distributors**, search for the company, and open its profile.
2. Review **Latest CSI** for version, received date, review status, and PDF status.
3. In **Submission history**, select **View answers** beside the version you need. Confirm the displayed answers belong to that version.
4. When the PDF status is **Stored**, select **PDF** or **Download PDF** to retrieve it. If the PDF is still processing, check **Processing** before trying again.
5. If the PIC submits an update through a new invitation, CSI saves it as a new version. Earlier answers remain in history.

![Desktop submission history and PDF](guide-step-08-history.png)

*Figure 9. Distributor profile with the saved version, PDF status, and submission history.*

## Step 9 — View and export reports

1. Select **Active CSI report** in the sidebar.
2. Set filters for distributor status, CSI presence, or review status. Review the resulting rows and totals.
3. Select **CSV** or **Excel** to download the filtered report. Confirm the filename and save it only to an approved location.
4. For all submissions for one distributor, open the profile and export from **Submission history** instead.
5. On **Overview**, use **Active distributors**, **CSI received**, **Awaiting first CSI**, or **Processing attention** to jump to the related filtered list.

![Desktop active CSI report](guide-step-09-report.png)

*Figure 10. Active CSI report with filters, distributor status, and review status.*

## Step 10 — Resolve document or email processing work

1. Select **Processing** in the sidebar.
2. Review job status and open **Needs attention** when you need to focus on failed or uncertain jobs. Select **Refresh** to load the latest status.
3. For a job marked **Failed**, a Logistics user can select **Retry** after checking the error.
4. For a job marked **Uncertain**, stop and ask an administrator or support contact to investigate before retrying. The external service may have completed the operation even though CSI did not receive confirmation. For an email, ask the recipient, then select **Resolve** and record whether it arrived. For a PDF, an administrator selects **Reconcile file** when the file service has it, or **Upload again** only after confirming that it does not.
5. Remember that processing is separate from CSI acceptance: a saved receipt remains valid even if PDF or email processing fails. A stored PDF does not prove downstream SMB synchronization completed.

![Desktop processing jobs](guide-step-10-processing.png)

*Figure 11. Processing jobs, including a failed job that can be retried and uncertain jobs that need a confirmed outcome.*

## Step 11 — Request and complete permanent deletion

1. Open the distributor profile and select **Archive** first. Enter a reason and confirm.
2. Select **Request permanent deletion** on the archived profile and enter a specific reason.
3. A different eligible person opens **Deletion approvals**, reviews the distributor and reason, and selects **Approve** or rejects the request. A requester cannot approve their own request.
4. After approval, a Logistics manager or administrator opens the approved request and selects **Delete permanently**, then confirms. Until deletion starts, **Cancel deletion** withdraws the approval so the distributor can be restored.
5. Permanent deletion removes distributor data, CSI versions, and stored PDFs. Backup copies follow the company’s separate retention policy.

![Desktop deletion approvals](guide-step-11-approvals.png)

*Figure 12. One deletion request awaiting review by a different person, and one approved request.*

---PAGEBREAK---

## Step 12 — Review the audit trail and protect access

1. An administrator selects **Audit trail** to review the latest 100 recorded business actions. CSI excludes passwords and sensitive form contents from the trail.
2. Add a clear reason when changing a contact, status, archive, or deletion state.
3. Share invitation links, verification codes, shipment answers, and PDFs only with authorized recipients. Use a secure device and approved storage for downloaded files.
4. To change your own password, select your account name at the top right, enter the current password and a new password (8–128 characters), then select **Update password**.
5. When finished, select **Sign out** (the arrow icon at the top right), especially on a shared computer.


![Desktop audit trail](guide-step-12-audit.png)

*Figure 13. Audit trail lists recorded business actions and their actors.*
