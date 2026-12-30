import type { Idea, Order, Shop } from "@partant/core/order-math";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import type { Change, HomeData } from "./api.ts";
import { changeOrder, getHome, logIn } from "./api.ts";
import { Home, linkTo } from "./home.tsx";
import { NewOrder } from "./new-order.tsx";
import { OrderPage } from "./order.tsx";
import { PullToRefresh, UpdateBanner } from "./refresh.tsx";
import { ShopForm, ShopPage } from "./shop.tsx";
import { Settings } from "./settings.tsx";
import { ActionButton, mount, Page } from "./ui.tsx";

/** How often an open app looks for the others' changes. */
const REFRESH_MS = 60_000;

/** Loads what is on screen again. Set by Partant. */
let reload = (): Promise<void> => Promise.resolve();
const refresh = (): Promise<void> => reload();
const comeBack = (): void => {
	// Without a connection, what is on screen stays.
	void refresh().catch(() => null);
};

const readHash = (): string => location.hash.slice(1);

function Screen(props: {
	data: HomeData;
	hash: string;
	onData: (data: HomeData) => void;
	onLogOut: () => void;
}) {
	const { data, hash, onData } = props;
	const { user, orders, ideas, shops, twint } = data;
	const setOrder = (order: Order) => {
		const isKnown = orders.some(({ id }) => id === order.id);
		onData({
			...data,
			orders: isKnown
				? orders.map((other) => (other.id === order.id ? order : other))
				: [...orders, order],
		});
	};
	const [view = "", ...rest] = hash.split("-");
	const id = rest.join("-");
	if (view === "reglages") {
		return <Settings user={user} twint={twint} onSaved={refresh} onLogOut={props.onLogOut} />;
	}
	if (view === "nouvelle") {
		return (
			<NewOrder
				key={id}
				shops={shops}
				shopId={id}
				idea={ideas.find((idea) => idea.id === id)}
				onStarted={async (order) => {
					// The idea may be gone.
					await refresh();
					location.hash = linkTo(order);
				}}
			/>
		);
	}
	if (view === "lieu") {
		const shop = shops.find((other) => other.id === id);
		const onSaved = async (saved: Shop) => {
			await refresh();
			location.hash = `lieu-${saved.id}`;
		};
		if (id === "nouveau") {
			return (
				<Page title="Nouveau lieu" isInner>
					<ShopForm onSaved={onSaved} />
				</Page>
			);
		}
		return shop ? (
			<ShopPage key={id} shop={shop} onSaved={onSaved} />
		) : (
			<Page title="Lieu introuvable" isInner>
				<p />
			</Page>
		);
	}
	if (view === "commande") {
		const order = orders.find((other) => other.id === id);
		return order ? (
			<OrderPage
				key={order.id}
				order={order}
				userId={user.id}
				change={async (change: Change) => {
					try {
						setOrder(await changeOrder(order.id, change));
						if (change.type === "ask") {
							// They may have just entered their TWINT number, which the settings show.
							comeBack();
						}
					} catch (error) {
						comeBack();
						throw error;
					}
				}}
				onDeleted={() => {
					onData({ ...data, orders: orders.filter((other) => other.id !== order.id) });
					location.hash = "";
				}}
			/>
		) : (
			<Page title="Commande introuvable" isInner>
				<p>Elle a peut-être été supprimée.</p>
			</Page>
		);
	}
	return (
		<Home
			data={data}
			onIdeas={(latest: Array<Idea>) => {
				onData({ ...data, ideas: latest });
			}}
		/>
	);
}

function Partant() {
	/** Undefined while loading, null when nobody is logged in. */
	const [data, setData] = useState<HomeData | null>();
	const [offline, setOffline] = useState(false);
	const [hash, setHash] = useState(readHash);
	const load = async () => {
		setData(await getHome());
		setOffline(false);
	};
	useEffect(() => {
		load().catch(() => {
			setOffline(true);
		});
		reload = load;
		const follow = () => {
			setHash(readHash());
		};
		globalThis.addEventListener("hashchange", follow);
		const timer = setInterval(() => {
			if (document.visibilityState === "visible") {
				comeBack();
			}
		}, REFRESH_MS);
		return () => {
			globalThis.removeEventListener("hashchange", follow);
			clearInterval(timer);
		};
	}, []);
	useLayoutEffect(() => {
		globalThis.scrollTo(0, 0);
	}, [hash]);

	if (offline && !data) {
		return (
			<Page title="Pas de connexion">
				<ActionButton action={load}>Réessayer</ActionButton>
			</Page>
		);
	}
	if (data === undefined) {
		return (
			<Page title="Chargement…">
				<p />
			</Page>
		);
	}
	if (data === null) {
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
		<Screen
			data={data}
			hash={hash}
			onData={setData}
			onLogOut={() => {
				setData(null);
				location.hash = "";
			}}
		/>
	);
}

function App() {
	return (
		<>
			<UpdateBanner onReturn={comeBack} />
			<PullToRefresh reload={refresh} />
			<Partant />
		</>
	);
}

mount(<App />);

if ("serviceWorker" in navigator) {
	void navigator.serviceWorker.register("/sw.js");
}
