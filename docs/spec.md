# What Partant does

## Orders

Anyone in the group can start one, and is then responsible for it: buying, paying upfront, receiving, sharing
out. Two kinds:

- **Free basket** (poivre.ch): everyone picks items. Free shipping is a goal, not a condition.
- **Shared box** (20 kg of oranges): each person gives a quantity and a maximum. Only whole boxes are ordered,
  and the missing kilos go to those who accept more.

Stages: open, ordered, ready for pickup, done, or cancelled. Baskets can be changed until the deadline. Shares are
due once the starter has entered the final prices, paid directly by TWINT, and confirmed by the starter.

Shipping is split by amount spent (default) or equally. Shares are rounded to 5 centimes, and the starter's own
share absorbs the difference. Everyone sees everyone's items.

There is also a list of ideas, which can become orders.

## Products

- Searching a shop calls its public WooCommerce feed through the Worker, `/wp-json/wc/store/v1/products`, only
  when someone searches, with a short cache. `type=variation` returns each size with its own price, reference,
  stock and image. poivre.ch asks robots for 10 seconds between requests: never copy the catalogue.
- Only products someone picks are saved: shop, reference, name, size, page address, image address, last price
  and its date. Prices from past orders are kept.
- An order line keeps its own copy of the name and price, so later changes do not rewrite it.
- Images are shown from the shop's address, not copied. Only shops on a list may be loaded.
- For other shops, or if a feed stops working: name, price, link and image address by hand.

poivre.ch, from its terms on 2026-12-29: shipping CHF 9.50, free **above** CHF 100.00.

## Phone

A web app installed from the browser, as for Family planner. After joining, a screen shows the steps for the phone
in use: Safari's share menu on iPhone, an install button in Chrome on Android. Notifications come later; on iPhone
they need the installed app.

## Claude (MCP)

Each neighbour can connect their own Claude and sees only what the app shows them. Planned tools: list orders, see one,
search products, join or change one's own basket, suggest an idea, start an order, and get the shopping list. Not
offered: confirming payments, closing or cancelling an order, removing people, deleting data.

## Not included

Payments in the app, automatic purchases in shops, public access.
