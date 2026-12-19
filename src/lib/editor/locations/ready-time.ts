import { Result } from "effect";

import { SEASONS } from "../calendar/calendar.ts";
import type { SaveDocument } from "../session/domain.ts";
import { MutationError } from "../session/mutation-error.ts";
import type { readFarmOccupancy } from "./placement.ts";
import type { TileArea } from "./removal.ts";
import { farmTotalDays } from "./soil.ts";
import { cropItem } from "./terrain.ts";

/*
 * Game time as the editor uses it.
 *
 * A save is always written at 6:00 AM, when the player wakes, so "now" is
 * 6:00 AM on the saved day. Ready times count game minutes from that moment.
 * A game day runs from 6:00 AM to 2:00 AM (1,200 minutes), and the night until
 * the next 6:00 AM adds 240 more, so every day spans 1,440 minutes. Machines
 * count all of them, including the night: the game passes the minutes slept
 * to each machine when the new day starts.
 */
export const minutesPerDay = 1440;
/** The last minute of a game day, 2:00 AM, counted from 6:00 AM. */
export const lastMinuteOfDay = 1200;
/** Clock choices step in the game's own 10-minute ticks. */
export const clockStep = 10;
/** How far ahead the ready-time choices reach, one season. */
export const readyDayChoices = 28;

type Farm = Parameters<typeof readFarmOccupancy>[0];
type TerrainValue = NonNullable<Farm["terrainFeatures"]>[number]["value"];
type SavedCrop = NonNullable<
	Extract<
		TerrainValue,
		{ $type: "StardewValley.TerrainFeatures.HoeDirt" }
	>["crop"]
>;

/** A saved record that becomes ready at a known time. */
export interface ReadyItem {
	/**
	 * Machines count minutes. Crops and fruit trees grow only overnight, so
	 * they count whole days and are always ready at 6:00 AM.
	 */
	readonly kind: "machine" | "crop" | "fruit-tree";
	readonly name: string;
	readonly x: number;
	readonly y: number;
	readonly collection: "objects" | "terrainFeatures";
	readonly index: number;
	/** Game minutes from the save's 6:00 AM until ready; 0 when ready now. */
	readonly minutes: number;
	/** For crops and fruit trees, the furthest whole day the editor can set. */
	readonly maxDays?: number | undefined;
}

/** Name a day the way the game's calendar does, such as "Spring 12, Year 1". */
export function gameDayName(totalDays: number) {
	const season = SEASONS[Math.floor(totalDays / 28) % 4] ?? "spring";
	const year = Math.floor(totalDays / 112) + 1;
	return `${season.charAt(0).toUpperCase()}${season.slice(1)} ${(totalDays % 28) + 1}, Year ${year}`;
}

/** Show a time of day, given as minutes after 6:00 AM, on a 12-hour clock. */
export function clockName(minuteOfDay: number) {
	// Past midnight the game keeps counting hours (25:00 is 1:00 AM).
	const hour = (6 + Math.floor(minuteOfDay / 60)) % 24;
	const minute = minuteOfDay % 60;
	return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

/**
 * Split minutes from now into a day offset and a time of day. A time that
 * falls in the night, after 2:00 AM, is reached while the player sleeps, so
 * it shows as 6:00 AM the next morning, when the player would see it.
 */
export function readyMoment(minutes: number) {
	const day = Math.floor(minutes / minutesPerDay);
	const minuteOfDay = minutes % minutesPerDay;
	return minuteOfDay > lastMinuteOfDay
		? { day: day + 1, minuteOfDay: 0 }
		: { day, minuteOfDay };
}

/** Describe when one item is ready, as a game date and time. */
export function describeReady(minutes: number, today: number | undefined) {
	if (minutes <= 0) return "Ready now";
	const { day, minuteOfDay } = readyMoment(minutes);
	const date =
		today === undefined
			? `in ${day} ${day === 1 ? "day" : "days"}`
			: gameDayName(today + day);
	return `Ready ${date} at ${clockName(minuteOfDay)}`;
}

/** Summarise when several items are ready: the earliest and the latest. */
export function describeReadyRange(
	items: readonly Pick<ReadyItem, "minutes">[],
	today: number | undefined,
) {
	if (items.length === 0) return undefined;
	const times = items.map(({ minutes }) => minutes);
	const first = Math.min(...times);
	const last = Math.max(...times);
	const count = `${items.length} timed ${items.length === 1 ? "item" : "items"}`;
	if (last <= 0) return `${count}, all ready now`;
	if (first === last)
		return `${count}, all ${describeReady(first, today).toLowerCase()}`;
	return `${count}: ${describeReady(first, today).toLowerCase()} to ${describeReady(last, today).replace(/^Ready /, "")}`;
}

/*
 * Crop growth, following Crop.newDay. Each night a crop that has not finished
 * growing adds a day to its phase, and moves to the next phase when the phase
 * is full. Phases of zero days are skipped. The last phase is maturity. A crop
 * that regrows after harvest stays in that phase and counts dayOfCurrentPhase
 * down to zero instead. These counts assume the crop is watered every day.
 */
interface CropGrowth {
	readonly phase: number;
	readonly day: number;
	readonly regrowing: boolean;
}

function cropReady(phases: readonly number[], growth: CropGrowth) {
	return (
		growth.phase >= phases.length - 1 && (!growth.regrowing || growth.day <= 0)
	);
}

function skipEmptyPhases(phases: readonly number[], phase: number) {
	let next = phase;
	while (next < phases.length - 1 && (phases[next] ?? 0) <= 0) next++;
	return next;
}

function growOneNight(phases: readonly number[], growth: CropGrowth) {
	if (growth.regrowing) return { ...growth, day: Math.max(0, growth.day - 1) };
	const length = phases[Math.min(phases.length - 1, growth.phase)] ?? 0;
	const day = Math.min(growth.day + 1, length);
	if (day >= length && growth.phase < phases.length - 1)
		return {
			...growth,
			phase: skipEmptyPhases(phases, growth.phase + 1),
			day: 0,
		};
	return { ...growth, day };
}

/** Every growth state from planting to harvest, one per night. */
function growthFromPlanting(phases: readonly number[]) {
	const states: CropGrowth[] = [
		{ phase: skipEmptyPhases(phases, 0), day: 0, regrowing: false },
	];
	// Real crops take under a season. The cap stops a corrupt record looping.
	while (states.length < 1000) {
		const current = states.at(-1);
		if (!current || cropReady(phases, current)) break;
		states.push(growOneNight(phases, current));
	}
	return states;
}

function savedGrowth(crop: SavedCrop): CropGrowth {
	return {
		phase: crop.currentPhase ?? 0,
		day: crop.dayOfCurrentPhase ?? 0,
		regrowing: crop.fullGrown === true,
	};
}

/** Whole nights until a crop can be harvested, or undefined when it never will. */
function cropDaysLeft(crop: SavedCrop) {
	const phases = crop.phaseDays ?? [];
	if (phases.length === 0 || crop.dead === true) return undefined;
	let growth = savedGrowth(crop);
	for (let nights = 0; nights < 1000; nights++) {
		if (cropReady(phases, growth)) return nights;
		growth = growOneNight(phases, growth);
	}
	return undefined;
}

/** The furthest number of nights a crop can be set back to before harvest. */
function cropMaxDays(crop: SavedCrop) {
	// A regrowing crop only counts down, and the game does not save how long
	// its regrowth is, so allow up to a season. A first growth can go back as
	// far as planting day.
	if (crop.fullGrown === true) return readyDayChoices;
	return growthFromPlanting(crop.phaseDays ?? []).length - 1;
}

/**
 * Fruit trees save their days until maturity and derive the growth stage from
 * it each night: more than 21 days is a seed, 15 to 21 a sprout, 8 to 14 a
 * sapling, 1 to 7 a bush, and 0 a mature tree (stage 4).
 */
function fruitTreeStage(daysUntilMature: number) {
	if (daysUntilMature > 21) return 0;
	if (daysUntilMature > 14) return 1;
	if (daysUntilMature > 7) return 2;
	if (daysUntilMature > 0) return 3;
	return 4;
}

/** Name a machine by itself and what it is making, such as "Keg (Wine)". */
function machineName(
	value: { name?: string | undefined; itemId?: string | undefined },
	held: unknown,
) {
	const name = value.name ?? value.itemId ?? "Machine";
	const product =
		held !== null &&
		typeof held === "object" &&
		"name" in held &&
		typeof held.name === "string"
			? held.name
			: undefined;
	return product === undefined ? name : `${name} (${product})`;
}

/**
 * Find every record on the farm with a ready time: machines that are working
 * or finished, crops that are alive, and fruit trees still growing. Machines
 * with nothing in progress, such as an empty keg or a sprinkler holding an
 * attachment, have no ready time and are left out.
 */
export function readReadyItems(farm: Farm): ReadyItem[] {
	const items: ReadyItem[] = [];
	// A record without a saved tile cannot be found from the map, so skip it.
	for (const [index, { key, value }] of (farm.objects ?? []).entries()) {
		if (key.X === undefined || key.Y === undefined) continue;
		if (value.$type === "$unknown" || !("minutesUntilReady" in value)) continue;
		const minutes = value.minutesUntilReady ?? 0;
		const done = value.readyForHarvest === true;
		if (minutes <= 0 && !done) continue;
		items.push({
			kind: "machine",
			name: machineName(value, value.heldObject),
			x: key.X,
			y: key.Y,
			collection: "objects",
			index,
			minutes: done ? 0 : minutes,
		});
	}
	for (const [index, { key, value }] of (
		farm.terrainFeatures ?? []
	).entries()) {
		if (key.X === undefined || key.Y === undefined) continue;
		if (value.$type === "StardewValley.TerrainFeatures.HoeDirt" && value.crop) {
			const days = cropDaysLeft(value.crop);
			if (days === undefined) continue;
			items.push({
				kind: "crop",
				name: cropItem(value.crop)?.name ?? "Crop",
				x: key.X,
				y: key.Y,
				collection: "terrainFeatures",
				index,
				minutes: days * minutesPerDay,
				maxDays: cropMaxDays(value.crop),
			});
		} else if (
			value.$type === "StardewValley.TerrainFeatures.FruitTree" &&
			(value.growthStage ?? 0) < 4 &&
			value.daysUntilMature !== undefined
		) {
			items.push({
				kind: "fruit-tree",
				name: "Fruit tree",
				x: key.X,
				y: key.Y,
				collection: "terrainFeatures",
				index,
				minutes: Math.max(0, value.daysUntilMature) * minutesPerDay,
				maxDays: readyDayChoices,
			});
		}
	}
	return items;
}

/** Keep the items whose tile lies inside the selection. */
export function readyItemsIn(items: readonly ReadyItem[], scope: TileArea) {
	return items.filter(
		({ x, y }) =>
			x >= scope.left &&
			x <= scope.right &&
			y >= scope.top &&
			y <= scope.bottom,
	);
}

/**
 * Decide which selected items take a new ready time, given as game minutes
 * from now. Crops and fruit trees ripen overnight, so they take the morning
 * of the chosen day. Items that cannot reach the time are skipped with a
 * reason, as the Ground tools report skipped tiles.
 */
export function planReadyTime(items: readonly ReadyItem[], minutes: number) {
	const accepted: ReadyItem[] = [];
	const skipped = new Map<string, number>();
	const skip = (reason: string) =>
		skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
	for (const item of items) {
		if (!Number.isInteger(minutes) || minutes < 0)
			skip("That time has already passed");
		else if (
			item.maxDays !== undefined &&
			Math.floor(minutes / minutesPerDay) > item.maxDays
		)
			skip(`Too far ahead for this ${item.kind === "crop" ? "crop" : "tree"}`);
		else accepted.push(item);
	}
	return { items: accepted, skipped };
}

export interface SetReadyTime {
	readonly type: "farm-ready-time-set";
	readonly locationIndex: number;
	readonly scope: TileArea;
	/** Game minutes from the save's 6:00 AM. */
	readonly minutes: number;
}

/** Rewrite the saved progress of every eligible item so it is ready on time. */
export function applyReadyTime(document: SaveDocument, edit: SetReadyTime) {
	const farm = document.SaveGame.locations?.[edit.locationIndex];
	if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm")
		return Result.fail(
			new MutationError("The selected farm is no longer available."),
		);
	if (farmTotalDays(document.SaveGame) === undefined)
		return Result.fail(new MutationError("The saved date is unknown."));
	// Plan again from the saved records so the edit matches what is there now.
	const { items } = planReadyTime(
		readyItemsIn(readReadyItems(farm), edit.scope),
		edit.minutes,
	);
	if (items.length === 0)
		return Result.fail(
			new MutationError("Nothing in the selection can take this ready time."),
		);
	const days = Math.floor(edit.minutes / minutesPerDay);
	for (const item of items) {
		if (item.collection === "objects") {
			const value = farm.objects?.[item.index]?.value;
			if (
				!value ||
				value.$type === "$unknown" ||
				!("minutesUntilReady" in value)
			)
				continue;
			// A machine set to now is finished: its product can be collected.
			value.minutesUntilReady = edit.minutes;
			value.readyForHarvest = edit.minutes === 0 && value.heldObject != null;
			continue;
		}
		const value = farm.terrainFeatures?.[item.index]?.value;
		if (value?.$type === "StardewValley.TerrainFeatures.FruitTree") {
			value.daysUntilMature = days;
			value.growthStage = fruitTreeStage(days);
		} else if (
			value?.$type === "StardewValley.TerrainFeatures.HoeDirt" &&
			value.crop
		) {
			const crop = value.crop;
			const phases = crop.phaseDays ?? [];
			if (crop.fullGrown === true) {
				// A regrowing crop waits in its last phase and counts down.
				crop.currentPhase = phases.length - 1;
				crop.dayOfCurrentPhase = days;
			} else {
				// Walk the crop's own growth from planting and stop the chosen
				// number of nights before harvest.
				const states = growthFromPlanting(phases);
				const state = states[states.length - 1 - days] ?? states[0];
				if (!state) continue;
				crop.currentPhase = state.phase;
				crop.dayOfCurrentPhase = state.day;
			}
		}
	}
	return Result.succeed({
		label: `Set ready time for ${items.length} ${items.length === 1 ? "item" : "items"}`,
		review: "standalone" as const,
	});
}
