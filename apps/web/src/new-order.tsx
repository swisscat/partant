import type { Idea, Order, Shop } from "@partant/core/order-math";
import { francs, toCentimes } from "@partant/core/order-math";
import { useState } from "preact/hooks";
import { changeIdeas, saveShop, startOrder } from "./api.ts";
import { eveningIn, fromField, toField } from "./format.ts";
import { ActionForm, Field, Page } from "./ui.tsx";

const NEW = "new";
const REMEMBERED = "partant-order-form";

/** What the person entered last time, on this phone. */
function remembered(): { pickup: string; twint: string } {
	try {
		// oxlint-disable-next-line typescript/no-unsafe-assignment -- written below
		const saved: { pickup?: string; twint?: string } = JSON.parse(
			localStorage.getItem(REMEMBERED) ?? "{}",
		);
		return { pickup: saved.pickup ?? "", twint: saved.twint ?? "" };
	} catch {
		return { pickup: "", twint: "" };
	}
}

export function amountOf(text: string): number {
	const amount = toCentimes(text);
	if (amount === null) {
		throw new Error("Entrez les montants ainsi : 12.50");
	}
	return amount;
}

/** Adds https:// when it is missing. */
function linkOf(text: string): string | null {
	const link = text.trim();
	if (!link) {
		return null;
	}
	return /^https?:\/\//.test(link) ? link.replace(/^http:/, "https:") : `https://${link}`;
}

export function NewOrder(props: {
	shops: Array<Shop>;
	idea: Idea | undefined;
	onStarted: (order: Order) => Promise<void>;
}) {
	const { shops, idea } = props;
	const [first] = shops;
	const [isBox, setIsBox] = useState(false);
	const [shopId, setShopId] = useState(first?.id ?? NEW);
	const [shopName, setShopName] = useState("");
	const [shopLink, setShopLink] = useState("");
	const [title, setTitle] = useState(idea?.text.slice(0, 60) ?? "");
	const [shipping, setShipping] = useState(first ? francs(first.shipping) : "");
	const [freeAbove, setFreeAbove] = useState(first?.freeAbove ? francs(first.freeAbove) : "");
	const [split, setSplit] = useState<"spent" | "equal">("spent");
	const [kg, setKg] = useState("");
	const [price, setPrice] = useState("");
	const [deadline, setDeadline] = useState(toField(eveningIn(7)));
	const [pickup, setPickup] = useState(remembered().pickup);
	const [twint, setTwint] = useState(remembered().twint);

	const choose = (id: string) => {
		setShopId(id);
		const shop = shops.find((other) => other.id === id);
		setShipping(shop ? francs(shop.shipping) : "");
		setFreeAbove(shop?.freeAbove ? francs(shop.freeAbove) : "");
	};
	const start = async () => {
		const shippingAmount = amountOf(shipping || "0");
		const freeAmount = freeAbove.trim() ? amountOf(freeAbove) : null;
		const box = isBox ? { box: { kg: Number(kg), price: amountOf(price) } } : null;
		const shop =
			shopId === NEW
				? await saveShop({
						name: shopName,
						link: linkOf(shopLink),
						shipping: shippingAmount,
						freeAbove: freeAmount,
					})
				: { id: shopId };
		// If starting the order then fails, the new shop is not created twice.
		setShopId(shop.id);
		const order = await startOrder({
			title,
			shopId: shop.id,
			deadline: fromField(deadline),
			pickup,
			twint,
			shipping: shippingAmount,
			freeAbove: isBox ? null : freeAmount,
			split,
			...box,
		});
		try {
			localStorage.setItem(REMEMBERED, JSON.stringify({ pickup, twint }));
		} catch {
			// Private browsing: they enter it again next time.
		}
		if (idea) {
			await changeIdeas({ type: "remove", id: idea.id }).catch(() => null);
		}
		await props.onStarted(order);
	};

	return (
		<Page
			title="Lancer une commande"
			isInner
			intro={<p>Vous passez la commande, avancez l’argent et organisez le retrait.</p>}
		>
			<ActionForm button="Lancer" action={start}>
				<div class="choices">
					{[
						{ box: false, name: "Panier libre", help: "Chacun choisit ses articles" },
						{ box: true, name: "Caisse à partager", help: "On complète des caisses entières" },
					].map(({ box, name, help }) => (
						<button
							key={name}
							type="button"
							aria-pressed={isBox === box}
							onClick={() => {
								setIsBox(box);
							}}
						>
							<b>{name}</b>
							<span class="muted">{help}</span>
						</button>
					))}
				</div>
				<label>
					Lieu de commande
					<select
						id="shop"
						value={shopId}
						onChange={(event) => {
							choose(event.currentTarget.value);
						}}
					>
						{shops.map(({ id, name }) => (
							<option key={id} value={id}>
								{name}
							</option>
						))}
						{!shops.some(({ id }) => id === shopId) && shopId !== NEW && (
							<option value={shopId}>{shopName}</option>
						)}
						<option value={NEW}>Nouveau lieu…</option>
					</select>
				</label>
				{shopId === NEW && (
					<>
						<Field
							id="shop-name"
							label="Nom de la boutique ou de la ferme"
							value={shopName}
							onChange={setShopName}
							required
							maxLength={60}
						/>
						<Field
							id="shop-link"
							label="Son site (facultatif)"
							value={shopLink}
							onChange={setShopLink}
							placeholder="www.exemple.ch"
						/>
					</>
				)}
				<Field
					id="title"
					label="Quoi ?"
					value={title}
					onChange={setTitle}
					required
					maxLength={60}
					placeholder={isBox ? "Oranges bio" : "Épices"}
				/>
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
				<div class="two">
					<Field
						id="shipping"
						label="Livraison, CHF"
						inputMode="decimal"
						value={shipping}
						onChange={setShipping}
						placeholder="0"
					/>
					{!isBox && (
						<Field
							id="free"
							label="Offerte au-dessus de"
							inputMode="decimal"
							value={freeAbove}
							onChange={setFreeAbove}
							placeholder="jamais"
						/>
					)}
				</div>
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
				<Field
					id="deadline"
					label="Date limite pour participer"
					type="datetime-local"
					value={deadline}
					onChange={setDeadline}
					required
				/>
				<Field
					id="pickup"
					label="Retrait : où et quand ?"
					value={pickup}
					onChange={setPickup}
					required
					maxLength={100}
					placeholder="Chez moi, en soirée"
				/>
				<Field
					id="twint"
					label="Votre numéro TWINT, visible par les participants"
					type="tel"
					value={twint}
					onChange={setTwint}
					required
					placeholder="079 123 45 67"
				/>
			</ActionForm>
		</Page>
	);
}
