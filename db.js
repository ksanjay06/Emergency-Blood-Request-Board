const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'bloodboard.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);

// Enable Write-Ahead Logging for concurrent reads/writes and enforce foreign key constraints
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT CHECK(role IN ('donor', 'requester', 'admin')) NOT NULL,
      is_blocked INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS donors (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      blood_group TEXT CHECK(blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')) NOT NULL,
      city TEXT NOT NULL,
      area TEXT,
      dob DATE NOT NULL,
      weight_kg INTEGER NOT NULL,
      last_donated DATE,
      is_available INTEGER DEFAULT 1,
      total_donations INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      patient_name TEXT NOT NULL,
      blood_group TEXT CHECK(blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')) NOT NULL,
      component TEXT CHECK(component IN ('whole_blood', 'platelets', 'plasma')) DEFAULT 'whole_blood',
      units_needed INTEGER NOT NULL,
      hospital TEXT NOT NULL,
      city TEXT NOT NULL,
      area TEXT,
      urgency TEXT CHECK(urgency IN ('critical', 'within_24h', 'planned')) NOT NULL,
      needed_by DATETIME NOT NULL,
      reason TEXT,
      contact_phone TEXT NOT NULL,
      status TEXT CHECK(status IN ('open', 'fulfilled', 'rejected', 'expired')) DEFAULT 'open',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      donor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT CHECK(status IN ('accepted', 'donated', 'withdrawn')) DEFAULT 'accepted',
      responded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(request_id, donor_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT,
      message TEXT NOT NULL,
      link TEXT,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      target_type TEXT,
      target_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_requests_status_city_bg
      ON requests(status, city, blood_group);

    CREATE INDEX IF NOT EXISTS idx_donors_bg_city
      ON donors(blood_group, city);

    CREATE INDEX IF NOT EXISTS idx_notifications_user_read
      ON notifications(user_id, is_read);
  `);
}

initDb();

module.exports = db;
