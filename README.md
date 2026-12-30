<p align="center"><img src="brand/logo.svg" width="112" alt=""></p>
<h1 align="center">Partant</h1>
<p align="center"><b>« Qui est partant ? »</b><br>Group orders between neighbours, without the endless group chat.</p>

<p align="center">
  <img src="docs/images/accueil.png" width="30%" alt="Home page: a 20 kg crate of oranges filling up, coloured by neighbour">
  <img src="docs/images/panier.png" width="30%" alt="An order of spices: progress towards free delivery, and products to pick">
  <img src="docs/images/partage.png" width="30%" alt="Who takes what and owes how much, in dark mode">
</p>

Someone starts an order, the neighbours join in, and Partant works out who takes what and who owes what.

- **A shared basket**, to reach a shop's free delivery together. Each shop has its own products, with pictures and prices.
- **A crate to share**, such as 20 kg of oranges. Everyone says how much they want, and how much they would accept to
  fill the crate.
- **From order to pickup**: final prices, shares, payments by TWINT between neighbours, and who has collected.
- **No password**: one link for the group, then your face, your finger or your phone's code.
- **On the phone**: a web app installed from the browser, on iPhone and Android. In French.
- **With Claude**: each neighbour can connect their own, to fill a basket or a shop's product list.

Money never passes through the app, and it does not order from shops by itself.

## How it is made

One [Cloudflare Worker](https://developers.cloudflare.com/workers/) serves the API, the MCP server for Claude and the web
app, made with [Preact](https://preactjs.com). Data is in D1, in the EU. OpenTofu manages the infrastructure, and GitHub
Actions tests, publishes and backs up. It is made to fit the free plan.

| | |
| --- | --- |
| [docs/spec.md](docs/spec.md) | What it does, in detail |
| [docs/decisions](docs/decisions) | Why it is made this way |
| [docs/status.md](docs/status.md) | Current state and next steps |
| [infra/README.md](infra/README.md) | Infrastructure and secrets |
| [CLAUDE.md](CLAUDE.md) | Working rules. The code is written with Claude |

## Try it

With Node.js 24, on your own computer and with an empty database:

```sh
npm ci
npm run db:local
npm run dev
```

This repository runs one group's own app, which only its members can open. To run yours, replace the Cloudflare account,
resource identifiers and address found in the code with your own.

## Licence

[MIT](LICENSE). Names, orders and products in the screenshots are invented.
