/**
 * The Astral Bureau — 12-month reading-data retention.
 *
 * Run AS THE OWNER of the private Order Register using a bound Google Apps
 * Script. This is intentionally NOT active until the owner configures
 * Script Properties, enables Advanced Drive API, installs the daily trigger,
 * and tests preview + a sample due order.
 *
 * No live customer details are ever logged.
 *
 * Required Script Properties:
 *   ASTRAL_RETENTION_ENABLED = true
 *   ASTRAL_REPORT_FOLDER_ID = ID of the dedicated, private reports folder
 */
const ASTRAL_RETENTION = Object.freeze({
  spreadsheetId: '1_zaCCwjYoFX_bCvO7Tw7iipkrygwP0F2jykl_un2KaI',
  ordersTab: 'Order Records',
  intakeTab: 'Intake Responses',
  enabledProperty: 'ASTRAL_RETENTION_ENABLED',
  folderProperty: 'ASTRAL_REPORT_FOLDER_ID',
  orderCol: Object.freeze({
    orderId: 0, paymentStatus: 2, intakeStatus: 9,
    fulfillmentStatus: 15, deliveredAt: 16, reportUrl: 27, notes: 30
  }),
  completedMarker: 'Retention purge completed ',
  minYear: 2020
});

function retentionAsDate_(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  return null;
}

function retentionCutoff_(now) {
  // Full 12 calendar months, not a rough 365-day approximation.
  const cutoff = new Date(now.getTime());
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 12);
  return cutoff;
}

function retentionReportId_(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  let url;
  try { url = new URL(raw.trim()); }
  catch (_) { throw new Error('Report link is not a valid Google Drive URL'); }
  if (url.protocol !== 'https:' ||
    !['drive.google.com', 'docs.google.com'].includes(url.hostname)) {
    throw new Error('Report link does not point to Google Drive');
  }
  const match = url.pathname.match(/^\/(?:file|document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{20,})(?:\/|$)/);
  const id = match ? match[1] : (
    url.hostname === 'drive.google.com' && url.pathname === '/open'
      ? url.searchParams.get('id') : ''
  );
  if (!id || !/^[A-Za-z0-9_-]{20,}$/.test(id)) {
    throw new Error('Report link has no recognizable Drive file ID');
  }
  return id;
}

function retentionReadReportUrl_(sheet, row, displayedValue) {
  // Works for a pasted URL and for a rich-text cell with linked display text.
  const rich = sheet.getRange(row, 28).getRichTextValue();
  const linked = rich && rich.getLinkUrl();
  if (linked) return linked;
  return typeof displayedValue === 'string' ? displayedValue.trim() : '';
}

function retentionRequireHeaders_(orders, intakes) {
  const a = orders.getRange(1, 1, 1, 31).getValues()[0];
  const b = intakes.getRange(1, 1, 1, 18).getValues()[0];
  const expected = {
    0: 'Order ID', 2: 'Payment status', 15: 'Fulfillment status',
    16: 'Delivered at', 17: 'Birth date', 27: 'Report Drive URL',
    28: 'Stripe Payment Intent ID', 30: 'Internal notes'
  };
  for (const [col, label] of Object.entries(expected)) {
    if (a[Number(col)] !== label) {
      throw new Error('Order Register structure differs from expected headers');
    }
  }
  if (b[0] !== 'Order ID' || b[13] !== 'Additional context / questions') {
    throw new Error('Intake Responses structure differs from expected headers');
  }
}

function retentionDeleteReport_(fileId, folderId, properties) {
  const markerName = 'ASTRAL_DELETED_FILE_' + fileId;
  if (properties.getProperty(markerName) === 'yes') return markerName;
  if (!folderId || !/^[A-Za-z0-9_-]{20,}$/.test(folderId)) {
    throw new Error('Dedicated report folder is not configured');
  }
  // Advanced Drive Service must be enabled in Google Apps Script.
  if (typeof Drive === 'undefined' || !Drive.Files ||
      typeof Drive.Files.remove !== 'function') {
    throw new Error('Advanced Drive API is not enabled');
  }
  // No arbitrary Drive links: only private PDF reports directly inside the
  // explicitly designated folder are eligible for permanent deletion.
  const metadata = Drive.Files.get(fileId, {
    fields: 'id,mimeType,parents,trashed',
    supportsAllDrives: true
  });
  if (!metadata || metadata.mimeType !== 'application/pdf' ||
      !Array.isArray(metadata.parents) ||
      !metadata.parents.includes(folderId)) {
    throw new Error('Report is not a PDF in the designated reports folder');
  }
  Drive.Files.remove(fileId, {supportsAllDrives: true});
  // If a Sheets write fails after Drive deletion, a later run can resume.
  properties.setProperty(markerName, 'yes');
  return markerName;
}

function retentionSweep_(dryRun, clock) {
  const props = PropertiesService.getScriptProperties();
  if (!dryRun && props.getProperty(ASTRAL_RETENTION.enabledProperty) !== 'true') {
    throw new Error('Retention cleanup has not been enabled');
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('Retention sweep already running');
  const stats = {eligible: 0, purged: 0, skipped: 0, errors: 0};
  try {
    const book = SpreadsheetApp.openById(ASTRAL_RETENTION.spreadsheetId);
    const orders = book.getSheetByName(ASTRAL_RETENTION.ordersTab);
    const intakes = book.getSheetByName(ASTRAL_RETENTION.intakeTab);
    if (!orders || !intakes) throw new Error('Order Register tabs missing');
    retentionRequireHeaders_(orders, intakes);

    const now = clock || new Date();
    const cutoff = retentionCutoff_(now);
    const orderCount = Math.max(0, orders.getLastRow() - 1);
    if (!orderCount) return stats;
    const orderValues = orders.getRange(2, 1, orderCount, 31).getValues();

    const intakeCount = Math.max(0, intakes.getLastRow() - 1);
    const ids = intakeCount
      ? intakes.getRange(2, 1, intakeCount, 1).getValues() : [];
    const intakeRows = new Map();
    ids.forEach((a, i) => {
      const id = String(a[0] || '').trim();
      if (id) {
        const found = intakeRows.get(id) || [];
        found.push(i + 2);
        intakeRows.set(id, found);
      }
    });

    const folder = props.getProperty(ASTRAL_RETENTION.folderProperty) || '';
    for (let i = 0; i < orderValues.length; i++) {
      const values = orderValues[i], col = ASTRAL_RETENTION.orderCol;
      const orderId = String(values[col.orderId] || '').trim();
      const delivery = retentionAsDate_(values[col.deliveredAt]);
      const fulfill = String(values[col.fulfillmentStatus] || '').trim().toLowerCase();
      const paid = String(values[col.paymentStatus] || '').trim().toLowerCase();
      const note = String(values[col.notes] || '').trim();

      // Fail closed: no demo entries, unpaid orders, uncompleted work, missing
      // timestamps, or previously purged rows.
      if (!orderId || paid !== 'paid' ||
          !['delivered', 'completed'].includes(fulfill) ||
          !delivery || delivery.getUTCFullYear() < ASTRAL_RETENTION.minYear ||
          delivery > cutoff ||
          note.startsWith(ASTRAL_RETENTION.completedMarker)) {
        stats.skipped++;
        continue;
      }

      stats.eligible++;
      if (dryRun) continue;
      const row = i + 2;
      let marker = '';
      try {
        const reportUrl = retentionReadReportUrl_(orders, row, values[col.reportUrl]);
        if (reportUrl) {
          const id = retentionReportId_(reportUrl);
          marker = retentionDeleteReport_(id, folder, props);
        }
        // Clear only personal fields; keep order ID, paid amount, payment
        // reference, original delivery timestamp and terms-acceptance record.
        orders.getRange(row, 8, 1, 2).clearContent();     // H:I name/email
        orders.getRange(row, 18, 1, 9).clearContent();    // R:Z birth/question/intake ID
        orders.getRange(row, 28, 1, 1).clearContent();    // AB report URL
        orders.getRange(row, 30, 1, 2).clearContent();    // AD:AE assignee/notes
        for (const responseRow of intakeRows.get(orderId) || []) {
          intakes.getRange(responseRow, 2, 1, 17).clearContent(); // B:R
        }
        orders.getRange(row, 31).setValue(
          ASTRAL_RETENTION.completedMarker + now.toISOString().slice(0, 10));
        if (marker) props.deleteProperty(marker);
        stats.purged++;
      } catch (_) {
        // Do not log names, answers, IDs or report URLs. Retain the row for retry.
        stats.errors++;
      }
    }
    return stats;
  } finally {
    lock.releaseLock();
  }
}

/** Safe preview: logs counts only, never changes Google Drive or Sheet cells. */
function previewRetentionCleanup() {
  const result = retentionSweep_(true);
  console.log(JSON.stringify(result));
  return result;
}

/** Called by the authorized owner-installed daily time trigger. */
function runRetentionCleanup() {
  const result = retentionSweep_(false);
  console.log(JSON.stringify(result));
  return result;
}

/** One-time setup after enabling the script properties and testing a preview. */
function installDailyRetentionTrigger() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(ASTRAL_RETENTION.enabledProperty) !== 'true') {
    throw new Error('Enable ASTRAL_RETENTION_ENABLED first');
  }
  const folder = props.getProperty(ASTRAL_RETENTION.folderProperty) || '';
  if (!/^[A-Za-z0-9_-]{20,}$/.test(folder)) {
    throw new Error('Specify the dedicated reports folder ID');
  }
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === 'runRetentionCleanup') {
      return 'Daily trigger already installed';
    }
  }
  ScriptApp.newTrigger('runRetentionCleanup').timeBased().everyDays(1)
    .atHour(5).inTimezone('America/Chicago').create();
  return 'Daily retention trigger installed';
}
