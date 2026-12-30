import type { Choice, Shop } from "@partant/core/order-math";
import { francs } from "@partant/core/order-math";
import { nameKey } from "@partant/core/text";
import { useEffect, useState } from "preact/hooks";
import { getProducts } from "./api.ts";
import { plural } from "./format.ts";
import { ActionButton, Field } from "./ui.tsx";
import { Picture } from "./visual.tsx";

/** Shown at once: more would make the phone slow. */
const PAGE = 30;

/** Products of a shop, kept while the app is open. */
const saved = new Map<string, Array<Choice>>();

async function loadProducts(shopId: string): Promise<Array<Choice>> {
	const latest = await getProducts(shopId);
	saved.set(shopId, latest);
	return latest;
}

interface Group {
	name: string;
	image: string | null;
	sizes: Array<Choice>;
}

/** The sizes of one product together, cheapest first. */
function group(products: Array<Choice>): Array<Group> {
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

/** Undefined while loading, null when it failed. */
export type Products = Array<Choice> | null | undefined;

export function useProducts(shopId: string): { products: Products; reload: () => Promise<void> } {
	const [products, setProducts] = useState<Products>(saved.get(shopId));
	useEffect(() => {
		loadProducts(shopId).then(setProducts, () => {
			setProducts((current) => current ?? null);
		});
	}, [shopId]);
	return {
		products,
		reload: async () => {
			setProducts(await loadProducts(shopId));
		},
	};
}

function List(props: {
	groups: Array<Group>;
	isBusy: boolean;
	onPick: ((product: Choice) => void) | undefined;
}) {
	const { groups, isBusy, onPick } = props;
	const [count, setCount] = useState(PAGE);
	return (
		<>
			<ul class="products">
				{groups.slice(0, count).map(({ name, image, sizes }) => (
					<li key={name}>
						<Picture image={image} name={name} />
						<div>
							<b>{name}</b>
							<div class="sizes">
								{sizes.map((product) => {
									const text = (
										<>
											{product.size || (onPick ? "Ajouter" : "")}
											<b>{francs(product.price)}</b>
										</>
									);
									return onPick ? (
										<button
											key={product.id}
											type="button"
											disabled={isBusy}
											aria-label={`Ajouter ${name} ${product.size}, ${francs(product.price)} CHF`}
											onClick={() => {
												onPick(product);
											}}
										>
											{text}
										</button>
									) : (
										<span key={product.id}>{text}</span>
									);
								})}
							</div>
						</div>
					</li>
				))}
			</ul>
			{groups.length > count && (
				<ActionButton
					quiet
					action={() => {
						setCount(count + PAGE);
					}}
				>
					Afficher plus
				</ActionButton>
			)}
		</>
	);
}

/** Everything one can order in a shop, with a search. `onPick` makes the sizes buttons. */
export function ProductList(props: {
	shop: Pick<Shop, "name">;
	products: Products;
	isBusy?: boolean;
	onPick?: (product: Choice) => void;
}) {
	const { shop, products, isBusy = false, onPick } = props;
	const [search, setSearch] = useState("");
	if (products === undefined) {
		return <p>Chargement des produits…</p>;
	}
	if (products === null) {
		return <p>Les produits n’ont pas pu être chargés. Tirez vers le bas pour réessayer.</p>;
	}
	if (products.length === 0) {
		return null;
	}
	const words = nameKey(search).split(" ").filter(Boolean);
	const matches = products.filter((product) => {
		const key = nameKey(`${product.name} ${product.size}`);
		return words.every((word) => key.includes(word));
	});
	const found = group(matches);
	const known = words.length === 0 ? group(products.filter(({ isKnown }) => isKnown)) : [];
	return (
		<>
			<Field
				id="search"
				type="search"
				label={`Chercher chez ${shop.name}`}
				value={search}
				onChange={setSearch}
			/>
			{known.length > 0 && (
				<>
					<h3>Déjà commandés par le groupe</h3>
					<List groups={known} isBusy={isBusy} onPick={onPick} />
					<h3>Tous les produits</h3>
				</>
			)}
			{words.length > 0 && (
				<p class="muted" role="status">
					{found.length === 0 ? "Rien trouvé." : plural(found.length, "produit")}
				</p>
			)}
			<List key={search} groups={found} isBusy={isBusy} onPick={onPick} />
		</>
	);
}
