import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { tinyEditorFixture } from "../helpers/editor-document.ts";
import { openTestDocument } from "../helpers/open-editor.ts";
import { installSyntheticPointerCapture } from "../helpers/synthetic-pointer-capture.ts";
import LocationHarness from "./LocationHarness.svelte";

const mapLoad = vi.hoisted(() => ({
	delay: undefined as Promise<void> | undefined,
}));

// Supply a small map so the test checks the inspector without workspace assets.
vi.mock(import("../../src/lib/editor/locations/map.ts"), () => ({
	loadFarmMap: async () => {
		await mapLoad.delay;
		const canvas = document.createElement("canvas");
		canvas.width = 80;
		canvas.height = 80;
		const mask = new Set<number>();
		return {
			canvas,
			width: 8,
			height: 8,
			tileSize: 10,
			placement: mask,
			buildable: mask,
			diggable: mask,
			water: mask,
			noCrabPots: mask,
			noTrees: mask,
			noGrass: mask,
			noSprinklers: mask,
		};
	},
}));

it.each([360, 1150])(
	"keeps the map frame in place while loading at %ipx",
	async (width) => {
		const save = tinyEditorFixture();
		save.SaveGame.whichFarm = "0";
		save.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
		const opened = await openTestDocument(save, {}, { includeProofs: true });
		const pending = Promise.withResolvers<void>();
		mapLoad.delay = pending.promise;
		const page = render(LocationHarness, { model: opened.model });
		page.container.style.width = `${width}px`;
		try {
			const placeholder = await page.findByText("Loading map…");
			const shortcuts = page.getByText("Keyboard shortcuts");
			const before = placeholder.getBoundingClientRect();
			const shortcutTop = shortcuts.getBoundingClientRect().top;
			expect(before.height).toBeGreaterThan(0);
			pending.resolve();
			const viewport = await page.findByRole("application", {
				name: "Farm map",
			});
			expect(viewport.getBoundingClientRect().toJSON()).toEqual(
				before.toJSON(),
			);
			expect(shortcuts.getBoundingClientRect().top).toBe(shortcutTop);
		} finally {
			pending.resolve();
			mapLoad.delay = undefined;
			page.unmount();
			await opened.close();
		}
	},
);

installSyntheticPointerCapture();

it("offers only mapped locations, shows ready times and sweeps out an area", async () => {
	const save = tinyEditorFixture();
	Object.assign(save.SaveGame, {
		whichFarm: "0",
		currentSeason: "spring",
		dayOfMonth: 10,
		year: 1,
	});
	save.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			objects: [
				{
					key: { X: 4, Y: 4 },
					value: {
						$type: "StardewValley.Object",
						name: "Keg",
						itemId: "12",
						bigCraftable: true,
						minutesUntilReady: 2000,
						heldObject: { $type: "StardewValley.Object", name: "Wine" },
					},
				},
			],
		},
		{ $type: "StardewValley.GameLocation", name: "Town" },
	];
	const opened = await openTestDocument(save, {}, { includeProofs: true });
	const page = render(LocationHarness, { model: opened.model });
	try {
		const map = await page.findByRole("application", { name: "Farm map" });
		// Town has no map preview yet, so the list says more are coming.
		const picker = page.getByRole("combobox", { name: "Location" });
		expect(
			within(picker)
				.getAllByRole("option")
				.map((option) => [option.textContent, option.hasAttribute("disabled")]),
		).toEqual([
			["Farm", false],
			["Others coming soon…", true],
		]);

		map.focus();
		await fireEvent.keyDown(map, { key: "Enter" });
		expect(
			page.getAllByText("Keg (Wine) · Ready Spring 11, Year 1 at 3:20 PM"),
		).not.toHaveLength(0);
		const ready = page.getByRole("region", { name: "Ready time" });
		expect(
			within(ready)
				.getByRole("button", { name: "Set ready time" })
				.hasAttribute("disabled"),
		).toBe(false);
		// The test map marks no tile Diggable, so there is nothing to clear.
		const clear = page.getByRole("button", { name: "Clear all" });
		expect(clear.hasAttribute("disabled")).toBe(true);
		expect(clear.title).toBe("No tillable ground in the selection");

		// Dragging from the selected tile grows it into an area.
		const bounds = map.getBoundingClientRect();
		const tilePixels = Math.min(map.clientWidth, map.clientHeight) / 8;
		const start = {
			clientX: bounds.left + map.clientWidth / 2 + 1,
			clientY: bounds.top + map.clientHeight / 2 + 1,
			pointerId: 1,
			button: 0,
		};
		const end = {
			...start,
			clientX: start.clientX + tilePixels * 2,
			clientY: start.clientY + tilePixels,
		};
		await fireEvent.pointerDown(map, start);
		await fireEvent.pointerMove(map, end);
		await fireEvent.pointerUp(map, end);
		expect(page.getByText("3 × 2 tiles")).toBeTruthy();
		expect(within(ready).getByRole("status").textContent).toBe(
			"Keg (Wine) · Ready Spring 11, Year 1 at 3:20 PM",
		);
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("reaches overlapping records by keyboard and returns focus from storage", async () => {
	const save = tinyEditorFixture();
	save.SaveGame.whichFarm = "0";
	save.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			objects: [
				{
					key: { X: 4, Y: 4 },
					value: {
						$type: "StardewValley.Objects.Chest",
						name: "Supplies",
						itemId: "130",
						playerChest: true,
						items: [],
					},
				},
				{
					key: { X: 4, Y: 4 },
					value: {
						$type: "StardewValley.Object",
						name: "Stone",
						itemId: "390",
					},
				},
				{
					key: { X: 30, Y: 30 },
					value: { $type: "StardewValley.Object", name: "Unmapped stone" },
				},
			],
			buildings: [
				{
					$type: "StardewValley.Buildings.Building",
					buildingType: "Shed",
					tileX: 4,
					tileY: 4,
					tilesWide: 2,
					tilesHigh: 2,
				},
			],
		},
	];
	const opened = await openTestDocument(save, {}, { includeProofs: true });
	const page = render(LocationHarness, { model: opened.model });
	try {
		const map = await page.findByRole("application", { name: "Farm map" });
		map.focus();
		await fireEvent.keyDown(map, { key: "Enter" });
		const tile = page.getByRole("region", { name: "Tile 4, 4" });
		expect(within(tile).getByRole("button", { name: "Stone" })).toBeTruthy();
		expect(within(tile).getByRole("button", { name: "Shed" })).toBeTruthy();
		expect(page.queryByText("Find a farm building")).toBeNull();
		expect(page.queryByText("Find a placed object")).toBeNull();
		expect(page.getByText("Records without map tiles")).toBeTruthy();

		const presets = page.getByRole("group", { name: "Obstacle presets" });
		const options = within(presets).getAllByRole("button");
		expect(options).toHaveLength(6);
		expect(
			options.every((button) => button.getAttribute("aria-pressed") === "true"),
		).toBe(true);

		// The record chooser focuses the new details. Leaving Storage restores
		// focus to the exact action that opened the selected container.
		await fireEvent.click(
			within(tile).getByRole("button", { name: "Supplies" }),
		);
		const chest = page.getByRole("region", { name: "Supplies" });
		expect(document.activeElement).toBe(chest);
		await fireEvent.click(
			within(chest).getByRole("button", { name: "Open container" }),
		);
		const back = page.getByRole("button", { name: "Back to map" });
		expect(document.activeElement).toBe(back);
		await fireEvent.click(back);
		await waitFor(() => {
			expect(document.activeElement).toBe(
				page.getByRole("button", { name: "Open container" }),
			);
		});
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("offers building transfers from a roof tile outside its footprint", async () => {
	const save = tinyEditorFixture();
	save.SaveGame.whichFarm = "0";
	save.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			buildings: [
				{
					$type: "StardewValley.Buildings.Building",
					buildingType: "Coop",
					tileX: 1,
					tileY: 4,
					tilesWide: 6,
					tilesHigh: 3,
					humanDoor: { X: 1, Y: 2 },
					animalDoor: { X: 2, Y: 2 },
					indoors: {
						$type: "StardewValley.AnimalHouse",
						uniqueName: "CoopRoof",
					},
				},
			],
		},
	];
	const opened = await openTestDocument(save, {}, { includeProofs: true });
	const page = render(LocationHarness, { model: opened.model });
	try {
		// Navigate from the map center to the roof tile above the saved coop.
		const map = await page.findByRole("application", { name: "Farm map" });
		map.focus();
		await fireEvent.keyDown(map, { key: "ArrowUp" });
		await fireEvent.keyDown(map, { key: "Enter" });
		const tools = within(page.getByRole("group", { name: "Map edit tools" }));
		expect(page.getByRole("region", { name: "Coop" })).toBeTruthy();
		expect(
			page.getByText("Tile 4, 3", { selector: ".selection-chip" }),
		).toBeTruthy();
		expect(
			tools.getByRole("button", { name: "Move" }).hasAttribute("disabled"),
		).toBe(false);
		expect(
			tools.getByRole("button", { name: "Copy" }).hasAttribute("disabled"),
		).toBe(false);
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("switches placement previews with one active catalog choice", async () => {
	const save = tinyEditorFixture();
	const opened = await openTestDocument(save);
	const page = render(LocationHarness, { model: opened.model });
	try {
		const map = await page.findByRole("application", { name: "Farm map" });
		map.focus();
		await fireEvent.keyDown(map, { key: "Enter" });
		const tools = within(page.getByRole("group", { name: "Map edit tools" }));
		await fireEvent.click(tools.getByRole("button", { name: "Place" }));
		const panel = within(page.getByRole("region", { name: "Place" }));

		await fireEvent.click(panel.getByRole("button", { name: "Oak Bench" }));
		await fireEvent.click(panel.getByRole("button", { name: "Rotate" }));
		expect(panel.getByText("90°")).toBeTruthy();
		await fireEvent.click(panel.getByRole("button", { name: "Wood Floor" }));
		expect(panel.queryByRole("button", { name: "Rotate" })).toBeNull();
		expect(panel.getByText("Place flooring")).toBeTruthy();
		await fireEvent.click(
			panel.getByRole("button", { name: /Acorn · Plant tree seed/ }),
		);
		expect(panel.queryByText("Place flooring")).toBeNull();
		expect(panel.getByText("0 to place.")).toBeTruthy();

		// The catalog's seed action does not become the remembered Ground tool.
		await fireEvent.click(tools.getByRole("button", { name: "Ground" }));
		const ground = within(page.getByRole("region", { name: "Ground" }));
		expect(
			within(ground.getByRole("group", { name: "Ground action" }))
				.getByRole("button", { name: "Till" })
				.getAttribute("aria-pressed"),
		).toBe("true");
	} finally {
		page.unmount();
		await opened.close();
	}
});
