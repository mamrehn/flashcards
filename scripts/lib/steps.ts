/** Runs commands side by side and reports each one when it is done. */
import { spawn } from 'node:child_process';

export interface Step {
    readonly name: string;
    readonly command: readonly [program: string, ...args: string[]];
}

interface StepResult {
    readonly name: string;
    readonly ok: boolean;
}

function runStep({ name, command }: Step): Promise<StepResult> {
    const [program, ...args] = command;
    return new Promise((resolve) => {
        const started = performance.now();
        const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        const collect = (chunk: Buffer): void => {
            output += chunk.toString();
        };
        child.stdout.on('data', collect);
        child.stderr.on('data', collect);
        const finish = (ok: boolean): void => {
            const seconds = ((performance.now() - started) / 1000).toFixed(1);
            console.log(`${ok ? '✓' : '✗'} ${name} (${seconds} s)`);
            if (!ok) console.log(output);
            resolve({ name, ok });
        };
        child.on('error', (error) => {
            output += error.message;
            finish(false);
        });
        child.on('close', (code) => {
            finish(code === 0);
        });
    });
}

/** Runs all steps at once; the process ends with an error when one of them failed. */
export async function runSteps(steps: readonly Step[]): Promise<void> {
    const results = await Promise.all(steps.map((step) => runStep(step)));
    const failed = results.filter(({ ok }) => !ok);
    if (failed.length === 0) return;
    console.error(`Failed: ${failed.map(({ name }) => name).join(', ')}`);
    process.exitCode = 1;
}
