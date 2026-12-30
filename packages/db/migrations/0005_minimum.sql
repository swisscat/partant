-- By default an order is placed only above free_above, which people see as a minimum: then shipping is free. The starter
-- can allow less: everyone then shares the shipping.
ALTER TABLE orders ADD COLUMN allows_below INTEGER NOT NULL DEFAULT 0;
