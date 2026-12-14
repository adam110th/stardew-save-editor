import groupData from "./item-groups.json";

/** One branch of the item grouping tree, e.g. Decorations › Junimo Catalogue. */
export interface ItemGroupNode {
	// Branch names joined with GROUP_SEPARATOR; prefixes identify ancestors.
	readonly key: string;
	readonly label: string;
	readonly depth: number;
	// Distinct catalog choices filed anywhere under this branch.
	readonly count: number;
	readonly children: readonly ItemGroupNode[];
}

/** The pseudo-branch that matches every catalog choice. */
export const ALL_ITEMS = "all";
/** Catalog choices without a reviewed branch (e.g. items added by a later game
 * update) are filed here rather than disappearing from the grouped view. */
export const UNGROUPED = "Other";
export const GROUP_SEPARATOR = " › ";

// The JSON stores each distinct branch once and refers to it by index per item,
// keeping roughly two thousand item assignments small. Keys are catalog IDs.
const branchKeys = groupData.paths.map((path) => path.join(GROUP_SEPARATOR));
const groupsById = new Map(
	Object.entries(groupData.items).map(([id, indices]) => [
		id,
		indices.flatMap((index) => branchKeys[index] ?? []),
	]),
);

// Placeholder objects the review marked "Exclude this from item list" (e.g. Seed
// Spot). They stay valid saved items; the picker simply never offers them.
const excludedIds = new Set<string>(groupData.excluded);

/** Whether the Add item list should offer this catalog choice at all. */
export function offeredInItemList(id: string) {
	return !excludedIds.has(id);
}

/** Every branch a catalog choice is filed under. Forage and fish can sit in
 * several branches (one per season or location); most items have exactly one. */
export function itemGroups(id: string): readonly string[] {
	const groups = groupsById.get(id);
	return groups && groups.length > 0 ? groups : [UNGROUPED];
}

/** Whether a choice belongs to a branch or any of that branch's descendants. */
export function inItemGroup(id: string, key: string) {
	if (key === ALL_ITEMS) return true;
	return itemGroups(id).some(
		(group) => group === key || group.startsWith(key + GROUP_SEPARATOR),
	);
}

/** The branch names of a key, for display (e.g. a breadcrumb on the trigger). */
export function itemGroupLabels(key: string): readonly string[] {
	return key === ALL_ITEMS ? [] : key.split(GROUP_SEPARATOR);
}

/** Build the browsable tree for the supplied choices. Only branches that hold at
 * least one of these choices appear, so empty spreadsheet branches (wallpaper
 * cannot be added yet, for instance) never lead to an empty list. */
export function buildItemGroupTree(
	choices: readonly { readonly id: string }[],
): readonly ItemGroupNode[] {
	// Collect, per branch key, the set of choices filed at or below it. A Set keeps
	// a multi-season forage item from being counted twice under Foraging.
	const members = new Map<string, Set<string>>();
	for (const { id } of choices)
		for (const group of itemGroups(id)) {
			const parts = group.split(GROUP_SEPARATOR);
			for (let depth = 1; depth <= parts.length; depth++) {
				const key = parts.slice(0, depth).join(GROUP_SEPARATOR);
				let set = members.get(key);
				if (!set) members.set(key, (set = new Set()));
				set.add(id);
			}
		}
	// Attach each branch to its parent key, then order siblings alphabetically with
	// the catch-all group last, matching the spreadsheet's alphabetical layout.
	function childrenOf(parent: string | undefined, depth: number) {
		const nodes: ItemGroupNode[] = [];
		for (const [key, set] of members) {
			const parts = key.split(GROUP_SEPARATOR);
			if (parts.length !== depth + 1) continue;
			const parentKey = parts.slice(0, -1).join(GROUP_SEPARATOR);
			if ((parent ?? "") !== parentKey) continue;
			nodes.push({
				key,
				label: parts.at(-1) ?? key,
				depth,
				count: set.size,
				children: childrenOf(key, depth + 1),
			});
		}
		return nodes.sort((a, b) =>
			a.depth === 0 && (a.label === UNGROUPED) !== (b.label === UNGROUPED)
				? a.label === UNGROUPED
					? 1
					: -1
				: a.label.localeCompare(b.label),
		);
	}
	return childrenOf(undefined, 0);
}
