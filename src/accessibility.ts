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
	The value of a progress bar, slider, meter or spin button.
	*/
	readonly 'aria-valuenow'?: number;
	readonly 'aria-valuemin'?: number;
	readonly 'aria-valuemax'?: number;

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
};

export type Accessibility = {
	readonly role?: AriaRole;
	readonly state?: AriaState;
	readonly label?: string;
	readonly isHidden?: boolean;
	readonly tree?: TreeProps;
};
