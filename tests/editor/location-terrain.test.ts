import { expect, it } from "vitest";

import { readFarmTerrain } from "../../src/lib/editor/locations/terrain.ts";

it("projects saved terrain independently of which records Reclaim can remove", () => {
	const terrain = readFarmTerrain({
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{
				key: { X: 7, Y: 14 },
				value: {
					$type: "StardewValley.TerrainFeatures.Flooring",
					whichFloor: "12",
				},
			},
			{
				key: { X: 8, Y: 14 },
				value: { $type: "StardewValley.TerrainFeatures.HoeDirt" },
			},
			{
				key: { X: 9, Y: 14 },
				value: {
					$type: "StardewValley.TerrainFeatures.HoeDirt",
					state: 2,
					crop: {},
				},
			},
			{
				key: { X: 10, Y: 14 },
				value: { $type: "StardewValley.TerrainFeatures.Tree", tapped: true },
			},
		],
	});
	expect(terrain).toMatchObject([
		{ kind: "flooring", material: "12", x: 7, y: 14 },
		{ kind: "soil", planted: false, hiddenSoil: false },
		{ kind: "soil", planted: true, hiddenSoil: true },
		{ kind: "tree", label: "Tapped tree" },
	]);
});

it("anchors tree art independently of the saved one-tile footprint", () => {
	const [wild, fruit] = readFarmTerrain({
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{
				key: { X: 6, Y: 14 },
				value: {
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "3",
					growthStage: 8,
				},
			},
			{
				key: { X: 29, Y: 51 },
				value: {
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "629",
					growthStage: 4,
					flipped: true,
				},
			},
		],
	});
	expect(wild).toMatchObject({ x: 6, y: 14, width: 1, height: 1 });
	expect(wild?.frames?.[1]).toMatchObject({
		width: 48,
		offsetX: -1,
		offsetY: -5,
	});
	expect(fruit?.frames?.[1]).toMatchObject({
		sourceX: 192,
		sourceY: 80,
		flipped: true,
	});
});

it("uses vanilla clump art only where the saved texture and footprint match", () => {
	const boulder = {
		$type: "StardewValley.TerrainFeatures.ResourceClump",
		parentSheetIndex: 672,
		width: 2,
		height: 2,
	} as const;
	const terrain = readFarmTerrain({
		$type: "StardewValley.Farm",
		terrainFeatures: [{ key: { X: 1, Y: 2 }, value: boulder }],
		resourceClumps: [
			{ ...boulder, tile: { X: 3, Y: 4 } },
			{ ...boulder, tile: { X: 5, Y: 6 }, textureName: "Custom/Rock" },
			{ ...boulder, tile: { X: 7, Y: 8 }, width: 3 },
		],
	});
	// Both save collections resolve the same sprite. Custom records keep
	// their saved bounds for selection and use the generic visual marker.
	expect(terrain).toMatchObject([
		{
			id: "terrain:0",
			label: "Boulder",
			clumpSprite: 672,
			width: 2,
			height: 2,
		},
		{ id: "clump:0", label: "Boulder", clumpSprite: 672, width: 2, height: 2 },
		{ id: "clump:1", label: "Large obstacle", width: 2, height: 2 },
		{ id: "clump:2", label: "Large obstacle", width: 3, height: 2 },
	]);
	expect(
		terrain.slice(2).every((marker) => marker.clumpSprite === undefined),
	).toBe(true);
});

it("names each tree, crop, bush and giant crop for the tile details", () => {
	const terrain = readFarmTerrain({
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{
				key: { X: 1, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "3",
					growthStage: 0,
				},
			},
			{
				key: { X: 2, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "8",
					growthStage: 5,
					tapped: true,
				},
			},
			{
				key: { X: 3, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "7",
					growthStage: 5,
					stump: true,
				},
			},
			{
				key: { X: 4, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "628",
					growthStage: 2,
				},
			},
			{
				key: { X: 5, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.HoeDirt",
					crop: {
						seedIndex: "472",
						indexOfHarvest: "24",
						phaseDays: [1, 1, 1, 1, 99999],
						currentPhase: 4,
					},
				},
			},
			{
				key: { X: 6, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.HoeDirt",
					crop: {
						indexOfHarvest: "(O)Carrot",
						phaseDays: [1, 1, 1, 99999],
						currentPhase: 1,
					},
				},
			},
			{
				key: { X: 7, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.HoeDirt",
					crop: { seedIndex: "495", indexOfHarvest: "16", dead: true },
				},
			},
			{
				key: { X: 8, Y: 1 },
				value: { $type: "StardewValley.TerrainFeatures.Bush", size: 3 },
			},
			{
				key: { X: 9, Y: 1 },
				value: { $type: "StardewValley.TerrainFeatures.Grass", grassType: 7 },
			},
		],
		resourceClumps: [
			{
				$type: "StardewValley.TerrainFeatures.GiantCrop",
				id: "Cauliflower",
				tile: { X: 10, Y: 1 },
				width: 3,
				height: 3,
			},
		],
	});
	expect(terrain.map(({ description }) => description)).toEqual([
		"Pine tree · seed",
		"Mahogany tree · tapped",
		"Mushroom stump",
		"Cherry tree · sapling",
		"Parsnip · ready to harvest",
		"Carrot · growing",
		"Spring Seeds · dead",
		"Tea bush",
		"Blue grass",
		"Giant Cauliflower",
	]);
	// Generic labels stay for the Move summary's per-kind counts.
	expect(terrain[0]?.label).toBe("Wild tree");
});

it("draws a planted crop with its own item icon", () => {
	const [parsnip, carrot, unknown] = readFarmTerrain({
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{
				key: { X: 1, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.HoeDirt",
					crop: { indexOfHarvest: "24" },
				},
			},
			{
				key: { X: 2, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.HoeDirt",
					crop: { indexOfHarvest: "Carrot" },
				},
			},
			{
				key: { X: 3, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.HoeDirt",
					crop: { indexOfHarvest: "ModdedThing" },
				},
			},
		],
	});
	// Parsnip is cell 24 of the 24-column springobjects sheet: row 1, column 0.
	expect(parsnip?.cropIcon).toMatchObject({
		sourceX: 0,
		sourceY: 16,
		sheetWidth: 384,
	});
	expect(parsnip?.cropIcon?.url).toMatch(/springobjects\.png$/);
	expect(carrot?.cropIcon?.url).toMatch(/Objects_2\.png$/);
	// An unknown crop keeps the generic leaf.
	expect(unknown?.cropIcon).toBeUndefined();
	expect(unknown?.description).toBe("Unknown crop");
});
