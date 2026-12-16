import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";

import { catalogEntries } from "../../src/lib/editor/inventory/item-catalog";
import { malformedFixture } from "../helpers/editor-document.ts";
import { openTestDocument, openTestEditor } from "../helpers/open-editor.ts";
import BackpackHarness from "./BackpackHarness.svelte";
import { fixtureXml, parser } from "./fixtures";

// Real full-save UI projections need a bounded integration budget on CI.
describe("backpack catalog workflow", () => {
	it("browses without writes, adds to the chosen empty slot, and follows add/remove through undo and redo", async () => {
		const opened = await openTestEditor(new TextEncoder().encode(fixtureXml));
		const page = render(BackpackHarness, { model: opened.model });
		try {
			const original = parser.parse(fixtureXml);
			await fireEvent.click(
				page.getByRole("button", { name: "Slot 4: Empty" }),
			);
			await fireEvent.input(
				page.getByRole("searchbox", { name: "Search items" }),
				{
					target: { value: "(O)388" },
				},
			);
			await fireEvent.click(
				page.getByRole("button", { name: "Preview Wood ((O)388)" }),
			);
			// Filtering and previewing must not allocate save identities or history.
			expect((await opened.model.snapshot()).document).toEqual(original);
			expect((await opened.model.snapshot()).entries).toHaveLength(0);
			await fireEvent.click(
				page.getByRole("button", { name: "Add to slot 4" }),
			);
			// The picker stays open and moves on to the next empty slot (slot 7),
			// still previewing Wood so the next Add places another one.
			await waitFor(() =>
				expect(
					page
						.getByRole("button", { name: "Slot 7: Empty" })
						.getAttribute("aria-pressed"),
				).toBe("true"),
			);
			expect(
				page.getByRole("region", { name: "Add backpack item" }),
			).toBeTruthy();
			expect(
				page
					.getByRole("button", { name: "Preview Wood ((O)388)" })
					.getAttribute("aria-pressed"),
			).toBe("true");
			const expected = structuredClone(original);
			const wood = catalogEntries.find((entry) => entry.id === "Wood");
			if (!wood) throw Error("Expected the Wood catalog entry");
			expected.SaveGame.player.items[3] = malformedFixture<never>(
				structuredClone(wood.raw),
			);
			expect((await opened.model.snapshot()).document).toEqual(expected);
			// Undo empties slot 4 again; the picker, already on slot 7, stays open.
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(
					page.getByRole("button", { name: "Slot 4: Empty" }),
				).toBeTruthy(),
			);
			expect(
				page.getByRole("region", { name: "Add backpack item" }),
			).toBeTruthy();
			expect((await opened.model.snapshot()).document).toEqual(original);
			await opened.model.commands.redo();
			await waitFor(() =>
				expect(page.getByRole("button", { name: "Slot 4: Wood" })).toBeTruthy(),
			);
			// Choosing the new item opens its editor; Remove and Undo follow it.
			await fireEvent.click(page.getByRole("button", { name: "Slot 4: Wood" }));
			await waitFor(() =>
				expect(page.getByRole("heading", { name: "Wood" })).toBeTruthy(),
			);
			await fireEvent.click(page.getByRole("button", { name: "Remove item" }));
			await waitFor(() =>
				expect(
					page.getByRole("region", { name: "Add backpack item" }),
				).toBeTruthy(),
			);
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(page.getByRole("heading", { name: "Wood" })).toBeTruthy(),
			);
			expect((await opened.model.snapshot()).document).toEqual(expected);
			// Codec roundtrips for added items live in backpack-lifecycle.test.ts.
			// This interaction owns selection lineage and exact Undo/Redo snapshots.
		} finally {
			page.unmount();
			await opened.close();
		}
	});

	it("keeps adding into the next empty slots, remembers the grouping, and warns when full", async () => {
		const opened = await openTestEditor(new TextEncoder().encode(fixtureXml));
		const page = render(BackpackHarness, { model: opened.model });
		try {
			await fireEvent.click(
				page.getByRole("button", { name: "Slot 4: Empty" }),
			);
			// Narrow the list by grouping; the choice must survive every Add below.
			const trigger = page.getByRole("button", { name: /^Item grouping/ });
			await fireEvent.click(trigger);
			const tree = page.getByRole("tree", { name: "Item grouping" });
			// Wood belongs to the Resources branch.
			const branch = "Resources";
			await fireEvent.click(
				within(tree).getByRole("treeitem", { name: /^Resources/ }),
			);
			expect(trigger.textContent).toContain(branch);
			await fireEvent.input(
				page.getByRole("searchbox", { name: "Search items" }),
				{
					target: { value: "(O)388" },
				},
			);
			// The fixture's empty slots are 4 and 7-12. Each Add fills the slot it
			// names and the picker moves on to the next empty one.
			for (const slot of [4, 7, 8, 9, 10, 11, 12]) {
				const add = await waitFor(() =>
					page.getByRole("button", { name: `Add to slot ${slot}` }),
				);
				await fireEvent.click(add);
				await waitFor(() =>
					expect(
						page.getByRole("button", { name: `Slot ${slot}: Wood` }),
					).toBeTruthy(),
				);
				expect(trigger.textContent).toContain(branch);
			}
			// The last empty slot is gone: the list stays open and says so.
			await waitFor(() =>
				expect(
					page.getByRole("region", { name: "Add backpack item" }).textContent,
				).toContain("No empty slots left"),
			);
			const entries = (await opened.model.snapshot()).entries.length;
			await fireEvent.click(page.getByRole("button", { name: "Add Wood" }));
			await waitFor(() =>
				expect(page.getByRole("status").textContent).toContain(
					"This backpack has no empty slots left",
				),
			);
			// A refused Add changes nothing.
			expect((await opened.model.snapshot()).entries).toHaveLength(entries);
			// Choosing a filled slot leaves the picker; reopening keeps the grouping.
			await fireEvent.click(
				page.getByRole("button", { name: "Slot 12: Wood" }),
			);
			await waitFor(() =>
				expect(page.getByRole("heading", { name: "Wood" })).toBeTruthy(),
			);
			await fireEvent.click(page.getByRole("button", { name: "Remove item" }));
			await waitFor(() =>
				expect(
					page.getByRole("button", { name: /^Item grouping/ }).textContent,
				).toContain(branch),
			);
		} finally {
			page.unmount();
			await opened.close();
		}
	});

	it("removes an opaque imported item and restores its complete data on undo", async () => {
		const original = parser.parse(fixtureXml);
		original.SaveGame.player.items[3] = malformedFixture<never>({
			$type: "$unknown",
			$xmlType: { name: "ModdedItem", namespace: "" },
			itemId: "mod.example",
			name: "Opaque keepsake",
			stack: 7,
			custom: { "@_version": "2", nested: [{ value: 0 }, { value: false }] },
		});
		const opened = await openTestDocument(original);
		const page = render(BackpackHarness, { model: opened.model });
		try {
			const before = (await opened.model.snapshot()).document;
			await fireEvent.click(
				page.getByRole("button", { name: "Slot 4: Opaque keepsake" }),
			);
			const selected = within(
				page.getByRole("region", { name: "Selected backpack item" }),
			);
			expect(selected.queryByRole("spinbutton")).toBeNull();
			await fireEvent.click(
				selected.getByRole("button", { name: "Remove item" }),
			);
			await waitFor(() =>
				expect(
					page.getByRole("region", { name: "Add backpack item" }),
				).toBeTruthy(),
			);
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(
					page.getByRole("heading", { name: "Opaque keepsake" }),
				).toBeTruthy(),
			);
			expect((await opened.model.snapshot()).document).toEqual(before);
		} finally {
			page.unmount();
			await opened.close();
		}
	});
});
