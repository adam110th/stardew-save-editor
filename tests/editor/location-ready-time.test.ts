import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import {
	clockName,
	describeReady,
	describeReadyRange,
	gameDayName,
	planReadyTime,
	readReadyItems,
} from "../../src/lib/editor/locations/ready-time.ts";
import { farmTotalDays } from "../../src/lib/editor/locations/soil.ts";
import { tinyFixture } from "../helpers/editor-document.ts";
import { makeFarmHistory } from "../helpers/farm-history.ts";

it("names game days and clock times from the save's 6:00 AM", () => {
	expect(gameDayName(0)).toBe("Spring 1, Year 1");
	expect(gameDayName(112 + 28 + 4)).toBe("Summer 5, Year 2");
	expect(clockName(0)).toBe("6:00 AM");
	expect(clockName(560)).toBe("3:20 PM");
	expect(clockName(1080)).toBe("12:00 AM");
	expect(clockName(1200)).toBe("2:00 AM");
	// Spring 10, Year 1. A keg finishing after 2:00 AM is seen next morning.
	expect(describeReady(0, 9)).toBe("Ready now");
	expect(describeReady(2000, 9)).toBe("Ready Spring 11, Year 1 at 3:20 PM");
	expect(describeReady(1300, 9)).toBe("Ready Spring 11, Year 1 at 6:00 AM");
	expect(describeReadyRange([{ minutes: 0 }, { minutes: 2000 }], 9)).toBe(
		"2 timed items: ready now to Spring 11, Year 1 at 3:20 PM",
	);
});

it.effect(
	"reads and resets when machines, crops and growing fruit trees are ready",
	() =>
		Effect.gen(function* () {
			const document = tinyFixture();
			Object.assign(document.SaveGame, {
				currentSeason: "spring",
				dayOfMonth: 10,
				year: 1,
			});
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: { X: 0, Y: 0 },
						value: {
							$type: "StardewValley.Object",
							name: "Keg",
							itemId: "12",
							bigCraftable: true,
							minutesUntilReady: 2000,
							heldObject: { $type: "StardewValley.Object", name: "Wine" },
						},
					},
					// A sprinkler holding an attachment has no ready time.
					{
						key: { X: 3, Y: 0 },
						value: {
							$type: "StardewValley.Object",
							name: "Sprinkler",
							itemId: "599",
							minutesUntilReady: 0,
							heldObject: { $type: "StardewValley.Object", name: "Enricher" },
						},
					},
				],
				terrainFeatures: [
					{
						key: { X: 1, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.HoeDirt",
							crop: {
								seedIndex: "472",
								indexOfHarvest: "24",
								phaseDays: [1, 1, 1, 1, 99999],
								currentPhase: 0,
								dayOfCurrentPhase: 0,
							},
						},
					},
					{
						key: { X: 2, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.FruitTree",
							treeId: "628",
							growthStage: 2,
							daysUntilMature: 10,
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			expect(farmTotalDays(document.SaveGame)).toBe(9);

			// A fresh parsnip needs four watered nights.
			const items = readReadyItems(farm);
			expect(
				items.map(({ kind, name, minutes, maxDays }) => ({
					kind,
					name,
					minutes,
					maxDays,
				})),
			).toEqual([
				{
					kind: "machine",
					name: "Keg (Wine)",
					minutes: 2000,
					maxDays: undefined,
				},
				{ kind: "crop", name: "Parsnip", minutes: 4 * 1440, maxDays: 4 },
				{
					kind: "fruit-tree",
					name: "Fruit tree",
					minutes: 10 * 1440,
					maxDays: 28,
				},
			]);
			// A crop cannot be set further back than its own planting day.
			expect(planReadyTime(items, 5 * 1440).skipped).toEqual(
				new Map([["Too far ahead for this crop", 1]]),
			);
			expect(planReadyTime(items, -10).items).toEqual([]);

			// Tomorrow at 8:00 AM: the keg counts minutes, the crop and tree
			// ripen that morning.
			const session = yield* makeFarmHistory(document);
			const scope = { left: 0, top: 0, right: 3, bottom: 0 };
			const edit = {
				type: "farm-ready-time-set",
				locationIndex: 0,
				scope,
			} as const;
			yield* session.execute([{ ...edit, minutes: 1440 + 120 }]);
			const tomorrow = (yield* session.snapshot).document.SaveGame
				.locations?.[0];
			if (tomorrow?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			expect(tomorrow.objects?.[0]?.value).toMatchObject({
				minutesUntilReady: 1560,
				readyForHarvest: false,
			});
			expect(tomorrow.terrainFeatures?.[0]?.value).toMatchObject({
				crop: { currentPhase: 3, dayOfCurrentPhase: 0 },
			});
			expect(tomorrow.terrainFeatures?.[1]?.value).toMatchObject({
				daysUntilMature: 1,
				growthStage: 3,
			});
			expect(readReadyItems(tomorrow).map(({ minutes }) => minutes)).toEqual([
				1560, 1440, 1440,
			]);

			// Now: the keg's wine can be collected and the tree is mature.
			yield* session.execute([{ ...edit, minutes: 0 }]);
			const now = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (now?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			expect(now.objects?.[0]?.value).toMatchObject({
				minutesUntilReady: 0,
				readyForHarvest: true,
			});
			expect(now.objects?.[1]?.value).toMatchObject({ minutesUntilReady: 0 });
			expect(now.terrainFeatures?.[0]?.value).toMatchObject({
				crop: { currentPhase: 4, dayOfCurrentPhase: 0 },
			});
			expect(now.terrainFeatures?.[1]?.value).toMatchObject({
				daysUntilMature: 0,
				growthStage: 4,
			});
		}),
);
