// A component that only passes its children on (`<Providers>` around a whole app)
// has no element of its own. The browser must still keep the page of the server.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ServerRT from 'octane/server';
import { flushSync, hydrateRoot } from '../../src/index.js';
import { loadCompiledFixtureSource } from '../_server-fixture.js';

const wrappers = {
	'<>{children}</>': 'return <>{children}</>;',
	children: 'return children;',
	'a context': 'return <Theme value="dark">{children}</Theme>;',
	'a sibling after them': 'return <>{children}<i>end</i></>;',
	'a sibling before them': 'return <><i>start</i>{children}</>;',
	'a condition': 'return children ? <>{children}</> : null;',
	'a <Suspense>': 'return <Suspense fallback={<i>wait</i>}>{children}</Suspense>;',
	'an <Activity>': 'return <Activity mode="visible">{children}</Activity>;',
	'more wrappers': 'return <Pass><Theme value="dark"><Pass>{children}</Pass></Theme></Pass>;',
};

const field = '<input />{name}';
const contents = {
	tsrx: {
		'an @if': `@if (on) { <b>${field}</b> }`,
		'an @if with a component': `@if (on) { <Field name={name} /> }`,
		'an @if with a component without props': `@if (on) { <Fixed /> }`,
		'an @else': `@if (!on) { <i>off</i> } @else { <b>${field}</b> }`,
		'an @if deeper inside': `<main>@if (on) { <b>${field}</b> }</main>`,
		'an @if after an element': `<h1>Shop</h1>@if (on) { <b>${field}</b> }`,
		'a @for': `@for (const item of items; key item) { <b>{item}${field}</b> }`,
		'a @for with a wrapper': `@for (const item of items; key item) { <Pass><b>{item}${field}</b></Pass> }`,
		'a @switch': `@switch (on) { @case true: { <b>${field}</b> } @default: { <i>off</i> } }`,
		'a @try': `@try { <b>${field}</b> } @catch (error) { <i>{String(error)}</i> }`,
	},
	tsx: {
		'an element': `<main>${field}</main>`,
		'a condition': `{on && <b>${field}</b>}`,
		'a list': `{items.map((item) => <b key={item}>{item}${field}</b>)}`,
		'a condition deeper inside': `<main>{on ? <b>${field}</b> : null}</main>`,
	},
};

const forms = {
	'returned JSX': (body: string) => `{ return ${body}; }`,
	'JSX in a returned fragment': (body: string) => `{ return <>${body}</>; }`,
	'a @{ … } body': (body: string) => `@{ ${body} }`,
	// The guard turns the body into returned JSX.
	'a @{ … } body with a guard': (body: string) => `@{ if (!name) return null; ${body} }`,
};

let container: HTMLElement;

afterEach(() => {
	container.remove();
	vi.restoreAllMocks();
});

/** Type into the server's page, hydrate it, and update it. Nothing may be built again. */
function hydrate(source: string, extension: string, dev: boolean) {
	const load = (mode: 'client' | 'server') =>
		loadCompiledFixtureSource(source, {
			id: `/virtual/passthrough-wrapper.${extension}`,
			mode,
			compileOptions: { dev },
		})['App'];
	const App = load('client');
	const first = { name: 'Ada', on: true, items: ['x', 'y'] };
	container = document.createElement('div');
	container.innerHTML = ServerRT.renderToString(load('server'), first).html;
	document.body.append(container);
	const input = container.querySelector('input')!;
	const served = container.textContent;
	input.value = 'typed';
	input.focus();

	const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
	const recovered = vi.fn();
	const root = hydrateRoot(container, App, first, { onRecoverableError: recovered });
	flushSync(() => {});
	const keptAsServed = () => {
		expect(recovered).not.toHaveBeenCalled();
		expect(errors).not.toHaveBeenCalled();
		expect(container.querySelector('input')).toBe(input);
		expect(input.value).toBe('typed');
		expect(document.activeElement).toBe(input);
	};
	keptAsServed();
	expect(container.textContent).toBe(served);

	flushSync(() => root.render(App, { ...first, name: 'Bob' }));
	keptAsServed();
	expect(container.textContent).toBe(served!.replaceAll('Ada', 'Bob'));
	root.unmount();
	expect(container.textContent).toBe('');
}

const builds = (['tsrx', 'tsx'] as const).flatMap((extension) =>
	[true, false].map((dev) => [extension, dev] as const),
);

describe.each(builds)('a wrapper in .%s, dev: %s', (extension, dev) => {
	const renders = Object.entries(forms).filter(
		([, render]) => extension === 'tsrx' || !render('').startsWith('@'),
	);

	it.each(Object.entries(wrappers))('keeps the page around %s', (_name, wrapper) => {
		for (const [, render] of renders) {
			for (const content of Object.values(contents[extension])) {
				const source = [
					`import { Activity, Suspense, createContext } from 'octane';`,
					`const Theme = createContext('light');`,
					`function Pass({ children }) { return <>{children}</>; }`,
					`function Field({ name }) { return <b>${field}</b>; }`,
					`function Fixed() { return <b><input />fixed</b>; }`,
					`function Providers({ children }) { ${wrapper} }`,
					`export function App({ name, on, items }) ${render(`<Providers>${content}</Providers>`)}`,
				].join('\n');
				hydrate(source, extension, dev);
				container.remove();
			}
		}
	});
});

// An integration calls its root boundary and the page below it as functions, so
// the page has the boundary's range around it, but no component frame.
const boundaries = {
	Suspense: `{ fallback: 'wait', children }`,
	ErrorBoundary: `{ fallback: 'failed', children }`,
	Hydrate: `{ when: load(), split: false, children }`,
	ViewTransition: `{ children }`,
};
const pages = {
	'a wrapper': `<Pass><main>@if (on) { <b>${field}</b> }</main></Pass>`,
	'a context': `<Theme value="dark"><main>@if (on) { <b>${field}</b> }</main></Theme>`,
	'a component': `<Field name={name} />`,
};

describe.each([true, false])('a page below a boundary that is called directly, dev: %s', (dev) => {
	it.each(Object.entries(boundaries))('keeps the page in %s', (boundary, props) => {
		for (const page of Object.values(pages)) {
			for (const body of [
				`@{ <Home {...props} /> }`,
				`{ return <Home {...props} />; }`,
				`{ return Home(props, scope); }`,
			]) {
				const source = [
					`import { ${boundary}, createContext } from 'octane';`,
					`import { load } from 'octane/hydration';`,
					`const Theme = createContext('light');`,
					`function Pass({ children }) { return children; }`,
					`function Field({ name }) { return <b>${field}</b>; }`,
					`function Home({ name, on }) { return ${page}; }`,
					`function Page(props, scope) ${body}`,
					`export function App(props, scope) {`,
					`	const children = (_props, childScope) => Page(props, childScope);`,
					`	return ${boundary}(${props}, scope);`,
					`}`,
				].join('\n');
				hydrate(source, 'tsrx', dev);
				container.remove();
			}
		}
	});
});
