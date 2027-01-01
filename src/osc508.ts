import {Client, type Region} from 'osc508';
import {drainSync} from 'osc508/exit';
import {type SemanticTree} from './semantic-tree.js';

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
Sends terminals that support OSC 508 a tree of what the app shows, and runs the actions that screen readers and agents ask for. Terminals only get trees while something reads them.

@see https://osc508.github.io/spec/
*/
export default class Osc508 {
	private readonly options: Osc508Options;
	private readonly client: Client;
	private isStarted = false;
	private isSuspended = false;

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
					this.client.handle(action);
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
			drainSync(this.client);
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

		// A tree that's too large for the terminal isn't sent, and the terminal keeps the last one it could take.
		this.client.publish({
			root: frame.tree.root,
			focus: frame.tree.focus,
			region: frame.region,
			presentation: frame.presentation,
		});
	}
}
