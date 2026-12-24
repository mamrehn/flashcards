/** The ways to bring a file in, and the backup to take home. */
import { byId, isHidden, onClick, setHidden } from '../../shared/dom.ts';
import { downloadText } from '../../shared/download.ts';
import { acceptDroppedFiles } from '../../shared/drop-zone.ts';
import { throttled } from '../../shared/throttled.ts';
import { showMessage } from '../messages.ts';
import type { StudyData } from '../study-data.ts';
import { makeBackup } from './backup.ts';

const elements = {
    input: byId('file-input', HTMLInputElement),
    dropZone: byId('drop-zone', HTMLElement),
    /** Takes dropped files everywhere: with decks saved, the drop zone is gone. */
    area: byId('file-input-container', HTMLElement),
    import: byId('import-file-btn', HTMLButtonElement),
    restore: byId('import-backup-btn', HTMLButtonElement),
    export: byId('export-backup-btn', HTMLButtonElement),
    sampleToggle: byId('json-toggle', HTMLButtonElement),
    sample: byId('sample-json', HTMLElement),
};

const EXPORT_THROTTLE_MS = 500;

function saveBackup(data: StudyData): void {
    const { name, content } = makeBackup(data);
    downloadText(name, 'application/json', content);
    const { decks, progress } = data;
    showMessage(`Backup exportiert: ${decks.names.length} Decks, ${progress.size} SR-Einträge.`);
}

function toggleSample(): void {
    const shouldOpen = isHidden(elements.sample);
    setHidden(elements.sample, !shouldOpen);
    elements.sampleToggle.setAttribute('aria-expanded', String(shouldOpen));
    if (shouldOpen) elements.sample.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

export function setUpFileControls(data: StudyData, onFiles: (files: File[]) => unknown): void {
    const { input, dropZone } = elements;
    const chooseFile = (): void => {
        input.click();
    };
    input.addEventListener('change', () => {
        const files = [...(input.files ?? [])];
        // So the same file can be chosen again.
        input.value = '';
        onFiles(files);
    });
    acceptDroppedFiles(elements.area, 'is-dragging', onFiles);

    // A backup and a deck are told apart by what is in them.
    for (const button of [dropZone, elements.import, elements.restore]) onClick(button, chooseFile);
    dropZone.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        chooseFile();
    });
    const exportBackup = throttled(() => {
        saveBackup(data);
    }, EXPORT_THROTTLE_MS);
    onClick(elements.export, exportBackup);
    onClick(elements.sampleToggle, toggleSample);
}
