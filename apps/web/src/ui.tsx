import type { ComponentChildren } from "preact";
import { render } from "preact";
import { useState } from "preact/hooks";
import "./style.css";

/** What a button does. */
type Action = () => void | Promise<void>;

/** Closing the phone's own window is not an error. */
function messageOf(error: unknown): string {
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
}) {
	const { isBusy, run, alert } = useAction();
	return (
		<>
			<button
				type="button"
				class={props.quiet ? "button quiet" : "button"}
				disabled={isBusy}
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
					if (canShare) {
						await navigator.share({ text: `${text}\n${url}` }).catch((error: unknown) => {
							// Closing the share window is not an error.
							if (!(error instanceof Error) || error.name !== "AbortError") {
								throw error;
							}
						});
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

export function Page({ title, children }: { title: string; children: ComponentChildren }) {
	return (
		<>
			<header>
				<div class="column">
					<p class="brand">
						<img src="/logo.svg" alt="" width="40" height="40" />
						Partant
					</p>
					<h1>{title}</h1>
				</div>
			</header>
			<main class="column">{children}</main>
		</>
	);
}

/** The part of the address after the #, which browsers never send to the server. */
export const secret = (): string => location.hash.slice(1);

export function mount(content: ComponentChildren): void {
	const root = document.querySelector("#app");
	if (root) {
		render(content, root);
	}
	// Another link opened in the same tab only changes what follows the #.
	globalThis.addEventListener("hashchange", () => {
		location.reload();
	});
}
