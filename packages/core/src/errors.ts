export type ErrorCode =
	| "link_invalid"
	| "invitation_invalid"
	| "group_full"
	| "name_invalid"
	| "name_taken"
	| "member_unknown"
	| "member_busy"
	| "passkey_rejected"
	| "order_unknown"
	| "order_closed"
	| "order_changed"
	| "not_starter"
	| "not_yours"
	| "not_now"
	| "not_full"
	| "below_minimum"
	| "nobody_in"
	| "not_settled"
	| "twint_missing"
	| "amount_invalid"
	| "deadline_past"
	| "too_many"
	| "shop_unknown"
	| "shop_taken"
	| "shop_unavailable"
	| "shop_wait"
	| "product_unknown";

/** Something the person asked for is refused. The app and Claude explain it from the code. */
export class AppError extends Error {
	readonly code: ErrorCode;

	constructor(code: ErrorCode, options?: ErrorOptions) {
		super(code, options);
		this.name = "AppError";
		this.code = code;
	}
}
