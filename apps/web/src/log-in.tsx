import { useEffect, useState } from "preact/hooks";
import type { User } from "./api.ts";
import { acceptInvitation, getNames, join, rejoin } from "./api.ts";
import { ActionButton, ActionForm, ConfirmButton, Field, messageOf } from "./ui.tsx";

type Done = () => void | Promise<void>;

/** What the group link allows: joining, or coming back by choosing one's name. */
export function Welcome({ token, onDone }: { token: string; onDone: Done }) {
	const [names, setNames] = useState<Array<Pick<User, "id" | "displayName">>>();
	const [error, setError] = useState("");
	const [name, setName] = useState("");
	useEffect(() => {
		getNames(token).then(setNames, (error_: unknown) => {
			setError(messageOf(error_));
		});
	}, [token]);
	if (error) {
		return (
			<p class="error" role="alert">
				{error}
			</p>
		);
	}
	if (!names) {
		return <p>Chargement…</p>;
	}
	return (
		<>
			<ActionForm
				button="Rejoindre"
				action={async () => {
					await join(token, name);
					await onDone();
				}}
			>
				<h2>Première visite</h2>
				<Field
					id="name"
					label="Votre prénom"
					value={name}
					onChange={setName}
					required
					maxLength={30}
				/>
				<p class="muted">Les membres du groupe verront votre prénom et vos commandes.</p>
			</ActionForm>
			{names.length > 0 && (
				<section class="stack">
					<h2>Déjà membre ? Touchez votre prénom</h2>
					{names.map(({ id, displayName }) => (
						<ConfirmButton
							key={id}
							question={`Vous êtes bien ${displayName} ?`}
							yes={`Oui, je suis ${displayName}`}
							action={async () => {
								await rejoin(token, id);
								await onDone();
							}}
						>
							{displayName}
						</ConfirmButton>
					))}
				</section>
			)}
			<p class="muted">
				Vous gérez le groupe ? Votre prénom n’est pas dans la liste :{" "}
				<a href="/acces">utilisez un lien personnel</a>.
			</p>
		</>
	);
}

/**
 * For whoever is logged out. An app installed on an iPhone does not share Safari's login, and links always open in
 * Safari, so the link is pasted here.
 */
export function LogIn({ onDone }: { onDone: Done }) {
	const [text, setText] = useState("");
	const [token, setToken] = useState("");
	if (token) {
		return (
			<>
				<Welcome token={token} onDone={onDone} />
				<ActionButton
					quiet
					action={() => {
						setToken("");
					}}
				>
					Utiliser un autre lien
				</ActionButton>
			</>
		);
	}
	return (
		<ActionForm
			button="Continuer"
			action={async () => {
				// The message around the link may come with it.
				const [, page, found] = /\/(rejoindre|acces)#([\w-]+)/.exec(text) ?? [];
				if (!found) {
					throw new Error("Copiez le lien entier, puis collez-le ici.");
				}
				if (page === "acces") {
					await acceptInvitation(found);
					await onDone();
				} else {
					setToken(found);
				}
			}}
		>
			<Field
				id="link"
				label="Collez le lien du groupe, ou votre lien personnel"
				value={text}
				onChange={setText}
				required
			/>
			<p class="muted">Il se trouve dans la discussion de votre groupe.</p>
		</ActionForm>
	);
}
