import { openDatabaseSync } from "expo-sqlite";

/** The app's only database. Small synchronous writes: a day row, a page row, a setting. */
export const db = openDatabaseSync("tilawa.db");

db.execSync(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS progress_days (day TEXT PRIMARY KEY NOT NULL, read_ms INTEGER NOT NULL DEFAULT 0, recite_ms INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS pages_seen (khatma INTEGER NOT NULL, page INTEGER NOT NULL, recited INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (khatma, page));
CREATE TABLE IF NOT EXISTS memorization_results (page INTEGER PRIMARY KEY NOT NULL, mistakes INTEGER NOT NULL, words INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS recall (from_g INTEGER NOT NULL, to_g INTEGER NOT NULL, at INTEGER NOT NULL, error TEXT, finding INTEGER, PRIMARY KEY (from_g, at)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS bookmarks (page INTEGER PRIMARY KEY NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pending_reports (id TEXT PRIMARY KEY NOT NULL, dir TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sent_reports (id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, delete_token TEXT);
`);
