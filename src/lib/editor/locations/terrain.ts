import { asset } from "$app/paths";

import { dynamicAsset } from "../../ui/art/dynamicAsset.ts";
import { Sprite } from "../../ui/art/Sprite.svelte.ts";
import { uiAtlases } from "../../ui/art/uiAssets.ts";
import { ObjectData } from "../inventory/ItemData.ts";
import { record } from "../session/plain-data.ts";
import { editableFlooringMaterial } from "./flooring.ts";
import { bushWidth, type readFarmOccupancy } from "./placement.ts";
import {
	farmClumps,
	farmFruitTrees,
	farmSeeds,
	readSoilState,
	type SoilState,
} from "./soil.ts";
import {
	blueGrassFrames,
	bushFrames,
	fruitTreeFrames,
	springGrassFrames,
	wildTreeFrames,
	type WorldFrame,
} from "./world-art.ts";

type Farm = Parameters<typeof readFarmOccupancy>[0];
export interface TerrainMarker {
	readonly id: string;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly kind:
		| "flooring"
		| "soil"
		| "grass"
		| "tree"
		| "fruit-tree"
		| "bush"
		| "clump"
		| "giant-crop"
		| "unknown";
	readonly label: string;
	/**
	 * What this plant is, such as "Pine tree · sapling" or "Parsnip · ready to
	 * harvest", for the tile details. Generic labels stay for grouping counts.
	 */
	readonly description?: string | undefined;
	/** The planted crop's item icon, drawn over its soil instead of a leaf. */
	readonly cropIcon?: CropIcon | undefined;
	readonly material?: string;
	/** Material offered by editing tools, independent of the rendered material. */
	readonly editableFlooring?: string | undefined;
	readonly clumpSprite?: number;
	readonly frames?: readonly WorldFrame[];
	readonly planted?: boolean;
	readonly soil?: SoilState;
	readonly terrainIndex?: number;
	readonly hiddenSoil?: boolean;
}

/** One 16 px item icon and the size of the sheet it is cut from. */
export interface CropIcon {
	readonly url: string;
	readonly sourceX: number;
	readonly sourceY: number;
	readonly sheetWidth: number;
	readonly sheetHeight: number;
}

/** Keep unfamiliar clumps on their saved footprints with the generic marker. */
function clumpAppearance(clump: {
	parentSheetIndex?: number | undefined;
	textureName?: string | null | undefined;
	width?: number | undefined;
	height?: number | undefined;
}) {
	const choice = farmClumps.find(
		({ id }) => Number(id) === clump.parentSheetIndex,
	);
	// These frames are only verified for the default atlas and 2×2 bounds.
	return choice &&
		(clump.textureName ?? "") === "" &&
		clump.width === 2 &&
		clump.height === 2
		? { label: choice.name, clumpSprite: Number(choice.id) }
		: { label: "Large obstacle" };
}

type TerrainValue = NonNullable<Farm["terrainFeatures"]>[number]["value"];
type SavedTree = Extract<
	TerrainValue,
	{ $type: "StardewValley.TerrainFeatures.Tree" }
>;
type SavedFruitTree = Extract<
	TerrainValue,
	{ $type: "StardewValley.TerrainFeatures.FruitTree" }
>;
type SavedCrop = NonNullable<
	Extract<
		TerrainValue,
		{ $type: "StardewValley.TerrainFeatures.HoeDirt" }
	>["crop"]
>;

// Stardew's wild tree types. 4 and 5 are the old winter variants, and 10-12
// are the three moss-covered trees that Green Rain grows.
const wildTreeSpecies = new Map([
	["1", "Oak"],
	["2", "Maple"],
	["3", "Pine"],
	["4", "Winter"],
	["5", "Winter"],
	["6", "Palm"],
	["7", "Mushroom"],
	["8", "Mahogany"],
	["9", "Palm"],
	["10", "Green Rain"],
	["11", "Green Rain"],
	["12", "Green Rain"],
	["13", "Mystic"],
]);

// Growth stages below maturity share names with the game's Tree constants:
// a wild tree matures at stage 5 and a fruit tree at stage 4.
const youngTreeStages = ["seed", "sprout", "sapling", "bush", "bush"];

/** Describe the tree species and how far it has grown. */
function describeTree(
	species: string,
	stage: number | undefined,
	matureStage: number,
	stump: boolean,
	tapped = false,
) {
	if (stump) return `${species} stump`;
	// A missing stage is unknown, not a seed, so name only the species.
	if (stage === undefined || stage < 0) return `${species} tree`;
	if (stage < matureStage)
		return `${species} tree · ${youngTreeStages[stage] ?? "young"}`;
	return tapped ? `${species} tree · tapped` : `${species} tree`;
}

function describeWildTree(tree: SavedTree) {
	const species =
		tree.treeType === undefined
			? undefined
			: wildTreeSpecies.get(tree.treeType);
	return describeTree(
		species ?? `Type ${tree.treeType ?? "unknown"}`,
		tree.growthStage,
		5,
		tree.stump === true,
		tree.tapped === true,
	);
}

// Older saves store the fruit tree sheet row in treeType instead of a sapling ID.
const legacyFruitTreeRows = [
	"628",
	"629",
	"630",
	"631",
	"632",
	"633",
	"",
	"69",
	"835",
];

function describeFruitTree(tree: SavedFruitTree) {
	const id =
		tree.treeId ??
		(tree.treeType === undefined
			? undefined
			: (legacyFruitTreeRows[Number(tree.treeType)] ?? tree.treeType));
	const species = farmFruitTrees.find((choice) => choice.id === id)?.name;
	return describeTree(
		species ?? "Fruit",
		tree.growthStage,
		4,
		tree.stump === true,
	);
}

/** Object names are keyed by unqualified ID, so drop any (O) prefix. */
function objectName(id: string | undefined) {
	return id === undefined
		? undefined
		: ObjectData.get(id.replace(/^\(O\)/, ""))?.name;
}

// Forage crops that the game spawns by itself use their own numbering. The
// values are the object IDs of what they grow: Spring Onion and Ginger.
const forageCrops = new Map([
	["1", "399"],
	["2", "829"],
]);

/**
 * Pick the object that identifies a planted crop: what it grows, or for wild
 * seeds (sprite row 23), which harvest a random forage item, the seed itself.
 */
export function cropItem(crop: SavedCrop) {
	// The editor saves a wild seed's ID in whichForageCrop, the game in seedIndex.
	const seed = farmSeeds.find(
		({ id }) => id === crop.seedIndex || id === crop.whichForageCrop,
	);
	const forage =
		crop.forageCrop === true
			? forageCrops.get(crop.whichForageCrop ?? "")
			: undefined;
	const wildSeed =
		seed && "row" in seed && seed.row === 23 ? seed.id : undefined;
	// Try each candidate in order and keep the first one the catalog knows.
	for (const id of [
		forage,
		wildSeed,
		crop.overrideHarvestItemId,
		crop.indexOfHarvest,
		seed?.id,
	]) {
		const item =
			id === undefined ? undefined : ObjectData.get(id.replace(/^\(O\)/, ""));
		if (item) return item;
	}
	return undefined;
}

/** Cut the crop's item icon from the shipped object sheets, if it has one. */
function cropIcon(crop: SavedCrop): CropIcon | undefined {
	const item = cropItem(crop);
	if (!item) return undefined;
	const sprite = new Sprite(item);
	// Sprite reports a failed lookup as an empty sheet; keep the leaf then.
	if (sprite.sheetSize.width <= 0 || sprite.sourceRect.width <= 0)
		return undefined;
	// The two core sheets have typed paths. Others go through the checked
	// dynamic lookup, which is absent for a sheet the site does not ship.
	const url =
		sprite.sheet === "springobjects.png"
			? asset(uiAtlases.objects.path)
			: dynamicAsset(`assets/${sprite.sheet}`);
	return url === undefined
		? undefined
		: {
				url,
				sourceX: sprite.sourceRect.x,
				sourceY: sprite.sourceRect.y,
				sheetWidth: sprite.sheetSize.width,
				sheetHeight: sprite.sheetSize.height,
			};
}

/** Name a planted crop by what it grows, then whether it can be picked yet. */
function describeCrop(crop: SavedCrop) {
	const name = cropItem(crop)?.name ?? "Unknown crop";
	if (crop.dead === true) return `${name} · dead`;
	// The last phase is maturity. A regrowing crop returns to that phase after
	// harvest and counts its regrowth days down before it can be picked again.
	const last = (crop.phaseDays?.length ?? 0) - 1;
	if (last < 0 || crop.currentPhase === undefined) return name;
	const ready =
		crop.currentPhase >= last &&
		!(crop.fullGrown === true && (crop.dayOfCurrentPhase ?? 0) > 0);
	return `${name} · ${ready ? "ready to harvest" : "growing"}`;
}

// Saved bush sizes, matching the footprints in bushWidth.
const bushSizes = new Map([
	[0, "Small bush"],
	[1, "Medium bush"],
	[2, "Large bush"],
	[3, "Tea bush"],
	[4, "Golden Walnut bush"],
]);

/** Giant crops save their data ID, or only a harvest index in older saves. */
function describeGiantCrop(crop: {
	id?: string | undefined;
	parentSheetIndex?: number | undefined;
}) {
	const name =
		objectName(crop.id) ??
		(crop.id !== undefined && /^[A-Za-z]+$/.test(crop.id)
			? crop.id
			: undefined) ??
		objectName(
			crop.parentSheetIndex === undefined
				? undefined
				: String(crop.parentSheetIndex),
		);
	return name === undefined ? undefined : `Giant ${name}`;
}

/** Project saved terrain regardless of its editing or removal eligibility. */
export function readFarmTerrain(farm: Farm): TerrainMarker[] {
	const markers: TerrainMarker[] = [];
	function add(
		marker: Omit<TerrainMarker, "x" | "y" | "width" | "height">,
		x?: number,
		y?: number,
		width = 1,
		height = 1,
	) {
		// Missing coordinates stay unknown. Missing dimensions can still show
		// a single anchor marker without claiming a larger footprint.
		if (
			x === undefined ||
			y === undefined ||
			!Number.isInteger(x) ||
			!Number.isInteger(y)
		)
			return;
		markers.push({
			...marker,
			x,
			y,
			width: Number.isInteger(width) && width > 0 ? width : 1,
			height: Number.isInteger(height) && height > 0 ? height : 1,
		});
	}
	for (const [index, { key, value }] of (
		farm.terrainFeatures ?? []
	).entries()) {
		const id = `terrain:${index}`;
		switch (value.$type) {
			case "StardewValley.TerrainFeatures.Flooring":
				add(
					{
						id,
						kind: "flooring",
						label: "Flooring",
						editableFlooring: editableFlooringMaterial(value),
						...(value.whichFloor === undefined
							? {}
							: { material: value.whichFloor }),
					},
					key.X,
					key.Y,
				);
				break;
			case "StardewValley.TerrainFeatures.HoeDirt": {
				// State 2 suppresses the dirt art in Stardew even if a crop is present.
				const soil = readSoilState(value);
				const { planted } = soil;
				add(
					{
						id,
						kind: "soil",
						label: planted ? "Planted soil" : "Tilled soil",
						...(value.crop
							? {
									description: describeCrop(value.crop),
									cropIcon: cropIcon(value.crop),
								}
							: {}),
						soil,
						terrainIndex: index,
						planted,
						hiddenSoil: value.state === 2,
					},
					key.X,
					key.Y,
				);
				break;
			}
			case "StardewValley.TerrainFeatures.Grass":
			case "StardewValley.TerrainFeatures.CosmeticPlant":
				add(
					{
						id,
						kind: "grass",
						label: value.$type.endsWith(".Grass") ? "Grass" : "Cosmetic plant",
						// Grass type 1 is ordinary grass and type 7 is the Blue Grass
						// that Blue Grass Starter plants. Other types keep the marker.
						...(value.$type === "StardewValley.TerrainFeatures.Grass" &&
						(value.grassType ?? 1) === 1
							? { frames: springGrassFrames }
							: {}),
						...(value.$type === "StardewValley.TerrainFeatures.Grass" &&
						value.grassType === 7
							? { description: "Blue grass", frames: blueGrassFrames }
							: {}),
					},
					key.X,
					key.Y,
				);
				break;
			case "StardewValley.TerrainFeatures.Tree":
				add(
					{
						id,
						kind: "tree",
						label: value.tapped === true ? "Tapped tree" : "Wild tree",
						description: describeWildTree(value),
						frames: wildTreeFrames(
							value.treeType,
							value.growthStage,
							value.stump === true,
							value.flipped === true,
						),
					},
					key.X,
					key.Y,
				);
				break;
			case "StardewValley.TerrainFeatures.FruitTree":
				add(
					{
						id,
						kind: "fruit-tree",
						label: "Fruit tree",
						description: describeFruitTree(value),
						frames: fruitTreeFrames(
							value.treeId,
							value.treeType,
							value.growthStage,
							value.stump === true,
							value.flipped === true,
						),
					},
					key.X,
					key.Y,
				);
				break;
			case "StardewValley.TerrainFeatures.Bush":
				add(
					{
						id,
						kind: "bush",
						label: "Bush",
						description: bushSizes.get(value.size ?? -1),
						frames: bushFrames(value.size),
					},
					key.X,
					key.Y,
					bushWidth(value.size),
				);
				break;
			case "StardewValley.TerrainFeatures.GiantCrop":
			case "StardewValley.TerrainFeatures.ResourceClump": {
				const giant = value.$type === "StardewValley.TerrainFeatures.GiantCrop";
				add(
					{
						id,
						kind: giant ? "giant-crop" : "clump",
						...(giant
							? { label: "Giant crop", description: describeGiantCrop(value) }
							: clumpAppearance(value)),
					},
					key.X,
					key.Y,
					value.width,
					value.height,
				);
				break;
			}
			case "$unknown":
				add({ id, kind: "unknown", label: "Unknown terrain" }, key.X, key.Y);
		}
	}
	for (const [index, clump] of (farm.resourceClumps ?? []).entries()) {
		if (!clump || clump.$type === "$unknown") continue;
		const giant = clump.$type === "StardewValley.TerrainFeatures.GiantCrop";
		add(
			{
				id: `clump:${index}`,
				kind: giant ? "giant-crop" : "clump",
				...(giant
					? { label: "Giant crop", description: describeGiantCrop(clump) }
					: clumpAppearance(clump)),
			},
			clump.tile?.X,
			clump.tile?.Y,
			clump.width,
			clump.height,
		);
	}
	for (const [index, bush] of (farm.largeTerrainFeatures ?? []).entries()) {
		if (!bush || bush.$type === "$unknown") continue;
		add(
			{
				id: `bush:${index}`,
				kind: "bush",
				label: "Bush",
				description: bushSizes.get(bush.size ?? -1),
				frames: bushFrames(bush.size),
			},
			bush.tilePosition?.X,
			bush.tilePosition?.Y,
			bushWidth(bush.size),
		);
	}
	return markers;
}

/** Read representative atlas corners for the published vanilla sheet. */
export async function loadFloorSwatches(signal: AbortSignal) {
	const response = await fetch(asset("assets/farm-maps/FloorsAndPaths.json"), {
		signal,
	});
	if (!response.ok) return new Map<string, { x: number; y: number }>();
	const data: unknown = await response.json();
	const swatches = new Map<string, { x: number; y: number }>();
	if (!record(data)) return swatches;
	for (const [id, value] of Object.entries(data)) {
		if (
			!record(value) ||
			value["Texture"] !== "TerrainFeatures\\Flooring" ||
			!record(value["Corner"])
		)
			continue;
		const { X: x, Y: y } = value["Corner"];
		// Only reference crops wholly inside the known 256px sheet.
		if (
			typeof x === "number" &&
			typeof y === "number" &&
			[x, y].every(
				(coordinate) =>
					Number.isInteger(coordinate) && coordinate >= 0 && coordinate <= 240,
			)
		)
			swatches.set(id, { x, y });
	}
	return swatches;
}
