import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DB_PATH = process.env.DB_PATH || path.resolve('data.sqlite');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');

db.prepare(`CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
)`).run();

const insertStmt = db.prepare('INSERT INTO messages (user_id, role, content, created_at) VALUES (?, ?, ?, ?)');
const selectRecent = db.prepare('SELECT role, content, created_at FROM messages WHERE user_id = ? ORDER BY created_at DESC LIMIT ?');

export function addMessage(userId, role, content) {
  insertStmt.run(userId, role, content, Date.now());
}

export function getRecentMessages(userId, limit = 10) {
  const rows = selectRecent.all(userId, limit);
  // return in chronological order
  return rows.reverse();
}

export default { addMessage, getRecentMessages };
