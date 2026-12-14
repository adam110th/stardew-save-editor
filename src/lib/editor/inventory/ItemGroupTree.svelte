<script lang="ts">
	import { SvelteSet } from "svelte/reactivity";

	import {
		ALL_ITEMS,
		GROUP_SEPARATOR,
		itemGroupLabels,
		type ItemGroupNode,
	} from "./item-groups.ts";

	interface Props {
		label: string;
		tree: readonly ItemGroupNode[];
		total: number;
		value: string;
		onchange: (key: string) => void;
	}
	let { label, tree, total, value, onchange }: Props = $props();
	const id = $props.id();
	let open = $state(false);
	let trigger = $state<HTMLButtonElement>();
	let panel = $state<HTMLDivElement>();
	// Branches the user has expanded. Opening the menu also expands the ancestors
	// of the current choice so the selected branch is visible straight away.
	const expanded = new SvelteSet<string>();
	// Roving focus: exactly one tree row is tabbable, as the ARIA tree pattern expects.
	let focusKey = $state<string>(ALL_ITEMS);

	interface Row {
		readonly key: string;
		readonly label: string;
		readonly depth: number;
		readonly count: number;
		readonly parent: string | undefined;
		readonly hasChildren: boolean;
	}
	// The rows a keyboard user can currently reach: "All items", then each branch
	// whose ancestors are all expanded, in display order.
	const rows = $derived.by(() => {
		const visible: Row[] = [
			{
				key: ALL_ITEMS,
				label: "All items",
				depth: 0,
				count: total,
				parent: undefined,
				hasChildren: false,
			},
		];
		const walk = (nodes: readonly ItemGroupNode[], parent?: string) => {
			for (const node of nodes) {
				visible.push({
					key: node.key,
					label: node.label,
					depth: node.depth,
					count: node.count,
					parent,
					hasChildren: node.children.length > 0,
				});
				if (expanded.has(node.key)) walk(node.children, node.key);
			}
		};
		walk(tree);
		return visible;
	});
	const labels = $derived(itemGroupLabels(value));

	function ancestorsOf(key: string) {
		// Ancestor keys are the prefixes of the key's branch names.
		const parts = itemGroupLabels(key);
		return parts
			.slice(0, -1)
			.map((_, index) => parts.slice(0, index + 1).join(GROUP_SEPARATOR));
	}
	function show() {
		for (const key of ancestorsOf(value)) expanded.add(key);
		focusKey = value;
		open = true;
		// Move focus into the tree once its rows exist.
		queueMicrotask(() => focusRow(focusKey));
	}
	function hide(restoreFocus = true) {
		open = false;
		if (restoreFocus) trigger?.focus();
	}
	function choose(key: string) {
		onchange(key);
		hide();
	}
	function toggle(key: string, state = !expanded.has(key)) {
		if (state) expanded.add(key);
		else expanded.delete(key);
	}
	function focusRow(key: string) {
		focusKey = key;
		panel
			?.querySelector<HTMLElement>(`[data-group-key="${CSS.escape(key)}"]`)
			?.focus();
	}
	function keydown(event: KeyboardEvent, row: Row) {
		const index = rows.findIndex((entry) => entry.key === row.key);
		// Arrow keys follow the WAI-ARIA tree pattern: up/down move between visible
		// rows, right opens a branch (or steps into it), left closes it (or steps out).
		const move = (target: Row | undefined) => {
			if (!target) return;
			event.preventDefault();
			focusRow(target.key);
		};
		switch (event.key) {
			case "ArrowDown":
				move(rows[index + 1]);
				break;
			case "ArrowUp":
				move(rows[index - 1]);
				break;
			case "Home":
				move(rows[0]);
				break;
			case "End":
				move(rows.at(-1));
				break;
			case "ArrowRight":
				event.preventDefault();
				if (row.hasChildren && !expanded.has(row.key)) toggle(row.key, true);
				else if (row.hasChildren) move(rows[index + 1]);
				break;
			case "ArrowLeft":
				event.preventDefault();
				if (row.hasChildren && expanded.has(row.key)) toggle(row.key, false);
				else if (row.parent !== undefined)
					move(rows.find((r) => r.key === row.parent));
				break;
			case "Enter":
			case " ":
				event.preventDefault();
				choose(row.key);
				break;
			case "Escape":
				event.preventDefault();
				hide();
				break;
			case "Tab":
				// Leaving the tree closes the menu without stealing the next focus target.
				hide(false);
				break;
		}
	}
	$effect(() => {
		if (!open) return;
		// A press anywhere outside the trigger and menu dismisses it, like a native
		// select. Capture runs before the pressed control handles the event.
		const dismiss = (event: PointerEvent) => {
			const target = event.target;
			if (
				target instanceof Node &&
				!panel?.contains(target) &&
				!trigger?.contains(target)
			)
				hide(false);
		};
		window.addEventListener("pointerdown", dismiss, true);
		return () => window.removeEventListener("pointerdown", dismiss, true);
	});
</script>

<div class="group-picker">
	<span
		class="label"
		id={`${id}-label`}
	>
		{label}
	</span>

	<button
		bind:this={trigger}
		type="button"
		class="trigger"
		aria-haspopup="tree"
		aria-expanded={open}
		aria-controls={`${id}-tree`}
		aria-labelledby={`${id}-label ${id}-value`}
		onclick={() => (open ? hide() : show())}
	>
		<span
			class="value"
			id={`${id}-value`}
		>
			{#if labels.length === 0}
				All items
			{:else}
				{#each labels as part, index (index)}
					{#if index > 0}
						<span
							class="crumb-separator"
							aria-hidden="true"
						>
							›
						</span>
					{/if}
					<span class="crumb">{part}</span>
				{/each}
			{/if}
		</span>
		<span
			class="chevron"
			aria-hidden="true"
		>
			▾
		</span>
	</button>

	{#if open}
		<div
			bind:this={panel}
			class="panel"
			id={`${id}-tree`}
			role="tree"
			aria-labelledby={`${id}-label`}
		>
			{#each rows as row (row.key)}
				<div
					class="row"
					class:selected={row.key === value}
					role="treeitem"
					aria-level={row.depth + 1}
					aria-selected={row.key === value}
					aria-expanded={row.hasChildren ? expanded.has(row.key) : undefined}
					tabindex={row.key === focusKey ? 0 : -1}
					data-group-key={row.key}
					style:--depth={row.depth}
					onclick={() => choose(row.key)}
					onkeydown={(event) => keydown(event, row)}
					onfocus={() => (focusKey = row.key)}
				>
					{#if row.hasChildren}
						<!-- The twisty only expands; clicking the name chooses the branch.
						     Keyboard users expand with the arrow keys on the row itself. -->
						<span
							class="twisty"
							class:open={expanded.has(row.key)}
							aria-hidden="true"
							onclick={(event) => {
								event.stopPropagation();
								toggle(row.key);
							}}
						>
							▸
						</span>
					{:else}
						<span
							class="twisty leaf"
							aria-hidden="true"
						></span>
					{/if}
					<span class="name">{row.label}</span>
					<span class="count">{row.count.toLocaleString()}</span>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.group-picker {
		position: relative;
		display: grid;
		gap: 8px;
		min-width: 0;
	}
	.trigger {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		min-width: 0;
		min-height: 44px;
		padding: 6px 10px;
		font: inherit;
		text-align: left;
		color: #311304;
		background: #fff2d3;
		border: 2px solid #b98b52;
		cursor: pointer;
	}
	.trigger:hover {
		background: #fff8e8;
	}
	.trigger:focus-visible,
	.row:focus-visible {
		outline: 2px solid #311304;
		outline-offset: 2px;
	}
	.value {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.crumb-separator {
		margin: 0 4px;
		color: #694621;
	}
	.chevron {
		flex: none;
		color: #694621;
	}
	.panel {
		position: absolute;
		z-index: 20;
		top: 100%;
		left: 0;
		right: 0;
		margin-top: 4px;
		max-height: min(60vh, 480px);
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 4px;
		background: #fff2d3;
		border: 2px solid #b98b52;
		box-shadow: 0 6px 16px rgb(49 19 4 / 25%);
		scrollbar-color: #b98b52 #f7d7a4;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		/* Each nesting level indents by one twisty width. */
		padding: 2px 8px 2px calc(4px + var(--depth) * 20px);
		cursor: pointer;
		user-select: none;
	}
	.row:hover {
		background: #fff8e8;
	}
	.row.selected {
		background: #b5d6e7;
	}
	.twisty {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 20px;
		height: 28px;
		color: #694621;
		transition: transform 120ms ease;
	}
	.twisty.open {
		transform: rotate(90deg);
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.count {
		flex: none;
		font-size: 16px;
		color: #694621;
		font-variant-numeric: tabular-nums;
	}
	@media (prefers-reduced-motion: reduce) {
		.twisty {
			transition: none;
		}
	}
</style>
