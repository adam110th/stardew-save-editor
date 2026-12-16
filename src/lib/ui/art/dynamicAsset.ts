import { assets } from "$app/manifest";
import { asset } from "$app/paths";
import type { AssetPath } from "$app/types";

// Kit's manifest supplies the validated values, while catalog/save references
// remain strings. Index raw and segment-encoded spellings without widening the
// values passed to asset(): every stored value is a shipped AssetPath.
const shippedPaths = new Map<string, AssetPath>();
for (const { path } of assets) {
	shippedPaths.set(path, path);
	shippedPaths.set(path.split("/").map(encodeURIComponent).join("/"), path);
}

// A real site always ships images, so an empty asset list only happens on the
// dev server: any other tool that loads the Vite config (svelte-check during
// `npm run check`, for one) makes Kit rewrite the dev manifest empty, and the
// running server then serves that. Rather than drawing every tool, hat and
// pants sprite as unknown until a restart, dev trusts the reference as given.
// A production build fills the list at build time and keeps the strict check.
const devManifestEmptied = import.meta.env.DEV && assets.length === 0;

/** Resolve a runtime catalog reference only when its image is actually shipped. */
export function dynamicAsset(path: string): string | undefined {
	// Older domain projections retain a leading slash. Missing/modded references
	// remain absent so each renderer can select its own existing fallback.
	const relativePath = path.replace(/^\//, "");
	const shippedPath = shippedPaths.get(relativePath);
	if (shippedPath !== undefined) return asset(shippedPath);
	// Without a manifest to check against, an unshipped sheet shows as a broken
	// image in dev instead of the unknown-item fallback; production is unchanged.
	// The dev server serves static files at Vite's base URL, so the reference is
	// joined to it directly rather than passed to asset(), which only accepts
	// paths the manifest has vouched for.
	return devManifestEmptied
		? `${import.meta.env.BASE_URL}${relativePath}`
		: undefined;
}
