import type { Order, Participant, Shop } from "@partant/core/order-math";
import { fillBoxes, francs, missingAmount, shareCosts } from "@partant/core/order-math";
import { useState } from "preact/hooks";
import { showRound } from "./format.ts";

const COLORS = [
	"#ff9a3d",
	"#ffd23f",
	"#ff9fb2",
	"#8fd9cc",
	"#c9b6ff",
	"#e9e2cf",
	"#a8d86e",
	"#9cc9ff",
] as const;

const colorOf = (order: Order, person: Participant): string =>
	COLORS[order.participants.indexOf(person) % COLORS.length] ?? COLORS[0];
const initial = (name: string): string => name.slice(0, 1).toUpperCase();

export function Dot({ order, person }: { order: Order; person: Participant }) {
	return (
		<span class="dot" style={{ background: colorOf(order, person) }} aria-hidden="true">
			{initial(person.name)}
		</span>
	);
}

/** More would be too small to read. */
const MAX_FRUITS = 80;

function Boxes({ order }: { order: Order }) {
	const size = order.boxKg ?? 1;
	const fill = fillBoxes(order);
	const isPlaced = order.stage !== "open" && order.stage !== "cancelled";
	const fruits: Array<{ person: Participant; isMaybe: boolean }> = [];
	const put = (count: (person: Participant) => number, isMaybe: boolean) => {
		for (const person of order.participants) {
			for (let kg = 0; kg < count(person); kg += 1) {
				fruits.push({ person, isMaybe });
			}
		}
	};
	put((person) => (isPlaced ? (person.kg ?? 0) : (person.minKg ?? 0)), false);
	if (!isPlaced) {
		put((person) => (person.maxKg ?? 0) - (person.minKg ?? 0), true);
	}
	const total = isPlaced ? fruits.length : fill.goal;
	let text = `${fill.min} kg demandés, jusqu’à ${fill.max}. Il manque ${fill.missing} kg.`;
	if (isPlaced) {
		text = `${total} kg commandés`;
	} else if (fill.max === 0) {
		text = `${size} kg à partager`;
	} else if (fill.isFull) {
		text =
			fill.goal === size ? `Caisse complète : ${size} kg` : `Caisses complètes : ${fill.goal} kg`;
	}
	return (
		<div class="crate">
			{total <= MAX_FRUITS && (
				<div aria-hidden="true">
					{Array.from({ length: Math.ceil(total / size) }, (_, box) => (
						<div class="box" key={box}>
							{Array.from({ length: size }, (__, index) => {
								const fruit = fruits[box * size + index];
								const color = fruit ? colorOf(order, fruit.person) : "";
								return (
									<span
										key={index}
										class={fruit ? (fruit.isMaybe ? "fruit maybe" : "fruit") : "fruit empty"}
										style={fruit?.isMaybe ? { borderColor: color } : { background: color }}
									>
										{fruit && initial(fruit.person.name)}
									</span>
								);
							})}
						</div>
					))}
				</div>
			)}
			<p>{text}</p>
		</div>
	);
}

/** How far a basket is from what it needs. */
export function sayProgress(order: Order): string {
	const { goods, shipping } = shareCosts(order);
	if (order.freeAbove === null || order.stage !== "open") {
		return `${francs(goods)} CHF d’achats`;
	}
	const missing = missingAmount(order);
	if (missing > 0) {
		return `${francs(goods)} sur ${showRound(order.freeAbove)} CHF. Encore ${francs(missing)} pour atteindre le minimum.`;
	}
	return shipping > 0
		? `${francs(goods)} CHF. Encore ${francs(order.freeAbove + 5 - goods)} pour éviter les frais de livraison.`
		: `${francs(goods)} CHF d’achats`;
}

function Basket({ order }: { order: Order }) {
	const { goods, spent } = shareCosts(order);
	const length = Math.max(order.freeAbove ?? 0, goods, 1);
	return (
		<div class="crate">
			<div class="bar" aria-hidden="true">
				{order.participants.map((person) => (
					<i
						key={person.id}
						style={{
							width: `${((spent.get(person.id) ?? 0) / length) * 100}%`,
							background: colorOf(order, person),
						}}
					>
						{initial(person.name)}
					</i>
				))}
			</div>
			<p>{sayProgress(order)}</p>
		</div>
	);
}

/** How far the order is, coloured by neighbour. */
export const Progress = ({ order }: { order: Order }) =>
	order.kind === "box" ? <Boxes order={order} /> : <Basket order={order} />;

/** A product's picture, from the shop. Without one, or if it does not load, its first letter. */
export function Picture({ image, name }: { image: string | null; name: string }) {
	const [failed, setFailed] = useState<string | null>(null);
	if (!image || failed === image) {
		return (
			<span class="picture none" aria-hidden="true">
				{initial(name)}
			</span>
		);
	}
	return (
		<img
			class="picture"
			src={image}
			alt=""
			width="56"
			height="56"
			loading="lazy"
			referrerpolicy="no-referrer"
			onError={() => {
				setFailed(image);
			}}
		/>
	);
}

/** The shop's own picture, or its emoji. */
export function ShopIcon({ shop }: { shop: Pick<Shop, "name" | "icon"> }) {
	const { name, icon } = shop;
	return icon && !icon.startsWith("https:") ? (
		<span class="picture none" aria-hidden="true">
			{icon}
		</span>
	) : (
		<Picture image={icon} name={name} />
	);
}
