import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflareTest({ config: true })],
	// The first request of each file loads all the libraries, which takes seconds on a busy machine.
	test: { testTimeout: 20_000 },
});
