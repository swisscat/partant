import workersLint from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";

export default defineConfig({
	build: {
		// The Worker's build picks these files up and serves them.
		outDir: "../worker/public",
		emptyOutDir: true,
		// The strict content policy in public/_headers allows no inline file.
		assetsInlineLimit: 0,
		modulePreload: { polyfill: false },
		rollupOptions: { input: ["index.html", "rejoindre.html", "acces.html", "authorize.html"] },
	},
	fmt: { useTabs: true },
	lint: {
		extends: [workersLint],
		env: { ...workersLint.env, browser: true },
		ignorePatterns: workersLint.ignorePatterns,
		options: { typeAware: true, typeCheck: true },
		rules: {
			// Preact uses the HTML names (class), and French needs apostrophes.
			"react/no-unknown-property": "off",
			"react/no-unescaped-entities": "off",
		},
	},
});
