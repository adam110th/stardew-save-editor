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
				// NOTE: This will disable built-in masking. Only use this if your site has no sensitive data, or if you've already set up other options for masking or blocking relevant data, such as 'ignore', 'block', 'mask' and 'maskFn'.
				maskAllText: false,
				blockAllMedia: false,
			}),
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
