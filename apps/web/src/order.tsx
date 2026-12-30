import type { Line, Order, Participant } from "@partant/core/order-math";
import {
	canJoin,
	fillBoxes,
	findMine,
	francs,
	isSettled,
	isStarter,
	missingAmount,
	shareCosts,
	shoppingList,
} from "@partant/core/order-math";
import { useState } from "preact/hooks";
import type { Change } from "./api.ts";
import { deleteOrder, saveTwint } from "./api.ts";
import { amountOf, fromField, showTime, toField } from "./format.ts";
import { linkTo, STAGES } from "./home.tsx";
import { Picker } from "./picker.tsx";
import { ActionButton, ActionForm, ConfirmButton, Field, Page, shareText, useNow } from "./ui.tsx";
import { Dot, Picture, Progress, sayProgress, ShopIcon } from "./visual.tsx";

interface Props {
	order: Order;
	now: number;
	userId: string;
	change: (change: Change) => Promise<void>;
}

const full = ({ name, size }: Pick<Line, "name" | "size">): string =>
	[name, size].filter(Boolean).join(", ");

function Stages({ order }: { order: Order }) {
	const stages = ["open", "ordered", "ready", "done"] as const;
	const at = ["open", "ordered", "ready", "done"].indexOf(order.stage);
	if (at === -1) {
		return (
			<p>
				<b>Cette commande est annulée. Personne ne doit rien.</b>
			</p>
		);
	}
	return (
		<ol class="stages">
			{stages.map((stage, index) => (
				<li
					key={stage}
					class={index <= at ? "on" : undefined}
					aria-current={index === at ? "step" : undefined}
				>
					{STAGES[stage]}
				</li>
			))}
		</ol>
	);
}

function Stepper(props: { label: string; value: number; onChange: (value: number) => void }) {
	const { label, value, onChange } = props;
	return (
		<div class="stepper">
			<span>{label}</span>
			<span>
				<button
					type="button"
					aria-label={`Moins : ${label}`}
					onClick={() => {
						onChange(Math.max(1, value - 1));
					}}
				>
					−
				</button>
				<b>{value} kg</b>
				<button
					type="button"
					aria-label={`Plus : ${label}`}
					onClick={() => {
						onChange(Math.min(1000, value + 1));
					}}
				>
					+
				</button>
			</span>
		</div>
	);
}

function BoxShare({
	order,
	change,
	person,
	guest,
}: Props & { person?: Participant; guest?: string }) {
	const [min, setMin] = useState(person?.minKg ?? 2);
	const [max, setMax] = useState(person?.maxKg ?? 4);
	const cost = (kg: number) =>
		francs((kg * ((order.boxPrice ?? 0) + order.shipping)) / (order.boxKg ?? 1));
	return (
		<div class="stack">
			<Stepper
				label="Je veux"
				value={min}
				onChange={(value) => {
					setMin(value);
					setMax(Math.max(value, max));
				}}
			/>
			<Stepper
				label="Au plus, si ça complète la caisse"
				value={max}
				onChange={(value) => {
					setMax(value);
					setMin(Math.min(value, min));
				}}
			/>
			<p class="muted">
				Environ {cost(min)} à {cost(max)} CHF, livraison comprise
			</p>
			<ActionButton
				action={() => change({ type: "want", min, max, ...(guest ? { guest } : null) })}
			>
				{person ? "Enregistrer" : "Je suis partant·e"}
			</ActionButton>
			{person && (
				<ActionButton quiet action={() => change({ type: "remove", participantId: person.id })}>
					Me retirer
				</ActionButton>
			)}
		</div>
	);
}

function GuestOrder(props: Props) {
	const [name, setName] = useState("");
	const guest = name.trim();
	return (
		<section>
			<details>
				<summary>Commander pour un voisin sans téléphone</summary>
				<div class="stack">
					<Field id="guest" label="Son prénom" value={name} onChange={setName} maxLength={30} />
					{guest &&
						(props.order.kind === "box" ? (
							<BoxShare {...props} guest={guest} />
						) : (
							<Picker shop={props.order.shop} change={props.change} guest={guest} />
						))}
				</div>
			</details>
		</section>
	);
}

function Payment({ order, userId, change }: Props) {
	const mine = findMine(order, userId);
	const amount = mine ? shareCosts(order).owed.get(mine.id) : undefined;
	const [isCopied, setIsCopied] = useState(false);
	const isCurrent = order.stage === "ordered" || order.stage === "ready";
	if (
		!mine ||
		amount === undefined ||
		!order.isPaymentAsked ||
		!isCurrent ||
		isStarter(order, userId)
	) {
		return null;
	}
	return (
		<section class="panel stack">
			<h2>Votre part</h2>
			<p class="amount">{francs(amount)} CHF</p>
			<p>
				TWINT à {order.starter.name} : <b>{order.twint ?? "numéro à demander"}</b>
			</p>
			{mine.payment === "confirmed" && <b>Paiement confirmé</b>}
			{mine.payment === "said" && <p>En attente de confirmation par {order.starter.name}.</p>}
			{mine.payment === "due" && (
				<>
					{order.twint && (
						<ActionButton
							quiet
							action={async () => {
								await navigator.clipboard.writeText((order.twint ?? "").replaceAll(" ", ""));
								setIsCopied(true);
							}}
						>
							{isCopied ? "Numéro copié" : "Copier le numéro"}
						</ActionButton>
					)}
					<ActionButton action={() => change({ type: "paid" })}>J’ai payé</ActionButton>
				</>
			)}
		</section>
	);
}

function PersonLines({ order, userId, now, change, person }: Props & { person: Participant }) {
	const canChange =
		(canJoin(order, now) && (person.userId === userId || person.addedBy === userId)) ||
		(order.stage === "open" && isStarter(order, userId));
	return (
		<ul class="products">
			{person.lines.map((line) => {
				const set = (quantity: number) =>
					change({ type: "quantity", lines: [{ id: line.id, quantity }] });
				return (
					<li key={line.id} class={line.isMissing ? "missing" : undefined}>
						<Picture image={line.image} name={line.name} />
						<div>
							{line.name}
							<span class="muted">
								{line.size && `${line.size} · `}
								{line.quantity > 1 && `${line.quantity} × `}
								{francs(line.price)}
								{line.isMissing && " · manquant"}
							</span>
						</div>
						{canChange && (
							<div class="counter">
								<ActionButton
									quiet
									label={`Un de moins : ${full(line)}`}
									action={() => set(line.quantity - 1)}
								>
									−
								</ActionButton>
								<ActionButton
									quiet
									label={`Un de plus : ${full(line)}`}
									action={() => set(line.quantity + 1)}
								>
									+
								</ActionButton>
							</div>
						)}
					</li>
				);
			})}
		</ul>
	);
}

function kiloText(order: Order, person: Participant): string {
	if (person.kg !== null) {
		return `${person.kg} kg`;
	}
	const { isFull, kg } = fillBoxes(order);
	const range =
		person.maxKg === person.minKg
			? `${person.minKg} kg`
			: `${person.minKg} kg, jusqu’à ${person.maxKg}`;
	const gets = kg.get(person.id);
	return isFull && gets !== person.minKg ? `${range} → ${gets} kg` : range;
}

const PAYMENTS = { due: "à payer", said: "dit avoir payé", confirmed: "payé" } as const;

function People(props: Props) {
	const { order, userId, change } = props;
	const { owed, goods, shipping, total } = shareCosts(order);
	const isMyOrder = isStarter(order, userId);
	return (
		<section>
			<h2>Les partants</h2>
			{order.participants.length === 0 && <p>Personne pour le moment.</p>}
			<ul>
				{order.participants.map((person) => {
					const isMe = person.userId === userId;
					const pays = person.userId !== order.starter.id;
					const isCurrent = order.stage === "ordered" || order.stage === "ready";
					return (
						<li key={person.id} class="person">
							<Dot order={order} person={person} />
							<div>
								<p class="split">
									<b>{isMe ? "Vous" : person.name}</b>
									<span>
										{!order.isPaymentAsked && "≈ "}
										{francs(owed.get(person.id) ?? 0)} CHF
									</span>
								</p>
								{order.kind === "box" ? (
									<p class="muted">{kiloText(order, person)}</p>
								) : (
									<PersonLines {...props} person={person} />
								)}
								{order.isPaymentAsked && (
									<p class="muted">
										{[pays && PAYMENTS[person.payment], person.isCollected && "récupéré"]
											.filter(Boolean)
											.join(" · ")}
									</p>
								)}
								<div class="buttons">
									{isMyOrder && pays && order.isPaymentAsked && isCurrent && (
										<ActionButton
											quiet
											action={() =>
												change({
													type: "confirm",
													participantId: person.id,
													payment: person.payment === "confirmed" ? "due" : "confirmed",
												})
											}
										>
											{person.payment === "confirmed" ? "Pas encore payé" : "Paiement reçu"}
										</ActionButton>
									)}
									{order.stage === "ready" && (isMyOrder || isMe || person.addedBy === userId) && (
										<ActionButton
											quiet
											action={() =>
												change({
													type: "collected",
													participantId: person.id,
													isCollected: !person.isCollected,
												})
											}
										>
											{person.isCollected ? "Pas encore récupéré" : "Récupéré"}
										</ActionButton>
									)}
									{order.stage === "open" && !isMe && (isMyOrder || person.addedBy === userId) && (
										<ActionButton
											quiet
											action={() => change({ type: "remove", participantId: person.id })}
										>
											Retirer
										</ActionButton>
									)}
								</div>
							</div>
						</li>
					);
				})}
			</ul>
			<dl class="total">
				<dt>Achats</dt>
				<dd>{francs(goods)}</dd>
				{shipping > 0 && (
					<>
						<dt>
							Livraison{" "}
							<span class="muted">
								({order.split === "equal" ? "parts égales" : "selon les achats"})
							</span>
						</dt>
						<dd>{francs(shipping)}</dd>
					</>
				)}
				<dt>
					<b>Total, CHF</b>
				</dt>
				<dd>
					<b>{francs(total)}</b>
				</dd>
			</dl>
		</section>
	);
}

function Prices({ order, change }: Props) {
	const lines = order.participants.flatMap((person) =>
		person.lines.map((line) => ({ ...line, person: person.name })),
	);
	const [prices, setPrices] = useState(
		() => new Map(lines.map(({ id, price }) => [id, francs(price)])),
	);
	const [missing, setMissing] = useState(
		() => new Set(lines.filter(({ isMissing }) => isMissing).map(({ id }) => id)),
	);
	const [boxPrice, setBoxPrice] = useState(francs(order.boxPrice ?? 0));
	const [shipping, setShipping] = useState(francs(shareCosts(order).shipping));
	const hadShipping = shareCosts(order).shipping > 0;
	const shippingField = (
		<Field
			id="real-shipping"
			label="Livraison payée, CHF"
			inputMode="decimal"
			value={shipping}
			onChange={setShipping}
		/>
	);
	const [twint, setTwint] = useState("");
	const save = () =>
		change({
			type: "prices",
			lines: lines.map(({ id }) => ({
				id,
				price: amountOf(prices.get(id) ?? ""),
				isMissing: missing.has(id),
			})),
			shipping: amountOf(shipping || "0"),
			...(order.kind === "box" ? { boxPrice: amountOf(boxPrice) } : null),
		});
	return (
		<>
			<p>
				{order.kind === "box"
					? "Entrez les prix réellement payés."
					: "Entrez les prix réellement payés, et décochez ce qui manque."}
			</p>
			<ActionForm button="Enregistrer les prix" action={save}>
				{order.kind === "box" && (
					<Field
						id="box-price"
						label="Prix par caisse, CHF"
						inputMode="decimal"
						value={boxPrice}
						onChange={setBoxPrice}
						required
					/>
				)}
				{lines.map((line) => (
					<div class="price-row" key={line.id}>
						<input
							type="checkbox"
							id={`has-${line.id}`}
							checked={!missing.has(line.id)}
							onChange={({ currentTarget }) => {
								const next = new Set(missing);
								if (currentTarget.checked) {
									next.delete(line.id);
								} else {
									next.add(line.id);
								}
								setMissing(next);
							}}
						/>
						<label for={`has-${line.id}`}>
							{full(line)}
							<span class="muted">
								{line.person}
								{line.quantity > 1 && `, ${line.quantity} ×`}
							</span>
						</label>
						<input
							inputMode="decimal"
							aria-label={`Prix de ${full(line)}`}
							value={prices.get(line.id)}
							onInput={({ currentTarget }) => {
								setPrices(new Map(prices).set(line.id, currentTarget.value));
							}}
						/>
					</div>
				))}
				{hadShipping ? (
					shippingField
				) : (
					<details>
						<summary>Ajouter des frais de livraison</summary>
						{shippingField}
					</details>
				)}
			</ActionForm>
			{!order.twint && (
				<Field
					id="twint"
					label="Votre numéro TWINT, pour être payé·e"
					type="tel"
					value={twint}
					onChange={setTwint}
					placeholder="079 123 45 67"
				/>
			)}
			<ConfirmButton
				question="Chacun verra sa part et votre numéro TWINT. Les prix ne pourront plus changer."
				yes="Oui, demander les paiements"
				action={async () => {
					if (!order.twint) {
						if (!twint.trim()) {
							throw new Error("Entrez d’abord votre numéro TWINT.");
						}
						await saveTwint(twint);
					}
					await save();
					await change({ type: "ask" });
				}}
			>
				Demander les paiements
			</ConfirmButton>
		</>
	);
}

/** What to paste in the group chat. */
function messageFor(order: Order): string {
	const link = `${location.origin}/${linkTo(order)}`;
	const { owed } = shareCosts(order);
	if (order.stage === "open") {
		const fill = order.kind === "box" ? fillBoxes(order) : null;
		let missing = "";
		if (fill) {
			missing = fill.isFull ? "La caisse est complète." : `Il manque ${fill.missing} kg.`;
		} else if (order.freeAbove !== null) {
			missing = sayProgress(order);
		}
		return [
			`${order.title} : qui est partant ?`,
			missing,
			`Jusqu’au ${showTime(order.deadline)} : ${link}`,
		]
			.filter(Boolean)
			.join("\n");
	}
	const waiting = order.participants.filter(
		({ id, userId, payment }) =>
			owed.has(id) && userId !== order.starter.id && payment !== "confirmed",
	);
	return [
		order.title,
		order.stage === "ready"
			? `C’est arrivé, à retirer${order.pickup && ` : ${order.pickup}`}`
			: "La commande est passée.",
		order.isPaymentAsked &&
			waiting.length > 0 &&
			`Reste à payer : ${waiting.map(({ id, name }) => `${name} ${francs(owed.get(id) ?? 0)}`).join(", ")} CHF`,
		link,
	]
		.filter(Boolean)
		.join("\n");
}

function Message({ order }: { order: Order }) {
	const [isCopied, setIsCopied] = useState(false);
	const text = messageFor(order);
	return (
		<section class="stack">
			<h2>Message pour le groupe</h2>
			<p class="message">{text}</p>
			<ActionButton
				quiet
				action={async () => {
					setIsCopied((await shareText(text)) === "copied");
				}}
			>
				{isCopied ? "Copié" : "Partager ce message"}
			</ActionButton>
		</section>
	);
}

function Edit({ order, change }: Props) {
	const [title, setTitle] = useState(order.title);
	const [deadline, setDeadline] = useState(toField(order.deadline));
	const [pickup, setPickup] = useState(order.pickup);
	return (
		<details>
			<summary>Modifier la commande</summary>
			<ActionForm
				button="Enregistrer"
				action={() =>
					change({
						type: "edit",
						title,
						pickup,
						deadline: deadline === toField(order.deadline) ? order.deadline : fromField(deadline),
					})
				}
			>
				<Field
					id="edit-title"
					label="Nom de la commande"
					value={title}
					onChange={setTitle}
					required
					maxLength={60}
				/>
				{order.stage === "open" && (
					<Field
						id="edit-deadline"
						label="Date limite pour participer"
						type="datetime-local"
						value={deadline}
						onChange={setDeadline}
						required
					/>
				)}
				<Field
					id="edit-pickup"
					label="Retrait : où et quand ? (facultatif)"
					value={pickup}
					onChange={setPickup}
					maxLength={100}
				/>
			</ActionForm>
		</details>
	);
}

function ShoppingList({ order }: { order: Order }) {
	const items = shoppingList(order);
	if (items.length === 0) {
		return null;
	}
	return (
		<details>
			<summary>Liste d’achat ({items.length})</summary>
			<ul>
				{items.map((item) => (
					<li key={`${item.id}`}>
						<b>{item.quantity} ×</b>{" "}
						{item.link ? (
							<a href={item.link} target="_blank" rel="noopener noreferrer">
								{full(item)}
							</a>
						) : (
							full(item)
						)}{" "}
						<span class="muted">{francs(item.price)}</span>
					</li>
				))}
			</ul>
		</details>
	);
}

function OpenOrder({ order, userId, now, change }: Props) {
	const { title, deadline, pickup } = order;
	const { goods } = shareCosts(order);
	const missing = missingAmount(order);
	const fill = order.kind === "box" ? fillBoxes(order) : null;
	const mine = findMine(order, userId);
	const isReady = goods > 0 && missing === 0 && (!fill || fill.isFull);
	const rest = (mine?.maxKg ?? 0) + (fill?.missing ?? 0);
	return (
		<>
			{fill && !fill.isFull && (
				<>
					<p>
						{fill.min > (order.boxKg ?? 0) && fill.extra > 0
							? `Il faut ${fill.missing} kg de plus pour une caisse supplémentaire, ou ${fill.extra} kg de moins.`
							: `Une caisse incomplète n’est pas commandée. Il manque ${fill.missing} kg.`}
					</p>
					{canJoin(order, now) && (
						<ActionButton quiet action={() => change({ type: "want", min: rest, max: rest })}>
							Je prends les {fill.missing} kg restants
						</ActionButton>
					)}
				</>
			)}
			{missing > 0 && goods > 0 && (
				<>
					<p>La commande pourra partir dès que le minimum est atteint.</p>
					<ConfirmButton
						question={`La livraison, ${francs(order.shipping)} CHF, sera partagée entre tous.`}
						yes="Oui, commander quand même"
						action={() => change({ type: "edit", title, deadline, pickup, allowsBelow: true })}
					>
						Commander sans le minimum
					</ConfirmButton>
				</>
			)}
			{isReady && (
				<ConfirmButton
					question={`Commandez d’abord chez ${order.shop.name}. Ensuite, plus personne ne pourra changer son panier.`}
					yes="Oui, j’ai passé la commande"
					action={() => change({ type: "close", version: order.version })}
				>
					Clore la commande
				</ConfirmButton>
			)}
			{goods === 0 && <p>Personne ne participe encore. Partagez le message ci-dessus.</p>}
		</>
	);
}

function StarterPanel(props: Props & { onDeleted: () => void }) {
	const { order, change } = props;
	const isCurrent = order.stage !== "done" && order.stage !== "cancelled";
	return (
		<section class="panel stack">
			<h2>Vous gérez cette commande</h2>
			{order.kind === "basket" && order.stage !== "ready" && isCurrent && (
				<ShoppingList order={order} />
			)}
			{order.stage === "open" && <OpenOrder {...props} />}
			{order.stage === "ordered" && !order.isPaymentAsked && (
				<Prices key={order.version} {...props} />
			)}
			{order.stage === "ordered" && order.isPaymentAsked && (
				<ActionButton action={() => change({ type: "ready" })}>
					C’est arrivé : prêt à retirer
				</ActionButton>
			)}
			{order.stage === "ready" &&
				(isSettled(order) ? (
					<ActionButton action={() => change({ type: "finish" })}>
						Terminer la commande
					</ActionButton>
				) : (
					<p>Confirmez les paiements et les retraits dans la liste, puis terminez la commande.</p>
				))}
			{isCurrent && <Edit key={`edit-${order.version}`} {...props} />}
			{isCurrent && !order.isPaymentAsked && (
				<ConfirmButton
					question="Tout le monde verra qu’elle est annulée. C’est définitif."
					yes="Oui, annuler la commande"
					action={() => change({ type: "cancel" })}
				>
					Annuler la commande
				</ConfirmButton>
			)}
			{!isCurrent && (
				<ConfirmButton
					question="Elle disparaîtra pour tout le monde. C’est définitif."
					yes="Oui, supprimer"
					action={async () => {
						await deleteOrder(order.id);
						props.onDeleted();
					}}
				>
					Supprimer la commande
				</ConfirmButton>
			)}
		</section>
	);
}

export function OrderPage(given: Omit<Props, "now"> & { onDeleted: () => void }) {
	const now = useNow();
	const props = { ...given, now };
	const { order, userId, change } = props;
	const isOpen = canJoin(order, now);
	const mine = findMine(order, userId);
	const isMyOrder = isStarter(order, userId);
	return (
		<Page
			title={order.title}
			isInner
			intro={
				<>
					<p>
						Lancée par {isMyOrder ? "vous" : order.starter.name}
						{order.stage === "open" &&
							`, ${isOpen ? "jusqu’au" : "délai passé le"} ${showTime(order.deadline)}`}
						{order.pickup && (
							<>
								<br />
								Retrait : {order.pickup}
							</>
						)}
					</p>
					<a class="place" href={`#lieu-${order.shop.id}`}>
						<ShopIcon shop={order.shop} />
						<b>{order.title === order.shop.name ? "Voir le lieu" : order.shop.name}</b>
						<span aria-hidden="true">›</span>
					</a>
					<Progress order={order} />
				</>
			}
		>
			<Stages order={order} />
			<Payment {...props} />
			{isOpen && (
				<section class="panel">
					<h2>{order.kind === "box" && mine ? "Votre quantité" : "Je participe"}</h2>
					{order.kind === "box" ? (
						<BoxShare key={mine?.id} {...props} {...(mine ? { person: mine } : null)} />
					) : (
						<Picker shop={order.shop} change={change} />
					)}
				</section>
			)}
			<People {...props} />
			{isOpen && <GuestOrder {...props} />}
			{(order.stage === "open" || isMyOrder) &&
				order.stage !== "done" &&
				order.stage !== "cancelled" && <Message order={order} />}
			{isMyOrder && <StarterPanel {...props} />}
		</Page>
	);
}
