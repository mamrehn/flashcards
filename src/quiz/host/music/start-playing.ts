import { logger } from '../../../shared/logger.ts';

/**
 * Plays an audio element. Without a file, or when the browser does not allow
 * sound yet, it stays quiet.
 * @returns whether it plays
 */
export async function startPlaying(audio: HTMLAudioElement): Promise<boolean> {
    try {
        await audio.play();
        return true;
    } catch (error) {
        logger.log('No sound:', error);
        return false;
    }
}
