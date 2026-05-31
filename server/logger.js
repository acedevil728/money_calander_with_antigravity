import fs from 'fs';
import path from 'path';

const LOG_LEVELS = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
};

let currentLogLevel = 'INFO';
let dbInstance = null;
const logDir = './data';
const logFile = path.join(logDir, 'app.log');

// Ensure log directory exists
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

export const logger = {
  setLogLevel(level) {
    if (LOG_LEVELS[level] !== undefined) {
      currentLogLevel = level;
      console.log(`[SYSTEM] Log level changed to: ${level}`);
    }
  },

  getLogLevel() {
    return currentLogLevel;
  },

  setDb(db) {
    dbInstance = db;
  },

  log(level, message, details = null) {
    const targetSeverity = LOG_LEVELS[level.toUpperCase()];
    const currentSeverity = LOG_LEVELS[currentLogLevel];

    // Ignore if lower than current log level
    if (targetSeverity === undefined || targetSeverity < currentSeverity) {
      return;
    }

    const timestamp = new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
    const logMessage = `[${timestamp}] [${level.toUpperCase()}] ${message}${details ? ` | Details: ${JSON.stringify(details)}` : ''}\n`;

    // 1. Console Output with simple colors
    const colors = {
      DEBUG: '\x1b[36m', // Cyan
      INFO: '\x1b[32m',  // Green
      WARN: '\x1b[33m',  // Yellow
      ERROR: '\x1b[31m', // Red
    };
    const reset = '\x1b[0m';
    console.log(`${colors[level.toUpperCase()] || ''}${logMessage.trim()}${reset}`);

    // 2. File Logging
    try {
      fs.appendFileSync(logFile, logMessage);
    } catch (err) {
      console.error('Failed to write to log file:', err);
    }

    // 3. Database Logging (if DB initialized)
    if (dbInstance) {
      try {
        const stmt = dbInstance.prepare(
          'INSERT INTO logs (timestamp, level, message, details) VALUES (datetime("now", "localtime"), ?, ?, ?)'
        );
        stmt.run(level.toUpperCase(), message, details ? JSON.stringify(details) : null);
      } catch (err) {
        // Fallback to prevent infinite loops if DB logging fails
        console.error('Failed to log to SQLite:', err.message);
      }
    }
  },

  debug(message, details = null) {
    this.log('DEBUG', message, details);
  },

  info(message, details = null) {
    this.log('INFO', message, details);
  },

  warn(message, details = null) {
    this.log('WARN', message, details);
  },

  error(message, details = null) {
    this.log('ERROR', message, details);
  },
};
