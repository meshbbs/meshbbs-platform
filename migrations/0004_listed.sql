-- Unlisted, only whoever has the address finds a repeater's page. Listed, it's on the map too, at the
-- place that the repeater announces, if it does. hidden is for the site's owner.
ALTER TABLE stations ADD COLUMN listed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stations ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stations ADD COLUMN lat REAL;
ALTER TABLE stations ADD COLUMN lon REAL;
