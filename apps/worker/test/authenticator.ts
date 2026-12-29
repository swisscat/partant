/** A software passkey device: enough of WebAuthn to exercise the real verification code. */
const encoder = new TextEncoder();

const base64url = (bytes: Uint8Array): string =>
	bytes.toBase64({ alphabet: "base64url", omitPadding: true });

const concat = (...parts: Array<Uint8Array | Array<number>>): Uint8Array<ArrayBuffer> =>
	new Uint8Array(parts.flatMap((part) => [...part]));

const sha256 = async (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> =>
	new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

/** WebCrypto signs as r||s, WebAuthn sends ASN.1 DER. */
function toDer(signature: Uint8Array): Uint8Array<ArrayBuffer> {
	const integer = (value: Uint8Array): Uint8Array => {
		const start = value.findIndex((byte) => byte !== 0);
		const trimmed = value.slice(start);
		const padded = (trimmed[0] ?? 0) > 127 ? concat([0], trimmed) : trimmed;
		return concat([2, padded.length], padded);
	};
	const body = concat(integer(signature.slice(0, 32)), integer(signature.slice(32)));
	return concat([0x30, body.length], body);
}

export interface Ceremony {
	challenge: string;
	origin: string;
	rpId: string;
	/** False simulates a device that skipped Face ID. */
	userVerified?: boolean;
}

const clientData = (type: string, { challenge, origin }: Ceremony) =>
	encoder.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

export async function createDevice() {
	const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
		"sign",
		"verify",
	]);
	if (!("privateKey" in keys)) {
		throw new TypeError("Expected a key pair");
	}
	const { privateKey, publicKey } = keys;
	const exported = await crypto.subtle.exportKey("raw", publicKey);
	if (!("byteLength" in exported)) {
		throw new TypeError("Expected raw key bytes");
	}
	const point = new Uint8Array(exported);
	const credentialId = crypto.getRandomValues(new Uint8Array(16));
	const id = base64url(credentialId);
	let counter = 0;

	const authenticatorData = async (
		{ rpId, userVerified = true }: Ceremony,
		attested: Uint8Array = new Uint8Array(),
	) => {
		const flags = 1 + (userVerified ? 4 : 0) + (attested.length > 0 ? 64 : 0);
		return concat(await sha256(encoder.encode(rpId)), [flags, 0, 0, 0, counter], attested);
	};

	return {
		id,

		async register(ceremony: Ceremony) {
			// COSE key: {1: 2 (EC2), 3: -7 (ES256), -1: 1 (P-256), -2: x, -3: y}
			const coseKey = concat(
				[0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32],
				point.slice(1, 33),
				[0x22, 0x58, 32],
				point.slice(33),
			);
			const attested = concat(new Uint8Array(16), [0, credentialId.length], credentialId, coseKey);
			const authData = await authenticatorData(ceremony, attested);
			// CBOR: {"fmt": "none", "attStmt": {}, "authData": bytes}
			const attestationObject = concat(
				[0xa3, 0x63],
				encoder.encode("fmt"),
				[0x64],
				encoder.encode("none"),
				[0x67],
				encoder.encode("attStmt"),
				[0xa0, 0x68],
				encoder.encode("authData"),
				[0x58, authData.length],
				authData,
			);
			return {
				id,
				rawId: id,
				type: "public-key",
				clientExtensionResults: {},
				response: {
					clientDataJSON: base64url(clientData("webauthn.create", ceremony)),
					attestationObject: base64url(attestationObject),
				},
			};
		},

		async logIn(ceremony: Ceremony) {
			counter += 1;
			const authData = await authenticatorData(ceremony);
			const client = clientData("webauthn.get", ceremony);
			const signature = await crypto.subtle.sign(
				{ name: "ECDSA", hash: "SHA-256" },
				privateKey,
				concat(authData, await sha256(client)),
			);
			return {
				id,
				rawId: id,
				type: "public-key",
				clientExtensionResults: {},
				response: {
					clientDataJSON: base64url(client),
					authenticatorData: base64url(authData),
					signature: base64url(toDer(new Uint8Array(signature))),
				},
			};
		},
	};
}
