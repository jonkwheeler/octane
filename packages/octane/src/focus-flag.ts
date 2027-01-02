// Focus and selection preservation driver. This module imports nothing, so a
// bundler places it ahead of every reader and evaluates it before any module
// that installs the driver, even across circular runtime imports.
//
// Only capabilities that can move or reparent live DOM install it (keyed lists,
// de-opt host reconciliation, portals, Suspense/@try/Hydrate, and
// ViewTransition), via `/* @__PURE__ */ focusEntry(...)` at module load or
// `installFocusPreservation(...)` before a ViewTransition flush. Activity only
// toggles display/text visibility in place and never moves live DOM.
// A bundle with none of them never references drainQueueWithFocus
// (runtime/engine.ts), so every bundler drops it with the focus/selection
// helpers in runtime/commit.ts.

type Drain = () => { err: any } | null;

/** Set when any loaded capability can move, reparent, or hide/reveal live DOM. */
export let DRAIN_WITH_FOCUS: Drain | null = null;

/** Called before a flush that can move live DOM (e.g. startViewTransition). */
export function installFocusPreservation(drain: Drain): void {
	DRAIN_WITH_FOCUS = drain;
}

/**
 * Mark an exported runtime entry that can move, reparent, or hide/reveal live
 * DOM. Call behind `/* @__PURE__ *\/` at module scope: a bundle that keeps the
 * entry installs the driver as the module loads (before the first flush or
 * hydration), and a bundle that drops the entry drops the call too.
 */
export function focusEntry<T>(entry: T, drain: Drain): T {
	DRAIN_WITH_FOCUS = drain;
	return entry;
}
