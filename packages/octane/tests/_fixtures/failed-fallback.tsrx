import {
	Activity,
	createContext,
	createPortal,
	memo,
	use,
	useActionState,
	useEffect,
	useInsertionEffect,
	useLayoutEffect,
	useState,
} from 'octane';
import { HYDRATION_RANGE_BOUNDARY } from 'octane/internal/client';

export interface PageState {
	way: string;
	atOnce?: boolean;
	twice?: boolean;
	portal?: Element;
	data?: Promise<unknown>;
	work?: () => void;
	cleaned: () => void;
	fail: () => void;
	hide: () => void;
	run: () => void;
	runLater: () => void;
}

interface PageProps {
	page: PageState;
}

function fail(message: string): never {
	throw new Error(message);
}

/** Once `page.fail()` was called, it fails the way `page.way` names. */
function Part(props: PageProps) @{
	const { page } = props;
	const [failed, setFailed] = useState(!!page.atOnce);
	page.fail = () => setFailed(true);
	const now = (way: string) => {
		if (failed && page.way === way) fail(way);
	};
	now('render');
	if (failed && page.way === 'data') use(page.data!);
	useInsertionEffect(() => now('insertion effect'), [failed]);
	useLayoutEffect(() => now('layout effect'), [failed]);
	useEffect(() => now('effect'), [failed]);
	useEffect(
		() => () => {
			if (page.way === 'cleanup') fail('cleanup');
		},
		[],
	);
	const [, run] = useActionState(() => fail('action'), null);
	const [, runLater] = useActionState(async () => fail('async action'), null);
	page.run = run;
	page.runLater = runLater;
	<>
		<p>{'part'}</p>
		@if (failed) {
			<i
				ref={(element) => {
					if (element) now('ref');
				}}
			/>
		} @else {
			<i
				ref={() => () => {
					if (page.way === 'ref cleanup') fail('ref cleanup');
				}}
			/>
		}
	</>
}

function Boundary(props: PageProps) @{
	const { page } = props;
	@try {
		<Part page={page} />
	} @catch (error) {
		fail('fallback of ' + (error as Error).message);
	}
}

/** Two boundaries, and neither fallback renders. */
function Twice(props: PageProps) @{
	const { page } = props;
	@try {
		<Boundary page={page} />
	} @catch (error) {
		fail('next ' + (error as Error).message);
	}
}

function Place(props: PageProps) @{
	const { page } = props;
	const [mode, setMode] = useState<'visible' | 'hidden'>('visible');
	page.hide = () => setMode('hidden');
	@if (page.portal) {
		<>{createPortal(<Boundary page={page} />, page.portal)}</>
	} @else {
		<Activity mode={mode}>
			@if (page.twice) {
				<Twice page={page} />
			} @else {
				<Boundary page={page} />
			}
		</Activity>
	}
}

/** The rest of the page. Its cleanup has to run when the root goes. */
function Rest(props: PageProps) @{
	const { page } = props;
	useEffect(() => () => page.cleaned(), []);
	<p>{'rest '}</p>
}

export function Page(props: PageProps) @{
	<main>
		<Rest page={props.page} />
		<Place page={props.page} />
	</main>
}

const Word = createContext('fine');

function Reader(props: PageProps) @{
	const word = use(Word);
	props.page.work?.();
	if (word !== 'fine') fail(word);
	<p>{'part'}</p>
}

/** It fails in a later time slice than it starts in. */
function LongFallback(props: PageProps & { message: string }) @{
	<div>
		<Work page={props.page} />
		<Work page={props.page} message={props.message} />
	</div>
}

function Work(props: PageProps & { message?: string }) @{
	props.page.work?.();
	if (props.message) fail(props.message);
	<i>{'work'}</i>
}

function ReaderBoundary(props: PageProps) @{
	@try {
		<>
			<Work page={props.page} />
			<Reader page={props.page} />
		</>
	} @catch (error) {
		<LongFallback page={props.page} message={'fallback of ' + (error as Error).message} />
	}
}

/** Skipped when the context changes: nothing it was given is different. */
const Skipped = memo(function Skipped(props: PageProps) @{
	@if (props.page.twice) {
		@try {
			<ReaderBoundary page={props.page} />
		} @catch (error) {
			<LongFallback page={props.page} message={'next ' + (error as Error).message} />
		}
	} @else {
		<ReaderBoundary page={props.page} />
	}
});

/** `page.fail()` changes a context that only a reader below a skipped component uses. */
export function ContextPage(props: PageProps) @{
	const [word, setWord] = useState('fine');
	props.page.fail = () => setWord('context');
	<Word value={word}>
		<main>
			<Rest page={props.page} />
			<Skipped page={props.page} />
		</main>
	</Word>
}

/** Its server HTML has no range of its own around the boundary. */
export function Direct(props: PageProps) @{
	<Boundary page={props.page} />
}

Direct[HYDRATION_RANGE_BOUNDARY] = 'passthrough';

export function Counter(props: { page: { add: () => void } }) @{
	const [count, setCount] = useState(0);
	const [seen, setSeen] = useState(0);
	props.page.add = () => setCount((n) => n + 1);
	useEffect(() => setSeen(count), [count]);
	<p>{('count ' + count + ' seen ' + seen) as string}</p>
}
