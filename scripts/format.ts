/**
 * Formats the project: `node scripts/format.ts --write`, or `--check` to only
 * look. Asks git for the files, so private notes that git leaves out on this
 * computer only do not count.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const GIT_FILES = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];

// eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of whoever works on the project
const { stdout, status: gitStatus } = spawnSync('git', GIT_FILES, { encoding: 'utf8' });
if (gitStatus !== 0) throw new Error('git could not list the files of the project');
// A file that was just deleted is still on the list of git.
const files = stdout.split('\0').filter((file) => file !== '' && existsSync(file));

const { status } = spawnSync(
    process.execPath,
    [
        'node_modules/prettier/bin/prettier.cjs',
        '--ignore-unknown',
        ...process.argv.slice(2),
        ...files,
    ],
    { stdio: 'inherit' }
);
process.exitCode = status ?? 1;
