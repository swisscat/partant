import type { Product, Shop } from "@partant/core/order-math";
import { francs } from "@partant/core/order-math";
import { nameKey } from "@partant/core/text";
import { useEffect, useState } from "preact/hooks";
import type { Change } from "./api.ts";
import { getProducts } from "./api.ts";
import { amountOf } from "./new-order.tsx";
import { ActionForm, Field, useAction } from "./ui.tsx";
import { Picture } from "./visual.tsx";

/** More would make the phone slow. */
const MAX_SHOWN = 40;

/** Products of a shop, kept while the app is open. */
const saved = new Map<string, Array<Product>>();

async function loadProducts(shopId: string): Promise<Array<Product>> {
	const latest = await getProducts(shopId);
	saved.set(shopId, latest);
	return latest;
}

interface Group {
	name: string;
	image: string | null;
	sizes: Array<Product>;
}

/** The sizes of one product together, cheapest first. */
function group(products: Array<Product>): Array<Group> {
	const groups = new Map<string, Group>();
	for (const product of products) {
		const same = groups.get(product.name);
		if (same) {
			same.sizes.push(product);
			same.image ??= product.image;
		} else {
			groups.set(product.name, { name: product.name, image: product.image, sizes: [product] });
		}
	}
	return [...groups.values()];
}

export function Picker(props: {
	shop: Pick<Shop, "id" | "name">;
	change: (change: Change) => Promise<void>;
	guest?: string;
}) {
	const { shop, change, guest } = props;
	const [products, setProducts] = useState(saved.get(shop.id) ?? []);
	const [search, setSearch] = useState("");
	const [name, setName] = useState("");
	const [size, setSize] = useState("");
	const [price, setPrice] = useState("");
	const [added, setAdded] = useState("");
	const { isBusy, run, alert } = useAction();
	const forGuest = guest ? { guest } : null;
	useEffect(() => {
		loadProducts(shop.id).then(setProducts, () => null);
	}, [shop.id]);

	const words = nameKey(search).split(" ").filter(Boolean);
	const available = products.filter(({ isAvailable }) => isAvailable);
	const known = available.filter(({ isKnown }) => isKnown);
	const isSearching = words.length > 0;
	const start = known.length > 0 ? known : available;
	const found = group(
		isSearching
			? available.filter((product) => {
					const key = nameKey(`${product.name} ${product.size}`);
					return words.every((word) => key.includes(word));
				})
			: start,
	);
	const shown = found.slice(0, MAX_SHOWN);
	return (
		<div class="stack">
			{products.length > 0 && (
				<>
					<Field
						id="search"
						type="search"
						label={`Chercher chez ${shop.name}`}
						value={search}
						onChange={setSearch}
					/>
					{!isSearching && known.length > 0 && <p class="muted">Déjà commandés par le groupe</p>}
					{alert}
					{added && (
						<p role="status">
							<b>Ajouté : {added}</b>
						</p>
					)}
					<ul class="products">
						{shown.map(({ name: title, image, sizes }) => (
							<li key={title}>
								<Picture image={image} name={title} />
								<div>
									<b>{title}</b>
									<div class="sizes">
										{sizes.map((product) => (
											<button
												key={product.id}
												type="button"
												disabled={isBusy}
												aria-label={`Ajouter ${title} ${product.size}, ${francs(product.price)} CHF`}
												onClick={() =>
													void run(async () => {
														setAdded("");
														await change({
															type: "add",
															items: [{ item: { productId: product.id }, quantity: 1 }],
															...forGuest,
														});
														setAdded([title, product.size].filter(Boolean).join(", "));
													})
												}
											>
												{product.size || "Ajouter"}
												<b>{francs(product.price)}</b>
											</button>
										))}
									</div>
								</div>
							</li>
						))}
					</ul>
					{found.length === 0 && <p>Rien trouvé. Ajoutez l’article ci-dessous.</p>}
					{found.length > MAX_SHOWN && (
						<p class="muted">Et {found.length - MAX_SHOWN} autres : précisez votre recherche.</p>
					)}
				</>
			)}
			<details open={products.length === 0}>
				<summary>{products.length === 0 ? "Entrer un article" : "Article introuvable ?"}</summary>
				<ActionForm
					button="Ajouter à la commande"
					action={async () => {
						const product = { name, price: amountOf(price), ...(size.trim() ? { size } : null) };
						await change({ type: "add", items: [{ item: { product }, quantity: 1 }], ...forGuest });
						setName("");
						setSize("");
						setPrice("");
						setProducts(await loadProducts(shop.id));
					}}
				>
					<Field
						id="item"
						label="Article"
						value={name}
						onChange={setName}
						required
						maxLength={160}
					/>
					<div class="two">
						<Field
							id="size"
							label="Format (facultatif)"
							value={size}
							onChange={setSize}
							placeholder="sachet 50 g"
							maxLength={160}
						/>
						<Field
							id="item-price"
							label="Prix, CHF"
							inputMode="decimal"
							value={price}
							onChange={setPrice}
							required
							placeholder="12.50"
						/>
					</div>
				</ActionForm>
			</details>
		</div>
	);
}
