/**
 * Names in the style of Kahoot or Ubuntu, for a player whose own name the
 * teacher has to replace: an adjective and an animal with the same initial
 * ("Brave Badger").
 *
 * Only friendly adjectives, and no animals that a class could turn into a jab
 * (hippo, walrus, sloth …).
 *
 * @pure
 */
import { pickRandom } from '../../shared/random.ts';

const words = (list: string): string[] => list.trim().split(/\s+/);

/** For the initial of every one of them there is at least one animal. */
const ADJECTIVES = words(`
    Agile Amazing Brave Bouncy Calm Clever Cosmic Daring Dapper Eager Epic Fearless
    Friendly Gentle Groovy Happy Jazzy Jolly Keen Kind Lively Lucky Magic Mighty Nimble
    Noble Playful Plucky Quick Radiant Rapid Snappy Sunny Swift Terrific Trusty Wise
    Witty Zesty Zippy
`);

const ANIMALS = words(`
    Alpaca Armadillo Badger Beaver Bison Capybara Cheetah Coyote Dingo Dolphin Eagle Emu
    Falcon Flamingo Fox Gecko Giraffe Gorilla Hedgehog Heron Jaguar Jellyfish Kangaroo
    Kiwi Koala Lemur Llama Lynx Meerkat Moose Narwhal Newt Panda Penguin Puffin Quail
    Quokka Raccoon Reindeer Seal Squirrel Tiger Toucan Turtle Wolf Wombat Zebra
`);

const MAX_TRIES = 50;

function randomName(): string {
    const adjective = pickRandom(ADJECTIVES) ?? '';
    const animal = pickRandom(ANIMALS.filter((name) => name[0] === adjective[0])) ?? '';
    return `${adjective} ${animal}`;
}

/** @param taken - the names in the room */
export function randomPlayerName(taken: ReadonlySet<string>): string {
    for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
        const name = randomName();
        if (!taken.has(name)) return name;
    }
    const name = randomName();
    let number = 2;
    while (taken.has(`${name} ${number}`)) number++;
    return `${name} ${number}`;
}
