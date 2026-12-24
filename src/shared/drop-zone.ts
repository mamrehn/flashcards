/** Whether a drag carries files, not a piece of selected text. */
function hasFiles({ dataTransfer }: DragEvent): boolean {
    return dataTransfer?.types.includes('Files') === true;
}

/**
 * Lets people drop files on an area.
 * @param hoverClass - while files are held over it
 */
export function acceptDroppedFiles(
    area: HTMLElement,
    hoverClass: string,
    onFiles: (files: File[]) => unknown
): void {
    const onDragOver = (event: DragEvent): void => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        area.classList.add(hoverClass);
    };
    area.addEventListener('dragenter', onDragOver);
    area.addEventListener('dragover', onDragOver);
    area.addEventListener('dragleave', ({ relatedTarget }) => {
        const isInside = relatedTarget instanceof Node && area.contains(relatedTarget);
        if (!isInside) area.classList.remove(hoverClass);
    });
    area.addEventListener('drop', (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        area.classList.remove(hoverClass);
        const files = [...(event.dataTransfer?.files ?? [])];
        if (files.length > 0) onFiles(files);
    });
}
