/**
 * The explanations in a deck, as they are shown beside the options.
 *
 * @pure
 */

/**
 * The sign beside an option already says right or wrong, so a leading "Falsch:"
 * or "Richtig:" of the deck's text is left out.
 */
export function plainExplanation(text: string): string {
    const plain = text.replace(/^(?:richtig|falsch)\s*[:–-]\s*/i, '');
    // Code keeps its case: "print() zeigt …".
    return /^[_a-z]\w*[(.=[]/.test(plain) ? plain : plain.charAt(0).toUpperCase() + plain.slice(1);
}
