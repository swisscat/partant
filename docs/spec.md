# What Partant does

## Orders

Anyone in the group can start one, and is then responsible for it: buying, paying upfront, receiving, sharing
out. Two kinds:

- **Free basket** (poivre.ch): everyone picks items. Free shipping is the shop's minimum, unless the starter allows less.
- **Shared box** (20 kg of oranges): each person gives a quantity and a maximum. Only whole boxes are ordered,
  and the missing kilos go to those who accept more.

Stages: open, ordered, ready for pickup, done, or cancelled. Baskets can be changed until the deadline. Shares are
due once the starter has entered the final prices, paid directly by TWINT, and confirmed by the starter.

What stays the same belongs to the order location ("lieu de commande"): name, picture, shipping, free or shared, and
whether one picks items or shares a crate, with its size and price. An order copies it when it starts. Starting one only
asks for the place. The deadline (a week by default), name and pickup are under more options.

People see one number: the minimum, above which shipping is free. An order cannot be placed below it, so no shipping cost
shows. The starter can allow it, when starting or later: the shipping then shows, and everyone shares it.

The TWINT number belongs to each person, in their settings, and is asked for only when they first ask to be paid. It
shows only to people who take part, once payment is asked.

Shipping is split by amount spent (default) or equally. Shares are rounded to 5 centimes, and the starter's own
share absorbs the difference. Everyone sees everyone's items.

There is also a list of ideas, which can become orders.

## Products

- Each order location ("lieu de commande") has its own list of products. An order offers only those of its shop.
- Claude fills the list, from the shop's website: `import_products` reads its public WooCommerce feed,
  `/wp-json/wc/store/v1/products`, one search or page at a time, with each size, price, stock and picture. For other
  shops, Claude reads the site itself and uses `save_products`. Importing again updates prices.
- poivre.ch asks robots for 10 seconds between requests, so a shop is never asked more often. Import what the group
  may order, not everything.
- Anyone can also type a missing item, with its price, while ordering. It joins the shop's list.
- An order line keeps its own copy of the name and price, so later changes do not rewrite it.
- Pictures are shown from the shop's address, not copied, and without telling the shop which page shows them. If one
  does not load, the product's first letter replaces it.

poivre.ch, from its terms on 2026-12-29: shipping CHF 9.50, free **above** CHF 100.00.

## Phone

A web app installed from the browser, as for Family planner. After joining, a screen shows the steps for the phone
in use: Safari's share menu on iPhone, an install button in Chrome on Android. Notifications come later; on iPhone
they need the installed app.

## Claude (MCP)

Each neighbour can connect their own Claude and sees only what the app shows them. They can see orders and the shopping
list, start an order, change their own basket or box share, leave an order, suggest an idea, and manage shops and their
products. Not offered: confirming payments, closing or cancelling an order, removing people, deleting data.

## Not included

Payments in the app, automatic purchases in shops, public access.
