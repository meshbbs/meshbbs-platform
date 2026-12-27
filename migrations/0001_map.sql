-- Boards whose owners joined. The id is a hash: the board's own is a secret.
-- n counts the hours it really listened, so time offline is never mistaken
-- for a silent repeater.
CREATE TABLE boards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  area TEXT NOT NULL,
  version TEXT NOT NULL,
  hour INTEGER NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 1,
  hidden INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- What one board heard in one hour. heard: {repeater: packets}, links:
-- [[from, to, packets]], hops: packets by 0, 1, 2, 3 and 4 or more hops.
CREATE TABLE hours (
  hour INTEGER NOT NULL,
  board TEXT NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  minutes INTEGER NOT NULL,
  packets INTEGER NOT NULL,
  hops TEXT NOT NULL,
  noise INTEGER NOT NULL,
  air REAL NOT NULL,
  heard TEXT NOT NULL,
  links TEXT NOT NULL,
  PRIMARY KEY (hour, board)
) WITHOUT ROWID;

-- What each board says about each repeater, so that no single board decides
-- where a repeater is. n0 and n: the board's own count when it first and last
-- heard it. gap: the longest usual silence, in hours.
CREATE TABLE repeaters (
  id TEXT NOT NULL,
  board TEXT NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  lat REAL,
  lon REAL,
  hour INTEGER NOT NULL,
  n0 INTEGER NOT NULL,
  n INTEGER NOT NULL,
  gap INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (id, board)
) WITHOUT ROWID;
CREATE INDEX repeaters_board ON repeaters (board);

-- People who want an email. token is a hash of the secret in their links.
CREATE TABLE watches (
  token TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  repeater TEXT NOT NULL,
  created INTEGER NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0,
  told INTEGER NOT NULL DEFAULT 0,
  UNIQUE (email, repeater)
) WITHOUT ROWID;

-- Hashes of addresses that never want to hear from us again.
CREATE TABLE blocked (email TEXT PRIMARY KEY) WITHOUT ROWID;
