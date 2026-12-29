import type {
	AuthenticationResponseJSON,
	PublicKeyCredentialCreationOptionsJSON,
	PublicKeyCredentialRequestOptionsJSON,
	RegistrationResponseJSON,
} from "@simplewebauthn/server";
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
} from "@simplewebauthn/server";

/** The site passkeys belong to. `id` is the host name, `origin` the full address. */
export interface RelyingParty {
	id: string;
	origin: string;
}

export interface User {
	id: string;
	displayName: string;
	isAdmin: boolean;
}

/** What a browser sends back, for a login or a registration. */
export type PasskeyResponse = AuthenticationResponseJSON & RegistrationResponseJSON;

export type AuthErrorCode =
	| "link_invalid"
	| "invitation_invalid"
	| "group_full"
	| "name_invalid"
	| "name_taken"
	| "member_unknown"
	| "passkey_rejected";

export class AuthError extends Error {
	readonly code: AuthErrorCode;

	constructor(code: AuthErrorCode) {
		super(code);
		this.name = "AuthError";
		this.code = code;
	}
}

/** Limits the damage if the group link spreads. */
export const MAX_MEMBERS = 100;
export const INVITATION_SECONDS = 24 * 60 * 60;
export const CHALLENGE_SECONDS = 5 * 60;
export const SESSION_SECONDS = 180 * 24 * 60 * 60;

/** ES256 and RS256: what phones and other common passkey providers use. */
const ALGORITHMS = [-7, -257];

/** A secret of 256 bits. */
export const newToken = (): string =>
	crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: "base64url", omitPadding: true });

export async function hashToken(token: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	return new Uint8Array(digest).toHex();
}

interface Challenge {
	purpose: "login" | "join" | "invitation";
	/** The group link, or the hash of a personal one. */
	link: string | null;
	userId: string | null;
	displayName: string | null;
}

async function saveChallenge(
	db: D1Database,
	challenge: string,
	{ purpose, link, userId, displayName }: Challenge,
): Promise<void> {
	const now = Date.now();
	await db.batch([
		db.prepare("DELETE FROM auth_challenges WHERE expires_at <= ?").bind(now),
		db
			.prepare(
				`INSERT INTO auth_challenges (challenge, purpose, link, user_id, display_name, expires_at)
				 VALUES (?, ?, ?, ?, ?, ?)`,
			)
			.bind(challenge, purpose, link, userId, displayName, now + CHALLENGE_SECONDS * 1000),
	]);
}

/** Each challenge works once, whether or not the attempt then succeeds. */
async function useChallenge(db: D1Database, challenge: string): Promise<Challenge> {
	const saved = await db
		.prepare(
			`DELETE FROM auth_challenges WHERE challenge = ? AND expires_at > ?
			 RETURNING purpose, link, user_id AS userId, display_name AS displayName`,
		)
		.bind(challenge, Date.now())
		.first<Challenge>();
	if (!saved) {
		throw new AuthError("passkey_rejected");
	}
	return saved;
}

/** Two names that look alike cannot both be used: "Léa" and "lea" have the same key. */
export const nameKey = (name: string): string =>
	name.normalize("NFD").replaceAll(/\p{M}/gu, "").replaceAll("’", "'").toLowerCase();

function cleanName(name: string): string {
	const displayName = name.trim().replaceAll(/\s+/g, " ").normalize("NFC");
	if (!/^\p{L}[\p{L} .'’-]{0,29}$/u.test(displayName)) {
		throw new AuthError("name_invalid");
	}
	return displayName;
}

async function registrationOptions(
	rp: RelyingParty,
	userId: string,
	displayName: string,
	existing: Array<{ id: string }>,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
	return generateRegistrationOptions({
		rpName: "Partant",
		rpID: rp.id,
		userID: new TextEncoder().encode(userId),
		userName: displayName,
		userDisplayName: displayName,
		excludeCredentials: existing,
		// Discoverable, so logging in needs no name. Always asks for the face, the finger or the phone's code.
		authenticatorSelection: { residentKey: "required", userVerification: "required" },
		supportedAlgorithmIDs: ALGORITHMS,
	});
}

/** First step for a neighbour who opened the group link. */
export async function startJoin(
	db: D1Database,
	rp: RelyingParty,
	link: string,
	name: string,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
	const displayName = cleanName(name);
	const state = await db
		.prepare(
			`SELECT EXISTS (SELECT 1 FROM group_link WHERE token = ?1) AS isValid,
			   EXISTS (SELECT 1 FROM users WHERE name_key = ?2) AS isTaken,
			   (SELECT count(*) FROM users) AS members`,
		)
		.bind(link, nameKey(displayName))
		.first<{ isValid: number; isTaken: number; members: number }>();
	if (!state?.isValid) {
		throw new AuthError("link_invalid");
	}
	if (state.isTaken) {
		throw new AuthError("name_taken");
	}
	if (state.members >= MAX_MEMBERS) {
		throw new AuthError("group_full");
	}
	const userId = crypto.randomUUID();
	const options = await registrationOptions(rp, userId, displayName, []);
	await saveChallenge(db, options.challenge, { purpose: "join", link, userId, displayName });
	return options;
}

/** First step for someone who opened a personal link. */
export async function startInvitation(
	db: D1Database,
	rp: RelyingParty,
	token: string,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
	const link = await hashToken(token);
	const invitation = await db
		.prepare(
			`SELECT user_id AS userId, display_name AS displayName FROM invitations
			 WHERE token_hash = ? AND expires_at > ?`,
		)
		.bind(link, Date.now())
		.first<{ userId: string; displayName: string }>();
	if (!invitation) {
		throw new AuthError("invitation_invalid");
	}
	const { userId, displayName } = invitation;
	const { results } = await db
		.prepare("SELECT credential_id AS id FROM passkeys WHERE user_id = ?")
		.bind(userId)
		.all<{ id: string }>();
	const options = await registrationOptions(rp, userId, displayName, results);
	await saveChallenge(db, options.challenge, { purpose: "invitation", link, userId, displayName });
	return options;
}

/** Second step for both: creates the account if needed, saves the passkey, and returns a session token. */
export async function finishRegistration(
	db: D1Database,
	rp: RelyingParty,
	challenge: string,
	response: RegistrationResponseJSON,
): Promise<string> {
	const { purpose, link, userId, displayName } = await useChallenge(db, challenge);
	if (purpose === "login" || displayName === null) {
		throw new AuthError("passkey_rejected");
	}
	const { registrationInfo } = await verifyRegistrationResponse({
		response,
		expectedChallenge: challenge,
		expectedOrigin: rp.origin,
		expectedRPID: rp.id,
		requireUserVerification: true,
		supportedAlgorithmIDs: ALGORITHMS,
	}).catch(() => {
		throw new AuthError("passkey_rejected");
	});
	if (!registrationInfo) {
		throw new AuthError("passkey_rejected");
	}
	const { credential } = registrationInfo;
	const token = newToken();
	const now = Date.now();

	// One transaction. The passkey is only saved if its link still works, and the rest only if the passkey was, so
	// a link replaced or used in the meantime gives nothing.
	const isJoin = purpose === "join";
	const createUser = isJoin
		? db
				.prepare(
					`INSERT INTO users (id, display_name, created_at, name_key)
					 SELECT ?1, ?2, ?3, ?6 WHERE EXISTS (SELECT 1 FROM group_link WHERE token = ?4)
					   AND (SELECT count(*) FROM users) < ?5`,
				)
				.bind(userId, displayName, now, link, MAX_MEMBERS, nameKey(displayName))
		: db
				.prepare(
					`INSERT INTO users (id, display_name, created_at, is_admin, name_key)
					 SELECT user_id, display_name, ?1, is_admin, ?3 FROM invitations
					 WHERE token_hash = ?2 AND expires_at > ?1 AND user_id NOT IN (SELECT id FROM users)`,
				)
				.bind(now, link, nameKey(displayName));
	const allowed = isJoin
		? "EXISTS (SELECT 1 FROM group_link WHERE token = ?6)"
		: "EXISTS (SELECT 1 FROM invitations WHERE token_hash = ?6 AND expires_at > ?5)";
	const [, saved] = await db
		.batch([
			createUser,
			db
				.prepare(
					`INSERT INTO passkeys (credential_id, user_id, public_key, counter, created_at)
					 SELECT ?1, id, ?2, ?3, ?5 FROM users WHERE id = ?4 AND ${allowed}`,
				)
				.bind(credential.id, credential.publicKey, credential.counter, userId, now, link),
			db
				.prepare(
					`INSERT INTO sessions (token_hash, user_id, expires_at)
					 SELECT ?1, user_id, ?2 FROM passkeys WHERE credential_id = ?3`,
				)
				.bind(await hashToken(token), now + SESSION_SECONDS * 1000, credential.id),
			db.prepare("DELETE FROM invitations WHERE token_hash = ?").bind(link),
		])
		.catch((error: unknown) => {
			// Two people chose the same name at the same time.
			if (String(error).includes("UNIQUE constraint failed: users.name_key")) {
				throw new AuthError("name_taken");
			}
			throw error;
		});
	if (!saved?.meta.changes) {
		throw new AuthError(isJoin ? "link_invalid" : "invitation_invalid");
	}
	return token;
}

export async function startLogin(
	db: D1Database,
	rp: RelyingParty,
): Promise<PublicKeyCredentialRequestOptionsJSON> {
	const options = await generateAuthenticationOptions({
		rpID: rp.id,
		userVerification: "required",
	});
	await saveChallenge(db, options.challenge, {
		purpose: "login",
		link: null,
		userId: null,
		displayName: null,
	});
	return options;
}

/** Returns a session token. */
export async function finishLogin(
	db: D1Database,
	rp: RelyingParty,
	challenge: string,
	response: AuthenticationResponseJSON,
): Promise<string> {
	const { purpose } = await useChallenge(db, challenge);
	const passkey = await db
		.prepare(
			`SELECT public_key AS publicKey, counter, user_id AS userId
			 FROM passkeys WHERE credential_id = ?`,
		)
		.bind(response.id)
		.first<{ publicKey: Array<number>; counter: number; userId: string }>();
	if (purpose !== "login" || !passkey) {
		throw new AuthError("passkey_rejected");
	}
	const { verified, authenticationInfo } = await verifyAuthenticationResponse({
		response,
		expectedChallenge: challenge,
		expectedOrigin: rp.origin,
		expectedRPID: rp.id,
		credential: {
			id: response.id,
			publicKey: new Uint8Array(passkey.publicKey),
			counter: passkey.counter,
		},
		requireUserVerification: true,
	}).catch(() => {
		throw new AuthError("passkey_rejected");
	});
	if (!verified) {
		throw new AuthError("passkey_rejected");
	}
	const token = newToken();
	const now = Date.now();
	await db.batch([
		db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
		db
			.prepare("UPDATE passkeys SET counter = ? WHERE credential_id = ?")
			.bind(authenticationInfo.newCounter, response.id),
		db
			.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
			.bind(await hashToken(token), passkey.userId, now + SESSION_SECONDS * 1000),
	]);
	return token;
}

/** Returns null when the session is unknown, expired or logged out. */
export async function findSessionUser(db: D1Database, token: string): Promise<User | null> {
	const user = await db
		.prepare(
			`SELECT u.id, u.display_name AS displayName, u.is_admin AS isAdmin
			 FROM sessions s JOIN users u ON u.id = s.user_id
			 WHERE s.token_hash = ? AND s.expires_at > ?`,
		)
		.bind(await hashToken(token), Date.now())
		.first<{ id: string; displayName: string; isAdmin: number }>();
	return user ? { ...user, isAdmin: user.isAdmin === 1 } : null;
}

export async function endSession(db: D1Database, token: string): Promise<void> {
	await db
		.prepare("DELETE FROM sessions WHERE token_hash = ?")
		.bind(await hashToken(token))
		.run();
}
