import { Result } from "effect";

import cropCatalog from "$generated/farm-seeds.json";

import { createGameRandom } from "../../game/game-random.ts";
import { SEASONS } from "../calendar/calendar.ts";
import { CalendarSeason } from "../calendar/calendarSeason.ts";
import type { SaveDocument } from "../session/domain.ts";
import { MutationError } from "../session/mutation-error.ts";
import { placementPatternTiles } from "./flooring.ts";
import type { MapTile } from "./interaction.ts";
import { farmMapContains, rulesForSavedFarm } from "./map-rules.ts";
import type { LocationMap } from "./map.ts";
import {
	type FarmOccupancy,
	type FarmOccupancyLookup,
	farmOccupancyProblem,
	indexFarmOccupancy,
	readFarmOccupancy,
} from "./placement.ts";
import type { TileArea } from "./removal.ts";
import type { TerrainMarker } from "./terrain.ts";
import {
	fruitGrowthOccupancy,
	fruitSaplingClearance,
	fruitTreeNeighbors,
	fruitTreeSpacingProblem,
	matureTreeTiles,
	matureWildTreeSpacingProblem,
} from "./tree-spacing.ts";

export const soilActions = [
	{ id: "till", label: "Till" },
	{ id: "plant", label: "Plant" },
	{ id: "water", label: "Water" },
	{ id: "remove-crops", label: "Remove crops" },
	{ id: "untill", label: "Untill" },
	{ id: "plant-grass", label: "Plant grass starter" },
	{ id: "plant-tree-seed", label: "Plant tree seed" },
	{ id: "place-young-tree", label: "Place mid-stage tree" },
	{ id: "place-tree", label: "Place mature tree" },
	{ id: "plant-fruit-sapling", label: "Plant fruit sapling" },
	{ id: "place-young-fruit-tree", label: "Place mid-stage fruit tree" },
	{ id: "place-fruit-tree", label: "Place mature fruit tree" },
	{ id: "plant-tea-bush", label: "Plant tea bush" },
	{ id: "place-clump", label: "Place large obstacle" },
] as const;
type SoilAction = (typeof soilActions)[number]["id"];
// Stable wild-tree species with a matching seed. The IDs are Stardew's tree
// types: 7 is the Mushroom Tree and 8 is Mahogany, matching the mushroom_tree
// and tree8 sheets that world-art draws for them.
const seededWildTrees = [
	{ id: "1", name: "Oak Tree", seed: "Acorn" },
	{ id: "2", name: "Maple Tree", seed: "Maple Seed" },
	{ id: "3", name: "Pine Tree", seed: "Pine Cone" },
	{ id: "7", name: "Mushroom Tree", seed: "Mushroom Tree Seed" },
	{ id: "8", name: "Mahogany Tree", seed: "Mahogany Seed" },
	{ id: "13", name: "Mystic Tree", seed: "Mystic Tree Seed" },
] as const;
// A Mossy Seed grows one of the three Green Rain trees. Its palette ID is the
// seed's own, and wildTreeTypeFor turns it into a tree type per tile.
const mossySeed = { id: "MossySeed", name: "Mossy Seed" } as const;
const greenRainTreeTypes = ["10", "11", "12"] as const;
/** Seeds offered by Plant tree seed, named as the items are in game. */
export const farmWildTrees = [
	...seededWildTrees.map(({ id, seed }) => ({ id, name: seed })),
	mossySeed,
];
/**
 * Species offered by the mid-stage and mature tree actions: every seeded
 * species, plus the palms and Green Rain trees that have no seed of their own
 * on the farm. 6 is the desert palm, 9 the Ginger Island palm, and 10-12 the
 * game's bushy, leafy and fern Green Rain trees.
 */
export const farmPlacedWildTrees = [
	...seededWildTrees.map(({ id, name }) => ({ id, name })),
	{ id: "6", name: "Palm Tree" },
	{ id: "9", name: "Island Palm Tree" },
	{ id: "10", name: "Green Rain Tree (bushy)" },
	{ id: "11", name: "Green Rain Tree (leafy)" },
	{ id: "12", name: "Green Rain Tree (fern)" },
];

/**
 * Tea bush growth choices. Each ID is the bush's age in days, which the game
 * reads from datePlanted: a sapling below 10, half-grown below 20, then grown.
 */
export const farmTeaBushes = [
	{ id: "0", name: "Tea Sapling" },
	{ id: "10", name: "Tea Bush (mid-stage)" },
	{ id: "20", name: "Tea Bush (mature)" },
] as const;

/**
 * Resolve a palette choice to the saved tree type. A Mossy Seed picks one of
 * the Green Rain trees from the tile position, so a batch gets a mix while the
 * same edit always writes the same trees. Every other choice is its own type.
 */
export function wildTreeTypeFor(id: string, tile: MapTile) {
	return id === mossySeed.id
		? (greenRainTreeTypes[(tile.x + tile.y) % greenRainTreeTypes.length] ??
				greenRainTreeTypes[0])
		: id;
}

/**
 * The growth stage each tree action writes. Wild trees mature at stage 5 and
 * the middle option uses the one-tile "bush" stage 3. Fruit trees mature at
 * stage 4 and the middle option uses the sapling stage 2.
 */
export function treeActionStage(action: SoilAction) {
	switch (action) {
		case "plant-tree-seed":
		case "plant-fruit-sapling":
			return 0;
		case "place-young-fruit-tree":
			return 2;
		case "place-young-tree":
			return 3;
		case "place-fruit-tree":
			return 4;
		case "place-tree":
			return 5;
		// The remaining actions do not plant trees.
		case "till":
		case "plant":
		case "water":
		case "remove-crops":
		case "untill":
		case "plant-grass":
		case "plant-tea-bush":
		case "place-clump":
			return undefined;
	}
}

/**
 * Days left before a fruit tree matures at a given stage. The game derives the
 * stage from this countdown each night: above 21 days is stage 0, above 14 is
 * stage 1, above 7 is stage 2, above 0 is stage 3, and 0 is mature. Each
 * value here is the largest countdown that keeps its stage.
 */
function fruitTreeDaysUntilMature(stage: number) {
	return stage >= 4 ? 0 : stage === 2 ? 14 : 28;
}
export const farmGrassStarters = [
	{ id: "1", name: "Grass Starter" },
	{ id: "7", name: "Blue Grass Starter" },
] as const;

// FruitTree saves the sapling item ID as treeId for the vanilla catalog.
export const farmFruitTrees = [
	{ id: "628", name: "Cherry" },
	{ id: "629", name: "Apricot" },
	{ id: "630", name: "Orange" },
	{ id: "631", name: "Peach" },
	{ id: "632", name: "Pomegranate" },
	{ id: "633", name: "Apple" },
	{ id: "69", name: "Banana" },
	{ id: "835", name: "Mango" },
] as const;

export function isFruitTreeAction(action: SoilAction) {
	return (
		action === "plant-fruit-sapling" ||
		action === "place-young-fruit-tree" ||
		action === "place-fruit-tree"
	);
}

// These clumps use the standard 2×2 footprint and game constructor health.
export const farmClumps = [
	{ id: "600", name: "Large Stump", health: 10 },
	{ id: "602", name: "Large Log", health: 20 },
	{ id: "672", name: "Boulder", health: 10 },
] as const;

/** The saved anchor is the top-left tile of each clump. */
export function clumpFootprint({ x, y }: MapTile): MapTile[] {
	return [
		{ x, y },
		{ x: x + 1, y },
		{ x, y: y + 1 },
		{ x: x + 1, y: y + 1 },
	];
}

function clumpPlacementProblem(
	footprint: readonly MapTile[],
	occupancyAt: FarmOccupancyLookup,
	reserved: ReadonlySet<string>,
	saplingProblem: ReturnType<typeof fruitSaplingClearance>,
) {
	for (const tile of footprint) {
		if (reserved.has(`${tile.x},${tile.y}`))
			return "Overlaps another large obstacle";
		const reason =
			farmOccupancyProblem(occupancyAt(tile), tile) ?? saplingProblem(tile);
		if (reason !== undefined) return reason;
	}
	return undefined;
}

export function vegetationChoices(action: SoilAction) {
	if (action === "plant-grass") return farmGrassStarters;
	if (action === "plant-tea-bush") return farmTeaBushes;
	if (isFruitTreeAction(action)) return farmFruitTrees;
	if (action === "plant-tree-seed") return farmWildTrees;
	if (action === "place-young-tree" || action === "place-tree")
		return farmPlacedWildTrees;
	return undefined;
}

type Farm = Parameters<typeof readFarmOccupancy>[0];
type Soil = Extract<
	NonNullable<Farm["terrainFeatures"]>[number]["value"],
	{ $type: "StardewValley.TerrainFeatures.HoeDirt" }
>;

type Season = (typeof SEASONS)[number];

const cropBySeed = new Map(cropCatalog.map((seed) => [seed.id, seed]));
type FarmSeed = (typeof cropCatalog)[number];
const mixedCrops: Readonly<
	Record<string, Partial<Record<Season, readonly string[]>>>
> = {
	"770": {
		[CalendarSeason.Spring]: ["472", "472", "474", "475"],
		[CalendarSeason.Summer]: ["487", "483", "482", "484"],
		[CalendarSeason.Fall]: ["487", "488", "489", "490"],
	},
	MixedFlowerSeeds: {
		[CalendarSeason.Spring]: ["427", "429"],
		[CalendarSeason.Summer]: ["455", "453", "431"],
		[CalendarSeason.Fall]: ["431", "425"],
	},
};

export const farmSeeds = [
	...cropCatalog,
	{
		id: "770",
		name: "Mixed Seeds",
		sprite: 770,
		sheet: "objects",
		seasons: ["Spring", "Summer", "Fall"],
	},
	{
		id: "MixedFlowerSeeds",
		name: "Mixed Flower Seeds",
		sprite: 8,
		sheet: "objects2",
		seasons: ["Spring", "Summer", "Fall"],
	},
].sort((left, right) => left.name.localeCompare(right.name));
type FarmSeedChoice = (typeof farmSeeds)[number];

/** Only seed options that can actually be planted on this outdoor farm. */
export function farmSeedsForSeason(season: Season | undefined) {
	return farmSeeds.filter(
		(seed) => plantingProblem(seed, season) === undefined,
	);
}

/** Older saves may store a numeric season instead of its name. */
export function farmPlantingSeason(value: string | undefined) {
	const text = value?.trim().toLowerCase() ?? "";
	const number = /^-?\d+$/.test(text) ? Number(text) : Number.NaN;
	return (
		SEASONS[number] ?? SEASONS.find((season) => season.toLowerCase() === text)
	);
}

function plantingProblem(
	seed: FarmSeedChoice | undefined,
	season: Season | undefined,
) {
	if (!seed) return "Choose a supported seed";
	if (season === undefined) return "The saved season is unknown";
	// The cactus data denies outdoor planting outside Ginger Island.
	if (seed.id === "802") return "Cactus Seeds cannot be planted on this farm";
	if (
		!seed.seasons.some(
			(allowed) => allowed.toLowerCase() === season.toLowerCase(),
		)
	)
		return "Seed is out of season";
	return undefined;
}

/** Paddy crops are watered within three tiles of Back-layer water. */
function isPaddyTile(
	map: Pick<LocationMap, "width" | "height"> &
		Partial<Pick<LocationMap, "water" | "placement" | "noTrees" | "noGrass">>,
	tile: MapTile,
) {
	for (
		let y = Math.max(0, tile.y - 3);
		y <= Math.min(map.height - 1, tile.y + 3);
		y++
	)
		for (
			let x = Math.max(0, tile.x - 3);
			x <= Math.min(map.width - 1, tile.x + 3);
			x++
		)
			if (map.water?.has(y * map.width + x) === true) return true;
	return false;
}

function cropTint(value: string) {
	// Red is the only named tint in the vanilla crop catalog. Hex values are RGB.
	const hex = value === "Red" ? "#FF0000" : value;
	const R = Number.parseInt(hex.slice(1, 3), 16);
	const G = Number.parseInt(hex.slice(3, 5), 16);
	const B = Number.parseInt(hex.slice(5, 7), 16);
	return {
		R,
		G,
		B,
		A: 255,
		PackedValue: ((255 << 24) | (B << 16) | (G << 8) | R) >>> 0,
	};
}

function makePlantedCrop(
	seed: FarmSeed,
	soil: Soil,
	agriculturist: boolean,
	paddy: boolean,
	tint: string | undefined,
): NonNullable<Soil["crop"]> {
	// Stardew applies Speed-Gro and the planting farmer's Agriculturist
	// bonus at planting time. The editor uses the host as the planter.
	const fertilizer = soil.fertilizer?.replace(/^\(O\)/, "");
	const boost =
		fertilizer === "465"
			? 0.1
			: fertilizer === "466"
				? 0.25
				: fertilizer === "918"
					? 0.33
					: 0;
	const speed = Math.fround(
		Math.fround(Math.fround(boost) + (paddy ? 0.25 : 0)) +
			Math.fround(agriculturist ? 0.1 : 0),
	);
	const phases: number[] = [...seed.phases];
	const days = phases.reduce((sum, phase) => sum + phase, 0);
	let remaining = Math.ceil(Math.fround(days * speed));
	for (let pass = 0; pass < 3 && remaining > 0; pass++) {
		for (const [index, phase] of phases.entries()) {
			if (phase <= (index === 0 ? 1 : 0)) continue;
			phases[index] = phase - 1;
			if (--remaining === 0) break;
		}
	}

	// The last phase is the game's maturity sentinel, never shortened.
	return {
		// Seasonal forage crops identify their seed separately from ordinary crops.
		...(seed.row === 23
			? { whichForageCrop: seed.id }
			: { seedIndex: seed.id }),
		...(seed.raised ? { raisedSeeds: true } : {}),
		...(tint === undefined
			? {}
			: { tintColor: cropTint(tint), programColored: true }),
		indexOfHarvest: seed.harvest,
		rowInSpriteSheet: seed.row,
		phaseDays: [...phases, 99999],
		currentPhase: 0,
		dayOfCurrentPhase: 0,
		phaseToShow: -1,
	};
}

export interface SoilState {
	readonly moisture: number;
	readonly planted: boolean;
	readonly fertilized: boolean;
	readonly custom: boolean;
	readonly customCrop: boolean;
}

/** Normalize older dry-soil records and Stardew's empty fertilizer ID. */
export function readSoilState(soil: Soil): SoilState {
	const fertilizer = soil.fertilizer?.trim() ?? "";
	return {
		moisture: soil.state ?? 0,
		planted: soil.crop != null,
		fertilized: fertilizer !== "" && fertilizer !== "0",
		custom: (soil.modData?.length ?? 0) > 0,
		customCrop: (soil.crop?.modData?.length ?? 0) > 0,
	};
}

function soilEditProblem(action: SoilAction, soil: SoilState | undefined) {
	// Till is additive. Other ground actions require an ordinary saved soil record.
	if (action === "till") return soil ? "Already tilled" : undefined;
	if (!soil) return "No tilled soil";
	if (soil.custom || (soil.moisture !== 0 && soil.moisture !== 1))
		return "Special or custom soil";
	if (action === "water")
		return soil.moisture === 1 ? "Already watered" : undefined;
	// Only crop removal discards the crop payload, so check its own mod data.
	if (action === "remove-crops") {
		if (!soil.planted) return "No crop";
		return soil.customCrop ? "Custom crop" : undefined;
	}
	if (soil.planted) return "Planted soil";
	if (action === "plant") return undefined;
	if (soil.fertilized) return "Fertilized soil";
	return undefined;
}

/** Share spacing state between preview and Apply, including each accepted tile. */
function vegetationSpacing(
	action: SoilAction,
	occupancy: FarmOccupancy,
	map: Pick<LocationMap, "width" | "height">,
) {
	const trees = isFruitTreeAction(action)
		? fruitTreeNeighbors(occupancy)
		: matureTreeTiles(occupancy);
	// Bare soil can surround a sapling; its own trunk still needs a free tile.
	// Only fruit trees that still have to grow probe neighboring occupancy.
	// Give those probes the same bounded lookup as the trunk, with bare soil
	// exempted.
	const growthAt =
		action === "plant-fruit-sapling" || action === "place-young-fruit-tree"
			? indexFarmOccupancy(fruitGrowthOccupancy(occupancy), map)
			: undefined;
	return { trees, growthAt, saplingProblem: fruitSaplingClearance(occupancy) };
}

function vegetationProblem(
	action: SoilAction,
	map: SoilMap,
	occupancyAt: FarmOccupancyLookup,
	spacing: ReturnType<typeof vegetationSpacing>,
	tile: MapTile,
) {
	// Apply the same saved-map restrictions before checking trunk occupancy
	// and spacing, whether the tile came from Preview or a direct command.
	const index = tile.y * map.width + tile.x;
	// A tea sapling is a bush, not a tree, so the map's NoTrees zones do not
	// apply. It goes on diggable ground instead, like a tilled crop.
	const tea = action === "plant-tea-bush";
	const forbidden =
		action === "plant-grass" ? map.noGrass : tea ? undefined : map.noTrees;
	if (
		!farmMapContains(map, tile) ||
		map.placement?.has(index) !== true ||
		forbidden?.has(index) === true
	)
		return "The map blocks planting here";
	if (tea && !map.diggable.has(index))
		return "Tea saplings need diggable ground";
	const blocked = farmOccupancyProblem(occupancyAt(tile), tile);
	if (blocked !== undefined) return blocked;
	// A new tree also needs separation from stationary fruit saplings.
	// Grass and tea bushes occupy only the immediate growth ring.
	const saplingProblem = spacing.saplingProblem(
		tile,
		action === "plant-grass" || action === "plant-tea-bush" ? 1 : 2,
	);
	if (saplingProblem !== undefined) return saplingProblem;
	if (isFruitTreeAction(action)) {
		const { trees, growthAt } = spacing;
		const problem = fruitTreeSpacingProblem(
			tile,
			(key) => trees.has(key),
			growthAt &&
				((neighbor) =>
					farmOccupancyProblem(growthAt(neighbor), neighbor) !== undefined),
		);
		if (problem === "tree") return "Too close to another tree";
		if (problem === "growth")
			return "Fruit saplings need clear surrounding ground";
		return undefined;
	}
	if (action !== "place-tree") return undefined;
	return matureWildTreeSpacingProblem(spacing.trees, tile);
}

type SoilMap = Pick<LocationMap, "width" | "height" | "diggable"> &
	Partial<Pick<LocationMap, "water" | "placement" | "noTrees" | "noGrass">>;

export function planFarmSoilEdit(
	map: SoilMap,
	occupancy: FarmOccupancy,
	terrain: readonly TerrainMarker[],
	scope: TileArea,
	action: SoilAction,
	planting?: {
		seedId: string;
		season: Season | undefined;
		vegetationId?: string;
		clumpId?: string;
	},
) {
	const tiles: SoilEditTile[] = [];
	const skipped = new Map<string, number>();
	if (action === "place-clump") {
		const occupancyAt = indexFarmOccupancy(occupancy, map);
		const saplingProblem = fruitSaplingClearance(occupancy);
		const chosen = farmClumps.some(({ id }) => id === planting?.clumpId);
		const single = scope.left === scope.right && scope.top === scope.bottom;
		const reserved = new Set<string>();
		// A single tile supplies an anchor. An area packs nonoverlapping
		// clumps within its bounds in the standard preview order.
		for (const tile of placementPatternTiles(map, scope, "area")) {
			const footprint = clumpFootprint(tile);
			const reason = !chosen
				? "Choose a large obstacle"
				: footprint.some(
							({ x, y }) =>
								x >= map.width ||
								y >= map.height ||
								(!single && (x > scope.right || y > scope.bottom)) ||
								map.placement?.has(y * map.width + x) !== true,
					  )
					? "The footprint needs clear ground inside the map and selection"
					: clumpPlacementProblem(
							footprint,
							occupancyAt,
							reserved,
							saplingProblem,
						);
			if (reason !== undefined)
				skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
			else {
				tiles.push(tile);
				for (const { x, y } of footprint) reserved.add(`${x},${y}`);
			}
		}
		return { tiles, skipped };
	}

	const vegetation = vegetationChoices(action);
	if (vegetation) {
		const chosen = vegetation.some(({ id }) => id === planting?.vegetationId);
		const occupancyAt = indexFarmOccupancy(occupancy, map);
		const spacing = vegetationSpacing(action, occupancy, map);
		// Only clear, map-approved tiles are eligible. Retain existing terrain
		// even where planting in-game could replace a tilled tile.
		for (const tile of placementPatternTiles(map, scope, "area")) {
			const reason = !chosen
				? "Choose a planting option"
				: vegetationProblem(action, map, occupancyAt, spacing, tile);
			if (reason === undefined) {
				tiles.push(tile);
				if (action === "place-tree" || isFruitTreeAction(action))
					spacing.trees.add(`${tile.x},${tile.y}`);
			} else skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
		}
		return { tiles, skipped };
	}

	const soil = new Map(
		terrain.flatMap((marker) =>
			marker.soil ? [[`${marker.x},${marker.y}`, marker] as const] : [],
		),
	);
	// Planting uses existing soil, but other saved occupancy still blocks it.
	const occupied =
		action === "plant"
			? withoutSoil(
					occupancy,
					new Set(
						Array.from(
							soil.values(),
							({ terrainIndex }) => terrainIndex,
						).filter((index) => index !== undefined),
					),
				)
			: occupancy;
	const occupancyAt =
		action === "till" || action === "plant"
			? indexFarmOccupancy(occupied, map)
			: undefined;
	const seed = farmSeeds.find(({ id }) => id === planting?.seedId);
	const seedProblem =
		action === "plant" ? plantingProblem(seed, planting?.season) : undefined;
	// Bare HoeDirt is safe near saplings, but adding a crop blocks growth.
	const saplingProblem =
		action === "plant" ? fruitSaplingClearance(occupancy) : undefined;
	for (const tile of placementPatternTiles(map, scope, "area")) {
		let reason =
			seedProblem ??
			soilEditProblem(action, soil.get(`${tile.x},${tile.y}`)?.soil) ??
			saplingProblem?.(tile);
		// Only Till creates new soil and requires Diggable. Plant uses the
		// existing soil record but cannot put a crop under another occupant.
		if ((action === "till" || action === "plant") && reason === undefined) {
			if (action === "till" && !map.diggable.has(tile.y * map.width + tile.x))
				reason = "Ground cannot be tilled";
			else if (occupied.incomplete)
				reason = "Some saved footprints are unknown";
			else if (
				occupancyAt &&
				farmOccupancyProblem(occupancyAt(tile), tile) !== undefined
			)
				reason = "Occupied ground";
		}
		if (reason === undefined)
			tiles.push(
				action === "plant" &&
					cropBySeed.get(seed?.id ?? "")?.paddy === true &&
					isPaddyTile(map, tile)
					? { ...tile, paddyWater: true }
					: tile,
			);
		else skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
	}
	return { tiles, skipped };
}

/**
 * Check every Ground action against the selection so the palette can grey out
 * the ones that would change nothing. An action maps to undefined when at
 * least one tile is eligible, or to the most common reason tiles were skipped.
 *
 * The user's current seed, species or obstacle is tried when it is set.
 * Otherwise a representative option stands in: spacing, soil and map rules do
 * not depend on which species or obstacle is chosen, and any in-season seed
 * follows the same soil rules as the others.
 */
export function groundActionAvailability(
	map: SoilMap,
	occupancy: FarmOccupancy,
	terrain: readonly TerrainMarker[],
	scope: TileArea,
	season: Season | undefined,
	chosen: {
		seedId: string;
		vegetationId: (action: SoilAction) => string;
		clumpId: string;
	},
) {
	const inSeason = farmSeedsForSeason(season);
	const availability = new Map<SoilAction, string | undefined>();
	for (const { id: action } of soilActions) {
		const vegetation = vegetationChoices(action);
		const vegetationId = chosen.vegetationId(action);
		const plan = planFarmSoilEdit(map, occupancy, terrain, scope, action, {
			// An out-of-season choice is still reported, as the status line does.
			seedId: chosen.seedId !== "" ? chosen.seedId : (inSeason[0]?.id ?? ""),
			season,
			vegetationId:
				vegetationId !== "" ? vegetationId : (vegetation?.[0]?.id ?? ""),
			clumpId:
				chosen.clumpId !== "" ? chosen.clumpId : (farmClumps[0]?.id ?? ""),
		});
		if (plan.tiles.length > 0) {
			availability.set(action, undefined);
			continue;
		}
		// Report the reason that covers the most tiles in the selection.
		const [reason] = Array.from(plan.skipped).reduce<[string, number]>(
			(best, entry) => (entry[1] > best[1] ? entry : best),
			["Nothing in the selection can change", 0],
		);
		availability.set(action, reason);
	}
	return availability;
}

/**
 * Today's day count since the start of Year 1, as Game1.Date.TotalDays gives
 * it: 112 days a year, 28 a season. Undefined when the saved date is unusable.
 */
export function farmTotalDays(game: {
	year?: number | undefined;
	currentSeason?: string | undefined;
	dayOfMonth?: number | undefined;
}) {
	const season = farmPlantingSeason(game.currentSeason);
	const seasonIndex = season === undefined ? -1 : SEASONS.indexOf(season);
	const { year, dayOfMonth: day } = game;
	if (
		year === undefined ||
		day === undefined ||
		seasonIndex < 0 ||
		!Number.isInteger(year) ||
		!Number.isInteger(day) ||
		year < 1 ||
		day < 1
	)
		return undefined;
	return ((year - 1) * 4 + seasonIndex) * 28 + day - 1;
}

/** Ignore the soil records themselves while retaining every other blocker. */
function withoutSoil(occupancy: FarmOccupancy, indexes: ReadonlySet<number>) {
	return {
		...occupancy,
		blocked: occupancy.blocked.filter(
			({ terrainIndex }) =>
				terrainIndex === undefined || !indexes.has(terrainIndex),
		),
	};
}

interface SoilEditTile extends MapTile {
	/** Static water proximity from the revision-bound map preview. */
	readonly paddyWater?: boolean;
}

export interface EditFarmSoil {
	readonly type: "farm-soil-edit";
	readonly locationIndex: number;
	readonly action: SoilAction;
	readonly seedId?: string;
	readonly vegetationId?: string;
	readonly clumpId?: string;
	readonly tiles: readonly SoilEditTile[];
}

export function applyFarmSoilEdit(
	document: SaveDocument,
	edit: EditFarmSoil,
	map = rulesForSavedFarm(document, edit.locationIndex),
) {
	const farm = document.SaveGame.locations?.[edit.locationIndex];
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		edit.tiles.length === 0 ||
		!map
	)
		return Result.fail(new MutationError("No eligible soil edit."));

	if (edit.action === "place-clump") {
		const clump = farmClumps.find(({ id }) => id === edit.clumpId);
		if (!clump)
			return Result.fail(new MutationError("Choose a large obstacle."));
		const occupancy = readFarmOccupancy(farm);
		const occupancyAt = indexFarmOccupancy(occupancy, map);
		const saplingProblem = fruitSaplingClearance(occupancy);
		const reserved = new Set<string>();
		// Reject the entire command if any footprint overlaps saved state or
		// another clump in the batch. The map preview checks static scenery.
		for (const anchor of edit.tiles) {
			const footprint = clumpFootprint(anchor);
			if (
				footprint.some(
					({ x, y }) =>
						!farmMapContains(map, { x, y }) ||
						!map.placement.has(y * map.width + x),
				)
			)
				return Result.fail(new MutationError("Invalid obstacle footprint."));
			const reason = clumpPlacementProblem(
				footprint,
				occupancyAt,
				reserved,
				saplingProblem,
			);
			if (reason !== undefined) return Result.fail(new MutationError(reason));
			for (const { x, y } of footprint) reserved.add(`${x},${y}`);
		}
		const entries = (farm.resourceClumps ??= []);
		for (const { x, y } of edit.tiles)
			entries.push({
				$type: "StardewValley.TerrainFeatures.ResourceClump",
				parentSheetIndex: Number(clump.id),
				width: 2,
				height: 2,
				tile: { X: x, Y: y },
				health: clump.health,
			});
		return Result.succeed({
			label: `Place ${edit.tiles.length} large obstacles`,
			review: "standalone" as const,
		});
	}

	const choices = vegetationChoices(edit.action);
	if (choices) {
		const vegetation = choices.find(({ id }) => id === edit.vegetationId);
		if (!vegetation)
			return Result.fail(new MutationError("Choose a planting option."));
		const occupancy = readFarmOccupancy(farm);
		const occupancyAt = indexFarmOccupancy(occupancy, map);
		const spacing = vegetationSpacing(edit.action, occupancy, map);
		const seen = new Set<string>();
		// Validate the whole batch before writing and repeat the preview's
		// spacing check against trees already accepted in this command.
		for (const tile of edit.tiles) {
			const key = `${tile.x},${tile.y}`;
			if (seen.has(key))
				return Result.fail(
					new MutationError("The planting preview contains an invalid tile."),
				);
			const reason = vegetationProblem(
				edit.action,
				map,
				occupancyAt,
				spacing,
				tile,
			);
			if (reason !== undefined) return Result.fail(new MutationError(reason));
			seen.add(key);
			if (edit.action === "place-tree" || isFruitTreeAction(edit.action))
				spacing.trees.add(key);
		}
		// Tea bushes record their planting day, so their age needs today's date.
		const today = farmTotalDays(document.SaveGame);
		if (edit.action === "plant-tea-bush" && today === undefined)
			return Result.fail(new MutationError("The saved date is unknown."));
		const entries = (farm.terrainFeatures ??= []);
		for (const { x, y } of edit.tiles) {
			// The grass starter constructor uses four tufts. Trees use the
			// stage of their action, from seed to mature.
			const stage = treeActionStage(edit.action) ?? 0;
			entries.push({
				key: { X: x, Y: y },
				value:
					edit.action === "plant-tea-bush"
						? {
								// The Tea Sapling places a size-3 bush on its tile. Backdate
								// the planting day by the chosen age, never before day 0.
								$type: "StardewValley.TerrainFeatures.Bush",
								size: 3,
								tilePosition: { X: x, Y: y },
								datePlanted: Math.max(0, (today ?? 0) - Number(vegetation.id)),
								tileSheetOffset: 0,
								flipped: false,
								townBush: false,
								drawShadow: true,
							}
						: edit.action === "plant-grass"
							? {
									$type: "StardewValley.TerrainFeatures.Grass",
									grassType: Number(vegetation.id),
									numberOfWeeds: 4,
								}
							: isFruitTreeAction(edit.action)
								? {
										// A stage-four tree starts at age zero with no fruit.
										$type: "StardewValley.TerrainFeatures.FruitTree",
										treeId: vegetation.id,
										growthStage: stage,
										daysUntilMature: fruitTreeDaysUntilMature(stage),
										health: 10,
										fruit: [],
									}
								: {
										$type: "StardewValley.TerrainFeatures.Tree",
										treeType: wildTreeTypeFor(vegetation.id, { x, y }),
										growthStage: stage,
										health: 10,
									},
			});
		}
		const label =
			soilActions.find(({ id }) => id === edit.action)?.label ?? "Plant";
		return Result.succeed({
			label: `${label} on ${edit.tiles.length} tiles`,
			review: "standalone" as const,
		});
	}

	const seed = farmSeeds.find(({ id }) => id === edit.seedId);
	const season = farmPlantingSeason(document.SaveGame.currentSeason);
	if (edit.action === "plant") {
		const problem = plantingProblem(seed, season);
		if (problem !== undefined) return Result.fail(new MutationError(problem));
	}

	// Validate the saved and static tile state for the full preview before writing.
	const entries = farm.terrainFeatures ?? [];
	const soil = new Map<string, { value: Soil; index: number }>();
	for (const [index, { key, value }] of entries.entries())
		if (value.$type === "StardewValley.TerrainFeatures.HoeDirt")
			soil.set(`${key.X},${key.Y}`, { value, index });
	const occupancy =
		edit.action === "till"
			? readFarmOccupancy(farm)
			: edit.action === "plant"
				? withoutSoil(
						readFarmOccupancy(farm),
						new Set(Array.from(soil.values(), ({ index }) => index)),
					)
				: undefined;
	const occupancyAt = occupancy && indexFarmOccupancy(occupancy, map);
	const saplingProblem =
		edit.action === "plant" && occupancy
			? fruitSaplingClearance(occupancy)
			: undefined;
	const seen = new Set<string>();
	const removals = new Set<number>();
	const affectedSoil: { value: Soil; tile: SoilEditTile }[] = [];
	for (const tile of edit.tiles) {
		const key = `${tile.x},${tile.y}`;
		if (
			!farmMapContains(map, tile) ||
			(edit.action === "till" &&
				!map.diggable.has(tile.y * map.width + tile.x)) ||
			seen.has(key)
		)
			return Result.fail(
				new MutationError("The soil preview contains an invalid tile."),
			);
		const entry = soil.get(key);
		const reason = soilEditProblem(
			edit.action,
			entry && readSoilState(entry.value),
		);
		if (reason !== undefined) return Result.fail(new MutationError(reason));
		const blocked =
			saplingProblem?.(tile) ??
			(occupancyAt && farmOccupancyProblem(occupancyAt(tile), tile));
		if (blocked !== undefined) return Result.fail(new MutationError(blocked));
		if (entry) {
			if (edit.action === "untill") removals.add(entry.index);
			else affectedSoil.push({ value: entry.value, tile });
		}
		seen.add(key);
	}

	// Only Till and Untill change the soil dictionary. Other actions update
	// individual fields on the validated soil records.
	if (edit.action === "till") {
		farm.terrainFeatures = entries;
		for (const { x, y } of edit.tiles)
			entries.push({
				key: { X: x, Y: y },
				value: { $type: "StardewValley.TerrainFeatures.HoeDirt", state: 0 },
			});
	} else if (edit.action === "water") {
		for (const { value } of affectedSoil) value.state = 1;
	} else if (edit.action === "remove-crops") {
		// Drop only the crop so the tile is ready to replant with its saved
		// moisture and fertilizer intact.
		for (const { value } of affectedSoil) delete value.crop;
	} else if (edit.action === "plant" && seed && season !== undefined) {
		const game = document.SaveGame;
		const agriculturist = game.player.professions?.includes(5) === true;
		const legacy = game.useLegacyRandom === true;
		const day = game.dayOfMonth ?? 1;
		const mix = mixedCrops[seed.id]?.[season];
		// Mixes use a reproducible per-save/day/tile roll. Flower colors follow
		// the game's own planting coordinates and day seed.
		const crops = affectedSoil.map(({ tile, value }) => {
			const roll = createGameRandom(
				legacy,
				Number(game.uniqueIDForThisGame ?? 0n),
				day,
				tile.x,
				tile.y,
			);
			const cropId = mix === undefined ? seed.id : mix[roll.next(mix.length)];
			const crop = cropBySeed.get(cropId ?? "");
			if (!crop) return undefined;
			const paddy = crop.paddy && isPaddyTile(map, tile);
			const tint =
				crop.tints.length === 0
					? undefined
					: crop.tints[
							createGameRandom(legacy, tile.x * 1000, tile.y, day).next(
								crop.tints.length,
							)
						];
			return {
				value,
				paddy,
				crop: makePlantedCrop(crop, value, agriculturist, paddy, tint),
			};
		});
		// Resolve all mixed crops before mutating any soil in the batch.
		if (crops.some((crop) => crop === undefined))
			return Result.fail(new MutationError("A seed could not be resolved."));
		for (const result of crops) {
			if (result === undefined) continue;
			result.value.crop = result.crop;
			if (result.paddy) result.value.state = 1;
		}
	} else {
		farm.terrainFeatures = entries.filter((_, index) => !removals.has(index));
	}
	const label =
		soilActions.find(({ id }) => id === edit.action)?.label ?? "Edit soil";
	return Result.succeed({
		label:
			edit.action === "remove-crops"
				? `Remove ${edit.tiles.length} ${edit.tiles.length === 1 ? "crop" : "crops"}`
				: `${label} ${edit.tiles.length} tiles`,
		review: "standalone" as const,
	});
}
