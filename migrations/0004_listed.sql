-- Unlisted, only whoever has the address finds a repeater's page. Listed, it's on the map too, at the
-- place that the repeater announces, if it does.
ALTER TABLE stations ADD COLUMN listed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stations ADD COLUMN lat REAL;
ALTER TABLE stations ADD COLUMN lon REAL;
CREATE INDEX stations_listed ON stations (created, id) WHERE listed = 1;

-- Repeaters that the site's owner doesn't want on the map. By key, so that deleting the page and
-- joining again changes nothing.
CREATE TABLE unwanted (key TEXT PRIMARY KEY) WITHOUT ROWID;
