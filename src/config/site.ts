/**
 * Public site settings. The Turnstile site key is meant to be visible in the
 * page. The matching secret is TURNSTILE_SECRET_KEY and is never placed here.
 */
export const turnstileSiteKey = "0x4AAAAAAGfIPZB7U_Z888TM";

/** Must match the action checked by the Worker after Turnstile siteverify. */
export const turnstileAction = "contact";
