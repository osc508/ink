import React, {forwardRef, use, type PropsWithChildren} from 'react';
import {type Except} from 'type-fest';
import {type Styles} from '../styles.js';
import {type DOMElement} from '../dom.js';
import {
	type AriaRole,
	type AriaState,
	type TreeProps,
} from '../accessibility.js';
import {AccessibilityContext} from './AccessibilityContext.js';
import {BackgroundContext} from './BackgroundContext.js';

export type Props = Except<Styles, 'textWrap'> & {
	/**
	A label for the element for screen readers.
	*/
	readonly 'aria-label'?: string;

	/**
	Hide the element from screen readers.
	*/
	readonly 'aria-hidden'?: boolean;

	/**
	The role of the element.
	*/
	readonly 'aria-role'?: AriaRole;

	/**
	The state of the element.
	*/
	readonly 'aria-state'?: AriaState;
} & TreeProps;

/**
`<Box>` is an essential Ink component to build your layout. It's like `<div style="display: flex">` in the browser.
*/
// eslint-disable-next-line @eslint-react/no-forward-ref -- Removing `forwardRef` changes the public component type of `Box`.
const Box = forwardRef<DOMElement, PropsWithChildren<Props>>(
	(
		{
			children,
			backgroundColor,
			flexWrap = 'nowrap',
			flexDirection = 'row',
			'aria-label': ariaLabel,
			'aria-hidden': ariaHidden,
			'aria-role': role,
			'aria-state': ariaState,
			'aria-description': ariaDescription,
			'aria-placeholder': ariaPlaceholder,
			'aria-valuetext': ariaValueText,
			'aria-valuenow': ariaValueNow,
			'aria-valuemin': ariaValueMin,
			'aria-valuemax': ariaValueMax,
			'aria-posinset': ariaPosInSet,
			'aria-setsize': ariaSetSize,
			'aria-level': ariaLevel,
			'aria-rowcount': ariaRowCount,
			'aria-colcount': ariaColCount,
			'aria-rowindex': ariaRowIndex,
			'aria-colindex': ariaColIndex,
			'aria-orientation': ariaOrientation,
			'aria-controls': ariaControls,
			'aria-describedby': ariaDescribedBy,
			'aria-labelledby': ariaLabelledBy,
			id,
			lang,
			'aria-haspopup': ariaHasPopup,
			'aria-live': ariaLive,
			accessibilityFocused,
			accessibilityActive,
			accessibilityProtected,
			accessibilitySelection,
			accessibilityActions,
			accessibilityCustomActions,
			accessibilityStep,
			...style
		},
		ref,
	) => {
		const {isScreenReaderEnabled} = use(AccessibilityContext);
		const inheritedBackgroundColor = use(BackgroundContext);
		if (isScreenReaderEnabled && ariaHidden) {
			return null;
		}

		const effectiveBackgroundColor =
			// eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing, @typescript-eslint/strict-boolean-expressions -- Empty background colors inherit from the parent too.
			backgroundColor || inheritedBackgroundColor;

		const boxElement = (
			<ink-box
				ref={ref}
				style={{
					flexWrap,
					flexDirection,
					flexGrow: 0,
					flexShrink: 1,
					...style,
					backgroundColor,
					overflowX: style.overflowX ?? style.overflow ?? 'visible',
					overflowY: style.overflowY ?? style.overflow ?? 'visible',
				}}
				internal_accessibility={{
					role,
					state: ariaState,
					label: ariaLabel,
					isHidden: ariaHidden,
					tree: {
						'aria-description': ariaDescription,
						'aria-placeholder': ariaPlaceholder,
						'aria-valuetext': ariaValueText,
						'aria-valuenow': ariaValueNow,
						'aria-valuemin': ariaValueMin,
						'aria-valuemax': ariaValueMax,
						'aria-posinset': ariaPosInSet,
						'aria-setsize': ariaSetSize,
						'aria-level': ariaLevel,
						'aria-rowcount': ariaRowCount,
						'aria-colcount': ariaColCount,
						'aria-rowindex': ariaRowIndex,
						'aria-colindex': ariaColIndex,
						'aria-orientation': ariaOrientation,
						'aria-controls': ariaControls,
						'aria-describedby': ariaDescribedBy,
						'aria-labelledby': ariaLabelledBy,
						id,
						lang,
						'aria-haspopup': ariaHasPopup,
						'aria-live': ariaLive,
						accessibilityFocused,
						accessibilityActive,
						accessibilityProtected,
						accessibilitySelection,
						accessibilityActions,
						accessibilityCustomActions,
						accessibilityStep,
					},
				}}
			>
				{isScreenReaderEnabled && Boolean(ariaLabel) ? (
					<ink-text>{ariaLabel}</ink-text>
				) : (
					children
				)}
			</ink-box>
		);

		// Provide this Box's background color or its inherited color to children via context
		return (
			<BackgroundContext value={effectiveBackgroundColor}>
				{boxElement}
			</BackgroundContext>
		);
	},
);

Box.displayName = 'Box';

export default Box;
