import { useEffect, useState } from "preact/hooks";
import { ActionButton } from "./ui.tsx";
import { checkForUpdate, onUpdate } from "./updates.ts";

/** How far to pull down, in pixels. */
const PULL = 80;

export const isInstalled = globalThis.matchMedia("(display-mode: standalone)").matches;

let running: Promise<void> | null = null;

async function run(reload: () => Promise<void>): Promise<void> {
	const [hasUpdate] = await Promise.all([checkForUpdate(), reload()]);
	if (hasUpdate) {
		location.reload();
	}
}

/** Only one at a time. */
async function refreshApp(reload: () => Promise<void>): Promise<void> {
	running ??= run(reload).finally(() => {
		running = null;
	});
	await running;
}

/**
 * Pulling down loads everything again, and the newest version of the app if there is one. The
 * browser does it by itself, an installed app does not. `reload` must stay the same
 * function.
 */
export function PullToRefresh({ reload }: { reload: () => Promise<void> }) {
	const [busy, setBusy] = useState(false);
	const [pulled, setPulled] = useState(0);

	useEffect(() => {
		if (!isInstalled) {
			return;
		}
		const refresh = async () => {
			setBusy(true);
			// Without a connection, what is on screen stays.
			await refreshApp(reload).catch(() => null);
			setBusy(false);
		};
		let start: number | null = null;
		let distance = 0;
		const move = (to: number) => {
			distance = to;
			setPulled(to);
		};
		const events = new AbortController();
		const options = { passive: true, signal: events.signal };
		document.addEventListener(
			"touchstart",
			({ touches }) => {
				start =
					globalThis.scrollY <= 0 && touches.length === 1 ? (touches[0]?.clientY ?? null) : null;
			},
			options,
		);
		document.addEventListener(
			"touchmove",
			({ touches }) => {
				if (start !== null) {
					const reached = globalThis.scrollY <= 0 ? (touches[0]?.clientY ?? 0) - start : 0;
					move(Math.max(0, Math.min(reached, PULL * 1.5)));
				}
			},
			options,
		);
		document.addEventListener(
			"touchend",
			() => {
				if (distance >= PULL) {
					void refresh();
				}
				start = null;
				move(0);
			},
			options,
		);
		return () => {
			events.abort();
		};
	}, [reload]);

	if (!busy && pulled <= 10) {
		return null;
	}
	const hint = pulled >= PULL ? "Relâchez pour actualiser" : "Tirez pour actualiser";
	return (
		<p class="pull" role="status">
			{busy ? "Actualisation…" : hint}
		</p>
	);
}

/** Offers the new version. Looks for one each time the app comes back on screen, and calls `onReturn`. The function must stay the same. */
export function UpdateBanner({ onReturn }: { onReturn: () => void }) {
	const [hasUpdate, setHasUpdate] = useState(false);
	useEffect(() => {
		const comeBack = async () => {
			if (document.visibilityState !== "visible") {
				return;
			}
			onReturn();
			if (await checkForUpdate()) {
				setHasUpdate(true);
			}
		};
		const listener = () => void comeBack();
		document.addEventListener("visibilitychange", listener);
		const stop = onUpdate(() => {
			setHasUpdate(true);
		});
		return () => {
			document.removeEventListener("visibilitychange", listener);
			stop();
		};
	}, [onReturn]);
	return hasUpdate ? (
		<div class="new-version">
			<ActionButton
				action={() => {
					location.reload();
				}}
			>
				Nouvelle version : mettre à jour
			</ActionButton>
		</div>
	) : null;
}
