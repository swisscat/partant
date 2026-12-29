-- Amounts are in centimes. Times are Unix milliseconds.

-- Where the group orders: a web shop, a farm. Each has its own products.
CREATE TABLE shops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- The name without accents or capitals, from nameKey in packages/core.
  name_key TEXT NOT NULL UNIQUE,
  link TEXT,
  -- To fill in a new order. Shipping is free strictly above free_above.
  shipping INTEGER NOT NULL DEFAULT 0,
  free_above INTEGER,
  -- Leaves time between two calls to the shop's website.
  imported_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- Filled in by Claude from the shop's website, or as people order. An order keeps its own copy of what it uses.
CREATE TABLE products (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  -- The shop's reference, or else the name and size. Saving the same one again updates it.
  ref TEXT NOT NULL,
  name TEXT NOT NULL,
  size TEXT NOT NULL,
  link TEXT,
  image TEXT,
  price INTEGER NOT NULL CHECK (price > 0),
  price_at INTEGER NOT NULL,
  is_available INTEGER NOT NULL DEFAULT 1,
  UNIQUE (shop_id, ref)
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  -- 'basket': everyone picks items. 'box': whole boxes of box_kg are shared.
  kind TEXT NOT NULL CHECK (kind IN ('basket', 'box')),
  title TEXT NOT NULL,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  -- Null once this person has left the group.
  starter_id TEXT REFERENCES users(id),
  deadline INTEGER NOT NULL,
  pickup TEXT NOT NULL,
  twint TEXT NOT NULL,
  -- Expected until payment is asked for, then really paid.
  shipping INTEGER NOT NULL,
  -- Shipping is free strictly above this. Null when it never is, or once the real cost is known.
  free_above INTEGER,
  split TEXT NOT NULL CHECK (split IN ('spent', 'equal')),
  box_kg INTEGER,
  box_price INTEGER,
  stage TEXT NOT NULL DEFAULT 'open' CHECK (stage IN ('open', 'ordered', 'ready', 'done', 'cancelled')),
  is_payment_asked INTEGER NOT NULL DEFAULT 0,
  -- Goes up at each change. Setting it to null makes a change based on an old version fail as a whole.
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_via TEXT NOT NULL CHECK (updated_via IN ('app', 'claude')),
  CHECK (kind = 'basket' OR (box_kg > 0 AND box_price >= 0))
);
CREATE INDEX orders_by_stage ON orders(stage, deadline);
CREATE INDEX orders_by_starter ON orders(starter_id);

CREATE TABLE participants (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  -- Null for a neighbour without a phone, or someone who has left the group.
  user_id TEXT REFERENCES users(id),
  guest_name TEXT,
  -- Who ordered for the guest, and can change it.
  added_by TEXT REFERENCES users(id),
  -- For a box: what they want, and the most they would take to fill it.
  min_kg INTEGER,
  max_kg INTEGER,
  -- What they get, set when the order is placed.
  kg INTEGER,
  payment TEXT NOT NULL DEFAULT 'due' CHECK (payment IN ('due', 'said', 'confirmed')),
  is_collected INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  CHECK (user_id IS NOT NULL OR guest_name IS NOT NULL),
  CHECK (min_kg IS NULL OR (min_kg > 0 AND max_kg >= min_kg))
);
CREATE UNIQUE INDEX participants_once ON participants(order_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX participants_by_user ON participants(user_id);
CREATE INDEX participants_by_adder ON participants(added_by);

-- Each line keeps its own copy of the name and price. Those of past orders are the price history.
CREATE TABLE lines (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(id),
  product_id TEXT,
  name TEXT NOT NULL,
  size TEXT NOT NULL,
  link TEXT,
  image TEXT,
  price INTEGER NOT NULL CHECK (price > 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  is_missing INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX lines_by_participant ON lines(participant_id);
CREATE INDEX lines_by_product ON lines(product_id) WHERE product_id IS NOT NULL;

CREATE TABLE ideas (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE TABLE idea_votes (
  idea_id TEXT NOT NULL REFERENCES ideas(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (idea_id, user_id)
);
