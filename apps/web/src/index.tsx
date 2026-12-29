import { render } from "preact";
import "./style.css";

function App() {
	return (
		<main>
			<img src="/logo.svg" alt="" width="160" height="160" />
			<h1>Partant</h1>
			<p>Les commandes groupées du quartier. Bientôt ici.</p>
		</main>
	);
}

const root = document.querySelector("#app");
if (root) {
	render(<App />, root);
}
