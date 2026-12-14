// Help and Support open over any window without closing it.
//
// Staff report a problem from the screen that has it, with a screenshot of
// that screen. So pressing Help, typing in the Help or Support panel, or
// marking up a screenshot must not close an open form, dialog or side panel,
// and Escape there closes Help or Support, not the window underneath.
//
// Every shared window (src/components/ui/dialog.tsx, sheet.tsx,
// alert-dialog.tsx) passes its handlers through keepOpenForHelp.

/** The Help and Support controls and panels carry one of these attributes. */
export const HELP_UI_SELECTOR = '[data-support-widget], [data-help-ui]';

export const isHelpUi = (target: EventTarget | null | undefined): boolean =>
  typeof Element !== 'undefined' && target instanceof Element && !!target.closest(HELP_UI_SELECTOR);

let supportInUse = false;
if (typeof window !== 'undefined') {
  window.addEventListener('support-in-use', (e) => {
    supportInUse = !!(e as CustomEvent<boolean>).detail;
  });
}

/** Radix's outside events: cancelable, aimed at what was pressed or focused. */
type OutsideEvent = { target: EventTarget | null; preventDefault: () => void };
type OutsideHandler<E> = ((e: E) => void) | undefined;

interface OutsideHandlers {
  onInteractOutside?: OutsideHandler<never>;
  onPointerDownOutside?: OutsideHandler<never>;
  onFocusOutside?: OutsideHandler<never>;
  onEscapeKeyDown?: (e: KeyboardEvent) => void;
}

/** A window's own handlers, with Help and Support never closing it. */
export function keepOpenForHelp<P extends OutsideHandlers>(props: P): P {
  const guard = (own?: (e: never) => void) => (e: OutsideEvent) => {
    if (isHelpUi(e.target)) {
      e.preventDefault();
      return;
    }
    own?.(e as never);
  };
  return {
    ...props,
    onInteractOutside: guard(props.onInteractOutside),
    onPointerDownOutside: guard(props.onPointerDownOutside),
    onFocusOutside: guard(props.onFocusOutside),
    onEscapeKeyDown: (e: KeyboardEvent) => {
      if (supportInUse || isHelpUi(e.target) || isHelpUi(document.activeElement)) {
        e.preventDefault();
        return;
      }
      props.onEscapeKeyDown?.(e);
    },
  };
}
