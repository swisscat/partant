import type { Shop } from "@partant/core/order-math";
import { francs, toCentimes } from "@partant/core/order-math";

const dayTime = new Intl.DateTimeFormat("fr-CH", {
	weekday: "short",
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
});

export const showTime = (time: number): string => dayTime.format(time);

/** For a datetime-local field, in the phone's time. */
export function toField(time: number): string {
	const offset = new Date(time).getTimezoneOffset() * 60_000;
	return new Date(time - offset).toISOString().slice(0, 16);
}

export const fromField = (value: string): number => new Date(value).getTime();

/** A date some days from now, in the evening. */
export function eveningIn(days: number): number {
	const date = new Date();
	date.setDate(date.getDate() + days);
	date.setHours(20, 0, 0, 0);
	return date.getTime();
}

export const plural = (count: number, word: string): string =>
	`${count} ${word}${count > 1 ? "s" : ""}`;

export function amountOf(text: string): number {
	const amount = toCentimes(text);
	if (amount === null) {
		throw new Error("Entrez les montants ainsi : 12.50");
	}
	return amount;
}

/** What ordering there costs besides the items, or for a whole box. */
export function showTerms({ box, shipping, freeAbove }: Shop): string {
	const delivery = shipping === 0 ? "Sans frais de livraison" : `Livraison ${francs(shipping)} CHF`;
	if (box) {
		return `Caisse de ${box.kg} kg à ${francs(box.price)} CHF. ${delivery}`;
	}
	return freeAbove === null || shipping === 0
		? delivery
		: `${delivery}, offerte au-dessus de ${francs(freeAbove)}`;
}
