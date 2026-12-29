import { useState } from "preact/hooks";
import { join } from "./api.ts";
import { followLinks, mount, Page, secret, useAction } from "./ui.tsx";

function Join() {
	const [name, setName] = useState("");
	const { isBusy, run, alert } = useAction();
	const token = secret();
	if (!token) {
		return (
			<Page title="Lien incomplet">
				<p>Ouvrez le lien entier partagé dans votre groupe.</p>
			</Page>
		);
	}
	return (
		<Page title="Commander ensemble, entre voisins">
			<form
				class="stack"
				onSubmit={(event) => {
					event.preventDefault();
					void run(async () => {
						await join(token, name);
						location.replace("/");
					});
				}}
			>
				<label>
					Votre prénom
					<input
						id="name"
						required
						maxLength={30}
						autocomplete="given-name"
						value={name}
						onInput={(event) => {
							setName(event.currentTarget.value);
						}}
					/>
				</label>
				<button type="submit" class="button" disabled={isBusy}>
					Rejoindre
				</button>
				{alert}
				<p class="muted">
					Votre téléphone vous demandera votre visage, votre empreinte ou son code. Rien de tout
					cela n’est envoyé, et il n’y a pas de mot de passe à retenir.
				</p>
				<p class="muted">Les membres du groupe verront votre prénom et vos commandes.</p>
				<p>
					<a href="/">J’ai déjà un accès</a>
				</p>
			</form>
		</Page>
	);
}

mount(<Join />);
followLinks();
