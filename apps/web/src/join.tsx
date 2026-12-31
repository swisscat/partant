import { Welcome } from "./log-in.tsx";
import { followLinks, mount, Page, secret } from "./ui.tsx";

function Join() {
	const token = secret();
	if (!token) {
		return (
			<Page title="Lien incomplet">
				<p>Ouvrez le lien entier partagé dans votre groupe.</p>
			</Page>
		);
	}
	return (
		<Page title="Commander ensemble, entre voisins">
			<Welcome
				token={token}
				onDone={() => {
					location.replace("/");
				}}
			/>
		</Page>
	);
}

mount(<Join />);
followLinks();
