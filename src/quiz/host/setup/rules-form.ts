/** How the quiz is played: the time for a question, and what the class aims for. */
import { byId } from '../../../shared/dom.ts';
import { isPlainObject, parseJson } from '../../../shared/json.ts';
import { showMessage } from '../../../shared/toast.ts';
import type { ClassGoal } from '../game.ts';
import type { TimeLimits } from './question-times.ts';

const elements = {
    min: byId('question-duration-min', HTMLInputElement),
    max: byId('question-duration-max', HTMLInputElement),
    goal: byId('class-goal', HTMLInputElement),
    isGoalShown: byId('class-goal-shown', HTMLInputElement),
};

const MIN_SECONDS = 5;
const MAX_SECONDS = 80;
const MIN_GOAL = 10;
const MAX_GOAL = 100;
const DEFAULT_GOAL: ClassGoal = { percent: 75, isShown: true };
const GOAL_KEY = 'quiz_class_goal';

export interface Rules {
    readonly times: TimeLimits;
    readonly goal: ClassGoal;
}

/** The goal of the last quiz. */
function loadGoal(): ClassGoal {
    try {
        const saved = parseJson(localStorage.getItem(GOAL_KEY) ?? '');
        if (!isPlainObject(saved) || !Number.isSafeInteger(saved['percent'])) return DEFAULT_GOAL;
        const percent = Math.min(MAX_GOAL, Math.max(MIN_GOAL, Number(saved['percent'])));
        return { percent, isShown: saved['shown'] !== false };
    } catch {
        return DEFAULT_GOAL; // private mode
    }
}

function saveGoal({ percent, isShown }: ClassGoal): void {
    try {
        localStorage.setItem(GOAL_KEY, JSON.stringify({ percent, shown: isShown }));
    } catch {
        /* private mode */
    }
}

const numberIn = ({ value }: HTMLInputElement): number => Number.parseInt(value, 10);

/** Shows what the form is filled with at first. */
export function fillRules(): void {
    const { percent, isShown } = loadGoal();
    elements.goal.value = String(percent);
    elements.isGoalShown.checked = isShown;
}

/**
 * Reads the form and says what is wrong with it.
 * @returns null while something is wrong
 */
export function readRules(): Rules | null {
    const times = { min: numberIn(elements.min), max: numberIn(elements.max) };
    // An empty field is NaN: every comparison with it fails.
    const areTimesValid =
        times.min >= MIN_SECONDS && times.max <= MAX_SECONDS && times.min <= times.max;
    if (!areTimesValid) {
        showMessage('Bitte gültige Fragedauer eingeben: Min 5-80, Max >= Min.', 'error');
        return null;
    }
    const percent = numberIn(elements.goal);
    if (!(percent >= MIN_GOAL && percent <= MAX_GOAL)) {
        showMessage('Bitte ein Klassenziel von 10 bis 100 % eingeben.', 'error');
        return null;
    }
    const goal = { percent, isShown: elements.isGoalShown.checked };
    saveGoal(goal);
    return { times, goal };
}
