import PDFDocument from 'pdfkit';
import { toCsv, type CsvCell } from '../../lib/csv.js';
import { formatLocal } from '../../lib/time.js';
import type { ProofData } from './reports.service.js';

/** `Room 101` → `room-101` (file names). */
export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'room'
  );
}

export function proofFileName(data: Pick<ProofData, 'room' | 'from' | 'to'>, format: 'csv' | 'pdf'): string {
  return `proof_${slug(data.room.name)}_${data.from}_${data.to}.${format}`;
}

function checklistCounts(checklist: ProofData['scans'][number]['checklist']): { done: number | null; total: number | null } {
  if (!checklist) return { done: null, total: null };
  return { done: checklist.filter((item) => item.checked).length, total: checklist.length };
}

/**
 * CSV: the scans, then the missed occurrences, then the audit chain anchor (head id and hash),
 * so a later rewrite of history contradicts this file (AUDIT_LOG_DESIGN §7).
 */
export function renderProofCsv(data: ProofData): string {
  const rows: CsvCell[][] = [
    [
      'scan_id', 'room', 'floor', 'staff_name', 'staff_email', 'scanned_at_utc', 'scanned_at_local', 'synced_at_utc',
      'within_window', 'checklist_completed', 'checklist_total', 'photo', 'audit_entry_id', 'audit_hash',
    ],
  ];
  for (const scan of data.scans) {
    const counts = checklistCounts(scan.checklist);
    rows.push([
      scan.id,
      scan.room.name,
      scan.room.floor,
      scan.user.name,
      scan.staffEmail,
      new Date(scan.scannedAt).toISOString(),
      formatLocal(scan.scannedAt, data.timezone),
      new Date(scan.syncedAt).toISOString(),
      scan.withinWindow ? 'yes' : 'no',
      counts.done,
      counts.total,
      scan.photoPath ? 'yes' : 'no',
      scan.auditId,
      scan.auditHash,
    ]);
  }

  rows.push([], ['missed_occurrences'], ['date', 'window', 'assigned_staff', 'status']);
  for (const missed of data.missed) rows.push([missed.date, missed.window, missed.assignedStaff, missed.status]);

  rows.push(
    [],
    ['audit_chain'],
    ['valid', data.verification.valid ? 'yes' : 'no'],
    ['checked_entries', data.verification.checkedEntries],
    ['head_id', data.verification.headId],
    ['head_hash', data.verification.headHash],
    ['reason', data.verification.reason],
    ['verified_at', data.verification.verifiedAt],
    ['generated_at', data.generatedAt],
    ['generated_by', data.generatedBy],
    ['period', `${data.from} to ${data.to} (${data.timezone})`],
  );
  return toCsv(rows);
}

/** PDF: header, summary, scans table, missed table, chain verification footer. No embedded photos (D-27). */
export function renderProofPdf(data: ProofData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      info: { Title: `Cleaning proof — ${data.room.name}`, Author: 'Cleaning Plan Manager' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottom = (): number => doc.page.height - doc.page.margins.bottom - 20;

    const table = (headers: string[], widths: number[], rows: string[][]): void => {
      const drawRow = (cells: string[], bold: boolean): void => {
        if (doc.y > bottom()) doc.addPage();
        const y = doc.y;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
        let x = left;
        let tallest = 0;
        cells.forEach((cell, index) => {
          const columnWidth = widths[index] ?? 60;
          const height = doc.heightOfString(cell, { width: columnWidth - 4 });
          doc.text(cell, x + 2, y, { width: columnWidth - 4 });
          tallest = Math.max(tallest, height);
          x += columnWidth;
        });
        doc.y = y + tallest + 4;
        doc.moveTo(left, doc.y - 2).lineTo(left + width, doc.y - 2).strokeColor('#dddddd').stroke();
      };
      drawRow(headers, true);
      for (const row of rows) drawRow(row, false);
      doc.moveDown(0.5);
    };

    doc.font('Helvetica-Bold').fontSize(16).text('Cleaning proof');
    doc.font('Helvetica').fontSize(10).moveDown(0.3);
    doc.text(`Room: ${data.room.name} (floor ${data.room.floor})`);
    doc.text(`Period: ${data.from} to ${data.to} (${data.timezone})`);
    doc.text(`Generated: ${formatLocal(data.generatedAt, data.timezone)} by ${data.generatedBy}`);
    doc.moveDown(0.6);

    doc.font('Helvetica-Bold').fontSize(11).text('Summary');
    doc.font('Helvetica').fontSize(10);
    doc.text(`Scheduled: ${data.occurrences.scheduled}    Done: ${data.occurrences.done}    Missed or overdue: ${data.occurrences.missed}    Scans: ${data.scans.length}`);
    doc.moveDown(0.6);

    doc.font('Helvetica-Bold').fontSize(11).text('Scans');
    doc.moveDown(0.2);
    table(
      ['Scanned (local)', 'Staff', 'In window', 'Checklist', 'Photo', 'Audit #', 'Scan id'],
      [80, 95, 48, 50, 36, 42, width - 351],
      data.scans.map((scan) => {
        const counts = checklistCounts(scan.checklist);
        return [
          formatLocal(scan.scannedAt, data.timezone),
          scan.user.name,
          scan.withinWindow ? 'yes' : 'no',
          counts.total === null ? '-' : `${counts.done ?? 0}/${counts.total}`,
          scan.photoPath ? 'yes' : 'no',
          scan.auditId === null ? '-' : String(scan.auditId),
          scan.id,
        ];
      }),
    );

    doc.font('Helvetica-Bold').fontSize(11).text('Missed and overdue occurrences');
    doc.moveDown(0.2);
    if (data.missed.length === 0) {
      doc.font('Helvetica').fontSize(9).text('None in this period.').moveDown(0.5);
    } else {
      table(['Date', 'Window', 'Assigned staff', 'Status'], [80, 80, 160, width - 320], data.missed.map((row) => [row.date, row.window, row.assignedStaff, row.status]));
    }

    if (doc.y > bottom() - 60) doc.addPage();
    doc.font('Helvetica-Bold').fontSize(11).text('Audit chain');
    doc.font('Helvetica').fontSize(9);
    doc.text(
      `Verification: ${data.verification.valid ? 'valid' : `BROKEN (${data.verification.reason ?? 'unknown'} at entry ${String(data.verification.firstInvalidId)})`}` +
        `, ${data.verification.checkedEntries} entries checked at ${data.verification.verifiedAt}`,
    );
    doc.text(`Head entry: ${String(data.verification.headId)}   Head hash: ${data.verification.headHash ?? '-'}`);
    doc.text('The chain is tamper-evident, not tamper-proof. Keep this document: a later rewrite of history would no longer match this head hash.');

    doc.end();
  });
}
