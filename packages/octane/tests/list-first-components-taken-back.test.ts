// A list of plain elements gets its first components, and they wait for data.
// Then a transition changes the list and waits for something else, so that its
// render is dropped once, or it runs in slices that can end anywhere.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ServerRT from 'octane/server';
import {
	act,
	createRoot,
	flushSync,
	hydrateRoot,
	startTransition,
	type Root,
} from '../src/index.js';
import { loadCompiledFixtureSource } from './_server-fixture.js';

interface Api {
	setSaved: (saved: boolean | 'neither') => void;
	setOther: (other: boolean) => void;
	rerender: () => void;
	answer: (name: string) => void;
	log: string[];
}

/** The rows that load, the plain ones, and what the list shows around them. */
const lists: Record<string, { saved: string; plain: string; around?: [string, string] }> = {
	'another row': { saved: '[<li key="s"><Data /></li>]', plain: '[<li key="p">plain</li>]' },
	'the same row': { saved: '[<li key="p"><Data /></li>]', plain: '[<li key="p">plain</li>]' },
	'a component as the row': { saved: '[<Data key="s" />]', plain: '[<li key="p">plain</li>]' },
	'one more row': {
		saved: '[<li key="p">plain</li>, <li key="s"><Data /></li>]',
		plain: '[<li key="p">plain</li>]',
	},
	'fewer rows': {
		saved: '[<li key="s"><Data /></li>]',
		plain: '[<li key="p">plain</li>, <li key="q">plain</li>]',
	},
	'a row without a key': { saved: '<li><Data /></li>', plain: '<li>plain</li>' },
	'another row between elements': {
		saved: '[<li key="s"><Data /></li>]',
		plain: '[<li key="p">plain</li>]',
		around: ['<li>first</li>', '<li>last</li>'],
	},
};

/** Ways to write a list that isn't a template of its own. */
const forms: Record<string, (list: string) => string> = {
	'in a variable': (list) => `const list = ${list}; return list;`,
	'after a condition': (list) => `return props.show && ${list};`,
	'in a switch': (list) =>
		`switch (props.show) { case true: return ${list}; default: return <p />; }`,
	'as children': (list) => `return <Card>${list}</Card>;`,
};

const source = (list: string) => `import { Suspense, use, useLayoutEffect, useState } from 'octane';
export const api = { log: [] }; const data = {};
const load = (name) => (data[name] ??= Promise.withResolvers()).promise;
api.answer = (name) => { load(name); data[name].resolve(name + ' data'); };
function Data() {
	const text = use(load('saved'));
	useLayoutEffect(() => { api.log.push('mount'); return () => { api.log.push('unmount'); }; }, []);
	return <b>{text}</b>;
}
function Other({ on }) { const text = on ? use(load('other')) : 'none'; return <i>{text}</i>; }
function Card({ children }) { return <section>{children}</section>; }
function List(props) { ${list} }
export function App() {
	const [saved, setSaved] = useState(false); const [other, setOther] = useState(false); const [renders, setRenders] = useState(0);
	api.setSaved = setSaved; api.setOther = setOther; api.rerender = () => setRenders((n) => n + 1);
	return <main data-renders={renders}><Suspense fallback={<em>loading</em>}><List show={true} saved={saved} /></Suspense><Suspense fallback={<em>other</em>}><Other on={other} /></Suspense></main>;
}`;

describe('the first components of a list, when a render of them is dropped', () => {
	let root: Root | undefined;
	let host: HTMLElement;
	let api: Api;

	afterEach(() => {
		vi.restoreAllMocks();
		root?.unmount();
		root = undefined;
		host.remove();
	});

	async function start(form: string, list: string, dev = false, hydrated = false) {
		const { saved, plain, around: [before, after] = ['', ''] } = lists[list];
		const text = source(
			forms[form](`<ul>${before}{props.saved ? ${saved} : ${plain}}${after}</ul>`),
		);
		const load = (mode: 'client' | 'server') =>
			loadCompiledFixtureSource<{ App: any; api: Api }>(text, {
				id: '/virtual/list-first-components.tsx',
				mode,
				compileOptions: { dev },
			});
		const module = load('client');
		api = module.api;
		host = document.createElement('div');
		document.body.append(host);
		if (hydrated) {
			host.innerHTML = ServerRT.renderToString(load('server').App).html;
			await act(async () => {
				root = hydrateRoot(host, module.App);
			});
		} else {
			root = createRoot(host);
			await act(async () => root!.render(module.App));
		}
	}

	const urgent = (update: () => void) => act(async () => flushSync(update));
	const transition = (update: () => void) => act(async () => startTransition(update));
	const answer = (name: string) => act(async () => api.answer(name));

	/** The page as a reader sees it. */
	const shown = () => {
		const page = host.querySelector('main')!.cloneNode(true) as HTMLElement;
		for (const element of page.querySelectorAll<HTMLElement>('[style]'))
			if (element.style.display === 'none') element.remove();
		return page.innerHTML.replace(/<!--.*?-->| style=""/g, '').replace(/<\/?section>/g, '');
	};

	/** What the page shows for a state of it. */
	const page = (list: string, rows: 'saved' | 'plain', other: string) => {
		const { around: [before, after] = ['', ''] } = lists[list];
		const content = lists[list][rows]
			.replace('<Data />', '<b>saved data</b>')
			.replace('<Data key="s" />', '<b>saved data</b>')
			.replace(/ key="."|[[\]]|, /g, '');
		return `<ul>${before}${content}${after}</ul><i>${other}</i>`;
	};

	/** Let every look at the clock take this long, so that renders stop in different places. */
	const slowClock = (milliseconds: number) => {
		let now = performance.now();
		vi.spyOn(performance, 'now').mockImplementation(() => (now += milliseconds));
	};

	/** Go to the saved rows, and back in a transition that waits, before they are there. */
	async function goAndComeBack() {
		await urgent(() => api.setSaved(true));
		expect(shown()).toBe('<em>loading</em><i>none</i>');
		await transition(() => {
			api.setSaved(false);
			api.setOther(true);
		});
		expect(shown()).toBe('<em>loading</em><i>none</i>');
	}

	describe.each(Object.keys(forms))('%s', (form) => {
		describe.each(Object.keys(lists))('%s', (list) => {
			it.each([
				['', false, false],
				[', in development', true, false],
				[', hydrated', false, true],
			])('shows the rows that load, and then the plain ones%s', async (_name, dev, hydrated) => {
				await start(form, list, dev, hydrated);
				await goAndComeBack();
				await answer('saved');
				expect(shown()).toBe(page(list, 'saved', 'none'));
				await urgent(() => api.rerender());
				expect(shown()).toBe(page(list, 'saved', 'none'));
				await answer('other');
				expect(shown()).toBe(page(list, 'plain', 'other data'));
				expect(api.log).toEqual(['mount', 'unmount']);
			});

			it('shows the plain rows when the transition is through first', async () => {
				await start(form, list);
				const elements = [...host.querySelectorAll('li')];
				await goAndComeBack();
				await answer('other');
				expect(shown()).toBe(page(list, 'plain', 'other data'));
				expect([...host.querySelectorAll('li')]).toEqual(elements);
				await answer('saved');
				expect(shown()).toBe(page(list, 'plain', 'other data'));
				expect(api.log).toEqual([]);
			});

			it.each([1, 2, 3, 4, 5, 6, 7, 8])('in slices, %s ms at each look', async (milliseconds) => {
				await start(form, list);
				slowClock(milliseconds);
				await goAndComeBack();
				await answer('saved');
				expect(shown()).toBe(page(list, 'saved', 'none'));
				await urgent(() => api.rerender());
				await answer('other');
				expect(shown()).toBe(page(list, 'plain', 'other data'));
				expect(api.log).toEqual(['mount', 'unmount']);
			});
		});
	});

	describe.each(Object.keys(forms))('%s', (form) => {
		it.each([
			['a text', `'no rows'`, 'no rows'],
			['nothing', 'null', ''],
			['an empty list', '[]', ''],
			['one element', '<li>only</li>', '<li>only</li>'],
		])('shows %s instead of the plain rows afterwards', async (_name, content, expected) => {
			lists.neither = {
				saved: `props.saved === 'neither' ? ${content} : [<li key="s"><Data /></li>]`,
				plain: '[<li key="p">plain</li>, <li key="q">plain</li>]',
			};
			await start(form, 'neither');
			delete lists.neither;
			await goAndComeBack();
			await urgent(() => api.setSaved('neither'));
			expect(shown()).toBe(`<ul>${expected}</ul><i>none</i>`);
			await answer('other');
			expect(shown()).toBe(`<ul>${expected}</ul><i>other data</i>`);
			await answer('saved');
			await urgent(() => api.setSaved(true));
			expect(shown()).toBe('<ul><li><b>saved data</b></li></ul><i>other data</i>');
			expect(api.log).toEqual(['mount']);
		});
	});

	it('keeps the element of a plain row, with what was typed', async () => {
		lists.input = {
			saved: '[<li key="s"><Data /></li>]',
			plain: '[<li key="p"><input /></li>]',
		};
		await start('in a variable', 'input');
		delete lists.input;
		const input = host.querySelector('input')!;
		input.value = 'typed';
		await goAndComeBack();
		await answer('other');
		expect(host.querySelector('input')).toBe(input);
		expect(input.value).toBe('typed');
	});
});
