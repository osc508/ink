import {Buffer} from 'node:buffer';
import fs from 'node:fs';
import {Client, TreeError, type Region} from 'osc508';
import {type SemanticTree} from './semantic-tree.js';

const drainTimeoutMilliseconds = 1000;
const drainPollMilliseconds = 2;

// eslint-disable-next-line no-control-regex, regexp/no-control-character -- Answers start with ESC.
const deviceAttributesRegex = /\u{1B}\[\?[\d;]*c/u;

export type Frame = {
	readonly tree: SemanticTree;
	readonly region: Region | undefined;
	readonly presentation: 'replace' | 'supplement';
};

export type Osc508Options = {
	/**
	The name the terminal gives your app when it talks to assistive technology.
	*/
	readonly name: string;
	readonly write: (data: string) => void;

	/**
	The app reads the terminal itself, so what the terminal has sent and nobody has read can be drained before the app lets go of it.
	*/
	readonly canDrain: boolean;

	/**
	Describes the frame that is on screen.
	*/
	readonly describe: () => Frame | undefined;
	readonly runAction: (callback: () => void) => void;
};

/**
Read and drop what is waiting on the terminal until its device attributes arrive, which it sends last (OSC 508 §6.6).

This blocks, because the app may be on its way out through `process.exit()` or a signal, when nothing asynchronous runs anymore. It takes as long as one round trip to the terminal.
*/
const drainTerminal = (receive: (input: string) => void): void => {
	let fd: number;
	try {
		// A descriptor of its own, because `stdin` may be a blocking one.
		fd = fs.openSync(
			'/dev/tty',
			// eslint-disable-next-line no-bitwise
			fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOCTTY,
		);
	} catch {
		return;
	}

	const buffer = Buffer.alloc(4096);
	const sleeper = new Int32Array(new SharedArrayBuffer(4));
	const deadline = performance.now() + drainTimeoutMilliseconds;
	let input = '';

	try {
		while (!deviceAttributesRegex.test(input) && performance.now() < deadline) {
			let length = 0;
			try {
				length = fs.readSync(fd, buffer);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') {
					return;
				}
			}

			if (length === 0) {
				Atomics.wait(sleeper, 0, 0, drainPollMilliseconds);
				continue;
			}

			input += buffer.toString('latin1', 0, length);
		}
	} finally {
		fs.closeSync(fd);
		receive(input);
	}
};

/**
Sends terminals that support OSC 508 a tree of what the app shows, and runs the actions that screen readers and agents ask for. Terminals only get trees while something reads them.

@see https://osc508.github.io/spec/
*/
export default class Osc508 {
	private readonly options: Osc508Options;
	private readonly client: Client;
	private isStarted = false;
	private isSuspended = false;
	private act: SemanticTree['act'] | undefined;

	constructor(options: Osc508Options) {
		this.options = options;
		this.client = new Client({
			name: options.name,
			write: options.write,
			textActions: true,
			onDemand: () => {
				this.publish();
			},
			onAction: action => {
				options.runAction(() => {
					this.act?.(action);
				});
			},
		});
	}

	/**
	Start a session, or start again after `suspend()`. Raw mode has to be on.
	*/
	resume(): void {
		if (!this.isStarted) {
			this.isStarted = true;
			this.client.start();
			return;
		}

		if (!this.isSuspended) {
			return;
		}

		this.isSuspended = false;
		this.client.resume();
	}

	/**
	End the session before the app lets go of the terminal. Raw mode has to be on still, so that nothing the terminal has sent reaches the shell or gets echoed.
	*/
	suspend(): void {
		if (!this.isStarted || this.isSuspended) {
			return;
		}

		this.isSuspended = true;
		void this.client.suspend();

		// Either the answer to the query or the end of the session is still on its way, with device attributes after it.
		if (this.client.supported !== false && this.options.canDrain) {
			drainTerminal(input => {
				this.client.feed(input);
			});
		}
	}

	/**
	Take a sequence from the terminal. Returns whether it was one of this protocol's.
	*/
	receive(sequence: string): boolean {
		return this.isStarted && this.client.feed(sequence);
	}

	/**
	Send what has changed since the last frame, if anyone wants to know.
	*/
	publish(): void {
		if (!this.client.wanted) {
			return;
		}

		const frame = this.options.describe();
		if (!frame) {
			return;
		}

		this.act = frame.tree.act;
		try {
			this.client.publish({
				root: frame.tree.root,
				focus: frame.tree.focus,
				region: frame.region,
				presentation: frame.presentation,
			});
		} catch (error) {
			// The tree is too large for the terminal, which keeps the last one it could take. That's no reason to stop the app.
			if (!(error instanceof TreeError)) {
				throw error;
			}
		}
	}
}
