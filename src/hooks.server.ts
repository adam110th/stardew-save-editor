import * as Sentry from "@sentry/sveltekit";
import { handleErrorWithSentry, sentryHandle } from "@sentry/sveltekit";
import { sequence } from "@sveltejs/kit/hooks";

import { dev } from "$app/env";

// Same opt-in as the client: report only when the build names a Sentry project.
// The site is prerendered, so this mainly covers build-time rendering errors.
// The workflow passes an empty string when the variable isn't set; treat
// that, like a missing value, as "no Sentry project".
const configured: unknown = import.meta.env["VITE_SENTRY_DSN"];
const dsn =
	typeof configured === "string" && configured !== "" ? configured : undefined;
const reporting = !dev && dsn !== undefined;
if (reporting) {
	Sentry.init({
		dsn,

		tracesSampleRate: 1.0,

		// uncomment the line below to enable Spotlight (https://spotlightjs.com)
		// spotlight: import.meta.env.DEV,
	});
}

// If you have custom handlers, make sure to place them after `sentryHandle()` in the `sequence` function.
export const handle = reporting ? sequence(sentryHandle()) : undefined;

// If you have a custom error handler, pass it to `handleErrorWithSentry`
export const handleError = reporting ? handleErrorWithSentry() : undefined;
