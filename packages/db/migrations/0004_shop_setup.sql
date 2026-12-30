-- What stays the same from one order to the next belongs to the shop. An order copies it when it starts.

-- An emoji, or the https address of a small square picture.
ALTER TABLE shops ADD COLUMN icon TEXT;
-- How shipping is shared: by amount spent, or equally.
ALTER TABLE shops ADD COLUMN split TEXT NOT NULL DEFAULT 'spent' CHECK (split IN ('spent', 'equal'));
-- Both set when this shop is ordered from in whole boxes, shared by weight. Otherwise everyone picks items.
ALTER TABLE shops ADD COLUMN box_kg INTEGER CHECK (box_kg > 0);
ALTER TABLE shops ADD COLUMN box_price INTEGER CHECK (box_price > 0);

-- When the nightly backup last worked. A single row, so that admins see it when backups stop.
CREATE TABLE backups (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  saved_at INTEGER NOT NULL
);
INSERT INTO backups VALUES (1, unixepoch() * 1000);

-- Where to pay this person when they started an order. Shown only to those who take part, once payment is asked.
-- It replaces orders.twint, which stays empty.
ALTER TABLE users ADD COLUMN twint TEXT;
