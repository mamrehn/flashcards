/** "Vorher fragen: Wie sicher bist du?" On, unless it was switched off. */
import { byId } from '../../shared/dom.ts';
import { browserStorage } from '../../shared/storage.ts';

const checkbox = byId('calibration-mode', HTMLInputElement);
const KEY = 'calibrationMode';

checkbox.checked = (browserStorage.read(KEY) ?? '1') === '1';
checkbox.addEventListener('change', () => {
    browserStorage.write(KEY, checkbox.checked ? '1' : '0');
});

export const asksConfidence = (): boolean => checkbox.checked;
