import * as Sentry from "@sentry/sveltekit";
import {
	browserSessionIntegration,
	captureConsoleIntegration,
	handleErrorWithSentry,
	replayIntegration,
} from "@sentry/sveltekit";

import { dev } from "$app/env";

// Error reporting is opt-in per deployment: a production build reports only
// when VITE_SENTRY_DSN names the deployer's own Sentry project. Without it (local
// development, forks that haven't set one up) errors stay in the console and no
// data leaves the browser. The workflow passes an empty string when the variable
// isn't set; treat that, like a missing value, as "no Sentry project".
const configured: unknown = import.meta.env["VITE_SENTRY_DSN"];
const dsn =
	typeof configured === "string" && configured !== "" ? configured : undefined;
const reporting = !dev && dsn !== undefined;
if (reporting) {
	Sentry.init({
		dsn,

		tracesSampleRate: 1.0,

		// This sets the sample rate to be 10%. You may want this to be 100% while
		// in development and sample at a lower rate in production
		replaysSessionSampleRate: 0,

		// If the entire session is not sampled, use the below sample rate to sample
		// sessions when an error occurs.
		replaysOnErrorSampleRate: 1.0,

		// If you don't want to use Session Replay, just remove the line below:
		integrations: [
			replayIntegration({
				// Keep editor labels and game content readable. Save identity text is
				// marked where it renders, and input and attribute masking use SDK defaults.
				maskAllText: false,
				blockAllMedia: false,
			}),
			// Error calls can report handled exceptions with their original stacks.
			// Warnings remain available as breadcrumbs and in Replay.
			captureConsoleIntegration({ levels: ["error"] }),
			browserSessionIntegration({
				lifecycle: "page",
			}),
		],

		ignoreErrors: [
			// This appears to be a common cache miss error(?)
			"dynamically imported module",
			"Unable to preload CSS for",
			"Importing a module script failed.",
		],

		// Sentry 11 captures explicit logger calls without an enableLogs opt-in.
	});
}

// If you have a custom error handler, pass it to `handleErrorWithSentry`
export const handleError = reporting ? handleErrorWithSentry() : undefined;
