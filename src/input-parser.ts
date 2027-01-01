const escape = '\u{1B}';
const pasteStart = '\u{1B}[200~';
const pasteEnd = '\u{1B}[201~';

export type InputEvent = string | {readonly paste: string};

type ParsedInput = {
	readonly events: InputEvent[];
	readonly pending: string;
};

// Every OSC a terminal sends starts with a number, so a typed Alt+] is not taken for one unless a digit follows it in the same read.
// eslint-disable-next-line no-control-regex, regexp/no-control-character -- Terminal messages start with ESC.
const oscStartRegex = /^\u{1B}\]\d/u;

// Enough of a message from the terminal to know that no key starts this way. The rest of it can be held up on the way, for example by ssh.
// eslint-disable-next-line no-control-regex, regexp/no-control-character -- Terminal messages start with ESC.
const terminalMessageStartRegex = /^\u{1B}(?:\]|\[\?)\d/u;

type ParsedSequence =
	| 'pending'
	| {
			readonly sequence: string;
			readonly nextIndex: number;
	  }
	| undefined;

const isCsiParameterByte = (byte: number): boolean =>
	byte >= 0x30 && byte <= 0x3f;

const isCsiIntermediateByte = (byte: number): boolean =>
	byte >= 0x20 && byte <= 0x2f;

const isCsiFinalByte = (byte: number): boolean => byte >= 0x40 && byte <= 0x7e;

const parseCsiSequence = (
	input: string,
	startIndex: number,
	prefixLength: number,
): ParsedSequence => {
	const csiPayloadStart = startIndex + prefixLength + 1;
	let index = csiPayloadStart;
	for (; index < input.length; index++) {
		const byte = input.codePointAt(index);
		if (byte === undefined) {
			return 'pending';
		}

		// Preserve legacy terminal function-key sequences like ESC[[A and ESC[[5~.
		if (byte === 0x5b && index === csiPayloadStart) {
			continue;
		}

		// Shifted editing keys in rxvt end in $, which is normally a CSI intermediate byte.
		const isRxvtShiftKey =
			byte === 0x24 &&
			index === csiPayloadStart + 1 &&
			'235678'.includes(input[csiPayloadStart]!);

		if (isRxvtShiftKey || isCsiFinalByte(byte)) {
			// A bare ESC[M is a legacy X10/normal mouse report, which is followed by three raw bytes: the button, then the column and row.
			// Best effort: coordinates past 95 are bytes 0x80 and above, which the UTF-8 decoder can merge with the next byte into one character, so the report is no longer three characters long. SGR (1006) reports don't have this problem.
			// These bytes are never below 0x20 except NUL, which xterm sends for a position past 223, so any other control byte ends the sequence at M and a Ctrl+C or the next report's ESC parses normally.
			let length = 1;
			if (byte === 0x4d && index === csiPayloadStart) {
				const coordinates = input.slice(index + 1, index + 4);
				if (
					[...coordinates].every(
						character => character >= ' ' || character === '\0',
					)
				) {
					if (coordinates.length < 3) {
						return 'pending';
					}

					length = 4;
				}
			}

			return {
				sequence: input.slice(startIndex, index + length),
				nextIndex: index + length,
			};
		}

		if (isCsiParameterByte(byte) || isCsiIntermediateByte(byte)) {
			continue;
		}

		return undefined;
	}

	return 'pending';
};

const parseSs3Sequence = (
	input: string,
	startIndex: number,
	prefixLength: number,
): ParsedSequence => {
	let index = startIndex + prefixLength + 1;
	for (; index < input.length; index++) {
		const byte = input.codePointAt(index)!;
		if (isCsiFinalByte(byte)) {
			return {
				sequence: input.slice(startIndex, index + 1),
				nextIndex: index + 1,
			};
		}

		// Modified SS3 keys can include numeric parameters separated by semicolons.
		if (byte !== 0x3b && (byte < 0x30 || byte > 0x39)) {
			return undefined;
		}
	}

	return 'pending';
};

/**
Parse an OSC sequence, such as the answer to a color query. Terminals end them with BEL or ST (`ESC \\`).
*/
const parseOscSequence = (
	input: string,
	startIndex: number,
): ParsedSequence => {
	if (startIndex + 2 === input.length) {
		return 'pending';
	}

	if (!oscStartRegex.test(input.slice(startIndex, startIndex + 3))) {
		return undefined;
	}

	const lastIndex = input.length - 1;
	for (let index = startIndex + 2; index < input.length; index++) {
		const byte = input.codePointAt(index)!;
		if (byte !== 0x7f && byte >= 0x20) {
			continue;
		}

		const isEscape = byte === 0x1b;
		if (isEscape && index === lastIndex) {
			return 'pending';
		}

		// Any other control character cuts the sequence short, and is a key press of its own.
		let nextIndex = index;
		if (byte === 0x07) {
			nextIndex += 1;
		} else if (isEscape && input[index + 1] === '\\') {
			nextIndex += 2;
		}

		return {
			sequence: input.slice(startIndex, nextIndex),
			nextIndex,
		};
	}

	return 'pending';
};

const parseControlSequence = (
	input: string,
	startIndex: number,
	prefixLength: number,
): ParsedSequence => {
	const sequenceType = input[startIndex + prefixLength];
	if (sequenceType === undefined) {
		return 'pending';
	}

	if (sequenceType === '[') {
		return parseCsiSequence(input, startIndex, prefixLength);
	}

	if (sequenceType === ']' && prefixLength === 1) {
		return parseOscSequence(input, startIndex);
	}

	return sequenceType === 'O'
		? parseSs3Sequence(input, startIndex, prefixLength)
		: undefined;
};

/**
Whether `input`, as emitted by the parser, is an OSC sequence, whole or cut short. These are messages from the terminal, never keys.
*/
export const isOscSequence = (input: string): boolean =>
	oscStartRegex.test(input);

/**
Whether `input` is exactly one complete CSI, SS3 or OSC sequence as the parser defines it, including legacy `ESC[[A`, rxvt `ESC[2$` and parameterized SS3 forms. Partial sequences (timeout-flushed) and plain escaped code points are not.
*/
export const isCompleteControlSequence = (input: string): boolean => {
	if (!input.startsWith(escape)) {
		return false;
	}

	if (isOscSequence(input)) {
		return input.endsWith('\u{7}') || input.endsWith('\u{1B}\\');
	}

	const prefixLength = input[1] === escape ? 2 : 1;

	// The parser emits a bare legacy mouse prefix only when the byte after it can't be a coordinate, so there is nothing left to wait for.
	if (input.slice(prefixLength) === '[M') {
		return true;
	}

	const parsed = parseControlSequence(input, 0, prefixLength);
	return typeof parsed === 'object' && parsed.nextIndex === input.length;
};

const parseEscapedCodePoint = (
	input: string,
	escapeIndex: number,
): {
	readonly sequence: string;
	readonly nextIndex: number;
} => {
	const nextCodePoint = input.codePointAt(escapeIndex + 1);
	const nextCodePointLength =
		nextCodePoint !== undefined && nextCodePoint > 0xff_ff ? 2 : 1;
	const nextIndex = escapeIndex + 1 + nextCodePointLength;

	return {
		sequence: input.slice(escapeIndex, nextIndex),
		nextIndex,
	};
};

type ParsedEscapeSequence =
	| 'pending'
	| {
			readonly sequence: string;
			readonly nextIndex: number;
	  };

const parseEscapeSequence = (
	input: string,
	escapeIndex: number,
): ParsedEscapeSequence => {
	if (escapeIndex === input.length - 1) {
		return 'pending';
	}

	const next = input[escapeIndex + 1]!;
	if (next === escape) {
		if (escapeIndex + 2 >= input.length) {
			return 'pending';
		}

		const doubleEscapeSequence = parseControlSequence(input, escapeIndex, 2);
		if (doubleEscapeSequence === 'pending') {
			return 'pending';
		}

		if (doubleEscapeSequence) {
			return doubleEscapeSequence;
		}

		return {
			sequence: input.slice(escapeIndex, escapeIndex + 2),
			nextIndex: escapeIndex + 2,
		};
	}

	const controlSequence = parseControlSequence(input, escapeIndex, 1);
	return controlSequence === 'pending'
		? 'pending'
		: (controlSequence ?? parseEscapedCodePoint(input, escapeIndex));
};

// eslint-disable-next-line no-control-regex, regexp/no-control-character -- Anything outside the C0 control characters and DEL is text.
const textRegex = /[^\u{0}-\u{1F}\u{7F}]/u;

/**
Split a chunk of non-escape text so that backspace bytes (`0x7F` and `0x08`) and Ctrl+C (`0x03`) become individual events. Ctrl+C must be recognized even when buffered with ordinary text. When a user holds the backspace key, the terminal sends repeated bytes in a single stdin chunk. Without splitting, `parseKeypress` receives the multi-byte string and fails to recognize it as a key event, corrupting the input state.

Other control characters like `\r` and `\t` are NOT split from text because they can legitimately appear inside pasted text. A piece made up of nothing but control characters (`0x00` to `0x1F` and `0x7F`) has no text in it, so it is a run of key presses, such as a held Enter or Tab, and every byte becomes an individual event.
*/
const splitControlBytes = (text: string, events: InputEvent[]): void => {
	const pushSegment = (segment: string): void => {
		if (textRegex.test(segment)) {
			events.push(segment);
			return;
		}

		for (const character of segment) {
			events.push(character);
		}
	};

	let textSegmentStart = 0;

	for (let index = 0; index < text.length; index++) {
		const character = text[index]!;
		if (!['\u{7F}', '\u{8}', '\u{3}'].includes(character)) {
			continue;
		}

		if (index > textSegmentStart) {
			pushSegment(text.slice(textSegmentStart, index));
		}

		events.push(character);
		textSegmentStart = index + 1;
	}

	if (textSegmentStart < text.length) {
		pushSegment(text.slice(textSegmentStart));
	}
};

const parseKeypresses = (input: string): ParsedInput => {
	const events: InputEvent[] = [];
	let index = 0;
	const pendingFrom = (pendingStartIndex: number): ParsedInput => ({
		events,
		pending: input.slice(pendingStartIndex),
	});

	while (index < input.length) {
		const escapeIndex = input.indexOf(escape, index);
		if (escapeIndex === -1) {
			splitControlBytes(input.slice(index), events);
			return {
				events,
				pending: '',
			};
		}

		if (escapeIndex > index) {
			splitControlBytes(input.slice(index, escapeIndex), events);
		}

		const parsedEscapeSequence = parseEscapeSequence(input, escapeIndex);
		if (parsedEscapeSequence === 'pending') {
			return pendingFrom(escapeIndex);
		}

		if (parsedEscapeSequence.sequence === pasteStart) {
			const afterStart = parsedEscapeSequence.nextIndex;
			const endIndex = input.indexOf(pasteEnd, afterStart);
			if (endIndex === -1) {
				return pendingFrom(escapeIndex);
			}

			events.push({paste: input.slice(afterStart, endIndex)});
			index = endIndex + pasteEnd.length;
			continue;
		}

		events.push(parsedEscapeSequence.sequence);
		index = parsedEscapeSequence.nextIndex;
	}

	return {
		events,
		pending: '',
	};
};

export type InputParser = {
	push: (chunk: string) => InputEvent[];
	hasPendingEscape: () => boolean;
	hasPendingTerminalMessage: () => boolean;
	flushPendingEscape: () => string | undefined;
	reset: () => void;
};

export const createInputParser = (): InputParser => {
	let pending = '';

	return {
		push(chunk) {
			const parsedInput = parseKeypresses(pending + chunk);
			pending = parsedInput.pending;
			return parsedInput.events;
		},
		hasPendingEscape() {
			// Don't trigger the escape flush timer while assembling a paste start
			// marker (`\u001B[200` and then `~`) or while waiting for paste end.
			return (
				pending.startsWith(escape) &&
				!pending.startsWith(pasteStart) &&
				pending !== '\u{1B}[200'
			);
		},
		hasPendingTerminalMessage() {
			return terminalMessageStartRegex.test(pending);
		},
		flushPendingEscape() {
			if (!pending.startsWith(escape)) {
				return undefined;
			}

			const pendingEscape = pending;
			pending = '';
			return pendingEscape;
		},
		reset() {
			pending = '';
		},
	};
};
