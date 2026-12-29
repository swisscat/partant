/** How long to wait for public/sw.js to look for a newer version. */
const TIMEOUT_MS = 6000;

const container = "serviceWorker" in navigator ? navigator.serviceWorker : null;

/** Whether the page on screen uses other files than the version just saved by public/sw.js. */
function isOutdated(files: Array<string>): boolean {
	const scripts = [...document.querySelectorAll<HTMLScriptElement>("script[src]")].map(
		({ src }) => src,
	);
	const styles = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(
		({ href }) => href,
	);
	return (
		files.length > 0 &&
		[...scripts, ...styles].some((url) => !files.includes(new URL(url).pathname))
	);
}

/** Says when public/sw.js has saved a newer version, after the app was opened. */
export function onUpdate(listener: () => void): () => void {
	const receive = ({ data }: MessageEvent<Array<string>>) => {
		if (isOutdated(data)) {
			listener();
		}
	};
	container?.addEventListener("message", receive);
	container?.startMessages();
	return () => container?.removeEventListener("message", receive);
}

/** Looks for a newer version now. An installed app can stay open for days without doing it. */
export async function checkForUpdate(): Promise<boolean> {
	const worker = container?.controller;
	if (!worker) {
		return false;
	}
	const { port1, port2 } = new MessageChannel();
	// Promise.withResolvers would need iOS 17.4.
	const found = await new Promise<boolean>((resolve) => {
		port1.addEventListener("message", ({ data }: MessageEvent<Array<string>>) => {
			resolve(isOutdated(data));
		});
		port1.start();
		setTimeout(() => {
			resolve(false);
		}, TIMEOUT_MS);
		worker.postMessage("refresh", [port2]);
	});
	port1.close();
	return found;
}
