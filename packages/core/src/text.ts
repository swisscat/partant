/** Two names that look alike have the same key: "Léa" and "lea". Also runs on the phone. */
export const nameKey = (name: string): string =>
	name
		.normalize("NFD")
		.replaceAll(/\p{M}/gu, "")
		.replaceAll("’", "'")
		.replaceAll("œ", "oe")
		.replaceAll("Œ", "oe")
		.replaceAll(/\s+/g, " ")
		.trim()
		.toLowerCase();
