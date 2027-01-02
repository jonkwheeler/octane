// Focus and selection preservation driver. This module has no runtime imports,
// so a bundler places it ahead of every reader and evaluates it before any
// module that installs the driver, even across circular runtime imports.
//
// Only capabilities that can move or reparent live DOM install it (keyed lists,
// de-opt host reconciliation, portals, Suspense/@try/Hydrate, and
// ViewTransition), via `/* @__PURE__ */ focusEntry(...)` at module load or
// `installFocusPreservation(...)` before a ViewTransition flush. Activity only
// toggles display/text visibility in place and never moves live DOM.
// A bundle with none of them never references the focus/selection helpers in
// runtime/commit.ts, so every bundler drops them, and production minifiers fold
// the focus-capture and restoration guards in runtime/engine.ts.

import type { FocusSelectionBatch } from './runtime/commit.js';

export interface FocusDriver {
	/** Record the focus and selection that the queued renders could disturb. */
	capture(): FocusSelectionBatch;
	/** Drain the queue, keeping the scroll positions of a focused node that moves. */
	drain(snapshots: FocusSelectionBatch): { err: any } | null;
	/** Put the recorded focus and selection back. */
	restore(snapshots: FocusSelectionBatch): void;
}

/** Set when any loaded capability can move, reparent, or hide/reveal live DOM. */
export let FOCUS_DRIVER: FocusDriver | null = null;

/** Called before a flush that can move live DOM (e.g. startViewTransition). */
export function installFocusPreservation(create: () => FocusDriver): void {
	FOCUS_DRIVER ??= create();
}

/**
 * Mark an exported runtime entry that can move, reparent, or hide/reveal live
 * DOM. Call behind `/* @__PURE__ *\/` at module scope: a bundle that keeps the
 * entry installs the driver as the module loads (before the first flush or
 * hydration), and a bundle that drops the entry drops the call too.
 */
export function focusEntry<T>(entry: T, create: () => FocusDriver): T {
	FOCUS_DRIVER ??= create();
	return entry;
}
