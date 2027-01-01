import {Buffer} from 'node:buffer';
import {Readable} from 'node:stream';
import test, {type TestContext} from 'node:test';
import delay from 'delay';
import React, {useState, type ReactNode} from 'react';
import {
	Box,
	render,
	Static,
	Text,
	useApp,
	useInput,
	type RenderOptions,
} from '../src/index.js';
import createStdout from './helpers/create-stdout.js';

type Node = {
	readonly id: number;
	readonly role: string;
	readonly children?: readonly number[];
	readonly [field: string]: unknown;
};

type Update = {
	readonly full?: boolean;
	readonly root?: number;
	readonly focus?: number;
	readonly region?: unknown;
	readonly presentation?: string;
	readonly nodes?: readonly Node[];
};

const support = '\u{1B}[?2508;2$y\u{1B}[?62;22c';
const demand = '\u{1B}[?508;2y';
const updateRegex =
	// eslint-disable-next-line no-control-regex, regexp/no-control-character -- OSC sequences start and end with control characters.
	/\u{1B}\]508;t=update(?::f=1)?(?::[^;]*)?;(?<payload>[^\u{1B}]*)\u{1B}\\/gu;

function KeepInput() {
	useInput(() => {});
	return null;
}

const start = (
	t: TestContext,
	children: ReactNode,
	options?: RenderOptions,
) => {
	const stdin = Object.assign(new Readable({read() {}}), {
		// eslint-disable-next-line @typescript-eslint/naming-convention
		isTTY: true,
		setRawMode() {},
	});
	const stdout = createStdout(40);
	stdout.rows = 10;
	const instance = render(
		<>
			<KeepInput />
			{children}
		</>,
		{
			stdin,
			stdout,
			interactive: true,
			patchConsole: false,
			maxFps: 1000,
			...(options ?? {osc508: {name: 'test'}}),
		},
	);
	t.after(() => {
		instance.unmount();
		stdin.destroy();
	});

	const written = () => stdout.getWrites().join('');
	const updates = (): Update[] => {
		const found: Update[] = [];
		for (const {groups} of written().matchAll(updateRegex)) {
			const json = Buffer.from(groups!['payload']!, 'base64').toString();
			found.push(JSON.parse(json) as Update);
		}

		return found;
	};

	return {
		instance,
		written,
		updates,
		async send(input: string) {
			stdin.push(input);
			await delay(30);
		},
		// The whole tree, with children in place of their ids.
		tree() {
			const nodes = new Map<number, Node>();
			let root = 0;
			let focus = 0;
			for (const update of updates()) {
				root = update.root ?? root;
				focus = update.focus ?? focus;
				for (const node of update.nodes ?? []) {
					nodes.set(node.id, node);
				}
			}

			const nest = (id: number): Record<string, unknown> => {
				const {id: _, children: ids, bounds, ...fields} = nodes.get(id)!;
				return {
					...fields,
					...(id === focus && {isFocused: true}),
					...(ids && {children: ids.map(child => nest(child))}),
				};
			};

			return nest(root)['children'];
		},
		find(field: string, value: unknown) {
			return updates()
				.flatMap(update => update.nodes ?? [])
				.findLast(node => node[field] === value)!;
		},
	};
};

test('osc508 - nothing is sent without the option', async (t: TestContext) => {
	const app = start(t, <Text>Hi</Text>, {});
	await app.send(support + demand);
	t.assert.doesNotMatch(app.written(), /2508|\]508/);
});

test('osc508 - a terminal without support only gets the query', async (t: TestContext) => {
	const app = start(t, <Text>Hi</Text>);
	await app.send('\u{1B}[?62;22c');
	await app.send(demand);
	t.assert.ok(app.written().includes('\u{1B}[?2508$p\u{1B}[c'));
	t.assert.doesNotMatch(app.written(), /2508h|\]508/);
});

test('osc508 - trees are sent on demand, until idle', async (t: TestContext) => {
	const show = (text: string) => (
		<>
			<KeepInput />
			<Text>{text}</Text>
		</>
	);
	const app = start(t, null);
	const rerender = async (text: string) => {
		app.instance.rerender(show(text));
		await delay(30);
		return app.updates().length;
	};

	await app.send(support);
	t.assert.ok(app.written().includes('\u{1B}[?2508h'));
	t.assert.strictEqual(await rerender('One'), 0);
	await app.send(demand);
	t.assert.strictEqual(app.updates().length, 1);
	t.assert.strictEqual(await rerender('Two'), 2);
	await app.send('\u{1B}[?508;3y');
	t.assert.strictEqual(await rerender('Three'), 2);
});

test('osc508 - builds the tree from aria props and text', async (t: TestContext) => {
	const app = start(
		t,
		<Box flexDirection="column">
			<Text>
				Pick a <Text color="red">color</Text>
			</Text>
			<Text aria-hidden>Secret</Text>
			<Text>─────</Text>
			<Text aria-label="Half done">50%</Text>
			<Box aria-role="listbox" aria-label="Colors" flexDirection="column">
				<Box aria-role="option" aria-state={{selected: false}}>
					<Text>{'  '}Red</Text>
				</Box>
				<Box aria-role="option" aria-state={{selected: true}}>
					<Text aria-hidden>❯ </Text>
					<Text>Blue</Text>
				</Box>
			</Box>
			<Box aria-role="status">
				<Text>2 colors</Text>
			</Box>
			<Box
				accessibilityProtected
				aria-role="textbox"
				aria-label="Password"
				aria-valuetext="hunter2"
			>
				<Text>*******</Text>
			</Box>
		</Box>,
	);
	await app.send(support + demand);
	t.assert.deepStrictEqual(app.tree(), [
		{role: 'text', label: 'Pick a color'},
		{role: 'text', label: 'Half done'},
		{
			role: 'listbox',
			label: 'Colors',
			children: [
				{role: 'option', label: 'Red', selected: false, pos: 1, size: 2},
				{
					role: 'option',
					label: 'Blue',
					selected: true,
					pos: 2,
					size: 2,
					isFocused: true,
				},
			],
		},
		{role: 'status', value: '2 colors'},
		{role: 'textbox', label: 'Password', secret: true},
	]);
	t.assert.doesNotMatch(JSON.stringify(app.updates()), /hunter2/);
});

test('osc508 - a button says what it opens', async (t: TestContext) => {
	const app = start(
		t,
		<Box aria-role="button" aria-haspopup="menu" aria-state={{expanded: false}}>
			<Text>File</Text>
		</Box>,
	);
	await app.send(support + demand);
	const button = app.find('label', 'File');
	t.assert.strictEqual(button.has_popup, 'menu');
	t.assert.strictEqual(button['expanded'], false);
});

test('osc508 - a text field keeps the focus and names its current item', async (t: TestContext) => {
	let close = () => {};
	function Search() {
		const [isOpen, setIsOpen] = useState(true);
		close = () => {
			setIsOpen(false);
		};

		return (
			<Box flexDirection="column">
				<Box
					accessibilityFocused
					aria-role="combobox"
					aria-label="Search"
					aria-valuetext="re"
					aria-state={{expanded: isOpen}}
				>
					<Text>re</Text>
				</Box>
				{isOpen && (
					<Box aria-role="listbox" aria-label="Colors">
						<Box
							accessibilityActive
							aria-role="option"
							aria-state={{selected: true}}
						>
							<Text>Red</Text>
						</Box>
					</Box>
				)}
			</Box>
		);
	}

	const app = start(t, <Search />);
	await app.send(support + demand);
	const update = app.updates().at(-1)!;
	const find = (role: string) =>
		update.nodes.find((node: {role: string}) => node.role === role);
	t.assert.strictEqual(update.focus, find('combobox').id);
	t.assert.strictEqual(find('combobox').active_descendant, find('option').id);
	t.assert.deepStrictEqual(find('combobox').controls, [find('listbox').id]);

	close();
	await app.send('');
	const field = app
		.updates()
		.at(-1)!
		.nodes.find((node: {role: string}) => node.role === 'combobox');
	t.assert.strictEqual(field.active_descendant, undefined);
	t.assert.strictEqual(field.controls, undefined);
});

test('osc508 - an open combobox names its list without a current item', async (t: TestContext) => {
	let update = (_: {isOpen: boolean; isAtItem: boolean; lists: number}) => {};
	function Search() {
		const [state, setState] = useState({
			isOpen: true,
			isAtItem: false,
			lists: 1,
		});
		update = setState;

		return (
			<Box flexDirection="column">
				<Box
					accessibilityFocused={!state.isAtItem}
					aria-role="combobox"
					aria-label="Search"
					aria-valuetext="re"
					aria-state={{expanded: state.isOpen}}
				>
					<Text>re</Text>
				</Box>
				{Array.from({length: state.lists}, (_, index) => (
					<Box key={index} aria-role="listbox" aria-label={`List ${index}`}>
						<Box
							accessibilityFocused={state.isAtItem && index === 0}
							aria-role="option"
						>
							<Text>Red</Text>
						</Box>
					</Box>
				))}
			</Box>
		);
	}

	const app = start(t, <Search />);
	await app.send(support + demand);
	// An update only has the nodes that changed.
	const latest = (role: string) =>
		app
			.updates()
			.flatMap(({nodes}) => nodes ?? [])
			.findLast((node: {role: string}) => node.role === role);
	const controls = async (state: Parameters<typeof update>[0]) => {
		update(state);
		await app.send('');
		return latest('combobox').controls;
	};

	const list = latest('listbox').id;
	t.assert.deepStrictEqual(latest('combobox').controls, [list]);
	const option = latest('option').id;
	t.assert.deepStrictEqual(
		await controls({isOpen: true, isAtItem: true, lists: 1}),
		[list],
	);
	t.assert.strictEqual(app.updates().at(-1)!.focus, option);
	t.assert.strictEqual(
		await controls({isOpen: true, isAtItem: false, lists: 2}),
		undefined,
	);
	t.assert.deepStrictEqual(
		await controls({isOpen: true, isAtItem: false, lists: 1}),
		[list],
	);
	t.assert.strictEqual(
		await controls({isOpen: false, isAtItem: false, lists: 1}),
		undefined,
	);
});

test('osc508 - leaves drawings out of the text', async (t: TestContext) => {
	const app = start(
		t,
		<>
			<Text>⠋ Loading</Text>
			<Text>In braille: ⠓⠑⠇⠇⠕</Text>
			<Text>⠙</Text>
			<Text>██████░░░░ 60%</Text>
			<Text>✓</Text>
		</>,
	);
	await app.send(support + demand);
	t.assert.deepStrictEqual(app.tree(), [
		{role: 'text', label: 'Loading'},
		{role: 'text', label: 'In braille: ⠓⠑⠇⠇⠕'},
		{role: 'text', label: '60%'},
		{role: 'text', label: '✓'},
	]);
});

test('osc508 - a document stays whole when parts are scrolled out of view', async (t: TestContext) => {
	const app = start(
		t,
		<Box height={2} overflow="hidden">
			<Box
				aria-role="document"
				flexDirection="column"
				flexShrink={0}
				marginTop={-1}
			>
				{['one', 'two', 'three', 'four'].map(name => (
					<Box
						key={name}
						aria-role="text"
						aria-valuetext={name}
						flexShrink={0}
						accessibilityFocused={name === 'four'}
					>
						<Box aria-hidden>
							<Text>{name}</Text>
						</Box>
					</Box>
				))}
			</Box>
		</Box>,
	);
	await app.send(support + demand);
	const {nodes, focus} = app.updates()[0]!;
	const texts = nodes!.filter(node => node.role === 'text');
	t.assert.deepStrictEqual(
		texts.map(({value, bounds}) => ({value, bounds})),
		[
			{value: 'one', bounds: undefined},
			{value: 'two', bounds: [0, 0, 5, 1]},
			{value: 'three', bounds: [0, 1, 5, 1]},
			{value: 'four', bounds: undefined},
		],
	);
	t.assert.strictEqual(focus, texts[3]!.id);
});

test('osc508 - what has the focus stays when it is scrolled out of view', async (t: TestContext) => {
	const app = start(
		t,
		<Box height={1} overflow="hidden">
			<Box flexDirection="column" flexShrink={0} marginTop={-3}>
				<Box aria-role="group" aria-label="Search" flexDirection="column">
					<Box
						accessibilityFocused
						aria-role="textbox"
						aria-label="Keywords"
						aria-valuetext="otter"
						accessibilityActions={{setValue() {}}}
					>
						<Text>otter</Text>
					</Box>
					<Box aria-role="button" aria-label="Clear">
						<Text>Clear</Text>
					</Box>
				</Box>
				<Box aria-role="status">
					<Text>3 results</Text>
				</Box>
				<Box aria-role="option" aria-state={{selected: true}}>
					<Text>Otter</Text>
				</Box>
			</Box>
		</Box>,
	);
	await app.send(support + demand);
	t.assert.deepStrictEqual(app.tree(), [
		{
			role: 'group',
			label: 'Search',
			children: [
				{
					role: 'textbox',
					label: 'Keywords',
					value: 'otter',
					actions: ['set_value'],
					isFocused: true,
				},
			],
		},
		{role: 'option', label: 'Otter', selected: true, pos: 1, size: 1},
	]);
	t.assert.strictEqual(app.find('role', 'textbox')['bounds'], undefined);
});

test('osc508 - rows scrolled out of view are counted but not sent', async (t: TestContext) => {
	const app = start(
		t,
		<Box borderStyle="single" height={4} overflow="hidden">
			<Box
				aria-role="listbox"
				flexDirection="column"
				flexShrink={0}
				marginTop={-2}
			>
				{['a', 'b', 'c', 'd', 'e'].map(name => (
					<Box key={name} aria-role="option" flexShrink={0}>
						<Text>{name}</Text>
					</Box>
				))}
			</Box>
		</Box>,
	);
	await app.send(support + demand);
	const options = app
		.updates()[0]!
		.nodes!.filter(node => node.role === 'option')
		.map(({label, pos, size, bounds}) => ({label, pos, size, bounds}));
	t.assert.deepStrictEqual(options, [
		{label: 'c', pos: 3, size: 5, bounds: [1, 1, 1, 1]},
		{label: 'd', pos: 4, size: 5, bounds: [1, 2, 1, 1]},
	]);
});

test('osc508 - the tree goes out with its frame, and only what changed', async (t: TestContext) => {
	const view = (selected: number) => (
		<>
			<KeepInput />
			{['One', 'Two', 'Three'].map((name, index) => (
				<Box
					key={name}
					aria-role="option"
					aria-state={{selected: index === selected}}
				>
					<Text>
						{name}
						{index === selected ? '!' : '.'}
					</Text>
				</Box>
			))}
		</>
	);
	const app = start(t, null);
	app.instance.rerender(view(0));
	await app.instance.waitUntilRenderFlush();
	await app.send(support + demand);
	app.instance.rerender(view(1));
	await app.instance.waitUntilRenderFlush();
	await delay(30);

	const [first, second, ...rest] = app.updates();
	t.assert.strictEqual(first!.full, true);
	t.assert.strictEqual(rest.length, 0);
	t.assert.strictEqual(second!.full, undefined);
	t.assert.deepStrictEqual(
		second!.nodes!.map(node => node['label']),
		['One.', 'Two!'],
	);
	const last = app.written().lastIndexOf('\u{1B}]508;');
	const lastFrame = app.written().lastIndexOf('Two!');
	const end = app.written().indexOf('\u{1B}[?2026l', lastFrame);
	t.assert.ok(lastFrame < last);
	t.assert.ok(last < end);
});

test('osc508 - a change that is not visible is sent too', async (t: TestContext) => {
	const view = (isBusy: boolean) => (
		<>
			<KeepInput />
			<Box aria-role="group" aria-label="Results" aria-state={{busy: isBusy}}>
				<Text>None</Text>
			</Box>
		</>
	);
	const app = start(t, null);
	app.instance.rerender(view(false));
	await app.send(support + demand);
	app.instance.rerender(view(true));
	await delay(30);
	t.assert.strictEqual(app.updates().at(-1)!.nodes![0]!['busy'], true);
});

test('osc508 - runs actions with the current props', async (t: TestContext) => {
	const calls: unknown[] = [];
	function Field() {
		const [value, setValue] = useState('a👍b');
		return (
			<Box
				aria-role="textbox"
				aria-label="Name"
				aria-valuetext={value}
				accessibilityActions={{
					click() {
						calls.push(`click ${value}`);
					},
					setValue,
					setSelection(selection) {
						calls.push(selection);
					},
				}}
			>
				<Text>{value}</Text>
			</Box>
		);
	}

	const app = start(t, <Field />);
	await app.send(support + demand);
	const {id} = app.find('role', 'textbox');
	const textAction = (name: string, payload: unknown) =>
		`\u{1B}]508;t=action:node=${id}:do=${name};${Buffer.from(JSON.stringify(payload)).toString('base64')}\u{1B}\\`;

	await app.send(textAction('set_selection', {anchor: 2, focus: 3}));
	await app.send(textAction('set_value', {value: 'new'}));
	await app.send(`\u{1B}[?508;4;0;${id};1y`);
	// Not offered, so not run.
	await app.send(`\u{1B}[?508;4;0;${id};2y`);
	t.assert.deepStrictEqual(calls, [{anchor: 3, focus: 4}, 'click new']);
	t.assert.strictEqual(app.find('role', 'textbox')['value'], 'new');
});

test('osc508 - numbers the rows and cells of a table', async (t: TestContext) => {
	const app = start(
		t,
		<Box aria-role="table" aria-rowcount={50} flexDirection="column">
			<Box aria-role="row">
				<Box aria-role="columnheader">
					<Text>Name</Text>
				</Box>
				<Box aria-role="columnheader">
					<Text>Size</Text>
				</Box>
			</Box>
			<Box aria-role="row" aria-rowindex={8}>
				<Box aria-role="cell">
					<Text>app.ts</Text>
				</Box>
				<Box aria-role="cell">
					<Text>2 KB</Text>
				</Box>
			</Box>
		</Box>,
	);
	await app.send(support + demand);

	const table = app.find('role', 'table');
	t.assert.deepStrictEqual([table['rows'], table['cols']], [50, 2]);
	const size = app.find('label', 'Size');
	t.assert.deepStrictEqual([size['row'], size['col']], [0, 1]);
	const cell = app.find('label', '2 KB');
	t.assert.deepStrictEqual([cell['row'], cell['col']], [7, 1]);
});

test('osc508 - connects elements by id, and leaves out ids that are not there', async (t: TestContext) => {
	const app = start(
		t,
		<Box flexDirection="column">
			<Box id="title">
				<Text>Files</Text>
			</Box>
			<Box aria-role="list" id="files" aria-labelledby="title" />
			<Box
				aria-role="searchbox"
				aria-label="Filter"
				aria-controls="files gone"
				aria-describedby="gone"
				aria-state={{invalid: true}}
			/>
		</Box>,
	);
	await app.send(support + demand);

	const title = app.find('label', 'Files');
	t.assert.strictEqual(title.role, 'text');
	const list = app.find('role', 'list');
	t.assert.deepStrictEqual(list['labelled_by'], [title.id]);
	const field = app.find('role', 'searchbox');
	t.assert.deepStrictEqual(field['controls'], [list.id]);
	t.assert.strictEqual(field['described_by'], undefined);
});

test('osc508 - says the step and the language, and runs custom actions', async (t: TestContext) => {
	const done: string[] = [];
	const app = start(
		t,
		<Box flexDirection="column">
			<Box
				aria-role="slider"
				aria-label="Volume"
				aria-orientation="vertical"
				aria-valuenow={10}
				accessibilityStep={5}
				accessibilityActions={{
					showContextMenu() {
						done.push('menu');
					},
				}}
				accessibilityCustomActions={[
					{
						label: 'Mute',
						onAction() {
							done.push('mute');
						},
					},
				]}
			/>
			<Text lang="fr">Bonjour</Text>
		</Box>,
	);
	await app.send(support + demand);

	const slider = app.find('role', 'slider');
	t.assert.strictEqual(slider['step'], 5);
	t.assert.strictEqual(slider['orientation'], 'vertical');
	t.assert.deepStrictEqual(slider['custom_actions'], [{id: 1, label: 'Mute'}]);
	t.assert.strictEqual(app.find('label', 'Bonjour')['lang'], 'fr');

	await app.send(`\u{1B}[?508;4;0;${slider.id};10y`);
	await app.send(`\u{1B}[?508;4;0;${slider.id};12;1y`);
	t.assert.deepStrictEqual(done, ['menu', 'mute']);
});

test('osc508 - a disabled element offers no actions', async (t: TestContext) => {
	const app = start(
		t,
		<Box
			aria-role="button"
			aria-state={{disabled: true}}
			accessibilityActions={{click() {}}}
		>
			<Text>Save</Text>
		</Box>,
	);
	await app.send(support + demand);
	t.assert.strictEqual(app.find('role', 'button')['actions'], undefined);
});

test('osc508 - says where an inline frame is, and that text above it matters', async (t: TestContext) => {
	const app = start(
		t,
		<Box flexDirection="column">
			<Text>One</Text>
			<Text>Two</Text>
		</Box>,
	);
	await app.send(support + demand);
	t.assert.deepStrictEqual(app.updates()[0]!.region, {rows: 3, cursor: 2});
	t.assert.strictEqual(app.updates()[0]!.presentation, 'replace');

	app.instance.rerender(
		<>
			<KeepInput />
			<Static items={['Done']}>{item => <Text key={item}>{item}</Text>}</Static>
			<Text>One</Text>
		</>,
	);
	await delay(30);
	const update = app.updates().at(-1)!;
	t.assert.strictEqual(update.presentation, 'supplement');
	t.assert.deepStrictEqual(update.region, {rows: 2, cursor: 1});
	t.assert.doesNotMatch(JSON.stringify(app.tree()), /Done/);
});

test('osc508 - only the rows of a tall frame that are on screen are described', async (t: TestContext) => {
	const app = start(
		t,
		<Box flexDirection="column">
			{Array.from({length: 12}, (_, index) => (
				<Text key={index}>Row {index}</Text>
			))}
		</Box>,
	);
	await app.send(support + demand);
	const [update] = app.updates();
	const rows = update!.nodes!.filter(node => node.role === 'text');
	t.assert.strictEqual(update!.region, null);
	t.assert.deepStrictEqual(
		[rows.length, rows[0]!['label'], rows[0]!['bounds']],
		[10, 'Row 2', [0, 0, 40, 1]],
	);
});

test('osc508 - lets go of the terminal while suspended and at exit', async (t: TestContext) => {
	let suspendTerminal!: ReturnType<typeof useApp>['suspendTerminal'];
	function Example() {
		({suspendTerminal} = useApp());
		return <Text>Hi</Text>;
	}

	const app = start(t, <Example />);
	await app.send(support + demand);
	const suspension = await suspendTerminal();
	const suspended = app.written();
	t.assert.strictEqual(suspended.split('\u{1B}[?2508l\u{1B}[c').length, 2);
	await suspension.resume();
	t.assert.strictEqual(app.written().split('\u{1B}[?2508h').length, 3);
	await app.send(demand);
	t.assert.strictEqual(app.updates().at(-1)!.full, true);

	app.instance.unmount();
	t.assert.strictEqual(app.written().split('\u{1B}[?2508l\u{1B}[c').length, 3);
	const last = app.written().lastIndexOf('\u{1B}]508;');
	t.assert.ok(last < app.written().lastIndexOf('\u{1B}[?2508l'));
});
