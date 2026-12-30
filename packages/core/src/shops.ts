import { AppError } from "./errors.ts";
import type { Product, Shop } from "./order-math.ts";
import { nameKey } from "./text.ts";

export const MAX_SHOPS = 100;
export const MAX_PRODUCTS = 3000;
export const MAX_PRODUCTS_PER_CALL = 100;
const MAX_TEXT = 160;
const MAX_LINK = 500;

const SHOP_COLUMNS = `s.id, s.name, s.link, s.shipping, s.free_above AS freeAbove, s.icon, s.split, s.box_kg AS boxKg,
	s.box_price AS boxPrice,
	(SELECT count(*) FROM products p WHERE p.shop_id = s.id) AS products`;

type ShopRow = Omit<Shop, "box"> & { boxKg: number | null; boxPrice: number | null };
const readShop = ({ boxKg, boxPrice, ...shop }: ShopRow): Shop => ({
	...shop,
	box: boxKg && boxPrice ? { kg: boxKg, price: boxPrice } : null,
});

export async function getShops(db: D1Database): Promise<Array<Shop>> {
	const { results } = await db
		.prepare(`SELECT ${SHOP_COLUMNS} FROM shops s ORDER BY s.name_key`)
		.all<ShopRow>();
	return results.map(readShop);
}

export async function getShop(db: D1Database, id: string): Promise<Shop> {
	const shop = await db
		.prepare(`SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.id = ?`)
		.bind(id)
		.first<ShopRow>();
	if (!shop) {
		throw new AppError("shop_unknown");
	}
	return readShop(shop);
}

export type ShopValues = Omit<Shop, "id" | "products">;

/** Without an ID, creates one. */
export async function saveShop(
	db: D1Database,
	{ name, link, shipping, freeAbove, icon, split, box }: ShopValues,
	id?: string,
): Promise<Shop> {
	const shopId = id ?? crypto.randomUUID();
	const same = await db
		.prepare("SELECT 1 FROM shops WHERE name_key = ? AND id <> ?")
		.bind(nameKey(name), shopId)
		.first();
	if (same) {
		throw new AppError("shop_taken");
	}
	const values = [
		name.trim(),
		nameKey(name),
		link,
		shipping,
		freeAbove,
		icon,
		split,
		box?.kg ?? null,
		box?.price ?? null,
		Date.now(),
		shopId,
	];
	const { meta } = await db
		.prepare(
			id
				? `UPDATE shops SET name = ?, name_key = ?, link = ?, shipping = ?, free_above = ?, icon = ?, split = ?,
				   box_kg = ?, box_price = ?, updated_at = ?
				   WHERE id = ?`
				: `INSERT INTO shops (name, name_key, link, shipping, free_above, icon, split, box_kg, box_price, updated_at, id)
				   SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11 WHERE (SELECT count(*) FROM shops) < ${MAX_SHOPS}`,
		)
		.bind(...values)
		.run();
	if (!meta.changes) {
		throw new AppError(id ? "shop_unknown" : "too_many");
	}
	return getShop(db, shopId);
}

/** Everything one can order there, by name then price. */
/**
 * What the app offers to pick, as JSON text made by the database: a shop can have thousands of products, and reading
 * then writing each of them here would use up the time a request is allowed.
 */
export async function getChoicesJson(db: D1Database, shopId: string): Promise<string> {
	const row = await db
		.prepare(
			`SELECT json_group_array(json_object('id', id, 'name', name, 'size', size, 'image', image, 'price', price,
			   'isKnown', json(iif(EXISTS (SELECT 1 FROM lines l WHERE l.product_id = p.id), 'true', 'false')))) AS list
			 FROM (SELECT * FROM products WHERE shop_id = ? AND is_available = 1 ORDER BY name, price) p`,
		)
		.bind(shopId)
		.first<{ list: string }>();
	return row?.list ?? "[]";
}

export async function getProducts(db: D1Database, shopId: string): Promise<Array<Product>> {
	const { results } = await db
		.prepare(
			`SELECT id, name, size, link, image, price, price_at AS priceAt, is_available AS isAvailable,
			   EXISTS (SELECT 1 FROM lines l WHERE l.product_id = products.id) AS isKnown
			 FROM products WHERE shop_id = ? ORDER BY name, price`,
		)
		.bind(shopId)
		.all<Omit<Product, "isAvailable" | "isKnown"> & { isAvailable: number; isKnown: number }>();
	return results.map((product) => ({
		...product,
		isAvailable: product.isAvailable === 1,
		isKnown: product.isKnown === 1,
	}));
}

export interface ProductValues {
	/** The shop's own reference. */
	ref?: string | undefined;
	name: string;
	size?: string | undefined;
	link?: string | null | undefined;
	image?: string | null | undefined;
	price: number;
	isAvailable?: boolean | undefined;
}

/** Without a reference, the name and size say which product it is. */
const refOf = ({ ref, name, size = "" }: ProductValues): string =>
	ref?.trim() ? ref.trim() : `=${nameKey(name)}|${nameKey(size)}`;

/**
 * Adds products to a shop, or updates those it has: the price, and what is given. In one query, whatever their
 * number. Returns their IDs, in the same order.
 */
export async function saveProducts(
	db: D1Database,
	shopId: string,
	products: Array<ProductValues>,
): Promise<Array<string>> {
	const shop = await getShop(db, shopId);
	if (shop.products + products.length > MAX_PRODUCTS || products.length > MAX_PRODUCTS_PER_CALL) {
		throw new AppError("too_many");
	}
	// The last one wins when two have the same reference: a statement cannot update a row twice.
	const rows = [
		...new Map(
			products.map((product) => [
				refOf(product),
				{
					id: crypto.randomUUID(),
					ref: refOf(product),
					name: product.name.trim(),
					size: product.size?.trim() ?? "",
					link: product.link ?? null,
					image: product.image ?? null,
					price: product.price,
					available: (product.isAvailable ?? true) ? 1 : 0,
				},
			]),
		).values(),
	];
	const { results } = await db
		.prepare(
			`INSERT INTO products (id, shop_id, ref, name, size, link, image, price, price_at, is_available)
			 SELECT value ->> 'id', ?1, value ->> 'ref', value ->> 'name', value ->> 'size', value ->> 'link',
			   value ->> 'image', value ->> 'price', ?2, value ->> 'available'
			 FROM json_each(?3) WHERE true
			 ON CONFLICT (shop_id, ref) DO UPDATE SET name = excluded.name, size = excluded.size,
			   link = coalesce(excluded.link, link), image = coalesce(excluded.image, image),
			   price = excluded.price, price_at = excluded.price_at, is_available = excluded.is_available
			 RETURNING id, ref`,
		)
		.bind(shopId, Date.now(), JSON.stringify(rows))
		.all<{ id: string; ref: string }>();
	const ids = new Map(results.map(({ id, ref }) => [ref, id]));
	return products.map((product) => ids.get(refOf(product)) ?? "");
}

const ENTITIES: Record<string, string> = {
	amp: "&",
	quot: '"',
	apos: "'",
	lt: "<",
	gt: ">",
	nbsp: " ",
	rsquo: "’",
	lsquo: "‘",
	ndash: "–",
	hellip: "…",
};

/** Shops write some characters as in a web page. The result is plain text, never used as HTML. */
export const decodeText = (text: string): string =>
	text
		.replaceAll(
			/&(?:#(\d{1,6})|#x([\da-f]{1,5})|([a-z]{2,6}));/gi,
			(whole: string, decimal?: string, hex?: string, name?: string) => {
				if (name) {
					return ENTITIES[name.toLowerCase()] ?? whole;
				}
				const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
				return code > 0 && code <= 0x10_ff_ff ? String.fromCodePoint(code) : whole;
			},
		)
		.replaceAll(/\s+/g, " ")
		.trim();

/** What we use of a WooCommerce feed. All of it is checked: it comes from outside. */
interface FeedItem {
	id?: unknown;
	name?: unknown;
	variation?: unknown;
	sku?: unknown;
	permalink?: unknown;
	is_in_stock?: unknown;
	prices?: { price?: unknown; currency_code?: unknown; currency_minor_unit?: unknown };
	images?: Array<{ thumbnail?: unknown }>;
}

const isLink = (address: unknown): address is string =>
	typeof address === "string" &&
	address.length <= MAX_LINK &&
	/^https:\/\/[^\s"'<>]+$/.test(address);

/** Returns null for what has no price in francs. */
export function readFeedItem(item: FeedItem): ProductValues | null {
	const price = Number(item.prices?.price);
	if (
		typeof item.name !== "string" ||
		item.prices?.currency_code !== "CHF" ||
		item.prices.currency_minor_unit !== 2 ||
		!Number.isInteger(price) ||
		price <= 0
	) {
		return null;
	}
	const image = item.images?.[0]?.thumbnail;
	const variation = typeof item.variation === "string" ? decodeText(item.variation) : "";
	return {
		ref: (typeof item.sku === "string" && item.sku ? item.sku : `#${String(item.id)}`).slice(0, 60),
		name: decodeText(item.name).slice(0, MAX_TEXT),
		// "Conditionnement: sachet 50 g"
		size: variation.replace(/^[^:]{1,40}:\s*/, "").slice(0, MAX_TEXT),
		link: isLink(item.permalink) ? item.permalink : null,
		image: isLink(image) ? image : null,
		price,
		isAvailable: item.is_in_stock === true,
	};
}

// "images.thumbnail" would be shorter, but WooCommerce then leaves the pictures out of a list.
const FIELDS =
	"id,name,variation,sku,permalink,is_in_stock,prices.price,prices.currency_code,prices.currency_minor_unit,images";
/** Some shops ask robots for this much between two calls. */
const WAIT_MS = 10_000;
const TIMEOUT_MS = 10_000;
const SIZES_PER_PAGE = 80;
const SINGLES_PER_PAGE = 20;

export interface Import {
	saved: Array<string>;
	/** Whether the next page may have more. */
	hasMore: boolean;
}

/**
 * Reads a page of products on the shop's website and saves them. Works with shops made with WooCommerce, which have a
 * public feed. Products with several sizes come as one per size (`variation`), the others as `simple`.
 */
export async function importProducts(
	db: D1Database,
	shopId: string,
	search: string,
	page: number,
): Promise<Import> {
	const { link } = await getShop(db, shopId);
	if (!link || !isLink(link)) {
		throw new AppError("shop_unavailable");
	}
	const now = Date.now();
	const { meta } = await db
		.prepare("UPDATE shops SET imported_at = ?1 WHERE id = ?2 AND imported_at <= ?3")
		.bind(now, shopId, now - WAIT_MS)
		.run();
	if (!meta.changes) {
		throw new AppError("shop_wait");
	}
	const ask = async (type: "variation" | "simple", count: number): Promise<Array<FeedItem>> => {
		const url = new URL("/wp-json/wc/store/v1/products", link);
		url.search = new URLSearchParams({
			type,
			...(search.trim() ? { search: search.trim() } : {}),
			page: String(page),
			per_page: String(count),
			_fields: FIELDS,
		}).toString();
		const response = await fetch(url, {
			headers: {
				accept: "application/json",
				"user-agent": "Partant (private group orders; +https://partant.swisscat.workers.dev)",
			},
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		const body: unknown = response.ok ? await response.json() : null;
		if (!Array.isArray(body)) {
			throw new TypeError(`Status ${response.status}`);
		}
		return body.filter((item): item is FeedItem => typeof item === "object" && item !== null);
	};
	const [sizes, singles] = await Promise.all([
		ask("variation", SIZES_PER_PAGE),
		ask("simple", SINGLES_PER_PAGE),
	]).catch((error: unknown) => {
		throw new AppError("shop_unavailable", { cause: error });
	});
	const products = [...sizes, ...singles].flatMap((item) => readFeedItem(item) ?? []);
	if (products.length > 0) {
		await saveProducts(db, shopId, products);
	}
	return {
		saved: products.map(({ name, size }) => [name, size].filter(Boolean).join(", ")),
		hasMore: sizes.length === SIZES_PER_PAGE || singles.length === SINGLES_PER_PAGE,
	};
}
