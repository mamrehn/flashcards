/** Builds the own figure: the jobs in a ring around it, the person below. */
import { byId, make, makeButton } from '../../shared/dom.ts';
import { isPlainObject, parseJson } from '../../shared/json.ts';
import {
    type Avatar,
    avatarEmoji,
    DEFAULT_AVATAR,
    type FigurePart,
    JOBS,
    parseAvatar,
    PEOPLE,
} from '../avatar.ts';
import { replayAnimation } from '../pieces.ts';

const elements = {
    figure: byId('lobby-avatar-base', HTMLElement),
    people: byId('lobby-avatar-base-picker', HTMLElement),
    jobs: byId('lobby-avatar-accessories', HTMLElement),
};

const KEY = 'quiz_lobby_avatar_v2';

const isPartOf = (parts: readonly FigurePart[], id: unknown): id is string =>
    parts.some((part) => part.id === id);

function loadAvatar(): Avatar {
    try {
        const saved = parseJson(localStorage.getItem(KEY) ?? '');
        if (!isPlainObject(saved) || !isPartOf(PEOPLE, saved['base'])) return DEFAULT_AVATAR;
        const { base, accessory } = saved;
        return { person: base, job: isPartOf(JOBS, accessory) ? accessory : null };
    } catch {
        return DEFAULT_AVATAR; // private mode
    }
}

function saveAvatar({ person, job }: Avatar): void {
    try {
        localStorage.setItem(KEY, JSON.stringify({ base: person, accessory: job }));
    } catch {
        /* private mode */
    }
}

/** A button for one part, and what it stands for. */
interface Option {
    readonly id: string;
    readonly button: HTMLButtonElement;
}

function partOption(
    { id }: FigurePart,
    className: string,
    content: readonly (Node | string)[],
    onPick: () => void
): Option {
    const button = makeButton(className, content, onPick);
    button.setAttribute('role', 'radio');
    return { id, button };
}

function mark(options: readonly Option[], chosen: string | null): void {
    for (const { id, button } of options) {
        const isChosen = id === chosen;
        button.classList.toggle('selected', isChosen);
        button.setAttribute('aria-checked', String(isChosen));
    }
}

export class AvatarBuilder {
    readonly #onChange: (avatar: string) => void;
    readonly #people: readonly Option[];
    readonly #jobs: readonly Option[];
    #avatar = loadAvatar();

    /** @param onChange - with the new figure, after a choice of the player */
    constructor(onChange: (avatar: string) => void) {
        this.#onChange = onChange;
        this.#people = PEOPLE.map((person) => {
            const figure = make('span', '', person.emoji);
            figure.setAttribute('aria-hidden', 'true');
            return partOption(person, 'avatar-base-option', [figure, person.label], () =>
                this.#choose({ ...this.#avatar, person: person.id })
            );
        });
        this.#jobs = JOBS.map((job) =>
            // The same one again takes it off.
            partOption(job, 'avatar-accessory-tile', [job.emoji], () =>
                this.#choose({ ...this.#avatar, job: this.#avatar.job === job.id ? null : job.id })
            )
        );
        for (const [index, { button }] of this.#jobs.entries()) {
            const label = JOBS[index]?.label ?? '';
            button.title = label;
            button.setAttribute('aria-label', label);
            button.style.setProperty('--angle', `${(index * 360) / JOBS.length - 90}deg`);
        }
        elements.people.replaceChildren(...this.#people.map(({ button }) => button));
        elements.jobs.replaceChildren(...this.#jobs.map(({ button }) => button));
        this.#show();
    }

    /** The figure as text. */
    get avatar(): string {
        return avatarEmoji(this.#avatar);
    }

    /** Takes over the figure that the relay knows. */
    restore(avatar: string): void {
        this.#avatar = parseAvatar(avatar) ?? this.#avatar;
        this.#show();
    }

    #choose(avatar: Avatar): void {
        if (avatarEmoji(avatar) === this.avatar) return;
        this.#avatar = avatar;
        saveAvatar(avatar);
        this.#show();
        replayAnimation(elements.figure, 'changed');
        this.#onChange(this.avatar);
    }

    #show(): void {
        elements.figure.textContent = this.avatar;
        mark(this.#people, this.#avatar.person);
        mark(this.#jobs, this.#avatar.job);
    }
}
