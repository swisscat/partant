import { useEffect, useState } from "preact/hooks";
import { acceptInvitation } from "./api.ts";
import { ActionButton, followLinks, LinkField, mount, Page, secret } from "./ui.tsx";

// "#<token>" is a personal link to open. "#nouveau=<token>" prepares one for the "Invite" GitHub workflow, for the
// first admin or when no admin can log in.
const NEW = "nouveau=";

const newToken = (): string =>
	btoa(String.fromCodePoint(...crypto.getRandomValues(new Uint8Array(32))))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");

/** Must match hashToken in packages/core. */
async function hashToken(token: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function Prepared({ token }: { token: string }) {
	const [code, setCode] = useState("");
	const [isCopied, setIsCopied] = useState(false);
	useEffect(() => {
		void hashToken(token).then(setCode);
	}, [token]);
	return (
		<Page title="Préparer un accès">
			<div class="stack">
				<label>
					1. Collez ce code dans GitHub, Actions &gt; Invite
					<input id="code" readOnly value={code} />
				</label>
				<ActionButton
					action={async () => {
						await navigator.clipboard.writeText(code);
						setIsCopied(true);
					}}
				>
					{isCopied ? "Copié" : "Copier le code"}
				</ActionButton>
				<p>2. Quand GitHub a terminé, ouvrez ce lien dans les 24 heures. Gardez-le pour vous.</p>
				<p>
					<a href={`/acces#${token}`}>Ouvrir mon lien</a>
				</p>
				<LinkField
					label="Ou envoyez-le à la personne concernée"
					url={`${location.origin}/acces#${token}`}
					text="Votre accès personnel à Partant :"
				/>
			</div>
		</Page>
	);
}

function Access() {
	const token = secret();
	if (token.startsWith(NEW)) {
		return <Prepared token={token.slice(NEW.length)} />;
	}
	if (token) {
		return (
			<Page title="Votre accès personnel">
				<div class="stack">
					<p>
						Ce lien ne marche qu’une fois. Pour l’app installée sur un iPhone, ne continuez pas ici
						: copiez-le et collez-le dans l’app.
					</p>
					<ActionButton
						action={async () => {
							await acceptInvitation(token);
							location.replace("/");
						}}
					>
						Me connecter
					</ActionButton>
				</div>
			</Page>
		);
	}
	return (
		<Page title="Préparer un accès">
			<div class="stack">
				<p>
					Pour la personne qui gère le groupe. Si vous êtes encore connecté·e ailleurs, allez-y dans
					Réglages, Membres, votre prénom, puis « Connecter un autre appareil ».
				</p>
				<p>Sinon, préparez un lien ici. Il ne marche qu’une fois activé sur GitHub.</p>
				<ActionButton
					action={() => {
						location.hash = `${NEW}${newToken()}`;
					}}
				>
					Préparer un lien
				</ActionButton>
			</div>
		</Page>
	);
}

mount(<Access />);
followLinks();
