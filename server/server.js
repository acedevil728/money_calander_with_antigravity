import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import { db, initDb } from './db.js';
import { logger } from './logger.js';
import {
  getCardBillingCycle,
  calculateInstallmentContribution,
  syncFixedExpenses,
  formatDate
} from './business.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Trigger Fixed Expense Sync on requests if the date changed
let lastSyncDateStr = '';
app.use(async (req, res, next) => {
  // Only sync for API routes
  if (req.path.startsWith('/api')) {
    const todayStr = formatDate(new Date());
    if (lastSyncDateStr !== todayStr) {
      try {
        await syncFixedExpenses(new Date());
        lastSyncDateStr = todayStr;
        logger.info('Auto-synchronized fixed expenses for today', { date: todayStr });
      } catch (err) {
        logger.error('Failed to auto-sync fixed expenses in middleware', { error: err.message });
      }
    }
  }
  next();
});

// --- HELPER: Validate Category Hierarchy ---
async function validateCategory(type, large, small) {
  const row = await db.get(
    'SELECT * FROM categories WHERE type = ? AND large = ? AND small = ?',
    [type, large, small]
  );
  return !!row;
}

// ==========================================
// 1. SETTINGS & LOGS API
// ==========================================
app.get('/api/settings', async (req, res) => {
  try {
    const rows = await db.all('SELECT * FROM settings');
    const settings = {};
    rows.forEach(r => { settings[r.key] = r.value; });
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings', async (req, res) => {
  const { key, value } = req.body;
  try {
    await db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
    if (key === 'log_level') {
      logger.setLogLevel(value);
    }
    logger.info(`Setting updated: ${key} = ${value}`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/logs', async (req, res) => {
  try {
    const rows = await db.all('SELECT * FROM logs ORDER BY id DESC LIMIT 500');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/logs/clear', async (req, res) => {
  try {
    await db.run('DELETE FROM logs');
    logger.info('System logs cleared');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/reset', async (req, res) => {
  try {
    logger.warn('Database reset triggered by user request');
    await db.run('PRAGMA foreign_keys = OFF;');
    await db.run('DROP TABLE IF EXISTS entries');
    await db.run('DROP TABLE IF EXISTS savings');
    await db.run('DROP TABLE IF EXISTS fixed_expenses');
    await db.run('DROP TABLE IF EXISTS cards');
    await db.run('DROP TABLE IF EXISTS categories');
    await db.run('DROP TABLE IF EXISTS settings');
    await db.run('DROP TABLE IF EXISTS logs');
    await db.run('PRAGMA foreign_keys = ON;');

    // Re-initialize database schema, default configurations and seeding categories
    await initDb();

    logger.info('Database has been successfully reset to initial state');
    res.json({ success: true, message: '데이터베이스가 성공적으로 초기화되었습니다.' });
  } catch (err) {
    logger.error('Failed to reset database', { error: err.message });
    res.status(500).json({ error: '데이터베이스 초기화 중 오류가 발생했습니다: ' + err.message });
  }
});

// ==========================================
// 2. CATEGORIES API
// ==========================================
app.get('/api/categories', async (req, res) => {
  try {
    const rows = await db.all('SELECT * FROM categories ORDER BY type, large, small');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/categories', async (req, res) => {
  const { type, large, small } = req.body;
  if (!type || !large || !small) {
    return res.status(400).json({ error: '입출금 구분, 대분류, 소분류는 필수 항목입니다.' });
  }
  try {
    const existing = await validateCategory(type, large, small);
    if (existing) {
      return res.status(400).json({ error: '이미 존재하는 카테고리 구조입니다.' });
    }
    await db.run(
      'INSERT INTO categories (type, large, small) VALUES (?, ?, ?)',
      [type, large, small]
    );
    logger.info(`New category added: ${type} ➔ ${large} ➔ ${small}`);
    res.status(201).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/categories/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const cat = await db.get('SELECT * FROM categories WHERE id = ?', [id]);
    if (!cat) {
      return res.status(404).json({ error: '카테고리를 찾을 수 없습니다.' });
    }
    // Check if in use in entries
    const inUse = await db.get(
      'SELECT COUNT(*) as count FROM entries WHERE type = ? AND large = ? AND small = ?',
      [cat.type, cat.large, cat.small]
    );
    if (inUse.count > 0) {
      return res.status(400).json({ error: '이 카테고리를 사용하는 입출금 내역이 존재하여 삭제할 수 없습니다.' });
    }
    await db.run('DELETE FROM categories WHERE id = ?', [id]);
    logger.info(`Category deleted: ${cat.type} ➔ ${cat.large} ➔ ${cat.small}`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 3. CARDS API
// ==========================================
app.get('/api/cards', async (req, res) => {
  try {
    const cards = await db.all('SELECT * FROM cards ORDER BY name');
    const today = new Date();
    
    // Enrich cards with real-time billing calculations
    const enrichedCards = [];
    for (const card of cards) {
      const cycle = getCardBillingCycle(card, today);
      
      // Calculate currentUsage: sum of all transactions made in currentStartStr ~ currentEndStr
      const currentUsageRow = await db.get(
        `SELECT SUM(amount) as sum FROM entries 
         WHERE is_card = 1 AND card_id = ? AND date BETWEEN ? AND ?`,
        [card.id, cycle.currentStartStr, cycle.currentEndStr]
      );
      const currentUsage = currentUsageRow.sum || 0;

      // Calculate thisMonthBill: including installment slices
      // We look at all transactions made ON OR BEFORE the billingEndStr
      const cardTxs = await db.all(
        `SELECT * FROM entries 
         WHERE is_card = 1 AND card_id = ? AND date <= ?`,
        [card.id, cycle.billingEndStr]
      );

      let thisMonthBill = 0;
      for (const tx of cardTxs) {
        thisMonthBill += calculateInstallmentContribution(tx, cycle.billingMonthStr, card.closing_day);
      }

      enrichedCards.push({
        ...card,
        currentUsage,
        thisMonthBill,
        billingPeriodStart: cycle.billingStartStr,
        billingPeriodEnd: cycle.billingEndStr,
        currentPeriodStart: cycle.currentStartStr,
        currentPeriodEnd: cycle.currentEndStr,
        billingMonth: cycle.billingMonthStr
      });
    }

    res.json(enrichedCards);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cards', async (req, res) => {
  const { name, closing_day, payment_day } = req.body;
  if (!name || !closing_day || !payment_day) {
    return res.status(400).json({ error: '카드명, 마감일, 출금일은 필수 항목입니다.' });
  }
  if (closing_day >= payment_day) {
    return res.status(400).json({ error: '마감일은 항상 출금일보다 앞서야 합니다.' });
  }
  try {
    const result = await db.run(
      'INSERT INTO cards (name, closing_day, payment_day) VALUES (?, ?, ?)',
      [name, closing_day, payment_day]
    );
    logger.info(`New card registered: ${name} (마감일: ${closing_day}일, 출금일: ${payment_day}일)`);
    res.status(201).json({ id: result.id, name, closing_day, payment_day });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/cards/:id', async (req, res) => {
  const { id } = req.params;
  const { name, closing_day, payment_day } = req.body;
  if (!name || !closing_day || !payment_day) {
    return res.status(400).json({ error: '카드명, 마감일, 출금일은 필수 항목입니다.' });
  }
  if (closing_day >= payment_day) {
    return res.status(400).json({ error: '마감일은 항상 출금일보다 앞서야 합니다.' });
  }
  try {
    const card = await db.get('SELECT * FROM cards WHERE id = ?', [id]);
    if (!card) {
      return res.status(404).json({ error: '카드를 찾을 수 없습니다.' });
    }
    await db.run(
      'UPDATE cards SET name = ?, closing_day = ?, payment_day = ? WHERE id = ?',
      [name, closing_day, payment_day, id]
    );
    logger.info(`Card updated: ${name} (ID: ${id})`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Card deletion is blocked by policy
app.delete('/api/cards/:id', (req, res) => {
  res.status(403).json({ error: '규칙 정책상 카드는 삭제할 수 없습니다.' });
});

// ==========================================
// 4. ENTRIES (INCOME/EXPENSE) API
// ==========================================
app.get('/api/entries', async (req, res) => {
  const { start_date, end_date } = req.query;
  try {
    let query = `
      SELECT e.*, c.name as card_name 
      FROM entries e
      LEFT JOIN cards c ON e.card_id = c.id
    `;
    const params = [];

    if (start_date && end_date) {
      query += ' WHERE e.date BETWEEN ? AND ?';
      params.push(start_date, end_date);
    } else if (start_date) {
      query += ' WHERE e.date >= ?';
      params.push(start_date);
    } else if (end_date) {
      query += ' WHERE e.date <= ?';
      params.push(end_date);
    }

    query += ' ORDER BY e.date DESC, e.id DESC';
    const rows = await db.all(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/entries', async (req, res) => {
  const {
    date,
    type,
    large,
    small,
    description,
    amount,
    is_card,
    card_id,
    installment_months
  } = req.body;

  // Basic Validation
  if (!date || !type || !large || !small || amount === undefined) {
    return res.status(400).json({ error: '날짜, 입출금구분, 대/소분류, 금액은 필수 항목입니다.' });
  }
  if (amount <= 0) {
    return res.status(400).json({ error: '금액은 양수(0보다 큰 값)만 입력 가능합니다.' });
  }

  // Hierarchy validation
  const isValidCategory = await validateCategory(type, large, small);
  if (!isValidCategory) {
    logger.warn('Blocked invalid category hierarchy entry attempt', { type, large, small });
    return res.status(400).json({ error: '선택한 카테고리 구조가 유효하지 않습니다. 상위 분류에 종속된 하위 분류만 선택할 수 있습니다.' });
  }

  try {
    const isCardVal = is_card ? 1 : 0;
    const cardIdVal = isCardVal ? card_id : null;
    const instMonthsVal = isCardVal ? (installment_months || 1) : 1;

    const result = await db.run(
      `INSERT INTO entries (date, type, large, small, description, amount, is_card, card_id, installment_months) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [date, type, large, small, description, amount, isCardVal, cardIdVal, instMonthsVal]
    );

    logger.info(`Entry added: [${type.toUpperCase()}] ${large} > ${small} - ${amount}원 (ID: ${result.id})`);
    res.status(201).json({ id: result.id, success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/entries/bulk', async (req, res) => {
  const { entries } = req.body;
  if (!entries || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: '등록할 내역 목록이 유효하지 않습니다.' });
  }

  // 1. Validation
  for (const entry of entries) {
    const { date, type, large, small, amount } = entry;
    if (!date || !type || !large || !small || amount === undefined) {
      return res.status(400).json({ error: '날짜, 입출금구분, 대/소분류, 금액은 필수 항목입니다.' });
    }
    if (amount <= 0) {
      return res.status(400).json({ error: '금액은 양수(0보다 큰 값)만 입력 가능합니다.' });
    }
    const isValidCategory = await validateCategory(type, large, small);
    if (!isValidCategory) {
      logger.warn('Blocked invalid category in bulk entry attempt', { type, large, small });
      return res.status(400).json({ error: `선택한 카테고리 구조가 유효하지 않습니다: ${large} > ${small}` });
    }
  }

  // 2. Insert with transaction
  try {
    await db.run('BEGIN TRANSACTION');
    for (const entry of entries) {
      const {
        date,
        type,
        large,
        small,
        description,
        amount,
        is_card,
        card_id,
        installment_months
      } = entry;

      const isCardVal = is_card ? 1 : 0;
      const cardIdVal = isCardVal ? card_id : null;
      const instMonthsVal = isCardVal ? (installment_months || 1) : 1;

      await db.run(
        `INSERT INTO entries (date, type, large, small, description, amount, is_card, card_id, installment_months) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [date, type, large, small, description, amount, isCardVal, cardIdVal, instMonthsVal]
      );
    }
    await db.run('COMMIT');
    logger.info(`Bulk entries added: ${entries.length} items`);
    res.status(201).json({ success: true, count: entries.length });
  } catch (err) {
    try {
      await db.run('ROLLBACK');
    } catch (rbErr) {
      logger.error('Failed to rollback bulk entries transaction', { error: rbErr.message });
    }
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/entries/:id', async (req, res) => {
  const { id } = req.params;
  const {
    date,
    type,
    large,
    small,
    description,
    amount,
    is_card,
    card_id,
    installment_months
  } = req.body;

  if (!date || !type || !large || !small || amount === undefined) {
    return res.status(400).json({ error: '날짜, 입출금구분, 대/소분류, 금액은 필수 항목입니다.' });
  }
  if (amount <= 0) {
    return res.status(400).json({ error: '금액은 양수만 입력 가능합니다.' });
  }

  const isValidCategory = await validateCategory(type, large, small);
  if (!isValidCategory) {
    logger.warn('Blocked invalid category update attempt', { type, large, small });
    return res.status(400).json({ error: '카테고리 구조가 올바르지 않습니다.' });
  }

  try {
    const entry = await db.get('SELECT * FROM entries WHERE id = ?', [id]);
    if (!entry) {
      return res.status(404).json({ error: '내역을 찾을 수 없습니다.' });
    }

    const isCardVal = is_card ? 1 : 0;
    const cardIdVal = isCardVal ? card_id : null;
    const instMonthsVal = isCardVal ? (installment_months || 1) : 1;

    await db.run(
      `UPDATE entries 
       SET date = ?, type = ?, large = ?, small = ?, description = ?, amount = ?, is_card = ?, card_id = ?, installment_months = ? 
       WHERE id = ?`,
      [date, type, large, small, description, amount, isCardVal, cardIdVal, instMonthsVal, id]
    );

    logger.info(`Entry updated: ID ${id} (${amount}원)`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/entries/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const entry = await db.get('SELECT * FROM entries WHERE id = ?', [id]);
    if (!entry) {
      return res.status(404).json({ error: '내역을 찾을 수 없습니다.' });
    }
    await db.run('DELETE FROM entries WHERE id = ?', [id]);
    logger.info(`Entry deleted: ID ${id} (${entry.amount}원, ${entry.description})`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 5. FIXED EXPENSES API
// ==========================================
app.get('/api/fixed-expenses', async (req, res) => {
  try {
    const rows = await db.all('SELECT * FROM fixed_expenses ORDER BY start_date DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/fixed-expenses', async (req, res) => {
  const { large, small, description, amount, start_date, end_date, payment_day } = req.body;

  if (!large || !small || amount === undefined || !start_date || payment_day === undefined) {
    return res.status(400).json({ error: '카테고리, 내용, 금액, 시작일, 지출날짜(일)는 필수 항목입니다.' });
  }
  if (amount <= 0) {
    return res.status(400).json({ error: '금액은 양수여야 합니다.' });
  }
  if (payment_day < 1 || payment_day > 31) {
    return res.status(400).json({ error: '지출날짜는 1일부터 31일까지여야 합니다.' });
  }

  const isValidCategory = await validateCategory('expense', large, small);
  if (!isValidCategory) {
    return res.status(400).json({ error: '카테고리가 유효하지 않습니다.' });
  }

  try {
    const result = await db.run(
      `INSERT INTO fixed_expenses (large, small, description, amount, start_date, end_date, payment_day) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [large, small, description, amount, start_date, end_date || null, payment_day]
    );

    logger.info(`Fixed expense added: ${description} (${amount}원, 매월 ${payment_day}일, ID: ${result.id})`);
    
    // Retroactively sync immediately
    await syncFixedExpenses(new Date());

    res.status(201).json({ id: result.id, success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/fixed-expenses/:id', async (req, res) => {
  const { id } = req.params;
  const { large, small, description, amount, start_date, end_date, payment_day } = req.body;

  if (!large || !small || amount === undefined || !start_date || payment_day === undefined) {
    return res.status(400).json({ error: '카테고리, 내용, 금액, 시작일, 지출날짜(일)는 필수 항목입니다.' });
  }
  if (amount <= 0) {
    return res.status(400).json({ error: '금액은 양수여야 합니다.' });
  }
  if (payment_day < 1 || payment_day > 31) {
    return res.status(400).json({ error: '지출날짜는 1일부터 31일까지여야 합니다.' });
  }

  const isValidCategory = await validateCategory('expense', large, small);
  if (!isValidCategory) {
    return res.status(400).json({ error: '카테고리가 유효하지 않습니다.' });
  }

  try {
    const fe = await db.get('SELECT * FROM fixed_expenses WHERE id = ?', [id]);
    if (!fe) {
      return res.status(404).json({ error: '고정 지출을 찾을 수 없습니다.' });
    }

    await db.run(
      `UPDATE fixed_expenses 
       SET large = ?, small = ?, description = ?, amount = ?, start_date = ?, end_date = ?, payment_day = ? 
       WHERE id = ?`,
      [large, small, description, amount, start_date, end_date || null, payment_day, id]
    );

    logger.info(`Fixed expense updated: ID ${id} (${description})`);

    // Sync generated entries
    await syncFixedExpenses(new Date());

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/fixed-expenses/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const fe = await db.get('SELECT * FROM fixed_expenses WHERE id = ?', [id]);
    if (!fe) {
      return res.status(404).json({ error: '고정 지출을 찾을 수 없습니다.' });
    }

    // Delete associated entries as per requirements:
    // "고정 지출 리스트에서 특정 항목 삭제 시 ➔ 기존에 자동 생성되었던 해당 소비 내역도 전부 자동 삭제됩니다."
    await db.run('DELETE FROM entries WHERE fixed_expense_id = ?', [id]);
    await db.run('DELETE FROM fixed_expenses WHERE id = ?', [id]);

    logger.info(`Fixed expense deleted: ID ${id}. All generated entries were also deleted.`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 6. SAVINGS (DEPOSITS/SAVINGS) API
// ==========================================
app.get('/api/savings', async (req, res) => {
  try {
    const rows = await db.all('SELECT * FROM savings ORDER BY status ASC, start_date DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/savings', async (req, res) => {
  const { type, name, amount, interest_rate, period_months, start_date, exclude_total, status, initial_balance, payment_day } = req.body;

  if (!type || !name || amount === undefined || interest_rate === undefined || !period_months || !start_date) {
    return res.status(400).json({ error: '구분, 상품명, 금액, 이율, 기간, 시작일은 필수 항목입니다.' });
  }
  if (amount <= 0 || interest_rate < 0 || period_months <= 0) {
    return res.status(400).json({ error: '올바른 금액, 이율, 기간을 입력해 주세요.' });
  }

  const resolvedInitialBalance = (initial_balance !== undefined && initial_balance !== null && initial_balance !== '') ? parseInt(String(initial_balance).replace(/,/g, ''), 10) : 0;
  if (isNaN(resolvedInitialBalance) || resolvedInitialBalance < 0) {
    return res.status(400).json({ error: '올바른 초기금을 입력해 주세요.' });
  }

  let resolvedPaymentDay = (payment_day !== undefined && payment_day !== null && payment_day !== '') ? parseInt(payment_day, 10) : null;
  if (!resolvedPaymentDay) {
    const parts = start_date.split('-');
    if (parts.length === 3) {
      resolvedPaymentDay = parseInt(parts[2], 10);
    } else {
      resolvedPaymentDay = 1;
    }
  }
  if (isNaN(resolvedPaymentDay) || resolvedPaymentDay < 1 || resolvedPaymentDay > 31) {
    return res.status(400).json({ error: '올바른 납입일(1일 ~ 31일)을 지정해 주세요.' });
  }

  try {
    const result = await db.run(
      `INSERT INTO savings (type, name, amount, interest_rate, period_months, start_date, initial_balance, payment_day, exclude_total, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [type, name, amount, interest_rate, period_months, start_date, resolvedInitialBalance, resolvedPaymentDay, exclude_total ? 1 : 0, status || 'active']
    );

    logger.info(`Savings product registered: ${name} (${type}, ID: ${result.id})`);
    res.status(201).json({ id: result.id, success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/savings/:id', async (req, res) => {
  const { id } = req.params;
  const { type, name, amount, interest_rate, period_months, start_date, exclude_total, status, initial_balance, payment_day } = req.body;

  if (!type || !name || amount === undefined || interest_rate === undefined || !period_months || !start_date) {
    return res.status(400).json({ error: '필수 항목이 누락되었습니다.' });
  }

  const resolvedInitialBalance = (initial_balance !== undefined && initial_balance !== null && initial_balance !== '') ? parseInt(String(initial_balance).replace(/,/g, ''), 10) : 0;
  if (isNaN(resolvedInitialBalance) || resolvedInitialBalance < 0) {
    return res.status(400).json({ error: '올바른 초기금을 입력해 주세요.' });
  }

  let resolvedPaymentDay = (payment_day !== undefined && payment_day !== null && payment_day !== '') ? parseInt(payment_day, 10) : null;
  if (!resolvedPaymentDay) {
    const parts = start_date.split('-');
    if (parts.length === 3) {
      resolvedPaymentDay = parseInt(parts[2], 10);
    } else {
      resolvedPaymentDay = 1;
    }
  }
  if (isNaN(resolvedPaymentDay) || resolvedPaymentDay < 1 || resolvedPaymentDay > 31) {
    return res.status(400).json({ error: '올바른 납입일(1일 ~ 31일)을 지정해 주세요.' });
  }

  try {
    const product = await db.get('SELECT * FROM savings WHERE id = ?', [id]);
    if (!product) {
      return res.status(404).json({ error: '저축 상품을 찾을 수 없습니다.' });
    }

    await db.run(
      `UPDATE savings 
       SET type = ?, name = ?, amount = ?, interest_rate = ?, period_months = ?, start_date = ?, initial_balance = ?, payment_day = ?, exclude_total = ?, status = ? 
       WHERE id = ?`,
      [type, name, amount, interest_rate, period_months, start_date, resolvedInitialBalance, resolvedPaymentDay, exclude_total ? 1 : 0, status, id]
    );

    logger.info(`Savings product updated: ID ${id} (${name}, status: ${status})`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/savings/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const product = await db.get('SELECT * FROM savings WHERE id = ?', [id]);
    if (!product) {
      return res.status(404).json({ error: '저축 상품을 찾을 수 없습니다.' });
    }
    await db.run('DELETE FROM savings WHERE id = ?', [id]);
    logger.info(`Savings product deleted: ID ${id} (${product.name})`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 7. BACKUP / RESTORE API
// ==========================================
app.get('/api/backup', async (req, res) => {
  try {
    logger.info('Preparing data backup JSON...');
    const settings = await db.all('SELECT * FROM settings');
    const categories = await db.all('SELECT * FROM categories');
    const cards = await db.all('SELECT * FROM cards');
    const entries = await db.all('SELECT * FROM entries');
    const fixedExpenses = await db.all('SELECT * FROM fixed_expenses');
    const savings = await db.all('SELECT * FROM savings');

    const backupData = {
      version: '1.0',
      timestamp: new Date().toISOString(),
      data: {
        settings,
        categories,
        cards,
        entries,
        fixed_expenses: fixedExpenses,
        savings
      }
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename=ledger_backup.json');
    res.send(JSON.stringify(backupData, null, 2));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/backup/entries', async (req, res) => {
  try {
    logger.info('Preparing manual entries-only backup CSV...');
    // Query manual entries along with card name
    const entries = await db.all(`
      SELECT e.*, c.name as card_name 
      FROM entries e 
      LEFT JOIN cards c ON e.card_id = c.id 
      WHERE e.fixed_expense_id IS NULL
    `);

    // Prepare CSV contents with BOM for Excel Korean support
    let csvContent = '\uFEFF';
    csvContent += '날짜,구분,대분류,소분류,내역,금액,카드사용여부,카드명,할부개월수\n';

    for (const e of entries) {
      const typeStr = e.type === 'income' ? '입금' : '출금';
      const desc = (e.description || '').replace(/"/g, '""');
      const cardName = e.card_name || '';
      csvContent += `${e.date},${typeStr},${e.large},${e.small},"${desc}",${e.amount},${e.is_card},${cardName},${e.installment_months}\n`;
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=entries_backup.csv');
    res.send(csvContent);
  } catch (err) {
    logger.error('Failed to create manual entries backup CSV', { error: err.message });
    res.status(500).json({ error: err.message });
  }
});


// --- HELPER: Clean UTF-8 BOM ---
function cleanBOM(str) {
  if (typeof str === 'string' && str.startsWith('\uFEFF')) {
    return str.slice(1);
  }
  return str;
}

app.post('/api/restore', async (req, res) => {
  const backupData = req.body;
  if (!backupData || !backupData.data) {
    return res.status(400).json({ error: '잘못된 백업 파일 형식입니다.' });
  }

  const { settings, categories, cards, entries, fixed_expenses, savings } = backupData.data;

  try {
    if (backupData.type === 'manual_entries_only') {
      logger.warn('Restoring only manual entries from backup file...');

      await db.run('PRAGMA foreign_keys = OFF;');

      // Delete only manual entries (where fixed_expense_id is null)
      await db.run('DELETE FROM entries WHERE fixed_expense_id IS NULL');

      // Restored categories mapping and validation to auto-heal
      const currentCategories = await db.all('SELECT type, large, small FROM categories');
      const categorySet = new Set(currentCategories.map(c => `${c.type}-${c.large}-${c.small}`));

      // Get current cards for FK validation
      const currentCards = await db.all('SELECT id FROM cards');
      const cardIds = new Set(currentCards.map(c => c.id));

      if (entries) {
        for (const row of entries) {
          // If the entry has category, ensure it exists in db
          const catKey = `${row.type}-${row.large}-${row.small}`;
          if (!categorySet.has(catKey)) {
            // Seed parent first if not exists
            await db.run(
              'INSERT OR IGNORE INTO categories (type, large, small) VALUES (?, ?, ?)',
              [row.type, row.large, '미분류']
            );
            await db.run(
              'INSERT OR IGNORE INTO categories (type, large, small) VALUES (?, ?, ?)',
              [row.type, row.large, row.small]
            );
            categorySet.add(catKey);
            categorySet.add(`${row.type}-${row.large}-미분류`);
          }

          // Foreign Key safety: check if card_id exists in current database, set to null if not found
          const restoredCardId = (row.card_id && cardIds.has(row.card_id)) ? row.card_id : null;

          // Insert entry (let SQLite auto-generate id to avoid conflict with existing fixed expense entry IDs)
          await db.run(
            `INSERT INTO entries (date, type, large, small, description, amount, is_card, card_id, installment_months, fixed_expense_id) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
            [row.date, row.type, row.large, row.small, row.description, row.amount, row.is_card, restoredCardId, row.installment_months]
          );
        }
      }

      await db.run('PRAGMA foreign_keys = ON;');
      logger.info('Manual entries restored successfully from backup.');

      // Sync fixed expenses to be safe
      await syncFixedExpenses(new Date());

      return res.json({ success: true });
    }

    logger.warn('Restoring ledger database from backup file...');

    // Perform database operations in a strict serialized sequence
    await db.run('PRAGMA foreign_keys = OFF;'); // Temporarily disable FK to allow truncation

    // Truncate tables
    await db.run('DELETE FROM settings');
    await db.run('DELETE FROM categories');
    await db.run('DELETE FROM cards');
    await db.run('DELETE FROM entries');
    await db.run('DELETE FROM fixed_expenses');
    await db.run('DELETE FROM savings');

    // Restore Settings
    if (settings) {
      for (const row of settings) {
        await db.run('INSERT INTO settings (key, value) VALUES (?, ?)', [row.key, row.value]);
      }
    }

    // Restore Categories
    if (categories) {
      for (const row of categories) {
        await db.run(
          'INSERT INTO categories (id, type, large, small) VALUES (?, ?, ?, ?)',
          [row.id, row.type, row.large, row.small]
        );
      }
    }

    // Restore Cards
    if (cards) {
      for (const row of cards) {
        await db.run(
          'INSERT INTO cards (id, name, closing_day, payment_day) VALUES (?, ?, ?, ?)',
          [row.id, row.name, row.closing_day, row.payment_day]
        );
      }
    }

    // Restore Fixed Expenses
    if (fixed_expenses) {
      for (const row of fixed_expenses) {
        await db.run(
          `INSERT INTO fixed_expenses (id, large, small, description, amount, start_date, end_date, payment_day) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [row.id, row.large, row.small, row.description, row.amount, row.start_date, row.end_date, row.payment_day]
        );
      }
    }

    // Restore Entries
    if (entries) {
      for (const row of entries) {
        await db.run(
          `INSERT INTO entries (id, date, type, large, small, description, amount, is_card, card_id, installment_months, fixed_expense_id) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [row.id, row.date, row.type, row.large, row.small, row.description, row.amount, row.is_card, row.card_id, row.installment_months, row.fixed_expense_id]
        );
      }
    }

    // Restore Savings
    if (savings) {
      for (const row of savings) {
        const resInitial = row.initial_balance !== undefined && row.initial_balance !== null ? row.initial_balance : 0;
        let resPaymentDay = row.payment_day !== undefined && row.payment_day !== null ? row.payment_day : null;
        if (!resPaymentDay && row.start_date) {
          const parts = row.start_date.split('-');
          if (parts.length === 3) {
            resPaymentDay = parseInt(parts[2], 10);
          } else {
            resPaymentDay = 1;
          }
        }
        await db.run(
          `INSERT INTO savings (id, type, name, amount, interest_rate, period_months, start_date, initial_balance, payment_day, exclude_total, status) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [row.id, row.type, row.name, row.amount, row.interest_rate, row.period_months, row.start_date, resInitial, resPaymentDay, row.exclude_total, row.status]
        );
      }
    }

    await db.run('PRAGMA foreign_keys = ON;'); // Re-enable FK

    // Update logger level from restored settings
    const logSetting = await db.get("SELECT value FROM settings WHERE key = 'log_level'");
    if (logSetting) {
      logger.setLogLevel(logSetting.value);
    }

    logger.info('Database restored successfully from backup.');
    
    // Sync fixed expenses just to be safe
    await syncFixedExpenses(new Date());

    res.json({ success: true });
  } catch (err) {
    logger.error('Failed to restore database from backup', { error: err.message });
    await db.run('PRAGMA foreign_keys = ON;');
    res.status(500).json({ error: '데이터 복구 중 오류가 발생했습니다: ' + err.message });
  }
});

app.post('/api/restore/csv', async (req, res) => {
  const { csv } = req.body;
  if (!csv) {
    return res.status(400).json({ error: 'CSV 데이터가 누락되었습니다.' });
  }

  try {
    const cleanCsv = cleanBOM(csv);
    const lines = cleanCsv.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length < 2) {
      return res.status(400).json({ error: '헤더와 데이터가 포함된 유효한 CSV 파일이어야 합니다.' });
    }

    // Helper to parse CSV line keeping commas in quotes
    const parseCSVLine = (line) => {
      const result = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result;
    };

    const header = parseCSVLine(lines[0]);
    const requiredColumns = ['날짜', '구분', '대분류', '금액'];
    for (const col of requiredColumns) {
      if (!header.includes(col)) {
        return res.status(400).json({ error: `필수 컬럼 '${col}'이 헤더에 누락되었습니다.` });
      }
    }

    const colIdx = (name) => header.indexOf(name);

    const parsedEntries = [];
    const dbCards = await db.all('SELECT * FROM cards');
    const cardMap = new Map(dbCards.map(c => [c.name, c.id]));

    await db.run('BEGIN TRANSACTION');

    try {
      for (let i = 1; i < lines.length; i++) {
        const row = parseCSVLine(lines[i]);
        
        const dateStr = row[colIdx('날짜')];
        const rawType = row[colIdx('구분')];
        const large = row[colIdx('대분류')];
        const rawAmount = row[colIdx('금액')];

        // Skip completely empty lines
        if (!dateStr && !rawType && !large && !rawAmount) continue;

        // Verify required columns exist
        if (!dateStr || !rawType || !large || !rawAmount) {
          throw new Error(`라인 ${i+1}: 필수 항목(날짜, 구분, 대분류, 금액) 중 누락된 값이 있습니다.`);
        }

        const small = (colIdx('소분류') !== -1 && row[colIdx('소분류')]) || '미분류';
        const description = (colIdx('내역') !== -1 && row[colIdx('내역')]) || '';
        const rawIsCard = (colIdx('카드사용여부') !== -1 && row[colIdx('카드사용여부')]) || '';
        const cardName = (colIdx('카드명') !== -1 && row[colIdx('카드명')]) || '';
        const rawInstallment = (colIdx('할부개월수') !== -1 && row[colIdx('할부개월수')]) || '';

        // Basic conversions
        const amount = parseInt(rawAmount.replace(/,/g, ''), 10);
        if (isNaN(amount) || amount <= 0) {
          throw new Error(`라인 ${i+1}: 금액 '${rawAmount}'이 유효하지 않은 양수입니다.`);
        }

        const type = (rawType === '입금' || rawType === '수입' || rawType === 'income') ? 'income' : 'expense';

        const isCard = (rawIsCard === '1' || rawIsCard === 'true' || rawIsCard === '예' || rawIsCard === 'Y') ? 1 : 0;
        let cardId = null;

        if (isCard && cardName) {
          if (cardMap.has(cardName)) {
            cardId = cardMap.get(cardName);
          } else {
            // Auto register card with default closing/payment days
            const newCardResult = await db.run(
              'INSERT INTO cards (name, closing_day, payment_day) VALUES (?, 15, 25)',
              [cardName]
            );
            cardId = newCardResult.id;
            cardMap.set(cardName, cardId);
            logger.info(`Auto-registered missing card: ${cardName} during CSV restore`);
          }
        }

        const installmentMonths = rawInstallment ? parseInt(rawInstallment, 10) : 1;

        // Auto register missing category hierarchy
        const isValidCat = await validateCategory(type, large, small);
        if (!isValidCat) {
          // Add parents and child
          await db.run('INSERT OR IGNORE INTO categories (type, large, small) VALUES (?, ?, ?)', [type, large, '미분류']);
          await db.run('INSERT OR IGNORE INTO categories (type, large, small) VALUES (?, ?, ?)', [type, large, small]);
          logger.info(`Auto-registered missing category: [${type}] ${large} > ${small} during CSV restore`);
        }

        parsedEntries.push({
          date: dateStr,
          type,
          large,
          small,
          description,
          amount,
          is_card: isCard,
          card_id: cardId,
          installment_months: isNaN(installmentMonths) ? 1 : installmentMonths
        });
      }

      logger.warn('Clearing old manual entries for CSV restore overwrite...');
      await db.run('DELETE FROM entries WHERE fixed_expense_id IS NULL');

      for (const entry of parsedEntries) {
        await db.run(
          `INSERT INTO entries (date, type, large, small, description, amount, is_card, card_id, installment_months) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            entry.date,
            entry.type,
            entry.large,
            entry.small,
            entry.description,
            entry.amount,
            entry.is_card,
            entry.card_id,
            entry.installment_months
          ]
        );
      }

      await db.run('COMMIT');
      logger.info(`CSV Restore successful: ${parsedEntries.length} entries imported`);
      
      // Resync fixed expenses after database update
      await syncFixedExpenses(new Date());

      res.json({ success: true, count: parsedEntries.length });
    } catch (innerErr) {
      await db.run('ROLLBACK');
      throw innerErr;
    }

  } catch (err) {
    logger.error('Failed to restore from CSV', { error: err.message });
    res.status(500).json({ error: 'CSV 복구 중 오류 발생: ' + err.message });
  }
});

// CSV Restore for Categories
app.post('/api/restore/categories-csv', async (req, res) => {
  const { csv } = req.body;
  if (!csv) {
    return res.status(400).json({ error: 'CSV 데이터가 누락되었습니다.' });
  }
  try {
    const cleanCsv = cleanBOM(csv);
    const lines = cleanCsv.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length < 2) {
      return res.status(400).json({ error: '헤더와 데이터가 포함된 유효한 CSV 파일이어야 합니다.' });
    }
    const parseCSVLine = (line) => {
      const result = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result;
    };
    const header = parseCSVLine(lines[0]);
    const requiredColumns = ['구분', '대분류'];
    for (const col of requiredColumns) {
      if (!header.includes(col)) {
        return res.status(400).json({ error: `필수 컬럼 '${col}'이 헤더에 누락되었습니다.` });
      }
    }
    const colIdx = (name) => header.indexOf(name);
    const parsed = [];
    for (let i = 1; i < lines.length; i++) {
      const row = parseCSVLine(lines[i]);
      const rawType = row[colIdx('구분')];
      const large = row[colIdx('대분류')];
      
      // Skip empty line
      if (!rawType && !large) continue;

      if (!rawType || !large) {
        throw new Error(`라인 ${i+1}: 구분과 대분류는 필수 입력 항목입니다.`);
      }

      const type = (rawType === '입금' || rawType === '수입' || rawType === 'income') ? 'income' : 'expense';
      const small = (colIdx('소분류') !== -1 && row[colIdx('소분류')]) || '미분류';
      parsed.push({ type, large, small });
    }

    await db.run('PRAGMA foreign_keys = OFF;');
    await db.run('DELETE FROM categories');
    
    // Insert new categories and automatically self-heal parent nodes
    const seenKeys = new Set();
    const toInsert = [];
    for (const c of parsed) {
      // 1. Large parent
      const largeKey = `${c.type}-${c.large}-미분류`;
      if (!seenKeys.has(largeKey)) {
        seenKeys.add(largeKey);
        toInsert.push({ type: c.type, large: c.large, small: '미분류' });
      }
      // 2. Small node
      const smallKey = `${c.type}-${c.large}-${c.small}`;
      if (!seenKeys.has(smallKey)) {
        seenKeys.add(smallKey);
        toInsert.push(c);
      }
    }

    await db.run('BEGIN TRANSACTION');
    try {
      for (const c of toInsert) {
        await db.run(
          'INSERT INTO categories (type, large, small) VALUES (?, ?, ?)',
          [c.type, c.large, c.small]
        );
      }
      await db.run('COMMIT');
    } catch (txErr) {
      await db.run('ROLLBACK');
      throw txErr;
    }
    
    await db.run('PRAGMA foreign_keys = ON;');
    logger.info(`Categories restored via CSV: ${toInsert.length} nodes created`);
    res.json({ success: true, count: toInsert.length });
  } catch (err) {
    await db.run('PRAGMA foreign_keys = ON;');
    logger.error('Failed to restore categories from CSV', { error: err.message });
    res.status(500).json({ error: '카테고리 CSV 복구 중 오류 발생: ' + err.message });
  }
});

// CSV Restore for Cards
app.post('/api/restore/cards-csv', async (req, res) => {
  const { csv } = req.body;
  if (!csv) {
    return res.status(400).json({ error: 'CSV 데이터가 누락되었습니다.' });
  }
  try {
    const cleanCsv = cleanBOM(csv);
    const lines = cleanCsv.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length < 2) {
      return res.status(400).json({ error: '헤더와 데이터가 포함된 유효한 CSV 파일이어야 합니다.' });
    }
    const parseCSVLine = (line) => {
      const result = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result;
    };
    const header = parseCSVLine(lines[0]);
    const requiredColumns = ['카드명'];
    for (const col of requiredColumns) {
      if (!header.includes(col)) {
        return res.status(400).json({ error: `필수 컬럼 '${col}'이 헤더에 누락되었습니다.` });
      }
    }
    const colIdx = (name) => header.indexOf(name);
    const parsed = [];
    for (let i = 1; i < lines.length; i++) {
      const row = parseCSVLine(lines[i]);
      const name = row[colIdx('카드명')];
      if (!name) continue; // Skip empty row

      const closing_day_val = (colIdx('마감일') !== -1 && row[colIdx('마감일')]) || '15';
      const payment_day_val = (colIdx('출금일') !== -1 && row[colIdx('출금일')]) || '25';
      
      const closing_day = parseInt(closing_day_val, 10);
      const payment_day = parseInt(payment_day_val, 10);
      if (isNaN(closing_day) || isNaN(payment_day)) {
        throw new Error(`라인 ${i+1}: 유효하지 않은 카드 데이터입니다.`);
      }
      parsed.push({ name, closing_day, payment_day });
    }

    await db.run('PRAGMA foreign_keys = OFF;');
    await db.run('DELETE FROM cards');
    await db.run('BEGIN TRANSACTION');
    try {
      for (const c of parsed) {
        await db.run(
          'INSERT INTO cards (name, closing_day, payment_day) VALUES (?, ?, ?)',
          [c.name, c.closing_day, c.payment_day]
        );
      }
      await db.run('COMMIT');
    } catch (txErr) {
      await db.run('ROLLBACK');
      throw txErr;
    }
    await db.run('PRAGMA foreign_keys = ON;');
    logger.info(`Cards restored via CSV: ${parsed.length} cards created`);
    res.json({ success: true, count: parsed.length });
  } catch (err) {
    await db.run('PRAGMA foreign_keys = ON;');
    logger.error('Failed to restore cards from CSV', { error: err.message });
    res.status(500).json({ error: '카드 CSV 복구 중 오류 발생: ' + err.message });
  }
});

// CSV Restore for Fixed Expenses
app.post('/api/restore/fixed-expenses-csv', async (req, res) => {
  const { csv } = req.body;
  if (!csv) {
    return res.status(400).json({ error: 'CSV 데이터가 누락되었습니다.' });
  }
  try {
    const cleanCsv = cleanBOM(csv);
    const lines = cleanCsv.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length < 2) {
      return res.status(400).json({ error: '헤더와 데이터가 포함된 유효한 CSV 파일이어야 합니다.' });
    }
    const parseCSVLine = (line) => {
      const result = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result;
    };
    const header = parseCSVLine(lines[0]);
    const requiredColumns = ['대분류', '금액', '시작일', '지출일'];
    for (const col of requiredColumns) {
      if (!header.includes(col)) {
        return res.status(400).json({ error: `필수 컬럼 '${col}'이 헤더에 누락되었습니다.` });
      }
    }
    const colIdx = (name) => header.indexOf(name);
    const parsed = [];
    for (let i = 1; i < lines.length; i++) {
      const row = parseCSVLine(lines[i]);
      const large = row[colIdx('대분류')];
      const rawAmount = row[colIdx('금액')];
      const start_date = row[colIdx('시작일')];
      const rawPaymentDay = row[colIdx('지출일')];

      if (!large && !rawAmount && !start_date && !rawPaymentDay) continue;

      if (!large || !rawAmount || !start_date || !rawPaymentDay) {
        throw new Error(`라인 ${i+1}: 필수 항목(대분류, 금액, 시작일, 지출일) 중 누락된 값이 있습니다.`);
      }

      const small = (colIdx('소분류') !== -1 && row[colIdx('소분류')]) || '미분류';
      const description = (colIdx('내역') !== -1 && row[colIdx('내역')]) || '';
      const amount = parseInt(rawAmount.replace(/,/g, ''), 10);
      const end_date = (colIdx('종료일') !== -1 && row[colIdx('종료일')]) || null;
      const payment_day = parseInt(rawPaymentDay, 10);

      if (isNaN(amount) || amount <= 0 || !start_date || isNaN(payment_day)) {
        throw new Error(`라인 ${i+1}: 유효하지 않은 고정 지출 데이터입니다.`);
      }
      parsed.push({ large, small, description, amount, start_date, end_date, payment_day });
    }

    await db.run('PRAGMA foreign_keys = OFF;');
    await db.run('DELETE FROM fixed_expenses');
    await db.run('BEGIN TRANSACTION');
    try {
      for (const f of parsed) {
        // Auto heal categories if missing
        const exists = await validateCategory('expense', f.large, f.small);
        if (!exists) {
          await db.run('INSERT OR IGNORE INTO categories (type, large, small) VALUES (?, ?, ?)', ['expense', f.large, '미분류']);
          await db.run('INSERT OR IGNORE INTO categories (type, large, small) VALUES (?, ?, ?)', ['expense', f.large, f.small]);
          logger.info(`Auto-registered missing category for fixed expense: expense > ${f.large} > ${f.small}`);
        }
        await db.run(
          `INSERT INTO fixed_expenses (large, small, description, amount, start_date, end_date, payment_day) 
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [f.large, f.small, f.description, f.amount, f.start_date, f.end_date, f.payment_day]
        );
      }
      await db.run('COMMIT');
    } catch (txErr) {
      await db.run('ROLLBACK');
      throw txErr;
    }
    await db.run('PRAGMA foreign_keys = ON;');
    
    // Sync fixed expenses generated entries
    await syncFixedExpenses(new Date());

    logger.info(`Fixed expenses restored via CSV: ${parsed.length} entries created`);
    res.json({ success: true, count: parsed.length });
  } catch (err) {
    await db.run('PRAGMA foreign_keys = ON;');
    logger.error('Failed to restore fixed expenses from CSV', { error: err.message });
    res.status(500).json({ error: '고정지출 CSV 복구 중 오류 발생: ' + err.message });
  }
});

// CSV Restore for Savings
app.post('/api/restore/savings-csv', async (req, res) => {
  const { csv } = req.body;
  if (!csv) {
    return res.status(400).json({ error: 'CSV 데이터가 누락되었습니다.' });
  }
  try {
    const cleanCsv = cleanBOM(csv);
    const lines = cleanCsv.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length < 2) {
      return res.status(400).json({ error: '헤더와 데이터가 포함된 유효한 CSV 파일이어야 합니다.' });
    }
    const parseCSVLine = (line) => {
      const result = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result;
    };
    const header = parseCSVLine(lines[0]);
    const requiredColumns = ['구분', '상품명', '원금', '금리', '기간', '시작일'];
    for (const col of requiredColumns) {
      if (!header.includes(col)) {
        return res.status(400).json({ error: `필수 컬럼 '${col}'이 헤더에 누락되었습니다.` });
      }
    }
    const colIdx = (name) => header.indexOf(name);
    const parsed = [];
    for (let i = 1; i < lines.length; i++) {
      const row = parseCSVLine(lines[i]);
      const type = row[colIdx('구분')];
      const name = row[colIdx('상품명')];
      const rawAmount = row[colIdx('원금')];
      const rawInterest = row[colIdx('금리')];
      const rawPeriod = row[colIdx('기간')];
      const start_date = row[colIdx('시작일')];

      if (!type && !name && !rawAmount && !rawInterest && !rawPeriod && !start_date) continue;

      if (!type || !name || !rawAmount || !rawInterest || !rawPeriod || !start_date) {
        throw new Error(`라인 ${i+1}: 필수 항목(구분, 상품명, 원금, 금리, 기간, 시작일) 중 누락된 값이 있습니다.`);
      }

      const amount = parseInt(rawAmount.replace(/,/g, ''), 10);
      const interest_rate = parseFloat(rawInterest);
      const period_months = parseInt(rawPeriod, 10);
      const exclude_total = (colIdx('총합계산제외') !== -1 && parseInt(row[colIdx('총합계산제외')] || '0', 10)) || 0;
      const status = (colIdx('상태') !== -1 && row[colIdx('상태')]) || 'active';
      const initial_balance = (colIdx('초기금') !== -1 && row[colIdx('초기금')]) ? parseInt(row[colIdx('초기금')].replace(/,/g, ''), 10) : 0;
      let payment_day = (colIdx('납입일') !== -1 && row[colIdx('납입일')]) ? parseInt(row[colIdx('납입일')], 10) : null;
      if (!payment_day && start_date) {
        const parts = start_date.split('-');
        if (parts.length === 3) {
          payment_day = parseInt(parts[2], 10);
        } else {
          payment_day = 1;
        }
      }

      if (isNaN(amount) || isNaN(interest_rate) || isNaN(period_months)) {
        throw new Error(`라인 ${i+1}: 유효하지 않은 예적금 데이터입니다.`);
      }
      parsed.push({ type, name, amount, interest_rate, period_months, start_date, initial_balance, payment_day, exclude_total, status });
    }

    await db.run('PRAGMA foreign_keys = OFF;');
    await db.run('DELETE FROM savings');
    await db.run('BEGIN TRANSACTION');
    try {
      for (const s of parsed) {
        await db.run(
          `INSERT INTO savings (type, name, amount, interest_rate, period_months, start_date, initial_balance, payment_day, exclude_total, status) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [s.type, s.name, s.amount, s.interest_rate, s.period_months, s.start_date, s.initial_balance, s.payment_day, s.exclude_total, s.status]
        );
      }
      await db.run('COMMIT');
    } catch (txErr) {
      await db.run('ROLLBACK');
      throw txErr;
    }
    await db.run('PRAGMA foreign_keys = ON;');
    logger.info(`Savings restored via CSV: ${parsed.length} entries created`);
    res.json({ success: true, count: parsed.length });
  } catch (err) {
    await db.run('PRAGMA foreign_keys = ON;');
    logger.error('Failed to restore savings from CSV', { error: err.message });
    res.status(500).json({ error: '예적금 CSV 복구 중 오류 발생: ' + err.message });
  }
});

// ==========================================
// 8. STATIC SERVING & STARTUP
// ==========================================
// Serve static client assets in production
const distPath = path.join(__dirname, '../dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Start Server
async function start() {
  try {
    await initDb();
    
    // Sync fixed expenses on startup
    await syncFixedExpenses(new Date());

    app.listen(PORT, () => {
      logger.info(`Server is running on port ${PORT}`);
    });
  } catch (err) {
    console.error('Fatal initialization error:', err);
    process.exit(1);
  }
}

start();
