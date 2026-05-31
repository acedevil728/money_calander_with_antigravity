import { db } from './db.js';
import { logger } from './logger.js';

// Helper to get Date object capped at end of month if day is invalid for that month
export function getActualDate(year, month, day) {
  // month is 1-indexed (1-12)
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1) {
    return new Date(year, month, 0); // Last day of the month
  }
  return date;
}

// Helper to format Date to YYYY-MM-DD
export function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Calculates the card billing and current usage periods based on target date.
 */
export function getCardBillingCycle(card, currentDate) {
  const Y = currentDate.getFullYear();
  const M = currentDate.getMonth() + 1;
  const d = currentDate.getDate();
  const C = card.closing_day;
  const P = card.payment_day;

  let billingStart, billingEnd, currentStart, currentEnd;
  let billingMonthStr;

  if (d <= C) {
    // Case 1: Before or on closing day
    // Billing Cycle: (M-1) C + 1  to  M C
    billingStart = getActualDate(Y, M - 1, C + 1);
    billingEnd = currentDate; // Up to today

    currentStart = getActualDate(Y, M - 1, C + 1);
    currentEnd = currentDate;

    const pm = M;
    const py = Y;
    billingMonthStr = `${py}-${String(pm).padStart(2, '0')}`;
  } else if (d <= P) {
    // Case 2: Between closing day and payment day
    // Billing Cycle is frozen: (M-1) C + 1  to  M C
    billingStart = getActualDate(Y, M - 1, C + 1);
    billingEnd = getActualDate(Y, M, C);

    // Current usage is for the next cycle: M C + 1 to today
    currentStart = getActualDate(Y, M, C + 1);
    currentEnd = currentDate;

    const pm = M;
    const py = Y;
    billingMonthStr = `${py}-${String(pm).padStart(2, '0')}`;
  } else {
    // Case 3: After payment day
    // We look at next month's billing cycle: M C + 1 to (M+1) C
    billingStart = getActualDate(Y, M, C + 1);
    billingEnd = currentDate; // Up to today

    currentStart = getActualDate(Y, M, C + 1);
    currentEnd = currentDate;

    const pm = M === 12 ? 1 : M + 1;
    const py = M === 12 ? Y + 1 : Y;
    billingMonthStr = `${py}-${String(pm).padStart(2, '0')}`;
  }

  return {
    billingStartStr: formatDate(billingStart),
    billingEndStr: formatDate(billingEnd),
    currentStartStr: formatDate(currentStart),
    currentEndStr: formatDate(currentEnd),
    billingMonthStr,
  };
}

/**
 * Returns the first billing month for a transaction date
 */
export function getTransactionFirstBillingMonth(txDateStr, closingDay) {
  const parts = txDateStr.split('-');
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);

  if (d <= closingDay) {
    return { y, m };
  } else {
    if (m === 12) {
      return { y: y + 1, m: 1 };
    } else {
      return { y, m: m + 1 };
    }
  }
}

/**
 * Calculates the amount contributed by a single transaction to a target billing month.
 */
export function calculateInstallmentContribution(tx, targetMonthStr, closingDay) {
  const firstBM = getTransactionFirstBillingMonth(tx.date, closingDay);
  const parts = targetMonthStr.split('-');
  const ty = parseInt(parts[0], 10);
  const tm = parseInt(parts[1], 10);

  const diff = (ty - firstBM.y) * 12 + (tm - firstBM.m);

  if (diff >= 0 && diff < tx.installment_months) {
    const totalAmount = tx.amount;
    const instMonths = tx.installment_months;
    const baseSplit = Math.floor(totalAmount / instMonths);
    const remainder = totalAmount % instMonths;

    if (diff === 0) {
      return baseSplit + remainder;
    } else {
      return baseSplit;
    }
  }

  return 0;
}

/**
 * Dynamically synchronize all fixed expenses for a given KST date.
 */
export async function syncFixedExpenses(currentDate) {
  logger.debug('Starting Fixed Expenses Synchronization...', { currentDate: formatDate(currentDate) });

  const fixedExpenses = await db.all('SELECT * FROM fixed_expenses');

  for (const fe of fixedExpenses) {
    const startParts = fe.start_date.split('-');
    const startY = parseInt(startParts[0], 10);
    const startM = parseInt(startParts[1], 10);

    const currentY = currentDate.getFullYear();
    const currentM = currentDate.getMonth() + 1;

    // Calculate valid range of months: from start_date month to current month
    const monthsToCheck = [];
    let loopY = startY;
    let loopM = startM;

    while (loopY < currentY || (loopY === currentY && loopM <= currentM)) {
      monthsToCheck.push({ y: loopY, m: loopM });
      if (loopM === 12) {
        loopY += 1;
        loopM = 1;
      } else {
        loopM += 1;
      }
    }

    const validMonths = new Set();
    const expectedDates = {}; // monthKey -> dateStr

    for (const month of monthsToCheck) {
      const expectedDate = getActualDate(month.y, month.m, fe.payment_day);
      const dateStr = formatDate(expectedDate);

      // Check conditions:
      // 1. Payment date >= start_date
      // 2. Payment date <= end_date (if end_date set)
      // 3. Payment date <= currentDate
      const isAfterOrEqualStart = dateStr >= fe.start_date;
      const isBeforeOrEqualEnd = !fe.end_date || dateStr <= fe.end_date;
      const isBeforeOrEqualCurrent = dateStr <= formatDate(currentDate);

      if (isAfterOrEqualStart && isBeforeOrEqualEnd && isBeforeOrEqualCurrent) {
        const monthKey = `${month.y}-${String(month.m).padStart(2, '0')}`;
        validMonths.add(monthKey);
        expectedDates[monthKey] = dateStr;
      }
    }

    // Get existing entries for this fixed expense
    const existingEntries = await db.all(
      'SELECT *, strftime("%Y-%m", date) as month FROM entries WHERE fixed_expense_id = ?',
      [fe.id]
    );

    const existingMonthsMap = {};
    for (const entry of existingEntries) {
      existingMonthsMap[entry.month] = entry;
    }

    // 1. Insert or update valid months
    for (const monthKey of validMonths) {
      const expectedDateStr = expectedDates[monthKey];
      const existing = existingMonthsMap[monthKey];

      if (existing) {
        // Update existing entry if values differ
        if (
          existing.date !== expectedDateStr ||
          existing.amount !== fe.amount ||
          existing.description !== fe.description ||
          existing.large !== fe.large ||
          existing.small !== fe.small
        ) {
          logger.info(`Updating fixed expense entry for month ${monthKey}`, { id: existing.id });
          await db.run(
            `UPDATE entries 
             SET date = ?, amount = ?, description = ?, large = ?, small = ? 
             WHERE id = ?`,
            [expectedDateStr, fe.amount, fe.description, fe.large, fe.small, existing.id]
          );
        }
      } else {
        // Insert new entry
        logger.info(`Generating new fixed expense entry for month ${monthKey}`, { fixed_expense_id: fe.id });
        await db.run(
          `INSERT INTO entries (date, type, large, small, description, amount, is_card, card_id, installment_months, fixed_expense_id) 
           VALUES (?, 'expense', ?, ?, ?, ?, 0, NULL, 1, ?)`,
          [expectedDateStr, fe.large, fe.small, fe.description, fe.amount, fe.id]
        );
      }
    }

    // 2. Delete entries that are no longer valid (e.g. because start_date/end_date changed)
    for (const entry of existingEntries) {
      if (!validMonths.has(entry.month)) {
        logger.info(`Deleting invalid fixed expense entry for month ${entry.month}`, { id: entry.id });
        await db.run('DELETE FROM entries WHERE id = ?', [entry.id]);
      }
    }
  }

  logger.debug('Fixed Expenses Synchronization completed.');
}
