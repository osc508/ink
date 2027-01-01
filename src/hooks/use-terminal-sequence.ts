import {useEffect, useEffectEvent} from 'react';
import reconciler from '../reconciler.js';
import {useStdinContext} from './use-stdin.js';

type Options = {
	/**
	Enable or disable the handler.

	@default true
	*/
	isActive?: boolean;
};

/**
A React hook that calls `handler` with each complete escape sequence from the terminal that isn't a key press, such as the answer to a query written with `useStdout`. Ink drops these otherwise, so `useInput` handlers never see them.

`sequence` is the whole sequence, starting with ESC: a CSI or SS3 sequence that stands for no key, or an OSC sequence with its terminator (BEL or `ESC \`). Mouse reports and focus events arrive here too, if your app has turned them on.

```
import {useEffect} from 'react';
import {useStdout, useTerminalSequence} from 'ink';

const Background = () => {
	const {stdout} = useStdout();

	useTerminalSequence(sequence => {
		if (sequence.startsWith('\u001B]11;')) {
			// The terminal's background color
		}
	});

	useEffect(() => {
		stdout.write('\u001B]11;?\u0007');
	}, [stdout]);

	return …
};
```
*/
const useTerminalSequence = (
	handler: (sequence: string) => void,
	options: Options = {},
): void => {
	// eslint-disable-next-line @typescript-eslint/naming-convention
	const {setRawMode, internal_eventEmitter} = useStdinContext();

	// Subscribe before turning raw mode on, so that no answer is missed.
	const handleSequence = useEffectEvent((sequence: string) => {
		// @ts-expect-error Types require 5 arguments (fn, a, b, c, d) but only fn is needed at runtime.
		reconciler.discreteUpdates(() => {
			handler(sequence);
		});
	});

	useEffect(() => {
		if (options.isActive === false) {
			return;
		}

		internal_eventEmitter.on('sequence', handleSequence);
		setRawMode(true);

		return () => {
			internal_eventEmitter.removeListener('sequence', handleSequence);
			setRawMode(false);
		};
	}, [options.isActive, internal_eventEmitter, setRawMode]);
};

export default useTerminalSequence;
