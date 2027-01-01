import {type Role} from 'osc508';

export type AriaRole = Exclude<Role, 'generic'>;

export type AriaState = {
	readonly busy?: boolean;
	readonly checked?: boolean | 'mixed';
	readonly disabled?: boolean;
	readonly expanded?: boolean;
	readonly invalid?: boolean;
	readonly multiline?: boolean;
	readonly multiselectable?: boolean;
	readonly pressed?: boolean;
	readonly readonly?: boolean;
	readonly required?: boolean;
	readonly selected?: boolean;
};

/**
What assistive technology and agents can do to an element. Do what the matching key press would.
*/
export type AccessibilityActions = {
	/**
	Activate it: press, follow or choose.
	*/
	readonly click?: () => void;

	/**
	Move the app's focus or selection to it.
	*/
	readonly focus?: () => void;

	readonly expand?: () => void;
	readonly collapse?: () => void;
	readonly increment?: () => void;
	readonly decrement?: () => void;

	/**
	Close a dialog or menu.
	*/
	readonly dismiss?: () => void;

	/**
	Scroll so that the element is on screen.
	*/
	readonly scrollIntoView?: () => void;

	/**
	Open the element's menu, as the key or the right click for it would.
	*/
	readonly showContextMenu?: () => void;

	/**
	Scroll a container up a page.
	*/
	readonly scrollUp?: () => void;

	/**
	Scroll a container down a page.
	*/
	readonly scrollDown?: () => void;

	/**
	Replace a text field's value.
	*/
	readonly setValue?: (value: string) => void;

	/**
	Move a text field's caret, or select text. Both ends are indexes into `aria-valuetext`.
	*/
	readonly setSelection?: (selection: AccessibilitySelection) => void;
};

/**
Something the app can do to an element that `AccessibilityActions` has no name for, such as archiving a message.
*/
export type AccessibilityCustomAction = {
	/**
	What it does, such as "Archive". Screen readers list these.
	*/
	readonly label: string;
	readonly onAction: () => void;
};

export type AccessibilitySelection = {
	readonly anchor: number;
	readonly focus: number;
};

/**
The accessibility props that only show up in the tree Ink sends terminals with the `osc508` option.
*/
export type TreeProps = {
	/**
	Extra detail about the element, such as a hint or a shortcut.
	*/
	readonly 'aria-description'?: string;

	/**
	Hint shown when a text field is empty.
	*/
	readonly 'aria-placeholder'?: string;

	/**
	The element's current value as text, such as what is typed in a text field. Without it, a text field or status gets the text inside it.
	*/
	readonly 'aria-valuetext'?: string;

	/**
	Which way the element runs, if that isn't the usual way for its role, such as `vertical` for a list of tabs at the side. It tells people which arrow keys to press. Sliders, tab lists, toolbars, menu bars and separators are usually horizontal, and scroll bars, list boxes, menus and trees vertical. Radio groups have no usual way.
	*/
	readonly 'aria-orientation'?: 'horizontal' | 'vertical';

	/**
	The value of a progress bar, slider, meter or spin button.
	*/
	readonly 'aria-valuenow'?: number;
	readonly 'aria-valuemin'?: number;
	readonly 'aria-valuemax'?: number;

	/**
	How much one `increment` or `decrement` changes `aria-valuenow`. ARIA has no name for it.
	*/
	readonly accessibilityStep?: number;

	/**
	The element's position in its set, from 1. Without it, options, list items and the like are counted. Only needed when the app renders part of a longer list.
	*/
	readonly 'aria-posinset'?: number;

	/**
	The size of the set the element is in, including what isn't rendered.
	*/
	readonly 'aria-setsize'?: number;

	/**
	The level of a heading, or the depth of a tree item, from 1.
	*/
	readonly 'aria-level'?: number;

	/**
	The number of rows and columns of a table or grid. Without them, the ones that are rendered are counted. Only needed when the app renders part of a longer table.
	*/
	readonly 'aria-rowcount'?: number;
	readonly 'aria-colcount'?: number;

	/**
	The row and column of a cell, or the row of a table row, from 1. Without them, the ones that are rendered are counted.
	*/
	readonly 'aria-rowindex'?: number;
	readonly 'aria-colindex'?: number;

	/**
	Names the element for `aria-controls`, `aria-describedby` and `aria-labelledby`. Use each name only once in the app.
	*/
	readonly id?: string;

	/**
	The `id` of what the element changes, such as the list that a search field filters. Several are separated by spaces.
	*/
	readonly 'aria-controls'?: string;

	/**
	The `id` of text that describes the element, such as the reason why a field is invalid. Several are separated by spaces.
	*/
	readonly 'aria-describedby'?: string;

	/**
	The `id` of text that names the element, such as a heading above a list. Several are separated by spaces.
	*/
	readonly 'aria-labelledby'?: string;

	/**
	The language of the element's text, such as `fr`, when it isn't the language of the rest.
	*/
	readonly lang?: string;

	/**
	What the element opens, such as a button that opens a menu. `expanded` in `aria-state` says whether it's open now.
	*/
	readonly 'aria-haspopup'?: 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog';

	/**
	Whether changes to the element are announced when it isn't focused. `status` is polite and `alert` assertive without it.
	*/
	readonly 'aria-live'?: 'off' | 'polite' | 'assertive';

	/**
	The user's attention is on this element. Without one in the tree, it's the selected option or list item.
	*/
	readonly accessibilityFocused?: boolean;

	/**
	The element is the current item of the text field that has `accessibilityFocused`, such as the highlighted result of a search. The field keeps the focus, so that screen readers echo what is typed in it.
	*/
	readonly accessibilityActive?: boolean;

	/**
	The field holds a secret, such as a password. Its value is never sent.
	*/
	readonly accessibilityProtected?: boolean;

	/**
	The caret of a text field, when both ends are equal, or its selection, as indexes into `aria-valuetext`.
	*/
	readonly accessibilitySelection?: AccessibilitySelection;

	/**
	What assistive technology and agents can do to the element, and what runs when they do.
	*/
	readonly accessibilityActions?: AccessibilityActions;

	/**
	What else can be done to the element, in the app's own words.
	*/
	readonly accessibilityCustomActions?: readonly AccessibilityCustomAction[];
};

export type Accessibility = {
	readonly role?: AriaRole;
	readonly state?: AriaState;
	readonly label?: string;
	readonly isHidden?: boolean;
	readonly tree?: TreeProps;
};
