import type { Shop, Split } from "@partant/core/order-math";
import { francs } from "@partant/core/order-math";
import { useState } from "preact/hooks";
import { saveShop } from "./api.ts";
import { amountOf, showTerms } from "./format.ts";
import { ProductList, useProducts } from "./products.tsx";
import { ActionForm, Field, Page } from "./ui.tsx";
import { ShopIcon } from "./visual.tsx";

const EMOJIS = ["🛒", "🌶️", "🍊", "🍎", "🥕", "🧀", "🥖", "🥩", "🐟", "🍯", "🍷", "☕"] as const;

/** Adds https:// when it is missing. */
function linkOf(text: string): string | null {
	const link = text.trim();
	if (!link) {
		return null;
	}
	return /^https?:\/\//.test(link) ? link.replace(/^http:/, "https:") : `https://${link}`;
}

export function ShopForm(props: { shop?: Shop; onSaved: (shop: Shop) => Promise<void> }) {
	const { shop } = props;
	const [name, setName] = useState(shop?.name ?? "");
	const hasPicture = shop?.icon?.startsWith("https:") ?? false;
	const [emoji, setEmoji] = useState(shop && !hasPicture ? shop.icon : EMOJIS[0]);
	const [picture, setPicture] = useState(hasPicture ? (shop?.icon ?? "") : "");
	const [usesPicture, setUsesPicture] = useState(hasPicture);
	const pictureLink = linkOf(picture);
	const icon = usesPicture && pictureLink ? pictureLink : emoji;
	const [isBox, setIsBox] = useState(Boolean(shop?.box));
	const [kg, setKg] = useState(String(shop?.box?.kg ?? ""));
	const [price, setPrice] = useState(shop?.box ? francs(shop.box.price) : "");
	const [shipping, setShipping] = useState(shop ? francs(shop.shipping) : "");
	const [freeAbove, setFreeAbove] = useState(shop?.freeAbove ? francs(shop.freeAbove) : "");
	const [link, setLink] = useState(shop?.link ?? "");
	const [split, setSplit] = useState<Split>(shop?.split ?? "spent");
	// An emoji set by Claude may not be among ours.
	const other =
		shop?.icon && !hasPicture && !EMOJIS.some((mine) => mine === shop.icon) ? [shop.icon] : [];
	const choices = [...(pictureLink ? [pictureLink] : []), ...other, ...EMOJIS];
	return (
		<ActionForm
			button="Enregistrer"
			action={async () => {
				await props.onSaved(
					await saveShop({
						...(shop ? { id: shop.id } : null),
						name,
						icon,
						link: linkOf(link),
						shipping: amountOf(shipping || "0"),
						freeAbove: freeAbove.trim() && !isBox ? amountOf(freeAbove) : null,
						split,
						box: isBox ? { kg: Number(kg), price: amountOf(price) } : null,
					}),
				);
			}}
		>
			<Field
				id="shop-name"
				label="Nom de la boutique ou de la ferme"
				value={name}
				onChange={setName}
				required
				maxLength={60}
			/>
			<fieldset class="icons">
				<legend>Image</legend>
				{choices.map((choice) => (
					<label key={choice}>
						<input
							type="radio"
							name="icon"
							aria-label={choice.startsWith("https:") ? "Logo du lieu" : choice}
							checked={choice === icon}
							onChange={() => {
								const isPicture = choice === pictureLink;
								setUsesPicture(isPicture);
								if (!isPicture) {
									setEmoji(choice);
								}
							}}
						/>
						<ShopIcon shop={{ name, icon: choice }} />
					</label>
				))}
			</fieldset>
			<div class="choices">
				{[
					{ box: false, title: "Articles", help: "Chacun choisit les siens" },
					{ box: true, title: "Caisse", help: "On partage une caisse entière" },
				].map(({ box, title, help }) => (
					<button
						key={title}
						type="button"
						aria-pressed={isBox === box}
						onClick={() => {
							setIsBox(box);
						}}
					>
						<b>{title}</b>
						<span class="muted">{help}</span>
					</button>
				))}
			</div>
			{isBox && (
				<div class="two">
					<Field
						id="kg"
						label="Kg par caisse"
						type="number"
						value={kg}
						onChange={setKg}
						required
						min={1}
						max={1000}
					/>
					<Field
						id="price"
						label="Prix par caisse, CHF"
						inputMode="decimal"
						value={price}
						onChange={setPrice}
						required
					/>
				</div>
			)}
			{!isBox && (
				<Field
					id="free"
					label="Minimum de commande, CHF"
					inputMode="decimal"
					value={freeAbove}
					onChange={setFreeAbove}
					placeholder="aucun"
				/>
			)}
			<details>
				<summary>Plus d’options</summary>
				<div class="stack">
					<Field
						id="shipping"
						label={isBox || !freeAbove.trim() ? "Livraison, CHF" : "Livraison sous le minimum, CHF"}
						inputMode="decimal"
						value={shipping}
						onChange={setShipping}
						placeholder="0"
					/>
					<Field
						id="picture"
						label="Adresse d’une image ou d’un logo"
						value={picture}
						onChange={(value) => {
							setPicture(value);
							setUsesPicture(value.trim() !== "");
						}}
						placeholder="www.exemple.ch/logo.png"
					/>
					<Field
						id="shop-link"
						label="Site"
						value={link}
						onChange={setLink}
						placeholder="www.exemple.ch"
					/>
					<label>
						Partage de la livraison
						<select
							id="split"
							value={split}
							onChange={(event) => {
								setSplit(event.currentTarget.value === "equal" ? "equal" : "spent");
							}}
						>
							<option value="spent">Selon les achats de chacun</option>
							<option value="equal">Parts égales</option>
						</select>
					</label>
				</div>
			</details>
		</ActionForm>
	);
}

function Catalogue({ shop }: { shop: Shop }) {
	const { products } = useProducts(shop.id);
	return (
		<section class="stack">
			<h2>Articles</h2>
			{products?.length === 0 && (
				<p>
					Aucun pour le moment. Demandez à Claude de les ajouter depuis le site, ou entrez-les en
					commandant.
				</p>
			)}
			<ProductList shop={shop} products={products} />
		</section>
	);
}

export function ShopPage({
	shop,
	onSaved,
}: {
	shop: Shop;
	onSaved: (shop: Shop) => Promise<void>;
}) {
	const [visit, setVisit] = useState(0);
	return (
		<Page
			title={shop.name}
			isInner
			intro={
				<>
					<div class="place">
						<ShopIcon shop={shop} />
						<p>
							{showTerms(shop)}
							{shop.link && (
								<>
									<br />
									<a href={shop.link} target="_blank" rel="noopener noreferrer">
										Voir le site
									</a>
								</>
							)}
						</p>
					</div>
					<a class="button dark" href={`#nouvelle-${shop.id}`}>
						Lancer une commande
					</a>
				</>
			}
		>
			<details key={visit}>
				<summary>Modifier ce lieu</summary>
				<ShopForm
					shop={shop}
					onSaved={async (saved) => {
						await onSaved(saved);
						setVisit(visit + 1);
					}}
				/>
			</details>
			{!shop.box && <Catalogue shop={shop} />}
		</Page>
	);
}
