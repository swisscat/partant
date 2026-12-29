import { useEffect, useState } from "preact/hooks";
import type { User } from "./api.ts";
import { ApiError, approveConnection, getConnection, logIn } from "./api.ts";
import { ActionButton, messageOf, mount, Page } from "./ui.tsx";

type View =
	| "loading"
	| "logged-out"
	| { connection: { user: User; redirectHost: string } }
	| { error: string };

/** Claude sends people here to ask for access. */
function Authorize() {
	const [view, setView] = useState<View>("loading");
	const load = async () => {
		try {
			setView({ connection: await getConnection(location.search) });
		} catch (error) {
			const isLoggedOut = error instanceof ApiError && error.status === 401;
			setView(isLoggedOut ? "logged-out" : { error: messageOf(error) });
		}
	};
	useEffect(() => {
		void load();
	}, []);

	if (view === "loading") {
		return null;
	}
	if (view === "logged-out") {
		return (
			<Page title="Connecter Claude">
				<div class="stack">
					<p>Connectez-vous d’abord.</p>
					<ActionButton
						action={async () => {
							await logIn();
							await load();
						}}
					>
						Se connecter
					</ActionButton>
				</div>
			</Page>
		);
	}
	if ("error" in view) {
		return (
			<Page title="Connecter Claude">
				<p class="error" role="alert">
					{view.error}
				</p>
			</Page>
		);
	}
	const { user, redirectHost } = view.connection;
	return (
		<Page title="Connecter Claude">
			<div class="stack">
				<p>
					Claude ({redirectHost}) pourra voir les commandes du groupe et, au nom de{" "}
					<b>{user.displayName}</b>, participer, lancer une commande et ajouter des produits. Il ne
					pourra ni confirmer un paiement, ni clore une commande.
				</p>
				<ActionButton
					action={async () => {
						const { redirectTo } = await approveConnection(location.search);
						location.assign(redirectTo);
					}}
				>
					Autoriser
				</ActionButton>
				<p class="muted">Si vous n’avez rien demandé dans Claude, fermez cette page.</p>
			</div>
		</Page>
	);
}

mount(<Authorize />);
