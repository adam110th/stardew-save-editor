<script lang="ts">
	import BackpackItemVisual from "./BackpackItemVisual.svelte";
	import type { CatalogDrag } from "./catalog-drag.svelte.ts";
	import { type CatalogChoice, searchCatalog } from "./item-catalog.ts";
	import {
		ALL_ITEMS,
		buildItemGroupTree,
		inItemGroup,
		offeredInItemList,
	} from "./item-groups.ts";
	import ItemGroupTree from "./ItemGroupTree.svelte";

	interface Props {
		slot: number;
		inventoryKind?: "backpack" | "chest";
		entries: readonly CatalogChoice[];
		onadd: (id: string) => Promise<boolean>;
		oncancel?: () => void;
		error?: string;
		// Present when the surrounding inventory accepts items dragged from this list.
		drag?: CatalogDrag | undefined;
	}
	let {
		slot,
		entries,
		onadd,
		oncancel,
		error,
		drag,
		inventoryKind = "backpack",
	}: Props = $props();
	const id = $props.id();
	let query = $state("");
	let group = $state(ALL_ITEMS);
	let selectedId = $state<string>();
	let saving = $state(false);
	let searchInput = $state<HTMLInputElement>();
	let itemList = $state<HTMLDivElement>();
	let sentinel = $state<HTMLDivElement>();
	// The whole result set lives in one scrolling list. Rows are rendered in
	// batches as the list scrolls, so two thousand matches never mount at once.
	const batchSize = 60;
	let limit = $state(batchSize);

	// Reviewed placeholders (e.g. Seed Spot) never appear in the list or its counts.
	const offered = $derived(
		entries.filter((entry) => offeredInItemList(entry.id)),
	);
	const tree = $derived(buildItemGroupTree(offered));
	// Share name/ID matching and ranking with catalog callers; the group tree then
	// narrows those matches to the chosen branch and everything beneath it.
	const results = $derived(
		searchCatalog(query, "all", offered).filter((entry) =>
			inItemGroup(entry.id, group),
		),
	);
	const visible = $derived(results.slice(0, limit));
	// A new search previews its first match. Browsing is local UI state; only the
	// explicit Add action (or a drop onto a slot) asks the session to create an item.
	const selected = $derived(
		results.find((entry) => entry.id === selectedId) ?? results[0],
	);
	$effect(() => {
		// Opening an empty slot leads straight to search; later result updates do
		// not move focus away from the control or item the user is exploring.
		// A stacked phone inspector may be offscreen. Keep focus on the chosen
		// slot there; the explicit Selected item link reveals its details on demand.
		if (!searchInput) return;
		const bounds = searchInput.getBoundingClientRect();
		if (bounds.top >= 0 && bounds.bottom <= window.innerHeight)
			searchInput.focus({ preventScroll: true });
	});
	$effect(() => {
		// A fresh search or group starts at the top with its first item visible,
		// rather than inheriting the previous result set's scroll position.
		void query;
		void group;
		limit = batchSize;
		if (itemList) itemList.scrollTop = 0;
	});
	$effect(() => {
		// Reveal the next batch when the end of the rendered rows scrolls into view.
		// Re-observe after each batch: a sentinel that is still in view after rows
		// were added reports again on observe, so a tall list keeps filling.
		void limit;
		if (!sentinel || !itemList || typeof IntersectionObserver === "undefined")
			return;
		const observer = new IntersectionObserver(
			(records) => {
				if (records.some((record) => record.isIntersecting))
					limit = Math.min(limit + batchSize, results.length);
			},
			{ root: itemList, rootMargin: "200px" },
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	});
	function resetResults() {
		selectedId = undefined;
	}
	async function add() {
		if (!selected || saving) return;
		// Capture the preview before awaiting so search or slot navigation cannot
		// turn this click into a request for a different catalog entry.
		const catalogId = selected.id;
		saving = true;
		try {
			await onadd(catalogId);
		} finally {
			saving = false;
		}
	}
</script>

<section
	aria-label={inventoryKind === "chest"
		? "Add chest item"
		: "Add backpack item"}
	class="picker"
>
	<header>
		<div>
			<h2>Add an item</h2>
			<p>
				Choose an item for slot {slot + 1}{drag
					? ", or drag one onto any empty slot"
					: ""}.
			</p>
		</div>

		{#if oncancel}
			<button
				type="button"
				class="back"
				onclick={oncancel}
				disabled={saving}
			>
				Back to backpack
			</button>
		{/if}
	</header>

	<div class="filters">
		<label class="search">
			Search items
			<input
				bind:this={searchInput}
				type="search"
				placeholder="Name or ID, e.g. Wood or (O)388"
				bind:value={
					() => query,
					(value) => {
						query = value;
						resetResults();
					}
				}
			/>
		</label>

		<ItemGroupTree
			label="Item grouping"
			{tree}
			total={offered.length}
			value={group}
			onchange={(key) => {
				group = key;
				resetResults();
			}}
		/>
	</div>

	<p
		class="result-count"
		id={`${id}-results`}
		aria-live="polite"
	>
		{#if results.length}
			{results.length.toLocaleString()}
			{results.length === 1 ? "item" : "items"}
		{:else}
			No items found
		{/if}
	</p>

	{#if results.length}
		<div
			class="item-list"
			bind:this={itemList}
			aria-describedby={`${id}-results`}
		>
			{#each visible as entry (entry.id)}
				{@const isSelected = selected?.id === entry.id}
				<div
					class="item"
					class:selected={isSelected}
					class:dragging={drag?.source === entry.id}
					draggable={drag !== undefined && !saving}
					role="group"
					aria-label={entry.name}
					ondragstart={(event) => drag?.startNative(event, entry.id)}
					ondragend={() => drag?.endNative()}
					onpointerdown={(event) => drag?.pointerDown(event, entry.id)}
					onpointermove={(event) => drag?.pointerMove(event)}
					onpointerup={(event) => drag?.pointerUp(event)}
					onpointercancel={() => drag?.pointerCancel()}
					oncontextmenu={(event) => {
						// A long press starts a touch drag; keep the browser menu out of it.
						if (drag) event.preventDefault();
					}}
				>
					<button
						type="button"
						class="item-select"
						aria-label={`Preview ${entry.name} (${entry.qualifiedId})`}
						aria-pressed={isSelected}
						aria-describedby={isSelected ? `${id}-description` : undefined}
						onclick={() => {
							// The tail of a touch drag is not a selection.
							if (drag && !drag.click()) return;
							selectedId = entry.id;
						}}
					>
						<span class="item-icon">
							<BackpackItemVisual visual={entry.visual} />
						</span>
						<span class="item-identity">
							<span class="item-name">{entry.name}</span>
							<span class="item-id">{entry.qualifiedId}</span>
						</span>
					</button>

					{#if isSelected}
						<!-- The selected row opens in place: its description sits under the
						     title and the Add action sits at the row's right edge. -->
						<div class="item-details">
							<p
								class="item-description"
								id={`${id}-description`}
							>
								{entry.description || "No description."}
							</p>
							<p
								class="feedback"
								role="status"
							>
								{error ?? ""}
							</p>
						</div>

						<button
							type="button"
							class="study-button study-button--constructive study-button--filled add"
							aria-label={`Add to slot ${slot + 1}`}
							onclick={() => void add()}
							disabled={saving}
						>
							{saving ? "…" : "Add"}
						</button>
					{/if}
				</div>
			{/each}

			{#if visible.length < results.length}
				<div
					class="sentinel"
					bind:this={sentinel}
				>
					<button
						type="button"
						class="more"
						onclick={() => (limit += batchSize)}
					>
						Show more ({(results.length - visible.length).toLocaleString()} left)
					</button>
				</div>
			{/if}
		</div>
	{:else}
		<p class="no-results">
			Try another name or ID, or choose a different item group. Specialized
			items such as chests and beds are not available to add yet.
		</p>
	{/if}
</section>

<style>
	.picker {
		min-width: 0;
	}
	header {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 24px;
	}
	h2 {
		margin: 0 0 8px;
	}
	header p {
		margin: 0;
		color: #694621;
	}
	button:not(:where(.study-button, .item-select)),
	input {
		font: inherit;
		color: #311304;
		background: #fff2d3;
		border: 2px solid #b98b52;
		min-height: 44px;
	}
	button {
		cursor: pointer;
		padding: 6px 12px;
	}
	button:not(:where(.study-button, .item-select)):hover:not(:disabled) {
		background: #fff8e8;
	}
	button:focus-visible,
	input:focus-visible {
		outline: 2px solid #311304;
		outline-offset: 2px;
	}
	button:disabled {
		cursor: default;
		opacity: 0.6;
	}
	.back {
		flex: none;
	}
	.filters {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		margin-bottom: 20px;
	}
	label {
		display: grid;
		gap: 8px;
		min-width: 0;
	}
	input {
		width: 100%;
		min-width: 0;
		padding: 6px 10px;
		caret-color: #694621;
	}
	.result-count {
		margin: 0 0 12px;
		color: #694621;
		font-size: 18px;
		font-variant-numeric: tabular-nums;
	}
	.item-list {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: 6px;
		/* One scrolling panel holds every match; the inspector keeps its filters. */
		height: min(62vh, 640px);
		min-height: 280px;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-color: #b98b52 #f7d7a4;
		scrollbar-gutter: stable;
		padding: 3px;
		margin: -3px;
	}
	.item {
		display: grid;
		/* Title column grows; the Add button takes a square column on the right. */
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: start;
		column-gap: 8px;
		min-width: 0;
		background: #fff2d3;
		border: 2px solid #b98b52;
		-webkit-touch-callout: none;
	}
	.item[draggable="true"] {
		cursor: grab;
	}
	.item.selected {
		border-color: #176fb4;
		background: #b5d6e7;
	}
	.item.dragging {
		opacity: 0.55;
	}
	.item-select {
		grid-column: 1;
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		min-height: 60px;
		text-align: left;
		padding: 8px;
		/* The row supplies the frame; the selection control stays flat inside it. */
		font: inherit;
		color: #311304;
		border: 0;
		background: transparent;
		cursor: inherit;
	}
	.item-icon {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		flex: none;
	}
	.item-identity {
		display: grid;
		gap: 4px;
		min-width: 0;
	}
	.item-name {
		overflow-wrap: anywhere;
	}
	.item-id {
		font-size: 16px;
		color: #694621;
		overflow-wrap: anywhere;
	}
	.item-details {
		grid-column: 1;
		/* Align the description with the title text, past the 32px icon. */
		padding: 0 8px 10px 50px;
		min-width: 0;
	}
	.item-description {
		margin: 0;
		white-space: pre-line;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}
	.feedback {
		margin: 6px 0 0;
		font-size: 18px;
		color: #8a281c;
		line-height: 1.4;
	}
	.feedback:empty {
		display: none;
	}
	.add {
		grid-column: 2;
		grid-row: 1 / span 2;
		align-self: center;
		/* A square action at the row's right edge. */
		width: 64px;
		height: 64px;
		margin: 6px 6px 6px 0;
		padding: 0;
		font-weight: 600;
	}
	.sentinel {
		display: grid;
		padding: 4px 0;
	}
	.more {
		justify-self: center;
	}
	.no-results {
		font-size: 18px;
		color: #694621;
		line-height: 1.4;
	}
	/* Keep row widths stable on platforms with traditional scrollbars, including
       engines predating scrollbar-gutter. Colours cover older WebKit as well. */
	@supports not (scrollbar-gutter: stable) {
		.item-list {
			overflow-y: scroll;
		}
	}
	.item-list::-webkit-scrollbar {
		width: 12px;
	}
	.item-list::-webkit-scrollbar-track {
		background: #f7d7a4;
	}
	.item-list::-webkit-scrollbar-thumb {
		background: #b98b52;
		border: 3px solid #f7d7a4;
		border-radius: 6px;
	}
	@container (min-width: 700px) {
		.filters {
			grid-template-columns: minmax(0, 1fr) minmax(220px, 320px);
		}
	}
</style>
