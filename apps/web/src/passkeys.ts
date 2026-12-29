// Passkeys work since iOS 16, but the browser only converts them from and to JSON since iOS 18.4. This
// does the conversion for every version. Binary values travel as base64url.

function toBytes(text: string): Uint8Array<ArrayBuffer> {
	const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
	return Uint8Array.from(binary, (character) => character.codePointAt(0) ?? 0);
}

function toText(buffer: ArrayBuffer): string {
	const binary = Array.from(new Uint8Array(buffer), (byte) => String.fromCodePoint(byte)).join("");
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

const toDescriptor = ({ id }: { id: string }): PublicKeyCredentialDescriptor => ({
	id: toBytes(id),
	type: "public-key",
});

function requirePasskeys(): void {
	// Also missing in the browsers inside some apps, such as those that open links from messages.
	if (typeof globalThis.PublicKeyCredential !== "function") {
		throw new TypeError(
			"Ouvrez cette page dans Safari sur iPhone, ou dans Chrome sur Android. Si c’est déjà le cas, mettez votre téléphone à jour.",
		);
	}
}

function toJson(credential: Credential | null): object {
	// oxlint-disable-next-line @nkzw/no-instanceof -- the browser's own class
	if (!(credential instanceof PublicKeyCredential)) {
		throw new TypeError("Aucune confirmation reçue. Réessayez.");
	}
	const { id, rawId, type, response, authenticatorAttachment } = credential;
	const common = {
		id,
		rawId: toText(rawId),
		type,
		authenticatorAttachment: authenticatorAttachment ?? undefined,
		clientExtensionResults: {},
	};
	const clientDataJSON = toText(response.clientDataJSON);
	// oxlint-disable-next-line @nkzw/no-instanceof -- the browser's own class
	if (response instanceof AuthenticatorAttestationResponse) {
		return {
			...common,
			response: {
				clientDataJSON,
				attestationObject: toText(response.attestationObject),
				transports: response.getTransports(),
			},
		};
	}
	// oxlint-disable-next-line @nkzw/no-instanceof -- the browser's own class
	if (response instanceof AuthenticatorAssertionResponse) {
		return {
			...common,
			response: {
				clientDataJSON,
				authenticatorData: toText(response.authenticatorData),
				signature: toText(response.signature),
				userHandle: response.userHandle ? toText(response.userHandle) : undefined,
			},
		};
	}
	throw new TypeError("Aucune confirmation reçue. Réessayez.");
}

/** Asks for the face, the finger or the phone's code, and returns what proves who is there. */
export async function askPasskey(
	getOptions: () => Promise<PublicKeyCredentialRequestOptionsJSON>,
): Promise<object> {
	requirePasskeys();
	const { challenge, rpId, timeout, allowCredentials } = await getOptions();
	const publicKey: PublicKeyCredentialRequestOptions = {
		challenge: toBytes(challenge),
		allowCredentials: (allowCredentials ?? []).map(toDescriptor),
		userVerification: "required",
	};
	if (rpId !== undefined) {
		publicKey.rpId = rpId;
	}
	if (timeout !== undefined) {
		publicKey.timeout = timeout;
	}
	return toJson(await navigator.credentials.get({ publicKey }));
}

/** Creates a passkey on this phone. */
export async function createPasskey(
	getOptions: () => Promise<PublicKeyCredentialCreationOptionsJSON>,
): Promise<object> {
	requirePasskeys();
	const { rp, user, challenge, pubKeyCredParams, timeout, excludeCredentials } = await getOptions();
	const publicKey: PublicKeyCredentialCreationOptions = {
		rp,
		user: { ...user, id: toBytes(user.id) },
		challenge: toBytes(challenge),
		pubKeyCredParams: pubKeyCredParams.map(({ alg }) => ({ alg, type: "public-key" })),
		excludeCredentials: (excludeCredentials ?? []).map(toDescriptor),
		authenticatorSelection: {
			residentKey: "required",
			requireResidentKey: true,
			userVerification: "required",
		},
	};
	if (timeout !== undefined) {
		publicKey.timeout = timeout;
	}
	return toJson(await navigator.credentials.create({ publicKey }));
}
