import process from 'node:process';
import React, {useState} from 'react';
import {render, Text, Box, Static, useApp, useInput} from '../../src/index.js';

type Task = {
	readonly id: number;
	readonly title: string;
	readonly isDone: boolean;
};

const segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'});

function Tasks() {
	const {exit} = useApp();
	const [tasks, setTasks] = useState<readonly Task[]>([
		{id: 1, title: 'Water the plants', isDone: false},
		{id: 2, title: 'Fix the bike', isDone: true},
		{id: 3, title: 'Call the library', isDone: false},
	]);
	const [archived, setArchived] = useState<readonly Task[]>([]);
	const [title, setTitle] = useState('');
	// The text field is above the first task.
	const [row, setRow] = useState(-1);

	const add = () => {
		if (title.trim() === '') {
			return;
		}

		setTasks([...tasks, {id: Date.now(), title, isDone: false}]);
		setTitle('');
	};

	const toggle = (id: number) => {
		setTasks(
			tasks.map(task =>
				task.id === id ? {...task, isDone: !task.isDone} : task,
			),
		);
	};

	const archive = () => {
		setArchived([...archived, ...tasks.filter(task => task.isDone)]);
		setTasks(tasks.filter(task => !task.isDone));
		setRow(-1);
	};

	useInput((input, key) => {
		if (key.escape) {
			exit();
		} else if (key.upArrow) {
			setRow(Math.max(-1, row - 1));
		} else if (key.downArrow) {
			setRow(Math.min(tasks.length - 1, row + 1));
		} else if (key.ctrl) {
			if (input === 'a') {
				archive();
			}
		} else if (row >= 0) {
			const task = tasks[row];
			if (task && (input === ' ' || key.return)) {
				toggle(task.id);
			}
		} else if (key.return) {
			add();
		} else if (key.backspace || key.delete) {
			setTitle(
				[...segmenter.segment(title)]
					.slice(0, -1)
					.map(({segment}) => segment)
					.join(''),
			);
		} else if (!key.meta && !key.tab) {
			setTitle(title + input);
		}
	});

	const doneCount = tasks.filter(task => task.isDone).length;

	return (
		<>
			<Static items={[...archived]}>
				{task => <Text key={task.id}>Archived: {task.title}</Text>}
			</Static>
			<Box flexDirection="column" borderStyle="round" paddingX={1} width={40}>
				<Box
					aria-role="textbox"
					aria-label="New task"
					aria-valuetext={title}
					aria-placeholder="What needs doing?"
					accessibilityFocused={row === -1}
					accessibilitySelection={{anchor: title.length, focus: title.length}}
					accessibilityActions={{
						focus() {
							setRow(-1);
						},
						setValue(value) {
							setTitle(value);
							setRow(-1);
						},
					}}
				>
					<Text color={row === -1 ? 'blue' : undefined}>+ </Text>
					{title === '' ? (
						<Text dimColor>What needs doing?</Text>
					) : (
						<Text>{title}</Text>
					)}
				</Box>
				<Box flexDirection="column" aria-role="group" aria-label="Tasks">
					{tasks.map((task, index) => (
						<Box
							key={task.id}
							aria-role="checkbox"
							aria-label={task.title}
							aria-state={{checked: task.isDone}}
							accessibilityFocused={row === index}
							accessibilityActions={{
								click() {
									toggle(task.id);
								},
								focus() {
									setRow(index);
								},
							}}
						>
							<Text color={row === index ? 'blue' : undefined}>
								[{task.isDone ? 'x' : ' '}] {task.title}
							</Text>
						</Box>
					))}
				</Box>
				<Box aria-role="status" marginTop={1}>
					<Text dimColor>
						{doneCount} of {tasks.length} done
					</Text>
				</Box>
				<Box
					aria-role="button"
					aria-label="Archive finished tasks"
					aria-state={{disabled: doneCount === 0}}
					aria-description="Ctrl+A"
					accessibilityActions={{click: archive}}
				>
					<Text dimColor={doneCount === 0}>^A archive</Text>
				</Box>
			</Box>
		</>
	);
}

render(<Tasks />, {
	osc508: {name: 'Tasks'},
	alternateScreen: process.argv.includes('--fullscreen'),
});
