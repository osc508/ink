import React, {useEffect} from 'react';
import {
	render,
	useApp,
	useInput,
	useStdout,
	useTerminalSequence,
	Box,
	Static,
	Text,
} from '../../src/index.js';

function TerminalSequences() {
	const {exit} = useApp();
	const {stdout} = useStdout();
	const [events, setEvents] = React.useState<readonly string[]>([]);

	useInput((input, key) => {
		if (input === 'q') {
			exit();
		}

		setEvents(previous => [
			...previous,
			`Key: ${JSON.stringify(input)}${key.meta ? ' with Alt' : ''}`,
		]);
	});

	useTerminalSequence(sequence => {
		setEvents(previous => [
			...previous,
			`Sequence: ${JSON.stringify(sequence)}`,
		]);
	});

	useEffect(() => {
		// Ask for the terminal's background color.
		stdout.write('\u{1B}]11;?\u{7}');
	}, [stdout]);

	return (
		<>
			<Static items={[...events]}>
				{(event, index) => <Text key={index}>{event}</Text>}
			</Static>
			<Box>
				<Text>Press any key, or q to exit.</Text>
			</Box>
		</>
	);
}

render(<TerminalSequences />);
