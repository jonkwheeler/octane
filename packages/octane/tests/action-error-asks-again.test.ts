import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, mount } from './_helpers';
import { type ActionHook, AskingCatch } from './_fixtures/action-error-asks-again.tsrx';

const failure = new Error('offline');

describe.each<ActionHook>(['useTransition', 'useActionState'])(
	'an error of %s whose @catch asks for data in every render',
	(hook) => {
		let log: ReturnType<typeof vi.spyOn>;
		beforeEach(() => {
			log = vi.spyOn(console, 'error').mockImplementation(() => {});
		});
		afterEach(() => log.mockRestore());

		function mountPage(
			load: () => Promise<string>,
			action: () => Promise<void> = () => Promise.reject(failure),
		) {
			let update!: () => void;
			const page = mount(AskingCatch, {
				hook,
				action,
				load,
				bind: (next) => (update = next),
			});
			return {
				page,
				save: () => act(() => page.click('button')),
				update: () => act(() => update()),
			};
		}

		const answers = {
			'at once': () => Promise.resolve(', try later'),
			later: () => new Promise<string>((resolve) => setTimeout(resolve, 1, ', try later')),
		};

		describe.each(['at once', 'later'] as const)('with an answer that comes %s', (when) => {
			it('goes to the console, and the next one can show', async () => {
				let asked = 0;
				let cached: Promise<string> | undefined;
				const { page, save } = mountPage(() => {
					// Without a limit, the loop ends here.
					if (++asked > 50) return new Promise(() => {});
					return cached ?? answers[when]();
				});
				await save();
				await vi.waitFor(() => expect(log.mock.calls).toEqual([[failure]]));
				await vi.waitFor(() => expect(page.container.textContent).toBe('save'));
				expect(asked).toBeLessThan(20);
				cached = answers['at once']();
				await save();
				expect(page.container.textContent).toBe('offline, try later');
				expect(log).toHaveBeenCalledTimes(1);
				page.unmount();
			});

			it.each([2, 3])('shows if the answer to request %i is kept', async (last) => {
				let asked = 0;
				let kept: Promise<string> | undefined;
				const { page, save } = mountPage(() => {
					if (kept !== undefined) return kept;
					const answer = answers[when]();
					if (++asked === last) kept = answer;
					return answer;
				});
				await save();
				await vi.waitFor(() => expect(page.container.textContent).toBe('offline, try later'));
				expect(log).not.toHaveBeenCalled();
				page.unmount();
			});
		});

		it('is logged once if the page goes while a newer one waits', async () => {
			const errors: Error[] = [];
			let waits = false;
			const { page, save } = mountPage(
				() => (waits ? new Promise(() => {}) : answers['at once']()),
				() => {
					errors.push(new Error(`offline ${errors.length + 1}`));
					return Promise.reject(errors.at(-1));
				},
			);
			await save();
			await vi.waitFor(() => expect(log.mock.calls).toEqual([[errors[0]]]));
			await vi.waitFor(() => expect(page.container.textContent).toBe('save'));
			waits = true;
			await save();
			page.unmount();
			expect(log.mock.calls).toEqual([[errors[0]], [errors[1]]]);
		});

		it('shows after many updates while its data is due', async () => {
			let kept: Promise<string> | undefined;
			const { page, save, update } = mountPage(() => kept ?? new Promise(() => {}));
			await save();
			for (let i = 0; i < 12; i++) await update();
			expect(page.container.textContent).toBe('save');
			kept = answers['at once']();
			await update();
			expect(page.container.textContent).toBe('offline, try later');
			expect(log).not.toHaveBeenCalled();
			page.unmount();
		});
	},
);
