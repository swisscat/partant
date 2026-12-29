// Lets the app open at once, and notice new versions. It keeps only the app's own page and files: /api is never
// saved.
const CACHE = "shell";
const PAGE = "/";
/** The files are the same whatever headers ask for them. */
const ANY = { ignoreVary: true };

/** Saves the page with the files it uses, forgets those of older versions, and returns the files. */
async function save(response) {
	const html = await response.clone().text();
	const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
	const cache = await caches.open(CACHE);
	const missing = [];
	for (const file of files) {
		if (!(await cache.match(file, ANY))) {
			missing.push(file);
		}
	}
	await cache.addAll(missing);
	await cache.put(PAGE, response);
	for (const request of await cache.keys()) {
		const { pathname } = new URL(request.url);
		if (pathname !== PAGE && !files.includes(pathname)) {
			await cache.delete(request, ANY);
		}
	}
	// src/updates.ts compares them with the ones on screen.
	for (const client of await self.clients.matchAll()) {
		client.postMessage(files);
	}
	return files;
}

async function refresh() {
	const response = await fetch(PAGE, { cache: "no-cache" });
	const files = response.ok ? await save(response.clone()) : [];
	return { response, files };
}

self.addEventListener("install", (event) => {
	event.waitUntil(refresh().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
	event.waitUntil(self.clients.claim());
});

// An installed app can stay open for days: it asks for a check when it comes back on screen.
self.addEventListener("message", (event) => {
	if (event.data === "refresh") {
		event.waitUntil(
			refresh()
				.catch(() => ({ files: [] }))
				.then(({ files }) => event.ports[0]?.postMessage(files)),
		);
	}
});

self.addEventListener("fetch", (event) => {
	const { request } = event;
	const { origin, pathname } = new URL(request.url);
	if (request.method !== "GET" || origin !== location.origin) {
		return;
	}
	if (request.mode === "navigate" && pathname === PAGE) {
		// Opens at once from the saved copy. A new version is saved meanwhile, for the next time.
		const fresh = refresh().then(({ response }) => response);
		event.waitUntil(fresh.catch(() => null));
		event.respondWith(caches.match(PAGE, ANY).then((saved) => saved ?? fresh));
	} else if (pathname.startsWith("/assets/")) {
		event.respondWith(caches.match(request, ANY).then((saved) => saved ?? fetch(request)));
	}
});
