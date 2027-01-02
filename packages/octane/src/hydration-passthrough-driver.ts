// Hydration above a declared container owner, as an optional driver. This module
// has no runtime imports, so a bundler evaluates it before the module that
// installs the driver, even across circular runtime imports.
//
// Only a framework that hydrates part of a document declares an owner, with the
// marker that runtime/hydration-passthrough.ts exports. Without that marker,
// production minifiers fold every read of HYDRATION_PASSTHROUGH to null.

import type { HydrationCapability } from './runtime/hydration.js';
import type { ForSlot } from './runtime/lists.js';
import type { Block, Scope } from './runtime/types.js';

/** A slot made above the server's ranges, which its commit bounds. */
export interface PassthroughSlot {
	start: Node | null;
	end: Node | null;
	block?: Block | null;
	lite?: Scope | null;
	forSlot?: ForSlot | null;
	hostNode?: Node | null;
	text?: Text | null;
}

export interface HydrationPassthrough {
	/** Bound `slot` of `scope` at commit, in source order around the owner. */
	bound(slot: PassthroughSlot, scope: Scope, parent: Node, hydration: HydrationCapability): void;
	/** `render` the owner's slot in `block`, which adopts the server's ranges. Nothing after it does. */
	owner<T extends unknown[]>(
		hydration: HydrationCapability,
		block: Block,
		render: (...args: T) => void,
		args: T,
	): void;
	/** The nearest Block around `block`, or it, with a pair in `parent`. */
	rangeIn(block: Block | null, parent: Node): Block | null;
	/** Where content of `block` in `parent` ends. */
	rangeEnd(block: Block | null, parent: Node): Node | null;
	/** Mount a list item that may hold the owner, in a range of its own (mountItemsLinear). */
	item<T>(
		parentBlock: Block,
		parentNode: Node,
		anchor: Node,
		item: T,
		index: number,
		key: unknown,
		body: (item: T, scope: Scope) => void,
		forSlot: ForSlot,
	): Block;
	/** Take such an item's range out, with the server content it owned if `discard`. */
	removeItem(parent: Node, start: Node, end: Node, discard: boolean): void;
}

export let HYDRATION_PASSTHROUGH: HydrationPassthrough | null = null;

/** Install `driver` for a bundle that keeps `marker`. Call behind `/* @__PURE__ *\/` at module scope. */
export function installHydrationPassthrough<T>(driver: HydrationPassthrough, marker: T): T {
	HYDRATION_PASSTHROUGH = driver;
	return marker;
}
