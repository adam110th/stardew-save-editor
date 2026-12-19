import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import { planGroundClear } from "../../src/lib/editor/locations/clear-ground.ts";
import { readFarmOccupancy } from "../../src/lib/editor/locations/placement.ts";
import { readRemovalTargets } from "../../src/lib/editor/locations/removal.ts";
import { tinyFixture } from "../helpers/editor-document.ts";
import { makeFarmHistory } from "../helpers/farm-history.ts";

it.effect(
	"clears tillable ground to bare soil and leaves ground that cannot be tilled",
	() =>
		Effect.gen(function* () {
			const document = tinyFixture();
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [
					{
						key: { X: 0, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.HoeDirt",
							crop: { phaseDays: [1, 99999], currentPhase: 0 },
						},
					},
					{
						key: { X: 1, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.Flooring",
							whichFloor: "8",
						},
					},
					{
						key: { X: 2, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.Grass",
							grassType: 1,
							numberOfWeeds: 4,
						},
					},
					// Tile 3 is not Diggable, so this grass stays.
					{
						key: { X: 3, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.Grass",
							grassType: 1,
							numberOfWeeds: 4,
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const rules = { width: 5, height: 1, diggable: new Set([0, 1, 2, 4]) };
			const soil = [{ x: 0, y: 0, terrainIndex: 0 }];
			const plan = (scope: { left: number; right: number }) =>
				planGroundClear(
					rules,
					readFarmOccupancy(farm),
					readRemovalTargets(farm),
					soil,
					{ ...scope, top: 0, bottom: 0 },
				);

			// Tile 3 alone is not tillable, so Clear all is greyed out there.
			expect(plan({ left: 3, right: 3 }).problem).toBe(
				"No tillable ground in the selection",
			);
			expect(plan({ left: 4, right: 4 }).problem).toBe(
				"The tillable ground here is already clear",
			);
			const whole = plan({ left: 0, right: 4 });
			expect(whole.problem).toBeUndefined();
			expect(whole.tiles).toBe(4);
			expect(whole.soilIndexes).toEqual([0]);
			expect(
				whole.targets.map(({ index }) => index).sort((a, b) => a - b),
			).toEqual([1, 2]);

			const session = yield* makeFarmHistory(document, rules);
			yield* session.execute([
				{
					type: "farm-ground-clear",
					locationIndex: 0,
					scope: { left: 0, top: 0, right: 4, bottom: 0 },
				},
			]);
			const after = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (after?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			expect(after.terrainFeatures?.map(({ key }) => key.X)).toEqual([3]);
			yield* session.undo;
			expect(
				(yield* session.snapshot).document.SaveGame.locations?.[0],
			).toEqual(farm);
		}),
);
