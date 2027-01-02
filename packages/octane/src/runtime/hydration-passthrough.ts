// Hydration of what stands around a declared container owner, as in a document
// whose server DOM a framework hydrates only in part. No other app needs it:
// importing the marker below installs it, so bundles without one leave it out.

// Evaluates after the module it names; runtime.ts explains the chain.
export {} from './forms.js';
import { HYDRATION_RANGE_BOUNDARY as BOUNDARY } from '../constants.js';
import {
	type HydrationPassthrough,
	type PassthroughSlot,
	installHydrationPassthrough,
} from '../hydration-passthrough-driver.js';
import { ROOT_SUSPENSE } from '../rollback-flag.js';
import { createBlock, unmountBlock } from './block.js';
import { owningBlock, removeAfter } from './branches.js';
import {
	atCommit,
	discardMarker,
	markerParent,
	markerPending,
	markerPosition,
	placeAtCommit,
	queueFrontier,
} from './commit.js';
import { isHostContextRequest } from './context.js';
import { isAdoptionControl } from './hydration-presentation.js';
import {
	CURSOR,
	type HydrationCapability,
	auditHydrationProbe,
	isRendererHydrationStyle,
} from './hydration.js';
import type { ForSlot } from './lists.js';
import { preserveRootCreatedDom } from './render.js';
import { renderBlock } from './signal-owners.js';
import { getNextSibling } from './templates.js';
import type { Block, ComponentBody, Scope, SlotNext } from './types.js';
import { isSuspenseException, retainDiscardedWarmMemos } from './use.js';

// As in lists.ts: module-local, and written out for the consumer's bundler.
declare const process: { env: { NODE_ENV?: string } };

/** The nearest Block around `block`, or it, with a pair in `parent`, placed or still to be placed. */
function rangeIn(block: Block | null, parent: Node): Block | null {
	while (
		block !== null &&
		(block.startMarker == null ||
			block.endMarker === null ||
			markerParent(block.endMarker) !== parent)
	)
		block = block.parentBlock;
	return block;
}

/** Where content of `block` in `parent` ends: with the range around it, or before the last renderer styles. */
function rangeEnd(block: Block | null, parent: Node): Node | null {
	const range = rangeIn(block, parent);
	if (range !== null) return range.endMarker;
	let end: Node | null = null;
	for (
		let node = parent.lastChild;
		node !== null && isRendererHydrationStyle(node);
		node = node.previousSibling
	)
		end = node;
	return end;
}

/**
 * Bound `slot` of `scope`, which hydration made above the server's ranges
 * (passthroughRanges), where nothing in `parent` shows what is whose. A slot
 * alone in its scope takes the nearest pair around it, or without one all of
 * `parent`. One with a sibling, or a list, gets a pair of its own, in source
 * order around the server's content: `first` is its first node, where hydration
 * stood before the owner. The server sends none of these comments.
 */
function boundSlot([slot, scope, parent, hydration, first]: [
	slot: PassthroughSlot,
	scope: Scope,
	parent: Node,
	hydration: HydrationCapability,
	first: Node | null,
]): void {
	let { start, end } = slot;
	const list = start !== null && markerPending(start);
	if (list) {
		discardMarker(start!);
		discardMarker(end!);
	}
	// A boundary above dropped what this render made there.
	if (owningBlock(scope.block).disposed) return;
	const range = rangeIn(scope.block, parent);
	const after = rangeEnd(scope.block, parent);
	const block = slot.block ?? slot.lite?.block ?? null;
	if (list || (scope._slots?.length ?? 0) + (scope.children?.length ?? 0) > 1) {
		let before = after;
		let holds = false;
		for (let b = hydration.passthroughOwner; b !== null; b = b.parentBlock) {
			if (b === scope.block) {
				if (first !== null && first.parentNode === parent) before = first;
				break;
			}
			if (b === block || (b.forSlot != null && b.forSlot === (slot.forSlot ?? slot))) holds = true;
		}
		parent.insertBefore((start ??= document.createComment('')), before);
		parent.insertBefore((end ??= document.createComment('')), holds ? after : before);
	} else if (range !== null && start === null) {
		start = range.startMarker;
		end = range.endMarker;
	}
	// A value's own element or text waits for its range.
	const content = slot.hostNode ?? slot.text ?? null;
	if (content !== null) parent.insertBefore(content, end ?? after);
	// A boundary alone keeps its comments out of the DOM.
	if (end === null || end.parentNode !== parent) return;
	slot.start = start;
	slot.end = end;
	if (block === null) return;
	const next: SlotNext | undefined = (block.parentNode as any).$$next;
	// A fallback that replaces the server's content is still to land.
	if (next !== undefined) next.before = end;
	else {
		block.startMarker = start;
		block.endMarker = end;
		if (block.block) block.exclusiveMarkers = true;
	}
}

// A list above a selected hydration owner has no server list frames in the
// selected container. Give each logical sibling its own client range while
// leaving the server cursor for the owner inside one of those siblings.
function mountPassthroughListItem<T>(
	parentBlock: Block,
	parentNode: Node,
	anchor: Node,
	item: T,
	index: number,
	key: unknown,
	body: (item: T, scope: Scope) => void,
	forSlot: ForSlot,
): Block {
	const hydration = CURSOR!;
	// The list's own end may still be to place (placeAtCommit): a cursor that
	// reached where it lands stands at it.
	const end$ = markerPosition(anchor);
	const cursor = hydration.node;
	const before =
		cursor !== null && cursor.parentNode === parentNode && cursor !== end$ ? cursor : anchor;
	const start = document.createComment('it');
	const end = document.createComment('/it');
	// Nothing of the server's is left for an item after the owner: it builds
	// off-document, and its commit puts it at the list's end.
	const frag =
		cursor === null || cursor === anchor || cursor === end$
			? queueFrontier(parentBlock, parentNode, anchor)
			: null;
	if (frag !== null) frag.append(start, end);
	else {
		// The item's range lands in the server DOM at commit: its end, provisionally
		// at the list's end, moves past what the item adopted once it rendered.
		placeAtCommit(parentNode, start, before);
		placeAtCommit(parentNode, end, anchor);
	}
	const block = createBlock(
		'control-flow',
		parentBlock,
		frag ?? parentNode,
		start,
		end,
		body as ComponentBody,
		item,
		forSlot.env,
	);
	block.forSlot = forSlot;
	block.key = key;
	block.itemIndex = index;
	preserveRootCreatedDom(block);
	const beforeOwner = hydration.passthroughOwner === null;
	if (process.env.NODE_ENV !== 'production') auditHydrationProbe('passthrough', false);
	try {
		if (frag !== null) hydration.suspend(() => renderBlock(block));
		else renderBlock(block);
	} catch (error) {
		if (ROOT_SUSPENSE && isSuspenseException(error)) retainDiscardedWarmMemos(block);
		const discardOwnedDom =
			beforeOwner &&
			hydration.passthroughOwner !== null &&
			!(ROOT_SUSPENSE && isSuspenseException(error)) &&
			!isHostContextRequest(error) &&
			!isAdoptionControl(error);
		unmountBlock(block, false);
		if (frag !== null) removeAfter(frag, null, null);
		else removePassthroughItemRange(parentNode, start, end, discardOwnedDom);
		throw error;
	}
	if (frag !== null) return block;
	const next = hydration.node;
	const after = next !== null && next.parentNode === parentNode && next !== end$ ? next : anchor;
	placeAtCommit(parentNode, end, after);
	// The owner can advance the cursor to this item's provisional end. The
	// following logical sibling must start after that end, not inside the item.
	hydration.node = markerPosition(after);
	return block;
}

/**
 * Take a passthrough item's range out. A hydrating render places it at commit,
 * so it cancels that, and the server content the item owned (`discard`), from
 * where the range starts to where it ends, leaves at commit.
 */
function removePassthroughItemRange(parent: Node, start: Node, end: Node, discard: boolean): void {
	const from = markerPosition(start);
	const to = markerPending(end) ? markerPosition(end) : getNextSibling(end);
	discardMarker(start);
	discardMarker(end);
	if (discard) atCommit(removeOwnedContent, [parent, from, to]);
}

/** Remove `parent`'s nodes from `from` up to `to`, but a renderer style. */
function removeOwnedContent([parent, from, to]: [Node, Node | null, Node | null]): void {
	for (let node = from; node !== null && node !== to;) {
		const next = getNextSibling(node);
		if (node.parentNode === parent && !isRendererHydrationStyle(node)) (node as ChildNode).remove();
		node = next;
	}
}

const driver: HydrationPassthrough = {
	bound: (slot, scope, parent, hydration) =>
		atCommit(boundSlot, [slot, scope, parent, hydration, hydration.node]),
	owner(hydration, block, render, args) {
		hydration.passthroughRanges = false;
		hydration.passthroughOwner = block;
		try {
			render(...args);
		} finally {
			hydration.passthroughRanges = true;
		}
	},
	rangeIn,
	rangeEnd,
	item: mountPassthroughListItem,
	removeItem: removePassthroughItemRange,
};

export const HYDRATION_RANGE_BOUNDARY: typeof BOUNDARY =
	/* @__PURE__ */ installHydrationPassthrough(driver, BOUNDARY);
