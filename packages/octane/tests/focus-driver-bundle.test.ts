// @vitest-environment node

import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build as esbuild } from 'esbuild';
import { JSDOM } from 'jsdom';
import { afterAll, describe, expect, it } from 'vitest';
import { build as viteBuild } from 'vite';
import { octane } from 'octane/compiler/vite';
import { createOctaneCompiler } from '../src/compiler/bundler.js';

// Only what can move an element that is already in the page brings in the code
// that keeps focus and selection (src/focus-flag.ts). If one of these ways
// forgot it, a visitor would lose the cursor while typing, but only in a
// bundled app: a test that imports the source loads every way at once.
const PACKAGE_ROOT = resolve(import.meta.dirname, '..');
const ROW = `function Row(props) { return <><b>{props.id}</b><input id={props.id} /></>; }`;
const PLACES: Record<string, string> = {
	'@for with elements': `export function App(props) @{
	<ul>@for (const id of props.rows; key id) { <li><input id={id} /></li> }</ul>
}`,
	'@for with components': `${ROW}
export function App(props) @{
	<div>@for (const id of props.rows; key id) { <Row id={id} /> }</div>
}`,
	'map() in returned JSX': `export function App(props) {
	return <ul>{props.rows.map((id) => <li key={id}><input id={id} /></li>)}</ul>;
}`,
	'an array of elements': `export function App(props) {
	const rows = [];
	for (const id of props.rows) rows.push(<input key={id} id={id} />);
	return <div>{rows}</div>;
}`,
	'createElement with elements': `import { createElement } from 'octane';
export function App(props) {
	return createElement('ul', null, props.rows.map((id) =>
		createElement('li', { key: id }, createElement('input', { id }))));
}`,
	'createElement with components': `import { createElement } from 'octane';
${ROW}
export function App(props) {
	return createElement('div', null, props.rows.map((id) => createElement(Row, { key: id, id })));
}`,
	'elements that a component joins': `import { createElement } from 'octane';
function Extra() { return createElement('i', null, 'extra'); }
export function App(props) {
	const rows = props.rows.map((id) => createElement('input', { key: id, id }));
	if (props.step === 1) rows.push(createElement(Extra, { key: 'extra' }));
	return createElement('div', null, rows);
}`,
	'children of another component': `import { Children } from 'octane';
function Sorted(props) {
	const all = Children.toArray(props.children);
	return <div>{props.rows.map((id) => all.find((child) => child.props.id === id))}</div>;
}
export function App(props) {
	return <Sorted rows={props.rows}>
		<input key="a" id="a" /><input key="b" id="b" /><input key="c" id="c" />
	</Sorted>;
}`,
	'a list in a portal': `import { createPortal } from 'octane';
export function App(props) @{
	<div>{createPortal(
		<ul>@for (const id of props.rows; key id) { <li><input id={id} /></li> }</ul>,
		document.body,
	)}</div>
}`,
	'rows with <Suspense>': `import { Suspense } from 'octane';
export function App(props) {
	return <div>{props.rows.map((id) =>
		<Suspense key={id} fallback={null}><input id={id} /></Suspense>)}</div>;
}`,
	'rows with @try': `export function App(props) @{
	<div>@for (const id of props.rows; key id) {
		@try { <input id={id} /> } @pending { <i>{'wait'}</i> } @catch { <i>{'error'}</i> }
	}</div>
}`,
	'rows with <Activity>': `import { Activity } from 'octane';
export function App(props) {
	return <div>{props.rows.map((id) =>
		<Activity key={id} mode="visible"><input id={id} /></Activity>)}</div>;
}`,
	'rows from a signal': `import { useLayoutEffect } from 'octane';
import { useSignal$ } from 'octane/signals/client';
import 'octane/signals';
export function App(props) @{
	const rows$ = useSignal$(() => props.rows);
	useLayoutEffect(() => { rows$.set(props.rows); }, [props.rows]);
	<div>@for (const id of rows$.get(); key id) { <input id={id} /> }</div>
}`,
};
const ENTRY = `import { createRoot, flushSync } from 'octane';
import { App } from './App.tsrx';
export function start(container) {
	const root = createRoot(container);
	return {
		draw: (rows, step) => flushSync(() => root.render(App, { rows, step })),
		unmount: () => root.unmount(),
	};
}`;
const define = {
	__OCTANE_PROFILE_ENABLED__: 'false',
	'process.env.NODE_ENV': JSON.stringify('production'),
};

const roots: string[] = [];
afterAll(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function project(source: string): string {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'octane-focus-driver-')));
	roots.push(root);
	mkdirSync(join(root, 'node_modules'));
	symlinkSync(PACKAGE_ROOT, join(root, 'node_modules/octane'), 'dir');
	writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module' }));
	writeFileSync(join(root, 'App.tsrx'), source);
	writeFileSync(join(root, 'main.ts'), ENTRY);
	return root;
}

const TOOLS: Record<string, (root: string) => Promise<string>> = {
	async Vite(root) {
		const result = await viteBuild({
			root,
			configFile: false,
			logLevel: 'silent',
			mode: 'production',
			plugins: [octane({ hmr: false })],
			define,
			build: {
				write: false,
				target: 'esnext',
				lib: { entry: join(root, 'main.ts'), formats: ['iife'], name: 'page', fileName: 'page' },
			},
		});
		for (const item of Array.isArray(result) ? result : [result])
			if ('output' in item) return item.output[0].code;
		throw new Error('Expected a one-shot Vite build.');
	},
	async esbuild(root) {
		const compiler = createOctaneCompiler({ root, hmr: false, dev: false });
		const result = await esbuild({
			entryPoints: [join(root, 'main.ts')],
			bundle: true,
			define,
			format: 'iife',
			globalName: 'page',
			logLevel: 'silent',
			minify: true,
			platform: 'browser',
			target: 'esnext',
			write: false,
			plugins: [
				{
					name: 'octane',
					setup(bundler) {
						bundler.onLoad({ filter: /\.tsrx$/ }, ({ path }) => ({
							contents: compiler.transform(readFileSync(path, 'utf8'), path, {
								environment: 'client',
							})!.code,
							loader: 'ts',
						}));
					},
				},
			],
		});
		return result.outputFiles[0].text;
	},
};

const ORDERS = [
	['a', 'b', 'c'],
	['a', 'c', 'b'],
	['b', 'a', 'c'],
	['b', 'c', 'a'],
	['c', 'a', 'b'],
	['c', 'b', 'a'],
];

describe.each(Object.keys(TOOLS))(
	'focus in an app bundled with %s',
	{ timeout: 60_000 },
	(tool) => {
		it.each(Object.keys(PLACES))('stays in an input whose row moves: %s', async (place) => {
			const code = await TOOLS[tool](project(PLACES[place]));
			const { window } = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
			try {
				window.eval(`${code}\n;window.page = page;`);
				const { document } = window;
				for (const order of ORDERS.slice(1)) {
					for (const id of ORDERS[0]) {
						const container = document.body.appendChild(document.createElement('div'));
						const page = (window as any).page.start(container);
						page.draw(ORDERS[0], 0);
						const input = document.getElementById(id) as HTMLInputElement;
						input.focus();
						input.value = 'hello';
						input.setSelectionRange(1, 3);
						page.draw(order, 1);
						const inputs = [...document.querySelectorAll('input')].map((element) => element.id);
						expect(inputs).toEqual(order);
						expect(document.activeElement, `${id} in ${order}`).toBe(input);
						expect([input.value, input.selectionStart, input.selectionEnd]).toEqual([
							'hello',
							1,
							3,
						]);
						page.unmount();
						container.remove();
					}
				}
			} finally {
				window.close();
			}
		});

		it('costs nothing in an app that never moves an element', async () => {
			const still = `import { useState } from 'octane';
export function App(props) @{
	const [n, setN] = useState(0);
	<div><input id="a" /><button onClick={() => setN(n + 1)}>{n as number}</button></div>
}`;
			const marker = 'selectionStart';
			expect(await TOOLS[tool](project(still))).not.toContain(marker);
			expect(await TOOLS[tool](project(PLACES['@for with elements']))).toContain(marker);
		});
	},
);
