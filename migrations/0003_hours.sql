-- Repeaters whose admins collect what they counted. key is the repeater's own public key.
-- id is random and is all that the page's address has in it.
CREATE TABLE stations (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created INTEGER NOT NULL
) WITHOUT ROWID;

-- Apps of admins that may send hours. token is a hash of their secret.
CREATE TABLE keepers (
  token TEXT PRIMARY KEY,
  station TEXT NOT NULL REFERENCES stations (id) ON DELETE CASCADE,
  created INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX keepers_station ON keepers (station);

-- Codes that a repeater has to sign. Each one is good once, for ten minutes.
CREATE TABLE proofs (
  code TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  until INTEGER NOT NULL
) WITHOUT ROWID;

-- One hour as the repeater wrote it down: 38 bytes, or more from later versions.
CREATE TABLE station_hours (
  station TEXT NOT NULL REFERENCES stations (id) ON DELETE CASCADE,
  hour INTEGER NOT NULL,
  minutes INTEGER NOT NULL,
  record TEXT NOT NULL,
  PRIMARY KEY (station, hour)
) WITHOUT ROWID;
CREATE INDEX station_hours_hour ON station_hours (hour);
