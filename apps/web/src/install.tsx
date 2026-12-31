import { useEffect, useState } from "preact/hooks";
import { isInstalled } from "./refresh.tsx";
import { ActionButton } from "./ui.tsx";

/** Chrome's own question, which only Android and computers have. Missing from the standard types. */
interface InstallEvent extends Event {
	prompt: () => Promise<void>;
}

const isApple = /iPhone|iPad/.test(navigator.userAgent);
const isAndroid = navigator.userAgent.includes("Android");
const READY = "partant-install";
let waiting: InstallEvent | null = null;

// It comes soon after the page opens, maybe before the panel is there.
globalThis.addEventListener("beforeinstallprompt", (event) => {
	event.preventDefault();
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what this event is, by definition
	waiting = event as InstallEvent;
	globalThis.dispatchEvent(new Event(READY));
});

/** How to put the app on the Home Screen, until it is there. */
export function InstallPanel() {
	const [canAsk, setCanAsk] = useState(waiting !== null);
	useEffect(() => {
		const update = () => {
			setCanAsk(waiting !== null);
		};
		update();
		globalThis.addEventListener(READY, update);
		return () => {
			globalThis.removeEventListener(READY, update);
		};
	}, []);
	if (isInstalled || (!isApple && !isAndroid && !canAsk)) {
		return null;
	}
	return (
		<section class="panel stack">
			<h2>Sur l’écran d’accueil</h2>
			{canAsk && (
				<ActionButton
					action={async () => {
						await waiting?.prompt();
						waiting = null;
						setCanAsk(false);
					}}
				>
					Installer Partant
				</ActionButton>
			)}
			{!canAsk && isApple && (
				<p>
					Dans Safari, touchez Partager, puis « Sur l’écran d’accueil ». Ouvrez ensuite Partant
					depuis son icône et collez-y le lien du groupe.
				</p>
			)}
			{!canAsk && !isApple && (
				<p>Dans Chrome, ouvrez le menu à trois points, puis touchez « Installer l’application ».</p>
			)}
		</section>
	);
}
