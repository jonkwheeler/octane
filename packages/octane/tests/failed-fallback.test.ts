import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act } from './_helpers';
import { createRoot, flushSync, hydrateRoot, startTransition, type Root } from '../src/index.js';
import { renderToString } from 'octane/server';
import { loadServerFixture } from './_server-fixture.js';
import {
	ContextPage,
	Counter,
	Direct,
	Page,
	type PageState,
} from './_fixtures/failed-fallback.tsrx';

const { Page: ServerPage, Direct: ServerDirect } = loadServerFixture(
	'packages/octane/tests/_fixtures/failed-fallback.tsrx',
);

// A fallback that throws with no boundary left is an uncaught error, wherever the
// first error came from. The pages are those of React 19.2.7.
describe('a fallback that throws with no @catch left', () => {
	const removals: (() => void)[] = [];
	let log: MockInstance;
	beforeEach(() => {
		log = vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		log.mockRestore();
		removals.splice(0).forEach((remove) => remove());
	});

	function container(): HTMLElement {
		const element = document.body.appendChild(document.createElement('div'));
		removals.push(() => element.remove());
		return element;
	}

	async function mountCounter(element: Element) {
		const page = {} as { add: () => void };
		const root = createRoot(element);
		removals.push(() => root.unmount());
		await act(async () => root.render(Counter, { page }));
		return page;
	}

	function reports() {
		const caught: string[] = [];
		const uncaught: string[] = [];
		const options = {
			onCaughtError: (error: unknown) => caught.push((error as Error).message),
			onUncaughtError: (error: unknown) => uncaught.push((error as Error).message),
		};
		return { caught, uncaught, options };
	}

	function createPage(state: Partial<PageState>, report = true) {
		const element = container();
		const page = { cleaned: vi.fn(), ...state } as PageState;
		const { caught, uncaught, options } = reports();
		const root = createRoot(element, report ? options : {});
		removals.push(() => root.unmount());
		return { element, page, caught, uncaught, root };
	}

	/** Other roots, this one and a new one in its place all still work. */
	async function expectWorking(
		element: Element,
		root: Root,
		other: Element,
		page: { add: () => void },
	) {
		await act(async () => page.add());
		expect(other.textContent).toBe('count 1 seen 1');
		const again = {} as { add: () => void };
		await act(async () => root.render(Counter, { page: again }));
		await act(async () => again.add());
		expect(element.textContent).toBe('count 1 seen 1');
		root.unmount();
		const fresh = await mountCounter(element);
		await act(async () => fresh.add());
		expect(element.textContent).toBe('count 1 seen 1');
	}

	const update = (page: PageState) => page.fail();
	const ways: [string, string, (page: PageState) => void][] = [
		['an update', 'render', update],
		['a flushSync', 'render', (page) => flushSync(() => page.fail())],
		['a transition', 'render', (page) => startTransition(() => page.fail())],
		['an insertion effect', 'insertion effect', update],
		['a layout effect', 'layout effect', update],
		['a layout effect in flushSync', 'layout effect', (page) => flushSync(() => page.fail())],
		['an effect', 'effect', update],
		['a ref', 'ref', update],
		['a ref cleanup', 'ref cleanup', update],
		['a cleanup in a tab that hides', 'cleanup', (page) => page.hide()],
		['a ref cleanup in a tab that hides', 'ref cleanup', (page) => page.hide()],
		['an Action', 'action', (page) => startTransition(() => page.run())],
		['an async Action', 'async action', (page) => startTransition(() => page.runLater())],
	];
	const cases = ways.map(([name, way, start]) => ({ name, way, start, twice: false }));
	it.each([
		...cases,
		// transition-failed-step.test.ts has the transition with two boundaries.
		...cases
			.filter((c) => c.name !== 'a transition')
			.map((c) => ({ ...c, name: c.name + ', two boundaries', twice: true })),
	])('removes the root after $name', async ({ way, start, twice }) => {
		const other = container();
		const counter = await mountCounter(other);
		const { element, page, caught, uncaught, root } = createPage({ way, twice });
		await act(async () => root.render(Page, { page }));
		expect(element.textContent).toBe('rest part');

		await act(async () => start(page));
		expect(element.innerHTML).toBe('');
		expect(uncaught).toEqual([`${twice ? 'next ' : ''}fallback of ${way}`]);
		// React never reports the first error.
		expect(caught).toEqual(way.endsWith('cleanup') ? [way] : []);
		expect(log.mock.calls).toEqual(way.endsWith('action') ? [[new Error(way)]] : []);
		expect(page.cleaned).toHaveBeenCalledOnce();
		await expectWorking(element, root, other, counter);
	});

	it.each([false, true])(
		'removes the root after its first render, two boundaries: %s',
		async (twice) => {
			const other = container();
			const counter = await mountCounter(other);
			const { element, page, uncaught, root } = createPage({
				way: 'render',
				atOnce: true,
				twice,
			});
			await act(async () => root.render(Page, { page }));
			expect(element.innerHTML).toBe('');
			expect(uncaught).toEqual([`${twice ? 'next ' : ''}fallback of render`]);
			await expectWorking(element, root, other, counter);
		},
	);

	it.each(
		[
			...ways.slice(0, 3).map(([name, , start]) => ({ name, start, sliced: false })),
			{ name: 'a transition in time slices', start: ways[2][2], sliced: true },
		].flatMap((c) => [
			{ ...c, twice: false },
			{ ...c, name: c.name + ', two boundaries', twice: true },
		]),
	)('removes the root after a context change: $name', async ({ start, sliced, twice }) => {
		const other = container();
		const counter = await mountCounter(other);
		const { element, page, caught, uncaught, root } = createPage({ twice });
		await act(async () => root.render(ContextPage, { page }));
		expect(element.textContent).toBe('rest workpart');
		let now = 0;
		const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
		if (sliced) page.work = () => void (now += 8);
		try {
			await act(async () => start(page));
		} finally {
			clock.mockRestore();
		}
		expect(element.innerHTML).toBe('');
		expect(uncaught).toEqual([`${twice ? 'next ' : ''}fallback of context`]);
		expect(caught).toEqual([]);
		expect(page.cleaned).toHaveBeenCalledOnce();
		await expectWorking(element, root, other, counter);
	});

	it('removes the root when data it waits for fails', async () => {
		let reject!: (error: Error) => void;
		const data = new Promise((_, no) => (reject = no));
		const { element, page, uncaught, root } = createPage({ way: 'data', data });
		await act(async () => root.render(Page, { page }));
		await act(async () => startTransition(() => page.fail()));
		expect(element.textContent).toBe('rest part');
		await act(async () => reject(new Error('data')));
		expect(element.innerHTML).toBe('');
		expect(uncaught).toEqual(['fallback of data']);
		expect(page.cleaned).toHaveBeenCalledOnce();
	});

	it('takes a portal along', async () => {
		const portal = container();
		const { element, page, uncaught, root } = createPage({ way: 'render', portal });
		await act(async () => root.render(Page, { page }));
		expect(portal.textContent).toBe('part');
		await act(async () => page.fail());
		expect(element.innerHTML + portal.innerHTML).toBe('');
		expect(uncaught).toEqual(['fallback of render']);
	});

	it.each([
		['a page', 'render', Page, ServerPage],
		['a root without a server range', 'render', Direct, ServerDirect],
		['a root without a server range', 'layout effect', Direct, ServerDirect],
	] as const)('removes %s after it hydrated: %s', async (_, way, Client, Server) => {
		const other = container();
		const counter = await mountCounter(other);
		const element = container();
		const page = { way: '', cleaned: () => {} } as PageState;
		element.innerHTML = renderToString(Server, { page }).html;
		const { caught, uncaught, options } = reports();
		const root = hydrateRoot(element, Client, { page }, options);
		await act(async () => {});
		expect(element.textContent).toContain('part');
		page.way = way;
		await act(async () => page.fail());
		expect(element.innerHTML).toBe('');
		expect(uncaught).toEqual([`fallback of ${way}`]);
		expect(caught).toEqual([]);
		await expectWorking(element, root, other, counter);
	});

	it('removes a root that fails while it hydrates', async () => {
		const other = container();
		const counter = await mountCounter(other);
		const element = container();
		const page = { way: 'render', atOnce: true, cleaned: () => {} } as PageState;
		// The server throws the same error, so it has no such page either.
		expect(() => renderToString(ServerPage, { page })).toThrow('fallback of render');
		element.innerHTML = renderToString(ServerPage, { page: { ...page, way: '' } }).html;
		expect(element.textContent).toBe('rest part');
		const { caught, uncaught, options } = reports();
		const root = hydrateRoot(element, Page, { page }, options);
		await act(async () => {});
		expect(element.innerHTML).toBe('');
		expect(uncaught).toEqual(['fallback of render']);
		expect(caught).toEqual([]);
		await expectWorking(element, root, other, counter);
	});

	// As for an error with no boundary at all: render errors are thrown, others logged.
	it.each([
		['throws', 'render'],
		['logs', 'layout effect'],
	])('%s the error of a root without onUncaughtError (%s)', async (kind, way) => {
		const { element, page, root } = createPage({ way }, false);
		await act(async () => root.render(Page, { page }));
		const start = () => flushSync(() => page.fail());
		if (kind === 'throws') expect(start).toThrow('fallback of render');
		else start();
		expect(element.innerHTML).toBe('');
		if (kind === 'throws') expect(log).not.toHaveBeenCalled();
		else expect(log).toHaveBeenCalledExactlyOnceWith(new Error('fallback of layout effect'));
	});
});
