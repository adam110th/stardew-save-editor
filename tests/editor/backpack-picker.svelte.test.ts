import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import BackpackItemPicker from "../../src/lib/editor/inventory/BackpackItemPicker.svelte";
import type { CatalogChoice } from "../../src/lib/editor/inventory/item-catalog";
import { requireDefined } from "../helpers/assertions.ts";

// Small catalog fixtures isolate browsing from save construction; integration
// tests exercise the same Add callback against the real application session.
// Fixture IDs are real catalog IDs, so they resolve to their reviewed groups.
const entry = (
	id: string,
	name: string,
	qualifiedId: string,
	kind = "Object",
): CatalogChoice => ({
	id,
	name,
	qualifiedId,
	kind,
	description: `${name} description`,
});
const entries = [
	entry("Hardwood", "Hardwood", "(O)709"),
	entry("Wood", "Wood", "(O)388"),
	entry("Sneakers", "Sneakers", "(B)504", "Boots"),
];

it("searches name and both ID forms, opens the chosen row in place, and explicitly adds the catalog identity", async () => {
	const onadd = vi.fn<() => Promise<boolean>>(() => Promise.resolve(true));
	const page = render(BackpackItemPicker, { slot: 3, entries, onadd });
	try {
		const search = page.getByRole("searchbox", { name: "Search items" });
		await fireEvent.input(search, { target: { value: "wood" } });
		const results = page.getAllByRole("button", { name: /^Preview / });
		expect(results[0]?.getAttribute("aria-label")).toBe(
			"Preview Wood ((O)388)",
		);
		expect(onadd).not.toHaveBeenCalled();
		await fireEvent.click(
			page.getByRole("button", { name: "Preview Hardwood ((O)709)" }),
		);
		// The selected row shows its description under the title, with one Add
		// button beside it. Other rows stay collapsed.
		const row = page.getByRole("group", { name: "Hardwood" });
		expect(within(row).getByText("Hardwood description")).toBeTruthy();
		expect(
			within(row).getByRole("button", { name: "Add to slot 4" }),
		).toBeTruthy();
		expect(page.getAllByRole("button", { name: "Add to slot 4" })).toHaveLength(
			1,
		);
		expect(page.queryByText("Wood description")).toBeNull();
		expect(onadd).not.toHaveBeenCalled();
		for (const value of ["388", "(O)388"]) {
			await fireEvent.input(search, { target: { value } });
			expect(page.getAllByRole("button", { name: /^Preview / })).toHaveLength(
				1,
			);
			expect(page.getByText("Wood description")).toBeTruthy();
		}
		await fireEvent.click(page.getByRole("button", { name: "Add to slot 4" }));
		await waitFor(() => expect(onadd).toHaveBeenCalledWith("Wood"));
	} finally {
		page.unmount();
	}
});

it("keeps every result in one list without its own scroller, rendering more as needed", async () => {
	const candidateEntries = Array.from({ length: 101 }, (_, index) =>
		entry(
			`item:${index}`,
			`Item ${String(index).padStart(3, "0")}`,
			`(O)${index}`,
		),
	);
	const page = render(BackpackItemPicker, {
		slot: 0,
		entries: candidateEntries,
		onadd: () => Promise.resolve(true),
	});
	try {
		expect(page.getByText("101 items")).toBeTruthy();
		// There are no pages: later rows join the same list.
		expect(page.queryByRole("navigation")).toBeNull();
		const rendered = () =>
			page.getAllByRole("button", { name: /^Preview / }).length;
		expect(rendered()).toBeGreaterThanOrEqual(60);
		// Scrolling reveals more rows automatically; the explicit control does the
		// same deterministically, adding to the same list until every match shows.
		for (let guard = 0; guard < 5 && rendered() < 101; guard++) {
			const more = page.queryByRole("button", { name: /^Show more/ });
			if (more) await fireEvent.click(more);
			else
				await new Promise<void>((resolve) => {
					setTimeout(resolve, 50);
				});
		}
		expect(rendered()).toBe(101);
		expect(page.queryByRole("button", { name: /^Show more/ })).toBeNull();
		// The list scrolls with the search fields in the surrounding panel, so it
		// never introduces a second scrollbar of its own.
		const list = requireDefined(
			page.container.querySelector<HTMLDivElement>(".item-list"),
		);
		expect(getComputedStyle(list).overflowY).toBe("visible");
		await fireEvent.input(page.getByRole("searchbox"), {
			target: { value: "Item 000" },
		});
		expect(
			page.getByRole("button", { name: "Preview Item 000 ((O)0)" }),
		).toBeTruthy();
	} finally {
		page.unmount();
	}
});

it("filters by the item grouping tree, explains empty results, and preserves the selection after a rejected add", async () => {
	const onadd = vi.fn<() => Promise<boolean>>(() => Promise.resolve(false));
	const page = render(BackpackItemPicker, {
		slot: 0,
		entries,
		onadd,
		error: "This slot is no longer empty.",
	});
	try {
		const trigger = page.getByRole("button", { name: /^Item grouping/ });
		expect(trigger.textContent).toContain("All items");
		await fireEvent.click(trigger);
		const tree = page.getByRole("tree", { name: "Item grouping" });
		// Top-level branches only appear when they hold one of the supplied items.
		const wearables = within(tree).getByRole("treeitem", {
			name: /^Wearables/,
		});
		expect(
			within(tree).queryByRole("treeitem", { name: /^Fishing/ }),
		).toBeNull();
		expect(wearables.getAttribute("aria-expanded")).toBe("false");
		// The keyboard opens a branch and steps into it, like a file tree.
		wearables.focus();
		await fireEvent.keyDown(wearables, { key: "ArrowRight" });
		expect(wearables.getAttribute("aria-expanded")).toBe("true");
		await fireEvent.keyDown(wearables, { key: "ArrowRight" });
		const footwear = within(tree).getByRole("treeitem", { name: /^Footwear/ });
		expect(document.activeElement).toBe(footwear);
		await fireEvent.keyDown(footwear, { key: "Enter" });
		expect(page.queryByRole("tree")).toBeNull();
		expect(trigger.textContent).toContain("Footwear");
		expect(page.getAllByRole("button", { name: /^Preview / })).toHaveLength(1);
		await fireEvent.click(page.getByRole("button", { name: "Add to slot 1" }));
		await waitFor(() => expect(onadd).toHaveBeenCalledWith("Sneakers"));
		expect(page.getByRole("status").textContent).toContain(
			"This slot is no longer empty",
		);
		expect(
			page
				.getByRole("button", { name: "Preview Sneakers ((B)504)" })
				.getAttribute("aria-pressed"),
		).toBe("true");
		await fireEvent.input(page.getByRole("searchbox"), {
			target: { value: "absent item" },
		});
		expect(page.getByText("No items found")).toBeTruthy();
		expect(page.queryByRole("button", { name: "Add to slot 1" })).toBeNull();
		expect(onadd).toHaveBeenCalledTimes(1);
		// Choosing All items from the tree widens the list again.
		await fireEvent.input(page.getByRole("searchbox"), {
			target: { value: "" },
		});
		await fireEvent.click(trigger);
		await fireEvent.click(page.getByRole("treeitem", { name: /^All items/ }));
		expect(page.getAllByRole("button", { name: /^Preview / })).toHaveLength(3);
	} finally {
		page.unmount();
	}
});

it("closes the grouping tree on Escape or an outside press without changing the filter", async () => {
	const page = render(BackpackItemPicker, {
		slot: 0,
		entries,
		onadd: () => Promise.resolve(true),
	});
	try {
		const trigger = page.getByRole("button", { name: /^Item grouping/ });
		await fireEvent.click(trigger);
		const first = page.getAllByRole("treeitem")[0];
		await fireEvent.keyDown(requireDefined(first), { key: "Escape" });
		expect(page.queryByRole("tree")).toBeNull();
		expect(document.activeElement).toBe(trigger);
		await fireEvent.click(trigger);
		await fireEvent.pointerDown(page.getByRole("searchbox"));
		expect(page.queryByRole("tree")).toBeNull();
		expect(trigger.textContent).toContain("All items");
	} finally {
		page.unmount();
	}
});

it("never offers placeholder items the review excluded from the list", async () => {
	const page = render(BackpackItemPicker, {
		slot: 0,
		entries: [...entries, entry("Seed Spot", "Seed Spot", "(O)SeedSpot")],
		onadd: () => Promise.resolve(true),
	});
	try {
		expect(page.getByText("3 items")).toBeTruthy();
		await fireEvent.input(page.getByRole("searchbox"), {
			target: { value: "Seed Spot" },
		});
		expect(page.getByText("No items found")).toBeTruthy();
	} finally {
		page.unmount();
	}
});
