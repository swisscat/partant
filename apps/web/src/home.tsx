import type { Idea, Order, Todo } from "@partant/core/order-math";
import { canJoin, findMine, francs, todosOf } from "@partant/core/order-math";
import { useState } from "preact/hooks";
import type { HomeData } from "./api.ts";
import { changeIdeas } from "./api.ts";
import { plural, showTerms, showTime } from "./format.ts";
import { InstallPanel } from "./install.tsx";
import { ActionButton, ActionForm, Field, Page, useNow } from "./ui.tsx";
import { Progress, ShopIcon } from "./visual.tsx";

export const STAGES = {
	open: "Ouverte",
	ordered: "Commandée",
	ready: "À retirer",
	done: "Terminée",
	cancelled: "Annulée",
} as const;

/** It runs every night. */
const BACKUP_LATE_MS = 2 * 86_400_000;

export const linkTo = (order: Pick<Order, "id">): string => `#commande-${order.id}`;

function sayTodo(todo: Todo, order: Order): string {
	switch (todo.type) {
		case "close":
			return "Clore et commander";
		case "ask":
			return "Vérifier les prix et demander les paiements";
		case "arrived":
			return "Prévenir quand la commande est arrivée";
		case "pay":
			return `Payer ${francs(todo.amount)} CHF à ${order.starter.name}`;
		case "confirm":
			return `Confirmer ${plural(todo.count, "paiement")}`;
		case "collect":
			return "Récupérer votre part";
		default:
			return "Terminer la commande";
	}
}

function OrderRow({ order, userId, now }: { order: Order; userId: string; now: number }) {
	const isLate = order.stage === "open" && !canJoin(order, now);
	const state =
		order.stage === "open" ? `Jusqu’au ${showTime(order.deadline)}` : STAGES[order.stage];
	return (
		<li>
			<a class="row" href={linkTo(order)}>
				<ShopIcon shop={order.shop} />
				<span class="grow">
					<b>{order.title}</b>
					<span class="muted">
						{isLate ? "Délai passé" : state}
						{findMine(order, userId) && " · vous participez"}
					</span>
				</span>
				<span aria-hidden="true">›</span>
			</a>
		</li>
	);
}

function Ideas(props: {
	ideas: Array<Idea>;
	userId: string;
	onIdeas: (ideas: Array<Idea>) => void;
}) {
	const [text, setText] = useState("");
	return (
		<section>
			<h2>Idées</h2>
			<ul>
				{props.ideas.map((idea) => (
					<li key={idea.id} class="stack">
						<p>
							<b>{idea.text}</b>
							<br />
							<span class="muted">
								{idea.names.length > 0 ? idea.names.join(", ") : "Personne pour le moment"}
							</span>
						</p>
						<div class="buttons">
							<ActionButton
								quiet
								action={async () => {
									props.onIdeas(await changeIdeas({ type: "vote", id: idea.id, isIn: !idea.isIn }));
								}}
							>
								{idea.isIn ? "Je ne suis plus partant·e" : "Je suis partant·e"}
							</ActionButton>
							<a class="button quiet" href={`#nouvelle-${idea.id}`}>
								Lancer la commande
							</a>
							{idea.userId === props.userId && (
								<ActionButton
									quiet
									action={async () => {
										props.onIdeas(await changeIdeas({ type: "remove", id: idea.id }));
									}}
								>
									Retirer
								</ActionButton>
							)}
						</div>
					</li>
				))}
			</ul>
			<ActionForm
				button="Proposer"
				action={async () => {
					props.onIdeas(await changeIdeas({ type: "add", text }));
					setText("");
				}}
			>
				<Field
					id="idea"
					label="Et si on commandait…"
					value={text}
					onChange={setText}
					required
					maxLength={80}
				/>
			</ActionForm>
		</section>
	);
}

export function Home({ data, onIdeas }: { data: HomeData; onIdeas: (ideas: Array<Idea>) => void }) {
	const { user, orders, ideas, shops, backupAt } = data;
	const now = useNow();
	const current = orders.filter(({ stage }) => stage !== "done" && stage !== "cancelled");
	const past = orders.filter((order) => !current.includes(order));
	const open = current.filter((order) => canJoin(order, now));
	const hero = open.find((order) => !findMine(order, user.id)) ?? open[0];
	const others = current.filter((order) => order !== hero);
	const todos = current.flatMap((order) =>
		todosOf(order, user.id, now).map((todo) => ({ todo, order })),
	);
	return (
		<Page
			title={hero ? "Qui est partant ?" : `Bonjour ${user.displayName}`}
			corner={
				<a class="back" href="#reglages">
					Réglages
				</a>
			}
			intro={
				hero ? (
					<>
						<p>
							<b>{hero.title}</b>
							<br />
							Lancée par {hero.starter.id === user.id ? "vous" : hero.starter.name}, jusqu’au{" "}
							{showTime(hero.deadline)}
						</p>
						<Progress order={hero} />
						<a class="button dark" href={linkTo(hero)}>
							{findMine(hero, user.id) ? "Voir la commande" : "Je participe"}
						</a>
					</>
				) : (
					<p>Aucune commande ouverte. Lancez la prochaine !</p>
				)
			}
		>
			{user.isAdmin && (backupAt ?? 0) < now - BACKUP_LATE_MS && (
				<section class="panel">
					<h2>La sauvegarde s’est arrêtée</h2>
					<p>
						{backupAt ? `La dernière date du ${showTime(backupAt)}. ` : ""}Sur GitHub, ouvrez
						Actions, puis Backup : réactivez-la si GitHub le propose, puis touchez « Run workflow ».
					</p>
				</section>
			)}
			{todos.length > 0 && (
				<section class="panel">
					<h2>À faire</h2>
					<ul>
						{todos.map(({ todo, order }) => (
							<li key={`${order.id}-${todo.type}`}>
								<a class="row" href={linkTo(order)}>
									<span>
										<b>{sayTodo(todo, order)}</b>
										<span class="muted">{order.title}</span>
									</span>
									<span aria-hidden="true">›</span>
								</a>
							</li>
						))}
					</ul>
				</section>
			)}
			<section>
				<a class="button" href="#nouvelle">
					Lancer une commande
				</a>
			</section>
			{others.length > 0 && (
				<section>
					<h2>{hero ? "Autres commandes en cours" : "Commandes en cours"}</h2>
					<ul>
						{others.map((order) => (
							<OrderRow key={order.id} order={order} userId={user.id} now={now} />
						))}
					</ul>
				</section>
			)}
			<InstallPanel />
			<section>
				<h2>Lieux de commande</h2>
				<ul>
					{shops.map((shop) => (
						<li key={shop.id}>
							<a class="row" href={`#lieu-${shop.id}`}>
								<ShopIcon shop={shop} />
								<span class="grow">
									<b>{shop.name}</b>
									<span class="muted">
										{shop.box ? showTerms(shop) : plural(shop.products, "article")}
									</span>
								</span>
								<span aria-hidden="true">›</span>
							</a>
						</li>
					))}
				</ul>
				<a class="button quiet" href="#lieu-nouveau">
					Ajouter un lieu
				</a>
			</section>
			<Ideas ideas={ideas} userId={user.id} onIdeas={onIdeas} />
			{past.length > 0 && (
				<section>
					<h2>Passées</h2>
					<ul>
						{past.map((order) => (
							<OrderRow key={order.id} order={order} userId={user.id} now={now} />
						))}
					</ul>
				</section>
			)}
		</Page>
	);
}
