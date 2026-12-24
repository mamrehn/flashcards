/** "Fortschritt": what was reached, and the cards behind it. */
import { byId, onClick, setHidden } from '../../shared/dom.ts';

const elements = {
    overview: byId('hub-overview', HTMLElement),
    manage: byId('hub-manage', HTMLElement),
    overviewTab: byId('hub-tab-overview', HTMLButtonElement),
    manageTab: byId('hub-tab-manage', HTMLButtonElement),
};

export type HubTab = 'overview' | 'manage';

/** Either side of the hub draws itself anew whenever it is opened. */
export type HubPages = Readonly<Record<HubTab, { show: () => void }>>;

export class Hub {
    readonly #pages: HubPages;

    constructor(pages: HubPages) {
        this.#pages = pages;
        onClick(elements.overviewTab, () => {
            this.open('overview');
        });
        onClick(elements.manageTab, () => {
            this.open('manage');
        });
    }

    open(tab: HubTab): void {
        const isManage = tab === 'manage';
        setHidden(elements.overview, isManage);
        setHidden(elements.manage, !isManage);
        for (const [button, isActive] of [
            [elements.overviewTab, !isManage],
            [elements.manageTab, isManage],
        ] as const) {
            button.classList.toggle('active', isActive);
            button.setAttribute('aria-selected', String(isActive));
        }
        this.#pages[tab].show();
    }
}
