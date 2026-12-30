import type { Idea, Order, Shop } from "@partant/core/order-math";
import { francs } from "@partant/core/order-math";
import { useState } from "preact/hooks";
import { changeIdeas, startOrder } from "./api.ts";
import { eveningIn, fromField, showTerms, showTime, toField } from "./format.ts";
import { ActionForm, Field, Page } from "./ui.tsx";
import { ShopIcon } from "./visual.tsx";

/** Only what changes from one order to the next. The rest belongs to the shop. */
export function NewOrder(props: {
	shops: Array<Shop>;
	/** Chosen on the shop's page. */
	shopId: string;
	idea: Idea | undefined;
	onStarted: (order: Order) => Promise<void>;
}) {
	const { shops, idea } = props;
	const [shopId, setShopId] = useState(props.shopId);
	const [title, setTitle] = useState(idea?.text.slice(0, 60) ?? "");
	const [deadline, setDeadline] = useState(toField(eveningIn(7)));
	const [pickup, setPickup] = useState("");
	const [allowsBelow, setAllowsBelow] = useState(false);
	const shop = shops.find(({ id }) => id === shopId) ?? shops[0];

	if (!shop) {
		return (
			<Page title="Lancer une commande" isInner>
				<div class="stack">
					<p>Ajoutez d’abord la boutique ou la ferme où commander.</p>
					<a class="button" href="#lieu-nouveau">
						Ajouter un lieu
					</a>
				</div>
			</Page>
		);
	}
	return (
		<Page
			title="Lancer une commande"
			isInner
			intro={<p>Vous passez la commande, avancez l’argent et organisez le retrait.</p>}
		>
			<ActionForm
				button="Lancer"
				action={async () => {
					const order = await startOrder({
						title: title.trim() || shop.name,
						shopId: shop.id,
						deadline: fromField(deadline),
						pickup,
						allowsBelow,
					});
					if (idea) {
						await changeIdeas({ type: "remove", id: idea.id }).catch(() => null);
					}
					await props.onStarted(order);
				}}
			>
				<fieldset class="shops">
					<legend>Où ?</legend>
					{shops.map((other) => (
						<label key={other.id}>
							<input
								type="radio"
								name="shop"
								checked={other === shop}
								onChange={() => {
									setShopId(other.id);
								}}
							/>
							<ShopIcon shop={other} />
							<span>
								<b>{other.name}</b>
								<span class="muted">{showTerms(other)}</span>
							</span>
						</label>
					))}
					<a href="#lieu-nouveau">Ajouter un lieu</a>
				</fieldset>
				<p class="muted">Ouverte jusqu’au {showTime(fromField(deadline) || eveningIn(7))}</p>
				<details>
					<summary>Plus d’options</summary>
					<div class="stack">
						<Field
							id="deadline"
							label="Jusqu’à quand ?"
							type="datetime-local"
							value={deadline}
							onChange={setDeadline}
							required
						/>
						<Field
							id="title"
							label="Nom de la commande"
							value={title}
							onChange={setTitle}
							maxLength={60}
							placeholder={shop.name}
						/>
						<Field
							id="pickup"
							label="Retrait : où et quand ?"
							value={pickup}
							onChange={setPickup}
							maxLength={100}
							placeholder="Chez moi, en soirée"
						/>
						{!shop.box && shop.freeAbove !== null && (
							<label class="check">
								<input
									type="checkbox"
									checked={allowsBelow}
									onChange={(event) => {
										setAllowsBelow(event.currentTarget.checked);
									}}
								/>
								<span>
									Commander même sous le minimum
									<span class="muted">
										La livraison, {francs(shop.shipping)} CHF, serait alors partagée
									</span>
								</span>
							</label>
						)}
					</div>
				</details>
			</ActionForm>
		</Page>
	);
}
