import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// The IDs below are identifiers, not secrets. OpenTofu (infra/) owns these resources.
export default defineConfig({
	accountId: "8ccb17d6bc066ad1962860f718df9d84",
	worker: {
		name: "partant",
		compatibilityDate: "2026-12-17",
		entrypoint,
		workersDev: true,
		previewUrls: false,
		observability: {
			enabled: true,
			// In case a secret ever ends up there.
			redactQueryString: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
		},
		env: {
			DB: bindings.d1({
				id: "c2fe9b0c-14a0-4d32-8456-ea6257174d64",
				name: "partant",
			}),
			OAUTH_KV: bindings.kv({ id: "99cb02ebaecb4d2cb2e4d38226384627" }),
			// Login attempts, per IP address. The namespace is only a label, but the account shares it.
			AUTH_LIMIT: bindings.rateLimit({ namespace: "2001", simple: { limit: 30, period: 60 } }),
		},
	},
});
