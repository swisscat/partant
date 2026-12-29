import { useEffect, useState } from "preact/hooks";
import type { Group, User } from "./api.ts";
import {
	createRecovery,
	getGroup,
	getMe,
	logIn,
	logOut,
	removeMember,
	replaceLink,
} from "./api.ts";
import { InstallPanel } from "./install.tsx";
import { PullToRefresh, UpdateBanner } from "./refresh.tsx";
import { ActionButton, LinkField, mount, Page } from "./ui.tsx";

function Member({ member, onRemoved }: { member: User; onRemoved: (group: Group) => void }) {
	const [link, setLink] = useState("");
	const [isSure, setIsSure] = useState(false);
	if (member.isAdmin) {
		return (
			<li>
				<p>
					<b>{member.displayName}</b> <span class="muted">gère le groupe</span>
				</p>
			</li>
		);
	}
	return (
		<li>
			<details>
				<summary>{member.displayName}</summary>
				<div class="stack">
					{link ? (
						<LinkField
							label={`Lien personnel de ${member.displayName}, valable une fois pendant 24 heures`}
							url={link}
							text="Voici votre nouvel accès à Partant. Gardez ce lien pour vous."
						/>
					) : (
						<ActionButton
							quiet
							action={async () => {
								const { token } = await createRecovery(member.id);
								setLink(`${location.origin}/acces#${token}`);
							}}
						>
							Accès perdu : créer un lien personnel
						</ActionButton>
					)}
					{isSure ? (
						<>
							<p>
								{member.displayName} perdra son accès, et le lien du groupe changera. C’est
								définitif.
							</p>
							<ActionButton
								action={async () => {
									onRemoved(await removeMember(member.id));
								}}
							>
								Oui, supprimer {member.displayName}
							</ActionButton>
						</>
					) : (
						<ActionButton
							quiet
							action={() => {
								setIsSure(true);
							}}
						>
							Supprimer du groupe
						</ActionButton>
					)}
				</div>
			</details>
		</li>
	);
}

function GroupPanel({ visit }: { visit: number }) {
	const [group, setGroup] = useState<Group | null>(null);
	const [isSure, setIsSure] = useState(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		getGroup().then(setGroup, () => {
			setFailed(true);
		});
	}, [visit]);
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
						<p>Toute personne qui a ce lien peut rejoindre le groupe.</p>
						<LinkField
							label="Lien à partager"
							url={`${location.origin}/rejoindre#${group.link}`}
							text="Rejoignez Partant, pour nos commandes groupées entre voisins :"
						/>
						{isSure ? (
							<>
								<p>L’ancien lien ne marchera plus. Les membres actuels gardent leur accès.</p>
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

/** Loads what is on screen again. Set by Home. */
let reload = (): Promise<void> => Promise.resolve();

function Home() {
	/** Undefined while loading. */
	const [user, setUser] = useState<User | null>();
	const [offline, setOffline] = useState(false);
	/** Changes at each refresh, so that the group loads again too. */
	const [visit, setVisit] = useState(0);
	const load = async () => {
		setUser(await getMe());
		setOffline(false);
		setVisit((count) => count + 1);
	};
	useEffect(() => {
		load().catch(() => {
			setOffline(true);
		});
		reload = load;
	}, []);
	if (offline) {
		return (
			<Page title="Pas de connexion">
				<ActionButton action={load}>Réessayer</ActionButton>
			</Page>
		);
	}
	if (user === undefined) {
		return (
			<Page title="Chargement…">
				<p />
			</Page>
		);
	}
	if (user === null) {
		return (
			<Page title="Qui est partant ?">
				<div class="stack">
					<p>Les commandes groupées du quartier.</p>
					<ActionButton
						action={async () => {
							await logIn();
							await load();
						}}
					>
						Se connecter
					</ActionButton>
					<p class="muted">Pas encore membre ? Ouvrez le lien partagé dans votre groupe.</p>
				</div>
			</Page>
		);
	}
	return (
		<Page title={`Bonjour ${user.displayName}`}>
			<p>Vous êtes dans le groupe. Les commandes arrivent bientôt ici.</p>
			<InstallPanel />
			{user.isAdmin && <GroupPanel visit={visit} />}
			<section>
				<ActionButton
					quiet
					action={async () => {
						await logOut();
						setUser(null);
					}}
				>
					Se déconnecter
				</ActionButton>
			</section>
		</Page>
	);
}

const refresh = (): Promise<void> => reload();

const comeBack = (): void => {
	// Without a connection, what is on screen stays.
	void refresh().catch(() => null);
};

function App() {
	return (
		<>
			<UpdateBanner onReturn={comeBack} />
			<PullToRefresh reload={refresh} />
			<Home />
		</>
	);
}

mount(<App />);

if ("serviceWorker" in navigator) {
	void navigator.serviceWorker.register("/sw.js");
}
