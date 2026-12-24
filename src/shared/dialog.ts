/** Themed dialogs in place of the browser's blocking confirm() and prompt(). */
import { make } from './dom.ts';

interface DialogTexts {
    readonly confirmText?: string;
    readonly cancelText?: string;
    /** Shows the confirm button as destructive. */
    readonly danger?: boolean;
}

interface PromptOptions extends DialogTexts {
    readonly maxLength?: number;
}

interface Dialog extends DialogTexts {
    readonly message: string;
    /** For a prompt: the field between the message and the buttons. */
    readonly input?: HTMLInputElement;
}

/** Keeps Tab inside the dialog. */
function trapTab(event: KeyboardEvent, controls: readonly HTMLElement[]): void {
    const ends = [controls.at(0), controls.at(-1)];
    const [target, edge] = event.shiftKey ? ends.toReversed() : ends;
    if (!edge?.matches(':focus')) return;
    event.preventDefault();
    target?.focus();
}

/**
 * Opens a modal dialog and resolves with whether it was confirmed. Esc and a
 * tap beside it cancel; Enter confirms from the input or the focused button;
 * the focus is trapped while it is open and goes back afterwards.
 */
function openDialog({
    message,
    input,
    confirmText = 'OK',
    cancelText = 'Abbrechen',
    danger = false,
}: Dialog): Promise<boolean> {
    const previouslyFocused = document.activeElement;
    const previousOverflow = document.body.style.overflow;

    const text = make('p', 'ui-modal-message', message);
    text.id = `ui-modal-msg-${Date.now()}`;
    const cancel = make('button', 'ui-modal-btn ui-modal-cancel', cancelText);
    cancel.type = 'button';
    const confirm = make('button', 'ui-modal-btn ui-modal-confirm', confirmText);
    confirm.type = 'button';
    confirm.classList.toggle('ui-modal-danger', danger);

    const modal = make('div', 'ui-modal', text, ...(input ? [input] : []));
    modal.append(make('div', 'ui-modal-actions', cancel, confirm));
    modal.setAttribute('role', input ? 'dialog' : 'alertdialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', text.id);
    const backdrop = make('div', 'ui-modal-backdrop', modal);
    document.body.append(backdrop);
    document.body.style.overflow = 'hidden';

    return new Promise((resolve) => {
        const open = new AbortController();
        const close = (isConfirmed: boolean): void => {
            open.abort();
            document.body.style.overflow = previousOverflow;
            backdrop.remove();
            if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
            resolve(isConfirmed);
        };
        const onKeydown = (event: KeyboardEvent): void => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close(false);
            } else if (event.key === 'Enter' && input && document.activeElement === input) {
                // Buttons handle their own Enter natively; only the input needs it.
                event.preventDefault();
                close(true);
            } else if (event.key === 'Tab') {
                trapTab(event, input ? [input, cancel, confirm] : [cancel, confirm]);
            }
        };
        const { signal } = open;
        cancel.addEventListener('click', () => close(false), { signal });
        confirm.addEventListener('click', () => close(true), { signal });
        backdrop.addEventListener(
            'mousedown',
            ({ target }) => {
                if (target === backdrop) close(false);
            },
            { signal }
        );
        document.addEventListener('keydown', onKeydown, { capture: true, signal });

        (input ?? confirm).focus();
        input?.select();
    });
}

/** Asks for a yes or no. */
export function uiConfirm(message: string, texts: DialogTexts = {}): Promise<boolean> {
    return openDialog({ ...texts, message });
}

/** Asks for a line of text; null when it was cancelled. */
export async function uiPrompt(
    message: string,
    defaultValue = '',
    { maxLength, ...texts }: PromptOptions = {}
): Promise<string | null> {
    const input = make('input', 'ui-modal-input');
    input.type = 'text';
    input.value = defaultValue;
    input.setAttribute('aria-label', message);
    if (maxLength !== undefined) input.maxLength = maxLength;
    return (await openDialog({ ...texts, message, input })) ? input.value : null;
}
