# The Astral Bureau — daily 12-month retention cleanup

## What this automates

The private Order Register already has `Order Records!Q:Q` ("Delivered at"). The script in [`scripts/retention-cleanup.gs`](../scripts/retention-cleanup.gs) uses that actual service-completion timestamp.

Once installed and authorized as a **Google Apps Script time-driven trigger** running under the Google account that owns the spreadsheet and the reports, it checks daily and processes only rows where:

- `Order Records!C` payment status is **Paid** (not a sample/demo);
- `Order Records!P` fulfillment status is **Delivered** or **Completed**;
- `Order Records!Q` contains a valid completion date that is at least **12 calendar months old**;
- the row was not already marked as purged.

A **preview** mode counts eligible orders without changing them.

On an eligible order with a report URL in `Order Records!AB`, the script validates that the URL identifies a **PDF directly in the dedicated reports folder**, and then permanently deletes it using the Google Drive Advanced Service. It refuses to delete files outside that folder and keeps the row for retry if Drive deletion fails.

After the file is successfully removed (or where the order has no report link), the job clears:

| Sheet | Data cleared | Preserved |
| --- | --- | --- |
| `Order Records` | H:I (client name/email); R:Z (birth information, focus, questions, response references); AB (report URL); AD:AE (assignee and free-text notes) | A:G (financial/order details), J:Q (status and completion timestamps), AA (terms accepted), AC (Stripe payment reference) |
| `Intake Responses` | B:R for **every** row with the same Order ID | A (opaque Order ID) |

The job sets a non-sensitive `Retention purge completed YYYY-MM-DD` marker in `Order Records!AE` to avoid repeating work. A per-file script property permits safe retry after a PDF is deleted but before all spreadsheet cells are cleared.

**Failure safety:** Missing completion dates, unpaid orders, demo records, unknown report URLs, files outside the private folder, or insufficient Drive permissions cause a skip/retry instead of an unsafe deletion. The script does **not** delete unrelated files or financial records.

## One-time installation — required before this is actually automatic

The repository cannot activate Apps Script triggers on your Google account. The ChatGPT Google Drive connector can edit Sheets but does **not** provide a Google Apps Script deployment/trigger action.

1. Sign in to the Google account that owns **The Astral Bureau — Order Register**.
2. Open the spreadsheet, then **Extensions → Apps Script**.
3. Paste the contents of `scripts/retention-cleanup.gs` into the Apps Script editor. Save the project as `Astral Bureau Retention`. Use the script's hard-coded register ID only for this specific register.
4. Create a **private dedicated Drive folder for client PDF reports** under the same Google account. All completed customer reports must be stored **directly** inside that folder and linked in `Order Records!AB` (the full Drive file URL).
5. In Apps Script **Services (+)**, add the **Google Drive API** advanced service. Enable the underlying Google Cloud Drive API if prompted. The executing Google account must have permission to permanently delete these files; a Google service account with mere edit access to user-owned files may not have that right.
6. In **Project Settings → Script properties**, add:
   - `ASTRAL_REPORT_FOLDER_ID` = the *folder ID* from the private report folder's Drive URL;
   - `ASTRAL_RETENTION_ENABLED` = `true` **only after** preview and security review.
7. From the function selector, run `previewRetentionCleanup`. The script will request only the Google scopes needed for its authorized Sheets/Drive operations. Review its execution log: it prints **counts only**, never names or client questions.
8. To verify an actual purge, use a synthetic **paid/delivered test order with an old delivery timestamp**, together with a test PDF inside the designated folder. Confirm that the expected sheet cells clear and **only** the test PDF is deleted. Do not alter real clients' dates to test.
9. Run `installDailyRetentionTrigger` once to create the **daily time-driven trigger around 05:00 America/Chicago**. Check **Apps Script → Triggers** and **Executions** to verify successful runs and alert emails. You can run `previewRetentionCleanup` anytime; the scheduled job uses `runRetentionCleanup`.

To disable further automated deletion, set `ASTRAL_RETENTION_ENABLED` to `false` and/or remove the time trigger. The flag is checked on every scheduled sweep.

## Operator responsibilities not covered by the script

- **Delivery timestamps must be accurate.** Set both `Order Records!P` to **Delivered** (or Completed) and `Q` to the actual completed delivery time. For video consultations, use the time the session concluded. The script cannot infer delivery from Stripe payment.
- **Copies outside the private folder are not automatically purged.** Sent email attachments, Gmail Sent messages with full reading content, local downloads, backups, shared copies, and other document copies need separate retention controls. Do not claim the full 12-month policy is operational until those are covered or eliminated from the workflow. Customers' own downloaded copies are outside the Bureau's control.
- **The 48-hour abandoned/unpaid D1 cleanup** is separate and remains in the Cloudflare Worker; it only runs after Cloudflare D1, cron and backend configuration are deployed.
- **Google Drive file deletion is permanent.** Only store disposable customer PDF reports in the dedicated private report folder. The code refuses to delete a PDF linked from outside that folder.
- **A legitimate preservation obligation takes priority.** For a dispute, investigation or legal hold, manually remove the `Delivered at` date from the normal retention queue *with a separate private record explaining the hold*, or disable the trigger while implementing hold-aware logic. Restore the cleanup obligation once the hold ends. Do not store sensitive hold details in public GitHub.
- **Reconcile errors.** The script suppresses client identifying data in logs, but a daily execution with `errors > 0` requires an operator to check access, Drive permissions, and report links. It will retry eligible rows in the next run.
- **Keep financial records as needed.** Purging reading content does not automatically delete Stripe charges, accounting records, or legally required tax information.

The code is tested with a synthetic Google Sheets / Drive mock in GitHub CI, but the real Google Apps Script trigger and file permissions **must** be tested in your Google account before treating it as live automation.
