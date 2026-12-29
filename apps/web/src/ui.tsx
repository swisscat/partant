import type { ComponentChildren } from "preact";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import "./style.css";

/** What a button does. */
type Action = () => void | Promise<void>;

/** Closing the phone's own window is not an error. */
export function messageOf(error: unknown): string {
	if (!(error instanceof Error)) {
		return "Une erreur est survenue. Réessayez.";
	}
	const { name, message } = error;
	if (name === "NotAllowedError" || name === "AbortError") {
		return "Confirmation annulée. Réessayez quand vous voulez.";
	}
	if (name === "InvalidStateError") {
		return "Ce téléphone a déjà un accès. Connectez-vous.";
	}
	if (name === "TimeoutError" || message === "Failed to fetch" || message === "Load failed") {
		return "Pas de connexion. Réessayez.";
	}
	return message;
}

/** Runs one thing at a time, and shows what went wrong. */
export function useAction() {
	const [isBusy, setIsBusy] = useState(false);
	const [error, setError] = useState("");
	const run = async (action: Action) => {
		setIsBusy(true);
		setError("");
		try {
			await action();
		} catch (error_) {
			setError(messageOf(error_));
		}
		setIsBusy(false);
	};
	const alert = error && (
		<p class="error" role="alert">
			{error}
		</p>
	);
	return { isBusy, run, alert };
}

export function ActionButton(props: {
	action: Action;
	children: ComponentChildren;
	quiet?: boolean;
	/** For screen readers, when what is shown is only a sign. */
	label?: string;
}) {
	const { isBusy, run, alert } = useAction();
	return (
		<>
			<button
				type="button"
				class={props.quiet ? "button quiet" : "button"}
				disabled={isBusy}
				aria-label={props.label}
				onClick={() => void run(props.action)}
			>
				{props.children}
			</button>
			{alert}
		</>
	);
}

/** Shows a link, with a button that copies or shares it. */
export function LinkField({ label, url, text }: { label: string; url: string; text: string }) {
	const [isCopied, setIsCopied] = useState(false);
	const canShare = "share" in navigator;
	return (
		<div class="stack">
			<label>
				{label}
				<input
					readOnly
					value={url}
					onFocus={(event) => {
						event.currentTarget.select();
					}}
				/>
			</label>
			<ActionButton
				action={async () => {
					// Copying gives the link alone, sharing says what it is.
					if (canShare) {
						await shareText(`${text}\n${url}`);
						return;
					}
					await navigator.clipboard.writeText(url);
					setIsCopied(true);
				}}
			>
				{canShare && "Partager le lien"}
				{!canShare && (isCopied ? "Copié" : "Copier le lien")}
			</ActionButton>
		</div>
	);
}

/** Asks once more before something that cannot be undone. */
export function ConfirmButton(props: {
	action: Action;
	children: ComponentChildren;
	question: ComponentChildren;
	yes: string;
}) {
	const [isSure, setIsSure] = useState(false);
	if (!isSure) {
		return (
			<ActionButton
				quiet
				action={() => {
					setIsSure(true);
				}}
			>
				{props.children}
			</ActionButton>
		);
	}
	return (
		<div class="stack sure">
			<p>{props.question}</p>
			<ActionButton action={props.action}>{props.yes}</ActionButton>
			<ActionButton
				quiet
				action={() => {
					setIsSure(false);
				}}
			>
				Non
			</ActionButton>
		</div>
	);
}

export function Page(props: {
	title: string;
	children: ComponentChildren;
	/** Under the title, on the orange band. */
	intro?: ComponentChildren;
	/** Shows a way back to the home page. */
	isInner?: boolean;
	corner?: ComponentChildren;
}) {
	return (
		<>
			<header>
				<div class="column">
					<div class="top">
						{props.isInner && (
							<a class="back" href="#">
								‹ Retour
							</a>
						)}
						<p class="brand">
							<img src="/logo.svg" alt="" width="40" height="40" />
							Partant
						</p>
						{props.corner}
					</div>
					<h1>{props.title}</h1>
					{props.intro}
				</div>
			</header>
			<main class="column">{props.children}</main>
		</>
	);
}

type FieldType = "text" | "tel" | "number" | "datetime-local" | "search";

interface InputProps {
	value: string;
	onInput: (event: { currentTarget: HTMLInputElement }) => void;
	id?: string;
	inputMode?: "decimal" | "numeric";
	placeholder?: string;
	required?: boolean;
	maxLength?: number;
	min?: number;
	max?: number;
}

function Input({ type, ...common }: InputProps & { type: FieldType }) {
	switch (type) {
		case "number":
			return <input {...common} type="number" />;
		case "datetime-local":
			return <input {...common} type="datetime-local" />;
		case "search":
			return <input {...common} type="search" />;
		case "tel":
			return <input {...common} type="tel" />;
		default:
			return <input {...common} type="text" />;
	}
}

export function Field(
	props: Omit<InputProps, "onInput"> & {
		label: ComponentChildren;
		onChange: (value: string) => void;
		type?: FieldType;
	},
) {
	const { label, onChange, type = "text", ...input } = props;
	return (
		<label>
			{label}
			<Input
				{...input}
				type={type}
				onInput={(event) => {
					onChange(event.currentTarget.value);
				}}
			/>
		</label>
	);
}

const CLOCK_MS = 30_000;

/** The time, kept up to date while the page is open: deadlines pass. */
export function useNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => {
			setNow(Date.now());
		}, CLOCK_MS);
		return () => {
			clearInterval(timer);
		};
	}, []);
	return now;
}

/** Opens the phone's share window. Where there is none, copies the text, and says so. */
export async function shareText(text: string): Promise<"copied" | "shared"> {
	if (typeof navigator.share !== "function") {
		await navigator.clipboard.writeText(text);
		return "copied";
	}
	await navigator.share({ text }).catch((error: unknown) => {
		// Closing the share window is not an error.
		if (!(error instanceof Error) || error.name !== "AbortError") {
			throw error;
		}
	});
	return "shared";
}

/** A form that runs one thing at a time, with its button and what went wrong. */
export function ActionForm(props: { action: Action; button: string; children: ComponentChildren }) {
	const { isBusy, run, alert } = useAction();
	return (
		<form
			class="stack"
			onSubmit={(event) => {
				event.preventDefault();
				void run(props.action);
			}}
		>
			{props.children}
			<button type="submit" class="button" disabled={isBusy}>
				{props.button}
			</button>
			{alert}
		</form>
	);
}

/** The part of the address after the #, which browsers never send to the server. */
export const secret = (): string => location.hash.slice(1);

export function mount(content: ComponentChildren): void {
	const root = document.querySelector("#app");
	if (root) {
		render(content, root);
	}
}

/** For pages opened by a link: another one opened in the same tab only changes what follows the #. */
export function followLinks(): void {
	globalThis.addEventListener("hashchange", () => {
		location.reload();
	});
}
