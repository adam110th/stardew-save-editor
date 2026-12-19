import { Result } from "effect";

import type { InventoryIdentityState } from "../inventory/inventory-transition.ts";
import type { SaveDocument } from "../session/domain.ts";
import { MutationError } from "../session/mutation-error.ts";
import { type FarmMapRules, rulesForSavedFarm } from "./map-rules.ts";
import { type FarmOccupancy, readFarmOccupancy } from "./placement.ts";
import {
	countSharedChestEndpoints,
	describeObjectDiscard,
	readRemovalTargets,
	type RemovalTarget,
	removeFarmRecords,
	type TileArea,
} from "./removal.ts";

/*
 * Clear all returns the selected ground to plain, untilled soil. It works only
 * on tillable ground: tiles the map marks Diggable that no building stands on.
 * On those tiles it removes everything the Remove tool can (debris, grass,
 * trees, bushes, giant crops, flooring and placed objects) and the tilled soil
 * itself, with any crop in it. A record that reaches past tillable ground, such
 * as a stump half on a path, stays, as does anything Remove protects.
 */

type ClearMap = Pick<FarmMapRules, "width" | "height" | "diggable">;

/** A saved soil record, by its tile and position in terrainFeatures. */
export interface SoilRecord {
	readonly x: number;
	readonly y: number;
	readonly terrainIndex: number;
}

/** The tiles in the selection that are tillable ground, as "x,y" keys. */
function tillableTiles(
	map: ClearMap,
	occupancy: FarmOccupancy,
	scope: TileArea,
) {
	// A building's footprint is never bare soil, even where the map beneath it
	// is Diggable. Door approaches are only kept clear, so they still count.
	const underBuildings = new Set<string>();
	for (const entry of occupancy.blocked) {
		if (entry.buildingIndex === undefined || entry.doorApproach === true)
			continue;
		for (let y = entry.y; y < entry.y + entry.height; y++)
			for (let x = entry.x; x < entry.x + entry.width; x++)
				underBuildings.add(`${x},${y}`);
	}
	const tiles = new Set<string>();
	for (
		let y = Math.max(0, scope.top);
		y <= Math.min(map.height - 1, scope.bottom);
		y++
	)
		for (
			let x = Math.max(0, scope.left);
			x <= Math.min(map.width - 1, scope.right);
			x++
		)
			if (
				map.diggable.has(y * map.width + x) &&
				!underBuildings.has(`${x},${y}`)
			)
				tiles.add(`${x},${y}`);
	return tiles;
}

/**
 * Work out what Clear all removes from the selection. The preview and the
 * saved command both use this, so the button state matches the edit.
 */
export function planGroundClear(
	map: ClearMap,
	occupancy: FarmOccupancy,
	removalTargets: readonly RemovalTarget[],
	soil: readonly SoilRecord[],
	scope: TileArea,
) {
	const tiles = tillableTiles(map, occupancy, scope);
	const onTillableGround = ({ area }: RemovalTarget) => {
		for (let y = area.top; y <= area.bottom; y++)
			for (let x = area.left; x <= area.right; x++)
				if (!tiles.has(`${x},${y}`)) return false;
		return true;
	};
	const targets = removalTargets.filter(
		(target) => target.blockedReason === undefined && onTillableGround(target),
	);
	const soilIndexes = soil
		.filter(({ x, y }) => tiles.has(`${x},${y}`))
		.map(({ terrainIndex }) => terrainIndex);
	// Explain an empty plan: either nothing here is tillable, or it is
	// already bare.
	const problem =
		tiles.size === 0
			? "No tillable ground in the selection"
			: targets.length === 0 && soilIndexes.length === 0
				? "The tillable ground here is already clear"
				: undefined;
	return { tiles: tiles.size, targets, soilIndexes, problem };
}

/** Find the saved tilled soil records, with their tiles. */
function readSoilRecords(
	farm: Parameters<typeof readFarmOccupancy>[0],
): SoilRecord[] {
	return (farm.terrainFeatures ?? []).flatMap(({ key, value }, terrainIndex) =>
		// A record without a saved tile cannot be matched to the selection.
		value.$type === "StardewValley.TerrainFeatures.HoeDirt" &&
		key.X !== undefined &&
		key.Y !== undefined
			? [{ x: key.X, y: key.Y, terrainIndex }]
			: [],
	);
}

export interface ClearFarmGround {
	readonly type: "farm-ground-clear";
	readonly locationIndex: number;
	readonly scope: TileArea;
	readonly discardConfirmed?: boolean;
}

export function applyGroundClear(
	document: SaveDocument,
	edit: ClearFarmGround,
	inventory?: InventoryIdentityState,
	map = rulesForSavedFarm(document, edit.locationIndex),
) {
	const farm = document.SaveGame.locations?.[edit.locationIndex];
	if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm" || !map)
		return Result.fail(
			new MutationError("The selected farm is no longer available."),
		);
	// Plan again from the saved records, so the edit matches what is there now.
	const plan = planGroundClear(
		map,
		readFarmOccupancy(farm),
		readRemovalTargets(farm),
		readSoilRecords(farm),
		edit.scope,
	);
	if (plan.problem !== undefined)
		return Result.fail(new MutationError(plan.problem));
	// Removing objects can discard what they hold. Confirm once, as Remove does.
	if (
		edit.discardConfirmed !== true &&
		describeObjectDiscard(
			plan.targets,
			plan.targets.some(({ sharedKey }) => sharedKey !== undefined)
				? countSharedChestEndpoints(document)
				: undefined,
		) !== ""
	)
		return Result.fail(
			new MutationError("Confirm the consequences of removing these objects."),
		);
	// Soil is removed alongside the other terrain features in the same pass,
	// so every position still refers to the collection as it was.
	const records = [
		...plan.targets,
		...plan.soilIndexes.map((index) => ({
			collection: "terrainFeatures" as const,
			index,
		})),
	];
	return Result.succeed({
		label: `Clear ${plan.tiles} ${plan.tiles === 1 ? "tile" : "tiles"} to bare soil`,
		review: "standalone" as const,
		inventory: removeFarmRecords(farm, edit.locationIndex, records, inventory),
	});
}
