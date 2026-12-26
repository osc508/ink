import {Readable} from 'node:stream';
import test, {type TestContext} from 'node:test';
import delay from 'delay';
import React from 'react';
import {render, useInput, useTerminalSequence} from '../src/index.js';
import createStdout from './helpers/create-stdout.js';

const start = (t: TestContext, {isActive = true} = {}) => {
	const stdin = Object.assign(new Readable({read() {}}), {
		// eslint-disable-next-line @typescript-eslint/naming-convention
		isTTY: true,
		setRawMode() {},
	});
	const inputs: string[] = [];
	const sequences: string[] = [];

	function Example() {
		useInput((input, key) => {
			inputs.push(key.escape ? 'Escape' : input);
		});
		useTerminalSequence(
			sequence => {
				sequences.push(sequence);
			},
			{isActive},
		);
		return null;
	}

	const instance = render(<Example />, {
		stdin,
		stdout: createStdout(),
		interactive: true,
		patchConsole: false,
	});
	t.after(() => {
		instance.unmount();
		stdin.destroy();
	});

	return {
		inputs,
		sequences,
		async send(...chunks: Array<string | number>) {
			for (const chunk of chunks) {
				if (typeof chunk === 'number') {
					await delay(chunk); // eslint-disable-line no-await-in-loop
				} else {
					stdin.push(chunk);
				}
			}

			await delay(50);
		},
	};
};

const demand = '\u{1B}[?508;2;1y';
const report = '\u{1B}[?2508;2$y';
const textAction =
	'\u{1B}]508;t=action:node=2:do=set_value;eyJ2YWx1ZSI6ImEifQ\u{1B}\\';

test('useTerminalSequence - receives what is not a key, and useInput does not', async (t: TestContext) => {
	const {inputs, sequences, send} = start(t);
	await send(`a${report}${demand}b${textAction}c`);
	t.assert.deepStrictEqual(inputs, ['a', 'b', 'c']);
	t.assert.deepStrictEqual(sequences, [report, demand, textAction]);
});

test('useTerminalSequence - sequences are dropped while it is inactive', async (t: TestContext) => {
	const {inputs, sequences, send} = start(t, {isActive: false});
	await send(`a${demand}${textAction}b`);
	t.assert.deepStrictEqual(inputs, ['a', 'b']);
	t.assert.deepStrictEqual(sequences, []);
});

test('useTerminalSequence - waits for a message that stalls on the way', async (t: TestContext) => {
	const {inputs, sequences, send} = start(t);
	await send(textAction.slice(0, 20), 200, textAction.slice(20, 40), 200);
	await send(
		`${textAction.slice(40)}a`,
		demand.slice(0, 6),
		200,
		demand.slice(6),
	);
	t.assert.deepStrictEqual(inputs, ['a']);
	t.assert.deepStrictEqual(sequences, [textAction, demand]);
});

test('useTerminalSequence - half a message is dropped, not typed', async (t: TestContext) => {
	const {inputs, sequences, send} = start(t);
	await send(textAction.slice(0, 20), 1100, 'a');
	t.assert.deepStrictEqual(inputs, ['a']);
	t.assert.deepStrictEqual(sequences, []);
});

test('useTerminalSequence - Escape and Alt+] are still keys', async (t: TestContext) => {
	const {inputs, sequences, send} = start(t);
	await send('\u{1B}', 50, '\u{1B}]', 50, '5');
	t.assert.deepStrictEqual(inputs, ['Escape', ']', '5']);
	t.assert.deepStrictEqual(sequences, []);
});
