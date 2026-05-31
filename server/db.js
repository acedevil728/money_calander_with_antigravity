import sqlite3 from 'sqlite3';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { logger } from './logger.js';

dotenv.config();

const dbPath = process.env.DB_PATH || './data/ledger.db';
const dbDir = path.dirname(dbPath);

// Ensure the database directory exists
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

// Open Database
const rawDb = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    logger.error('Could not connect to SQLite database', { error: err.message });
  } else {
    logger.info(`Connected to SQLite database at ${dbPath}`);
  }
});

// Enable Foreign Key support
rawDb.serialize(() => {
  rawDb.run('PRAGMA foreign_keys = ON;');
});

// Promise-based wrappers
export const db = {
  run(sql, params = []) {
    return new Promise((resolve, reject) => {
      rawDb.run(sql, params, function (err) {
        if (err) {
          logger.error(`DB Run Error: ${sql}`, { error: err.message, params });
          reject(err);
        } else {
          resolve({ id: this.lastID, changes: this.changes });
        }
      });
    });
  },

  get(sql, params = []) {
    return new Promise((resolve, reject) => {
      rawDb.get(sql, params, (err, row) => {
        if (err) {
          logger.error(`DB Get Error: ${sql}`, { error: err.message, params });
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  },

  all(sql, params = []) {
    return new Promise((resolve, reject) => {
      rawDb.all(sql, params, (err, rows) => {
        if (err) {
          logger.error(`DB All Error: ${sql}`, { error: err.message, params });
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  },

  // Expose a raw mock-like logger hook to inject database logging after db is created
  getRawDb() {
    return {
      prepare(sql) {
        return {
          run(...params) {
            rawDb.run(sql, params, (err) => {
              if (err) {
                console.error('Logger failed to write to DB:', err.message);
              }
            });
          }
        };
      }
    };
  }
};

// Initialize DB schema and initial data
export async function initDb() {
  logger.info('Initializing SQLite schema...');

  // Auto-migration/healing: check if outdated database schema exists
  try {
    const tableInfo = await db.all("PRAGMA table_info(categories)");
    const hasMedium = tableInfo.some(col => col.name === 'medium');

    const savingsInfo = await db.all("PRAGMA table_info(savings)");
    const hasInitialBalance = savingsInfo.some(col => col.name === 'initial_balance');

    if (hasMedium || (!hasInitialBalance && savingsInfo.length > 0)) {
      logger.warn('Detected outdated database schema. Automatically resetting database...');
      await db.run('PRAGMA foreign_keys = OFF;');
      await db.run('DROP TABLE IF EXISTS entries');
      await db.run('DROP TABLE IF EXISTS savings');
      await db.run('DROP TABLE IF EXISTS fixed_expenses');
      await db.run('DROP TABLE IF EXISTS cards');
      await db.run('DROP TABLE IF EXISTS categories');
      await db.run('DROP TABLE IF EXISTS settings');
      await db.run('DROP TABLE IF EXISTS logs');
      await db.run('PRAGMA foreign_keys = ON;');
    }
  } catch (err) {
    // Tables might not exist yet
  }

  // 1. Settings Table
  await db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `);

  // 2. Logs Table
  await db.run(`
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT DEFAULT (datetime('now', 'localtime')),
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      details TEXT
    )
  `);

  // Inject the database logger hook into logger
  logger.setDb(db.getRawDb());

  // 3. Categories Table
  await db.run(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      large TEXT NOT NULL,
      small TEXT NOT NULL,
      UNIQUE(type, large, small)
    )
  `);

  // 4. Cards Table
  await db.run(`
    CREATE TABLE IF NOT EXISTS cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      closing_day INTEGER NOT NULL,
      payment_day INTEGER NOT NULL
    )
  `);

  // 5. Fixed Expenses Table
  await db.run(`
    CREATE TABLE IF NOT EXISTS fixed_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      large TEXT NOT NULL,
      small TEXT NOT NULL,
      description TEXT,
      amount INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT,
      payment_day INTEGER NOT NULL
    )
  `);

  // 6. Entries Table
  await db.run(`
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      large TEXT NOT NULL,
      small TEXT NOT NULL,
      description TEXT,
      amount INTEGER NOT NULL,
      is_card INTEGER NOT NULL DEFAULT 0,
      card_id INTEGER REFERENCES cards(id) ON DELETE SET NULL,
      installment_months INTEGER DEFAULT 1,
      fixed_expense_id INTEGER REFERENCES fixed_expenses(id) ON DELETE SET NULL
    )
  `);

  // 7. Savings Table
  await db.run(`
    CREATE TABLE IF NOT EXISTS savings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      amount INTEGER NOT NULL,
      interest_rate REAL NOT NULL,
      period_months INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      initial_balance INTEGER NOT NULL DEFAULT 0,
      payment_day INTEGER,
      exclude_total INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active'
    )
  `);

  // Check and seed default config settings
  const logSetting = await db.get("SELECT value FROM settings WHERE key = 'log_level'");
  if (!logSetting) {
    const defaultLevel = process.env.LOG_LEVEL || 'INFO';
    await db.run("INSERT INTO settings (key, value) VALUES ('log_level', ?)", [defaultLevel]);
    logger.setLogLevel(defaultLevel);
  } else {
    logger.setLogLevel(logSetting.value);
  }

  // Pre-populate default categories if empty
  const catCount = await db.get("SELECT COUNT(*) as count FROM categories");
  const defaultCategories = [];

  // Derive and insert hierarchy including parent nodes (Large)
  const categoriesToSeed = [];
  const seenKeys = new Set();

  defaultCategories.forEach(c => {
    // 1. Large node (e.g. 식비 > 미분류)
    const largeKey = `${c.type}-${c.large}-미분류`;
    if (!seenKeys.has(largeKey)) {
      seenKeys.add(largeKey);
      categoriesToSeed.push({ type: c.type, large: c.large, small: '미분류' });
    }

    // 2. Small node (e.g. 식비 > 식재료)
    const smallKey = `${c.type}-${c.large}-${c.small}`;
    if (!seenKeys.has(smallKey)) {
      seenKeys.add(smallKey);
      categoriesToSeed.push(c);
    }
  });

  // Seed default categories
  for (const c of categoriesToSeed) {
    await db.run(
      'INSERT OR IGNORE INTO categories (type, large, small) VALUES (?, ?, ?)',
      [c.type, c.large, c.small]
    );
  }

  // Self-heal: If db already exists but lacks parent nodes for user custom categories
  const currentCategories = await db.all("SELECT * FROM categories");
  const existingKeys = new Set(
    currentCategories.map(c => `${c.type}-${c.large}-${c.small}`)
  );
  const parentFixes = [];
  const addedFixes = new Set();

  currentCategories.forEach(c => {
    // If it has small but no large parent, insert it
    if (c.small !== '미분류') {
      const largeKey = `${c.type}-${c.large}-미분류`;
      if (!existingKeys.has(largeKey) && !addedFixes.has(largeKey)) {
        addedFixes.add(largeKey);
        parentFixes.push({ type: c.type, large: c.large, small: '미분류' });
      }
    }
  });

  for (const c of parentFixes) {
    await db.run(
      'INSERT OR IGNORE INTO categories (type, large, small) VALUES (?, ?, ?)',
      [c.type, c.large, c.small]
    );
  }

  logger.info('SQLite schema initialized successfully.');
}
