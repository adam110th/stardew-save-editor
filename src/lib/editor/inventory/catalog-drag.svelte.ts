import {
	type InventorySlot,
	isEquipmentSlot as isEquipment,
} from "./inventory-slot.ts";
import type { InventoryView } from "./inventory-views.ts";

interface CatalogDragInput {
	readonly token: string;
	readonly root: () => HTMLElement | undefined;
	readonly visibleOwners: () => readonly (InventoryView | undefined)[];
	readonly ownerOf: (item: InventorySlot) => InventoryView | undefined;
	readonly busy: () => boolean;
	readonly add: (item: InventorySlot, catalogId: string) => void;
}

/** Drag from the Add item list onto an empty backpack or chest slot.
 *
 * The catalog list only names an item; it never carries saved data. A drop asks
 * the session to create that catalog item in the target slot through the same
 * command as the Add button, which rechecks the slot is still empty at commit.
 * Mouse uses native drag and drop. Touch and pen start with a long press so an
 * ordinary swipe still scrolls the list. Dispose on unmount to drop listeners. */
export function createCatalogDrag(input: CatalogDragInput) {
	let catalogId = $state<string>();
	let dropEntity = $state<string>();
	const dragType = "application/x-stardew-catalog-item";

	// Only empty, supported, non-equipment slots accept a new item. Occupied slots
	// refuse so a drop can never overwrite an existing item.
	function accepts(item: InventorySlot) {
		if (!item.empty || isEquipment(item)) return false;
		const owner = input.ownerOf(item);
		return owner?.supported === true;
	}
	function clear() {
		catalogId = undefined;
		dropEntity = undefined;
	}

	// --- Native (mouse) drag and drop.
	function startNative(event: DragEvent, id: string) {
		// Some mobile browsers also begin a native drag on long press; the touch
		// gesture below already owns that interaction, so refuse the duplicate.
		if (input.busy() || !event.dataTransfer || press) {
			event.preventDefault();
			return;
		}
		catalogId = id;
		// The payload is this panel's token, so text or files dragged in from other
		// windows cannot trigger an add; the chosen ID stays in component state.
		event.dataTransfer.setData(dragType, input.token);
		event.dataTransfer.effectAllowed = "copy";
	}
	function overNative(event: DragEvent, item: InventorySlot) {
		if (
			catalogId === undefined ||
			input.busy() ||
			!(event.dataTransfer?.types.includes(dragType) === true)
		)
			return;
		event.preventDefault();
		const ok = accepts(item);
		event.dataTransfer.dropEffect = ok ? "copy" : "none";
		dropEntity = ok ? item.entityId : undefined;
	}
	function dropNative(event: DragEvent, item: InventorySlot) {
		const id = catalogId;
		if (
			id === undefined ||
			input.busy() ||
			event.dataTransfer?.getData(dragType) !== input.token
		)
			return;
		event.preventDefault();
		clear();
		if (accepts(item)) input.add(item, id);
	}
	function leaveNative(item: InventorySlot) {
		if (dropEntity === item.entityId) dropEntity = undefined;
	}

	// --- Touch and pen: long press, then drag.
	const pressDelay = 350;
	let press:
		| {
				pointerId: number;
				id: string;
				x: number;
				y: number;
				timer: ReturnType<typeof setTimeout> | undefined;
				dragging: boolean;
		  }
		| undefined;
	let suppressClick = false;
	// Once a touch drag begins the page must not scroll under the finger. Pointer
	// events alone cannot cancel scrolling, so a non-passive touchmove does it.
	const blockScroll = (event: TouchEvent) => {
		if (press?.dragging === true && event.cancelable) event.preventDefault();
	};
	function endPress() {
		if (press?.timer !== undefined) clearTimeout(press.timer);
		press = undefined;
		window.removeEventListener("touchmove", blockScroll);
	}
	function slotAt(point: { clientX: number; clientY: number }) {
		const control = document
			.elementFromPoint(point.clientX, point.clientY)
			?.closest<HTMLElement>("[data-inventory-entity]");
		if (!control || !(input.root()?.contains(control) === true)) return;
		return input
			.visibleOwners()
			.flatMap((owner) => (owner ? [...owner.slots] : []))
			.find((item) => item.entityId === control.dataset["inventoryEntity"]);
	}
	function pointerDown(event: PointerEvent, id: string) {
		suppressClick = false;
		if (!["touch", "pen"].includes(event.pointerType) || input.busy() || press)
			return;
		const control = event.currentTarget;
		press = {
			pointerId: event.pointerId,
			id,
			x: event.clientX,
			y: event.clientY,
			dragging: false,
			// Holding still for the delay turns the press into a drag.
			timer: setTimeout(() => {
				if (!press) return;
				press.dragging = true;
				press.timer = undefined;
				catalogId = press.id;
				if (control instanceof HTMLElement)
					control.setPointerCapture?.(press.pointerId);
				navigator.vibrate?.(15);
			}, pressDelay),
		};
		window.addEventListener("touchmove", blockScroll, { passive: false });
	}
	function pointerMove(event: PointerEvent) {
		if (!press || press.pointerId !== event.pointerId) return;
		if (!press.dragging) {
			// Moving before the delay is a scroll, not a drag: give the gesture back.
			if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8)
				endPress();
			return;
		}
		event.preventDefault();
		const target = slotAt(event);
		dropEntity = target && accepts(target) ? target.entityId : undefined;
	}
	function pointerUp(event: PointerEvent) {
		if (!press || press.pointerId !== event.pointerId) return;
		const { dragging, id } = press;
		endPress();
		if (!dragging) return;
		// Pointer capture keeps events on the list row; hit-test the release point.
		suppressClick = true;
		const target = slotAt(event);
		clear();
		if (target && accepts(target) && !input.busy()) input.add(target, id);
	}
	function pointerCancel() {
		// Browser scroll takeover or interruption never commits a partial drag.
		if (!press) return;
		endPress();
		clear();
	}

	return {
		/** The catalog ID being dragged, for styling the source row. */
		get source() {
			return catalogId;
		},
		/** The slot currently highlighted as an accepting drop target. */
		get targetId() {
			return dropEntity;
		},
		startNative,
		endNative: clear,
		overNative,
		dropNative,
		leaveNative,
		pointerDown,
		pointerMove,
		pointerUp,
		pointerCancel,
		/** False when a click is the tail of a completed touch drag and should be ignored. */
		click() {
			if (!suppressClick) return true;
			suppressClick = false;
			return false;
		},
		dispose() {
			endPress();
			clear();
		},
	};
}

export type CatalogDrag = ReturnType<typeof createCatalogDrag>;
