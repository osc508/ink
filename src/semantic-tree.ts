import Yoga from 'yoga-layout';
import {
	codePointOffset,
	oneLine,
	splitText,
	stringIndex,
	type Action,
	type Bounds,
	type Element,
	type Role,
} from 'osc508';
import squashTextNodes from './squash-text-nodes.js';
import {normalizeContentOffset} from './render-node-to-output.js';
import {type DOMElement, type DOMNode} from './dom.js';
import {type AccessibilityActions, type TreeProps} from './accessibility.js';

/**
A rectangle of cells, from its top left corner up to but not including the bottom right one.
*/
type Rect = {
	readonly x1: number;
	readonly y1: number;
	readonly x2: number;
	readonly y2: number;
};

type ActionName = NonNullable<Element['actions']>[number];

export type SemanticTree = {
	readonly root: Element;
	readonly focus: string | undefined;
};

const actionNames: Record<keyof AccessibilityActions, ActionName> = {
	click: 'click',
	focus: 'focus',
	expand: 'expand',
	collapse: 'collapse',
	increment: 'increment',
	decrement: 'decrement',
	dismiss: 'dismiss',
	scrollIntoView: 'scroll_into_view',
	showContextMenu: 'show_context_menu',
	scrollUp: 'scroll_up',
	scrollDown: 'scroll_down',
	setValue: 'set_value',
	setSelection: 'set_selection',
};

// Without a label, these are named after the text in them, as in ARIA.
const rolesNamedByContent = new Set<Role>([
	'button',
	'cell',
	'checkbox',
	'columnheader',
	'gridcell',
	'heading',
	'link',
	'listitem',
	'menuitem',
	'menuitemcheckbox',
	'menuitemradio',
	'option',
	'radio',
	'rowheader',
	'switch',
	'tab',
	'text',
	'tooltip',
	'treeitem',
]);

// Without `aria-valuetext`, the text in these is their value.
const rolesValuedByContent = new Set<Role>([
	'alert',
	'combobox',
	'searchbox',
	'status',
	'textbox',
	'timer',
]);

const rolesInSets = new Set<Role>([
	'listitem',
	'menuitem',
	'menuitemcheckbox',
	'menuitemradio',
	'option',
	'radio',
	'tab',
	'treeitem',
]);

const cellRoles = new Set<Role>([
	'cell',
	'columnheader',
	'gridcell',
	'rowheader',
]);

const textFieldRoles = new Set<Role>(['combobox', 'searchbox', 'textbox']);

const listRoles = new Set<Role>(['grid', 'list', 'listbox', 'menu', 'tree']);

// Geometric shapes, which draw arrows and bullets. The library takes out box drawing and spinners itself.
const shapesRegex = /[\u{25A0}-\u{25FF}]+/gu;

const keys = new WeakMap<DOMNode, string>();
let nextKey = 1;

// React keeps a component's node for as long as the component is mounted, so the node is what makes an element the same one from frame to frame.
const getKey = (node: DOMNode): string => {
	let key = keys.get(node);
	if (key === undefined) {
		key = String(nextKey++);
		keys.set(node, key);
	}

	return key;
};

const intersect = (first: Rect, second: Rect): Rect => ({
	x1: Math.max(first.x1, second.x1),
	y1: Math.max(first.y1, second.y1),
	x2: Math.min(first.x2, second.x2),
	y2: Math.min(first.y2, second.y2),
});

const isEmpty = ({x1, y1, x2, y2}: Rect): boolean => !(x1 < x2 && y1 < y2);

const toBounds = ({x1, y1, x2, y2}: Rect): Bounds => ({
	col: x1,
	row: y1,
	cols: x2 - x1,
	rows: y2 - y1,
});

// ARIA counts rows and columns from 1, and OSC 508 from 0.
const fromZero = (index: number | undefined): number | undefined =>
	index === undefined ? undefined : index - 1;

const isPlainText = (element: Element): boolean =>
	element.role === 'text' && element.actions === undefined;

/**
Let the text field that has the focus name the current item, and the list it is in.
*/
const setActive = (
	root: Element,
	focus: string | undefined,
	active: string | undefined,
): void => {
	let field: Element | undefined;
	let isShown = false;
	let list: string | undefined;

	const visit = (element: Element, innermostList: string | undefined): void => {
		if (element.key === focus && textFieldRoles.has(element.role)) {
			field = element;
		}

		if (element.key === active) {
			isShown = true;
			list = innermostList;
		}

		const nextList = listRoles.has(element.role) ? element.key : innermostList;
		for (const child of element.children ?? []) {
			visit(child, nextList);
		}
	};

	visit(root, undefined);

	if (field === undefined || !isShown) {
		return;
	}

	field.activeDescendant = active;
	field.controls = list === undefined ? field.controls : [list];
};

/**
Let an open combobox name its list, also while none of the items is current. With several lists in the app, there's no telling which one it is.
*/
const setControls = (root: Element): void => {
	const comboboxes: Element[] = [];
	const lists: string[] = [];

	const visit = (element: Element): void => {
		if (element.role === 'combobox' && element.expanded === true) {
			comboboxes.push(element);
		}

		if (listRoles.has(element.role) && element.key !== undefined) {
			lists.push(element.key);
			// A list inside another one is a part of it.
			return;
		}

		for (const child of element.children ?? []) {
			visit(child);
		}
	};

	visit(root);

	if (comboboxes.length === 1 && lists.length === 1) {
		comboboxes[0]!.controls ??= lists;
	}
};

/**
Turn the `id`s in `aria-controls`, `aria-describedby` and `aria-labelledby` into keys. An `id` that isn't in the tree, because what it names is off screen or not rendered, is left out.
*/
const setRelations = (
	root: Element,
	related: ReadonlyMap<string, TreeProps>,
): void => {
	const elements: Element[] = [];
	const keysById = new Map<string, string>();
	const visit = (element: Element): void => {
		elements.push(element);
		const id = related.get(element.key ?? '')?.id;
		if (id !== undefined && element.key !== undefined) {
			keysById.set(id, element.key);
		}

		for (const child of element.children ?? []) {
			visit(child);
		}
	};

	visit(root);

	const resolve = (ids: string | undefined): string[] | undefined => {
		const found = (ids ?? '')
			.split(/\s+/u)
			.map(id => keysById.get(id))
			.filter(key => key !== undefined);
		return found.length > 0 ? found : undefined;
	};

	for (const element of elements) {
		const props = related.get(element.key ?? '');
		element.controls ??= resolve(props?.['aria-controls']);
		element.describedBy = resolve(props?.['aria-describedby']);
		element.labelledBy = resolve(props?.['aria-labelledby']);
	}
};

/**
Number the cells of a row, and return how many columns it takes.
*/
const numberRow = (row: Element, children: readonly Element[]): number => {
	let cols = 0;
	for (const cell of children) {
		if (!cellRoles.has(cell.role)) {
			continue;
		}

		cell.row ??= row.row;
		cell.col ??= cols;
		cols = cell.col + 1;
	}

	return cols;
};

/**
Number the rows and cells of a table that don't say where they are, and count them if the table doesn't say how many there are.

`allChildren` has the children of an element with the ones that are scrolled out of view, which count too.
*/
const numberCells = (
	table: Element,
	allChildren: WeakMap<Element, readonly Element[]>,
): void => {
	const rows = (allChildren.get(table) ?? []).flatMap(child =>
		child.role === 'rowgroup' ? (allChildren.get(child) ?? []) : [child],
	);
	let rowCount = 0;
	let colCount = 0;
	for (const row of rows) {
		if (row.role !== 'row') {
			continue;
		}

		row.row ??= rowCount;
		rowCount = row.row + 1;
		colCount = Math.max(colCount, numberRow(row, allChildren.get(row) ?? []));
	}

	if (rowCount === 0) {
		return;
	}

	table.rows ??= rowCount;
	table.cols ??= colCount;
};

/**
Runs what the app does for an action. The props may have changed since the tree was built, so it uses the current ones.
*/
const act = (node: DOMElement, action: Action) => {
	const tree = node.internal_accessibility?.tree;
	const actions = tree?.accessibilityActions;
	switch (action.name) {
		case 'set_value': {
			actions?.setValue?.(action.value ?? String(action.num ?? ''));
			break;
		}

		case 'set_selection': {
			const value = tree?.['aria-valuetext'] ?? '';
			actions?.setSelection?.({
				anchor: stringIndex(value, action.selection.anchor),
				focus: stringIndex(value, action.selection.focus),
			});
			break;
		}

		case 'scroll_up': {
			actions?.scrollUp?.();
			break;
		}

		case 'scroll_down': {
			actions?.scrollDown?.();
			break;
		}

		case 'click':
		case 'focus':
		case 'expand':
		case 'collapse':
		case 'increment':
		case 'decrement':
		case 'dismiss': {
			actions?.[action.name]?.();
			break;
		}

		case 'scroll_into_view': {
			actions?.scrollIntoView?.();
			break;
		}

		case 'show_context_menu': {
			actions?.showContextMenu?.();
			break;
		}

		case 'custom': {
			tree?.accessibilityCustomActions?.[action.customId - 1]?.onAction();
			break;
		}
	}
};

/**
Describe what the app shows as a tree of controls, from the `aria-*` props, the text and the layout.

`viewport` is the part of the layout that is on screen. Bounds are relative to its top left corner.
*/
export const buildSemanticTree = (
	rootNode: DOMElement,
	name: string,
	viewport: Rect,
): SemanticTree => {
	const offscreen = new WeakSet<Element>();
	const allChildren = new WeakMap<Element, readonly Element[]>();
	const related = new Map<string, TreeProps>();
	let documentDepth = 0;
	let focus: string | undefined;
	let selected: string | undefined;
	let active: string | undefined;

	const place = (rect: Rect): Bounds | undefined => {
		const visible = intersect(rect, viewport);
		return isEmpty(visible)
			? undefined
			: toBounds({
					x1: visible.x1 - viewport.x1,
					y1: visible.y1 - viewport.y1,
					x2: visible.x2 - viewport.x1,
					y2: visible.y2 - viewport.y1,
				});
	};

	const visitText = (node: DOMElement, rect: Rect): Element[] => {
		const label = node.internal_accessibility?.label;
		const text = oneLine(
			label ?? squashTextNodes(node).replaceAll(shapesRegex, ' '),
		);

		if (text === '') {
			return [];
		}

		const bounds = place(rect);
		if (bounds === undefined) {
			return [];
		}

		const key = getKey(node);
		const lang = node.internal_accessibility?.tree?.lang;
		return splitText(text).map((part, index) => ({
			key: index === 0 ? key : `${key}/${index}`,
			role: 'text',
			label: part,
			lang,
			bounds,
		}));
	};

	// Elements that are scrolled out of view are only there to be counted.
	const countAndDropOffscreen = (elements: Element[]): Element[] => {
		const sizes = new Map<Role, number>();
		const positions = new Map<Element, number>();
		for (const element of elements) {
			if (!rolesInSets.has(element.role)) {
				continue;
			}

			const position = (sizes.get(element.role) ?? 0) + 1;
			sizes.set(element.role, position);
			positions.set(element, position);
		}

		return elements
			.filter(element => !offscreen.has(element))
			.map(element =>
				positions.has(element)
					? {
							...element,
							pos: element.pos ?? positions.get(element),
							size: element.size ?? sizes.get(element.role),
						}
					: element,
			);
	};

	const visit = (
		node: DOMNode,
		offsetX: number,
		offsetY: number,
		clip: Rect,
	): Element[] => {
		const {yogaNode} = node;
		if (
			!yogaNode ||
			node.nodeName === '#text' ||
			node.internal_static === true ||
			node.internal_accessibility?.isHidden === true ||
			yogaNode.getDisplay() === Yoga.DISPLAY_NONE
		) {
			return [];
		}

		// The same sums as in `renderNodeToOutput`.
		const x = offsetX + yogaNode.getComputedLeft();
		const y = offsetY + yogaNode.getComputedTop();
		const rect = {
			x1: x,
			y1: y,
			x2: x + yogaNode.getComputedWidth(),
			y2: y + yogaNode.getComputedHeight(),
		};
		const visibleRect = intersect(rect, clip);

		if (node.nodeName === 'ink-text') {
			return visitText(node, visibleRect);
		}

		const {style} = node;
		const isClippedX = (style.overflowX ?? style.overflow) === 'hidden';
		const isClippedY = (style.overflowY ?? style.overflow) === 'hidden';
		const innerClip = intersect(clip, {
			x1: isClippedX
				? x + yogaNode.getComputedBorder(Yoga.EDGE_LEFT)
				: -Infinity,
			y1: isClippedY
				? y + yogaNode.getComputedBorder(Yoga.EDGE_TOP)
				: -Infinity,
			x2: isClippedX
				? rect.x2 - yogaNode.getComputedBorder(Yoga.EDGE_RIGHT)
				: Infinity,
			y2: isClippedY
				? rect.y2 - yogaNode.getComputedBorder(Yoga.EDGE_BOTTOM)
				: Infinity,
		});

		const isReversed =
			style.flexDirection === 'row-reverse' ||
			style.flexDirection === 'column-reverse';
		const {
			role,
			state = {},
			label,
			tree = {},
		} = node.internal_accessibility ?? {};
		const focusBefore = focus;
		const isDocument = role === 'document';
		documentDepth += isDocument ? 1 : 0;
		const children = (
			isReversed ? [...node.childNodes].reverse() : node.childNodes
		).flatMap(child =>
			visit(
				child,
				x - normalizeContentOffset(style.contentOffsetX),
				y - normalizeContentOffset(style.contentOffsetY),
				innerClip,
			),
		);
		documentDepth -= isDocument ? 1 : 0;

		const actions = Object.entries(
			state.disabled === true ? {} : (tree.accessibilityActions ?? {}),
		)
			.filter(([, handler]) => handler !== undefined)
			.map(([action]) => actionNames[action as keyof AccessibilityActions]);
		const customActions =
			state.disabled === true ? [] : (tree.accessibilityCustomActions ?? []);

		// Boxes that are only there for the layout are not part of the tree.
		if (
			role === undefined &&
			label === undefined &&
			tree['aria-live'] === undefined &&
			tree.accessibilityFocused !== true &&
			tree.accessibilityActive !== true &&
			tree.id === undefined &&
			actions.length === 0 &&
			customActions.length === 0
		) {
			return children;
		}

		const key = getKey(node);
		const isLabelled = label !== undefined && label !== '';
		const text = children
			.filter(child => isPlainText(child))
			.map(child => child.label)
			.join(' ');
		const controls = children.filter(child => !isPlainText(child));
		const effectiveRole: Role =
			role ??
			((isLabelled || (text !== '' && tree.id !== undefined)) &&
			controls.length === 0
				? 'text'
				: 'group');
		const isNamedByContent = rolesNamedByContent.has(effectiveRole);
		const isValuedByContent = rolesValuedByContent.has(effectiveRole);
		const isProtected = tree.accessibilityProtected === true;
		const value =
			tree['aria-valuetext'] ??
			(isValuedByContent && !isProtected && text !== '' ? text : undefined);
		const selection = tree.accessibilitySelection;

		const ownChildren =
			isNamedByContent || isValuedByContent ? controls : children;
		const element: Element = {
			key,
			role: effectiveRole,
			label: label ?? (isNamedByContent && text !== '' ? text : undefined),
			value,
			description: tree['aria-description'],
			placeholder: tree['aria-placeholder'],
			lang: tree.lang,
			busy: state.busy,
			checked: state.checked,
			disabled: state.disabled,
			expanded: state.expanded,
			invalid: state.invalid,
			multiline: state.multiline,
			multiselectable: state.multiselectable,
			pressed: state.pressed,
			readonly: state.readonly,
			required: state.required,
			selected: state.selected,
			secret: isProtected,
			num: tree['aria-valuenow'],
			min: tree['aria-valuemin'],
			max: tree['aria-valuemax'],
			step: tree.accessibilityStep,
			pos: tree['aria-posinset'],
			size: tree['aria-setsize'],
			level: tree['aria-level'],
			rows: tree['aria-rowcount'],
			cols: tree['aria-colcount'],
			row: fromZero(tree['aria-rowindex']),
			col: fromZero(tree['aria-colindex']),
			orientation: tree['aria-orientation'],
			hasPopup: tree['aria-haspopup'],
			live: tree['aria-live'],
			actions: actions.length > 0 ? actions : undefined,
			customActions:
				customActions.length > 0
					? customActions.map((action, index) => ({
							id: index + 1,
							label: action.label,
						}))
					: undefined,
			onAction(action) {
				act(node, action);
			},
			selection:
				selection && value !== undefined
					? {
							anchor: codePointOffset(value, selection.anchor),
							focus: codePointOffset(value, selection.focus),
						}
					: undefined,
			bounds: place(visibleRect),
			// The text of these is already in their name or value.
			children: countAndDropOffscreen(ownChildren),
		};
		allChildren.set(element, ownChildren);
		if (effectiveRole === 'table' || effectiveRole === 'grid') {
			numberCells(element, allChildren);
		}

		related.set(key, tree);

		// Empty boxes, such as a status with nothing to say yet, are not off screen.
		// A document is there to be read from start to end, so all of it stays.
		// So does what has the focus, and what it is in, because typing still goes there.
		const hasFocus =
			tree.accessibilityFocused === true || focus !== focusBefore;
		if (
			documentDepth === 0 &&
			!hasFocus &&
			!isEmpty(rect) &&
			isEmpty(visibleRect)
		) {
			offscreen.add(element);
			return [element];
		}

		if (tree.accessibilityFocused === true) {
			focus = key;
		}

		if (tree.accessibilityActive === true) {
			active = key;
		}

		if (state.selected === true && rolesInSets.has(effectiveRole)) {
			selected ??= key;
		}

		return [element];
	};

	const children = countAndDropOffscreen(visit(rootNode, 0, 0, viewport));
	const root: Element = {key: 'root', role: 'group', label: name, children};
	if (active !== undefined) {
		setActive(root, focus, active);
	}

	setRelations(root, related);
	setControls(root);

	return {
		root,
		focus: focus ?? selected,
	};
};
