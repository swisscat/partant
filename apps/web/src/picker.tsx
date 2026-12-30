import type { Shop } from "@partant/core/order-math";
import { useState } from "preact/hooks";
import type { Change } from "./api.ts";
import { amountOf } from "./format.ts";
import { ProductList, useProducts } from "./products.tsx";
import { ActionForm, Field, useAction } from "./ui.tsx";

/** Adds products to someone's basket. */
export function Picker(props: {
	shop: Pick<Shop, "id" | "name">;
	change: (change: Change) => Promise<void>;
	guest?: string;
}) {
	const { shop, change, guest } = props;
	const { products, reload } = useProducts(shop.id);
	const [name, setName] = useState("");
	const [size, setSize] = useState("");
	const [price, setPrice] = useState("");
	const [added, setAdded] = useState("");
	const { isBusy, run, alert } = useAction();
	const forGuest = guest ? { guest } : null;
	const isEmpty = products?.length === 0;
	return (
		<div class="stack">
			{alert}
			{added && (
				<p class="added" role="status">
					Ajouté : {added}
				</p>
			)}
			<ProductList
				shop={shop}
				products={products}
				isBusy={isBusy}
				onPick={(product) =>
					void run(async () => {
						setAdded("");
						await change({
							type: "add",
							items: [{ item: { productId: product.id }, quantity: 1 }],
							...forGuest,
						});
						setAdded([product.name, product.size].filter(Boolean).join(", "));
					})
				}
			/>
			<details open={isEmpty}>
				<summary>{isEmpty ? "Entrer un article" : "Article introuvable ?"}</summary>
				<ActionForm
					button="Ajouter à la commande"
					action={async () => {
						const product = { name, price: amountOf(price), ...(size.trim() ? { size } : null) };
						await change({ type: "add", items: [{ item: { product }, quantity: 1 }], ...forGuest });
						setName("");
						setSize("");
						setPrice("");
						await reload();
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
