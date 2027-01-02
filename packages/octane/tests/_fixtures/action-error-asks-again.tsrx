import { use, useActionState, useState, useTransition } from 'octane';

export type ActionHook = 'useTransition' | 'useActionState';

export interface AskingCatchProps {
	hook: ActionHook;
	action: () => Promise<void>;
	/** The `@catch` calls it in every render, without a cache. */
	load: () => Promise<string>;
	/** Takes a function that renders the component with the hook again. */
	bind: (update: () => void) => void;
}

function StartedAction(props: AskingCatchProps) @{
	const [, update] = useState(0);
	const [, start] = useTransition();
	props.bind(() => update((count) => count + 1));
	<button onClick={() => start(props.action)}>save</button>
}

function QueuedAction(props: AskingCatchProps) @{
	const [, update] = useState(0);
	const [, save] = useActionState(props.action, undefined);
	props.bind(() => update((count) => count + 1));
	<form action={save}>
		<button>save</button>
	</form>
}

export function AskingCatch(props: AskingCatchProps) @{
	@try {
		@if (props.hook === 'useTransition') {
			<StartedAction {...props} />
		} @else {
			<QueuedAction {...props} />
		}
	} @catch (error) {
		<p>{((error as Error).message + use(props.load())) as string}</p>
	}
}
