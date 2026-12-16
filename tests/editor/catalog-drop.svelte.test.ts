import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { openTestEditor } from "../helpers/open-editor.ts";
import BackpackHarness from "./BackpackHarness.svelte";
import { fixtureXml } from "./fixtures";

// Native DragEvent requires a real transfer object. Dispatch DragEvent directly:
// Testing Library's convenience factory clones it and loses its MIME payload.
async function dragCatalogItem(source: HTMLElement, target: HTMLElement) {
	const dataTransfer = new DataTransfer();
	for (const [type, element] of [
		["dragstart", source],
		["dragover", target],
		["drop", target],
		["dragend", source],
	] as const)
		await fireEvent(
			element,
			new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }),
		);
}

it("adds an item dragged from the Add item list to another empty slot and keeps the picker open", async () => {
	const opened = await openTestEditor(new TextEncoder().encode(fixtureXml));
	const page = render(BackpackHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("button", { name: "Slot 4: Empty" }));
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search items" }),
			{ target: { value: "(O)388" } },
		);
		await dragCatalogItem(
			page.getByRole("group", { name: "Wood" }),
			page.getByRole("button", { name: "Slot 7: Empty" }),
		);
		await waitFor(() =>
			expect(page.getByRole("button", { name: "Slot 7: Wood" })).toBeTruthy(),
		);
		// The selected slot is unchanged, so the list stays open for more drops.
		expect(
			page
				.getByRole("button", { name: "Slot 4: Empty" })
				.getAttribute("aria-pressed"),
		).toBe("true");
		expect(
			page.getByRole("region", { name: "Add backpack item" }),
		).toBeTruthy();
		// One Undo removes the dropped item, like any other add.
		await opened.model.commands.undo();
		await waitFor(() =>
			expect(page.getByRole("button", { name: "Slot 7: Empty" })).toBeTruthy(),
		);
	} finally {
		page.unmount();
	}
});

it("drops onto the selected slot like Add, and refuses occupied slots", async () => {
	const opened = await openTestEditor(new TextEncoder().encode(fixtureXml));
	const page = render(BackpackHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("button", { name: "Slot 4: Empty" }));
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search items" }),
			{ target: { value: "(O)388" } },
		);
		const before = (await opened.model.snapshot()).entries.length;
		await dragCatalogItem(
			page.getByRole("group", { name: "Wood" }),
			page.getByRole("button", { name: "Slot 2: Pickaxe" }),
		);
		// An occupied slot never accepts a new item, so nothing was recorded.
		expect((await opened.model.snapshot()).entries).toHaveLength(before);
		expect(page.getByRole("button", { name: "Slot 2: Pickaxe" })).toBeTruthy();
		await dragCatalogItem(
			page.getByRole("group", { name: "Wood" }),
			page.getByRole("button", { name: "Slot 4: Empty" }),
		);
		// Dropping onto the selected slot behaves exactly like Add: the item lands
		// and the picker stays open on the next empty slot (slot 7).
		await waitFor(() =>
			expect(page.getByRole("button", { name: "Slot 4: Wood" })).toBeTruthy(),
		);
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
	} finally {
		page.unmount();
	}
});
