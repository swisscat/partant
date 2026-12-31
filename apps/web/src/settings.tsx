import { useEffect, useState } from "preact/hooks";
import type { Group, User } from "./api.ts";
import { createRecovery, getGroup, logOut, removeMember, replaceLink, saveTwint } from "./api.ts";
import { InstallPanel } from "./install.tsx";
import { ActionButton, ActionForm, ConfirmButton, Field, LinkField, Page } from "./ui.tsx";

function Member({ member, onRemoved }: { member: User; onRemoved: (group: Group) => void }) {
	const [link, setLink] = useState("");
	if (member.isAdmin) {
		return (
			<li>
				<details>
					<summary>
						{member.displayName} <span class="muted">gère le groupe</span>
					</summary>
					<div class="stack">
						<p>Le lien du groupe ne permet pas de se connecter à ce compte.</p>
						{link ? (
							<LinkField
								label={`Lien personnel de ${member.displayName}, valable une fois pendant 24 heures`}
								url={link}
								text="Voici votre accès à Partant. Gardez ce lien pour vous."
							/>
						) : (
							<ActionButton
								quiet
								action={async () => {
									const { token } = await createRecovery(member.id);
									setLink(`${location.origin}/acces#${token}`);
								}}
							>
								Connecter un autre appareil
							</ActionButton>
						)}
					</div>
				</details>
			</li>
		);
	}
	return (
		<li>
			<details>
				<summary>{member.displayName}</summary>
				<ConfirmButton
					question={`${member.displayName} perdra son accès, et le lien du groupe changera. C’est définitif.`}
					yes={`Oui, supprimer ${member.displayName}`}
					action={async () => {
						onRemoved(await removeMember(member.id));
					}}
				>
					Supprimer du groupe
				</ConfirmButton>
			</details>
		</li>
	);
}

function GroupPanel() {
	const [group, setGroup] = useState<Group | null>(null);
	const [isSure, setIsSure] = useState(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		getGroup().then(setGroup, () => {
			setFailed(true);
		});
	}, []);
	if (!group) {
		return <p>{failed ? "Le groupe n’a pas pu être chargé. Rouvrez l’app." : "Chargement…"}</p>;
	}
	const renew = async () => {
		setGroup(await replaceLink());
		setIsSure(false);
	};
	return (
		<>
			<section class="panel stack">
				<h2>Lien du groupe</h2>
				{group.link ? (
					<>
						<p>
							Toute personne qui a ce lien peut rejoindre le groupe, ou s’y connecter au nom d’un
							membre. Ne le partagez qu’avec vos voisins.
						</p>
						<LinkField
							label="Lien à partager"
							url={`${location.origin}/rejoindre#${group.link}`}
							text="Rejoignez Partant, pour nos commandes groupées entre voisins :"
						/>
						{isSure ? (
							<>
								<p>
									L’ancien lien ne marchera plus. Les membres restent connectés, mais il leur faudra
									le nouveau pour se reconnecter.
								</p>
								<ActionButton action={renew}>Oui, changer le lien</ActionButton>
							</>
						) : (
							<ActionButton
								quiet
								action={() => {
									setIsSure(true);
								}}
							>
								Changer le lien
							</ActionButton>
						)}
					</>
				) : (
					<>
						<p>Créez-le, puis partagez-le avec vos voisins.</p>
						<ActionButton action={renew}>Créer le lien</ActionButton>
					</>
				)}
			</section>
			<section>
				<h2>Membres ({group.members.length})</h2>
				<ul>
					{group.members.map((member) => (
						<Member key={member.id} member={member} onRemoved={setGroup} />
					))}
				</ul>
			</section>
		</>
	);
}

function ClaudePanel() {
	return (
		<section class="panel stack">
			<h2>Avec Claude</h2>
			<p>
				Claude peut chercher des produits, remplir votre panier, lancer une commande ou ajouter les
				produits d’une boutique. Il ne peut ni confirmer un paiement, ni clore une commande.
			</p>
			<p>Dans Claude, ajoutez un connecteur personnalisé avec cette adresse :</p>
			<LinkField label="Adresse" url={`${location.origin}/mcp`} text="Adresse pour Claude :" />
		</section>
	);
}

function TwintPanel(props: { twint: string | null; onSaved: () => Promise<void> }) {
	const [twint, setTwint] = useState(props.twint ?? "");
	return (
		<section class="panel">
			<h2>Pour être payé·e</h2>
			<ActionForm
				button="Enregistrer"
				action={async () => {
					await saveTwint(twint);
					await props.onSaved();
				}}
			>
				<Field
					id="twint"
					label="Votre numéro TWINT"
					type="tel"
					value={twint}
					onChange={setTwint}
					placeholder="079 123 45 67"
				/>
				<p class="muted">
					Montré seulement à ceux qui doivent vous payer, quand vous avez lancé une commande.
				</p>
			</ActionForm>
		</section>
	);
}

export function Settings(props: {
	user: User;
	twint: string | null;
	onSaved: () => Promise<void>;
	onLogOut: () => void;
}) {
	const { user, onLogOut } = props;
	return (
		<Page title="Réglages" isInner>
			<p>
				Vous êtes connecté·e en tant que <b>{user.displayName}</b>.
			</p>
			<TwintPanel key={props.twint} twint={props.twint} onSaved={props.onSaved} />
			<InstallPanel />
			<ClaudePanel />
			{user.isAdmin && <GroupPanel />}
			<section>
				<ActionButton
					quiet
					action={async () => {
						await logOut();
						onLogOut();
					}}
				>
					Se déconnecter
				</ActionButton>
			</section>
		</Page>
	);
}
