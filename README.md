<h1 align="center">
<a href="https://ghloc.vercel.app/mamrehn/flashcards?branch=main">FlashCards</a>
</h1>

<p align="center">
<a href="https://mamrehn.github.io/flashcards/"><strong>🚀 Open the Web App → mamrehn.github.io/flashcards</strong></a>
</p>

<br>

Repository statistics:

| Type          | Lines of Code                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 📜 TypeScript | ![TypeScript LOC](https://img.shields.io/endpoint?url=https://ghloc.vercel.app/api/mamrehn/flashcards/badge?filter=.ts$&format=human)          |
| 🎨 HTML + CSS | ![HTML/CSS LOC](https://img.shields.io/endpoint?url=https://ghloc.vercel.app/api/mamrehn/flashcards/badge?filter=.html$,.css$&format=human)    |
| 🃏 Deck JSON  | ![Deck JSON LOC](https://img.shields.io/endpoint?url=https://ghloc.vercel.app/api/mamrehn/flashcards/badge?filter=decks/.*.json$&format=human) |

**FlashCards** is a German-language flashcard Progressive Web App with two modes — a solo spaced-repetition study mode and a multiplayer quiz mode with host/player rooms over WebSocket. Built with TypeScript, HTML, and CSS — no frameworks. [esbuild](https://esbuild.github.io/) turns every page into a single file.

**Key Features:**

|                                  |                                                                         |
| -------------------------------- | ----------------------------------------------------------------------- |
| 📚 **Two Modes**                 | Study alone with spaced repetition, or host a live multiplayer quiz     |
| 🗂️ **Bring Your Own Deck**       | Upload `.json` or `.zip` deck files — or pick from the built-in library |
| 🎯 **Study Modes**               | Spaced repetition, incorrect-only, or read-through                      |
| 📝 **Card Types**                | Free-text and single/multiple choice, each with optional explanations   |
| 🌗 **Light / Dark Theme**        | System-aware with manual override                                       |
| 📴 **Offline-first PWA**         | Service worker with stale-while-revalidate and installable app shell    |
| 🛡️ **XSS-safe Rendering**        | Deck content is parsed on import and only ever shown as text            |
| ☁️ **Deployed via GitHub Pages** | CI checks, tests and builds the site, then publishes `dist/`            |

## Quick Start

### Try it locally

With [Node.js](https://nodejs.org/) 24.3 or newer:

```bash
npm install
npm run dev
# then open http://localhost:8000/
```

From the landing page, choose **Alleine lernen** for solo study or **Wissen testen** for the multiplayer quiz.

### Pick a deck

- Drag-and-drop or upload a `.json` / `.zip` deck file in either mode
- Or open the [library](library.html) for ready-made sample decks from [decks/](decks/)

### Deck format

A deck is JSON with a `meta` block and a `cards` array. Free-text and multiple-choice cards can be mixed in the same deck. See [decks/beispiel-allgemeinwissen.json](decks/beispiel-allgemeinwissen.json) for a complete example:

```jsonc
{
    "meta": {
        "name": "Allgemeinwissen Mini-Quiz",
        "subject": "Allgemeinwissen",
        "gradeLevel": "Alle Klassen",
        "learningUnit": "Kein Fach",
        "description": "Beispiel-Deck.",
        "author": "Flashcards Demo",
    },
    "cards": [
        {
            "categories": ["Geografie"],
            "question": "Was ist die Hauptstadt von Deutschland?",
            "answer": "Berlin",
            "explanation": "Berlin ist seit 1990 die Hauptstadt.",
        },
        {
            "categories": ["Mathematik"],
            "question": "Welche sind Primzahlen?",
            "options": ["2", "4", "7", "9", "11"],
            "correct": [0, 2, 4],
            "explanations": {
                "0": "2 ist die einzige gerade Primzahl.",
                "1": "4 = 2×2, also nicht prim.",
            },
        },
    ],
}
```

Any card may carry an optional `code` string (for example `"for i in range(3):\n    print(i)"`). It is shown under the question as a monospace block that keeps line breaks and indentation, in the study app and in the quiz. Add `codeLanguage` (`"python"`, `"csharp"`, or any other [highlight.js](https://highlightjs.org/) name in the bundled common build) to get syntax highlighting and a language label; without it the code stays plain text. A card is identified by its question text, so cards that share a stem such as "Was gibt der Code aus?" still need distinct questions.

Options can be code as well, so a question such as "Welche Programme geben Hose aus?" needs no "Programm A" to "Programm D" that point to a long snippet above. Put code in backticks, or fence several lines:

````json
{
    "question": "Welche Programme geben den Text Hose mithilfe einer Variablen aus?",
    "codeLanguage": "python",
    "options": [
        "```\nprint(\"Hose\")\n```",
        "```\nkleidung = \"Hose\"\nprint(kleidung)\n```",
        "Keines, `print` braucht immer eine Variable"
    ],
    "correct": [1]
}
````

A fence may name its own language (` ```csharp `), otherwise the card's `codeLanguage` applies. Explanations of options take the same marks. The rest of Markdown is shown as it is, because `*` and `_` are part of what the decks are about (`200*100`, `snake_case`). In the quiz an option may have up to 500 characters, marks included.

A free-text card may list other correct answers in `accept` (for example `["return wert <= oben and wert >= unten"]`). A typed answer that matches `answer` or one of them, ignoring case, extra spaces and trailing punctuation, is graded correct automatically; anything else goes to self-grading.

A `.zip` deck bundles one or more `.json` files; the library manifest is regenerated on each deploy by [scripts/build-library-manifest.ts](scripts/build-library-manifest.ts).

## Multiplayer Quiz

The quiz mode uses a tiny WebSocket relay hosted on Fly.io. All quiz logic — scoring, timers, question flow — lives in the host's browser; the server only forwards messages between the host and the joined players.

Live rounds play the multiple-choice and matching cards of a deck (free-text cards stay in the study app). On a phone, a matching card is answered by tapping a term and then its assignment. Scoring matches the study app, so hedging doesn't pay. A multiple-choice answer earns the overlap of chosen and correct options (one right plus one wrong option of a single-answer question earns half). A matching answer earns its correct pairs out of the pairs the card needs, or out of the pairs made when there are more. Players with equal points share a place.

```
┌──────────┐        ┌───────────────────────┐        ┌──────────┐
│  Host    │  WS    │  qlash-server         │  WS    │  Player  │
│ (browser)│ ─────▶ │  (Fly.io, relay only) │ ◀───── │ (browser)│
└──────────┘        └───────────────────────┘        └──────────┘
```

- Server source and deployment instructions: [server/README.md](server/README.md)
- In-memory rooms, auto-expire after 2 hours, 5 min host-disconnect grace period
- Ping/pong heartbeat every 30 seconds
- The Fly.io machine auto-stops when idle to stay inside the free tier

## Repository Layout

| Path                                                                                                                                                                   | Purpose                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [index.html](index.html), [cards.html](cards.html), [quiz.html](quiz.html), [poll.html](poll.html), [library.html](library.html), [datenschutz.html](datenschutz.html) | The pages. Each one loads its `src/…/main.ts`                                                   |
| [theme.css](theme.css), [cards.css](cards.css), [live.css](live.css), [quiz.css](quiz.css), [poll.css](poll.css), [library.css](library.css)                           | Colours and basics for all pages, then one file per page; `live.css` is shared by quiz and poll |
| [src/study/](src/study/)                                                                                                                                               | Solo study mode: choosing cards, rounds, progress, reading view, imports                        |
| [src/quiz/](src/quiz/)                                                                                                                                                 | Multiplayer quiz, `host/` for the board and `player/` for the phones                            |
| [src/poll/](src/poll/)                                                                                                                                                 | Live poll, also with `host/` and `player/`                                                      |
| [src/live/](src/live/)                                                                                                                                                 | What quiz and poll share: rooms, reconnecting, time bar                                         |
| [src/deck/](src/deck/)                                                                                                                                                 | Reading and checking decks, grading answers                                                     |
| [src/library/](src/library/), [src/home/](src/home/), [src/theme/](src/theme/)                                                                                         | Deck library, landing page, light and dark                                                      |
| [src/shared/](src/shared/)                                                                                                                                             | Small helpers for every page: DOM, dialogs, icons, storage                                      |
| [src/service-worker/](src/service-worker/)                                                                                                                             | Offline use (stale-while-revalidate)                                                            |
| [server/](server/)                                                                                                                                                     | WebSocket relay (Node.js, deployed to Fly.io)                                                   |
| [decks/](decks/)                                                                                                                                                       | Sample decks and generated `library.json` manifest                                              |
| [scripts/](scripts/)                                                                                                                                                   | Build, development server, checks, library manifest                                             |
| [tests/](tests/)                                                                                                                                                       | `unit/` runs in Node, `e2e/` in browsers                                                        |
| [vendor/](vendor/)                                                                                                                                                     | Self-hosted third-party libraries                                                               |
| [.github/workflows/](.github/workflows/)                                                                                                                               | CI: tests, deployment of site and relay                                                         |

## Development

```bash
npm install                      # tools: TypeScript, esbuild, ESLint, Prettier, Playwright …
npm install --prefix server      # relay dependencies (needed by the tests)
npm run dev                      # serves the site, a reload shows the current source
npm run build                    # the site for publishing, in dist/
npm run check                    # everything below except the end-to-end tests
npm run typecheck                # each part with the globals it really has (page, worker, Node)
npm run lint                     # typed ESLint rules, no warnings allowed
npm run architecture             # which folder may use which, no circular imports
npm run unused                   # unused files, exports and dependencies (knip)
npm test                         # unit tests (node --test)
npx playwright install chromium  # once: browser for the end-to-end tests
npm run test:e2e                 # quiz, poll, library and study flows in Chromium
npm run format                   # Prettier, for the files that belong to the project
```

The development server leaves out the service worker, which would show the previous version of a page first. To try it, run `npm run build` and `npm run preview`.

For a relay on your own computer, see [server/README.md](server/README.md).

Every push and pull request runs all of this ([.github/workflows/test.yml](.github/workflows/test.yml)), the end-to-end tests also in the engines of Firefox and Safari; on `main` both deploy workflows run the same tests first and only deploy when they pass. A pre-commit hook lints and formats staged files.

Commits on `main` trigger [.github/workflows/deploy-site.yml](.github/workflows/deploy-site.yml), which builds the site and publishes `dist/` on GitHub Pages. Commits under [server/](server/) trigger [.github/workflows/deploy-server.yml](.github/workflows/deploy-server.yml) to redeploy the Fly.io relay.

### How the code is organised

- Every folder in `src/` may only use the folders below it, `npm run architecture` holds the list. The relay is a program of its own; the client only imports the types of its messages.
- Rules and calculations live in modules marked `@pure` in their first comment. They never touch the page, not even through another module, so they are tested in Node. Classes hold state, the rest are functions.
- Whatever comes from outside (deck files, backups, storage, messages) is `unknown` until a `parse…` function has checked it. From then on the types can be relied on.

## Contributing

Issues and pull requests are very welcome! This project lives at [github.com/mamrehn/flashcards](https://github.com/mamrehn/flashcards).

- 🐛 **Found a bug or have an idea?** Open an issue: https://github.com/mamrehn/flashcards/issues
- 🃏 **New sample deck?** Drop a `.json` or `.zip` into [decks/](decks/) — the library manifest regenerates automatically on deploy.
- 🛠️ **Code change?** Brief how-to:

```bash
git clone https://github.com/mamrehn/flashcards.git
cd flashcards
npm install
# make your change, then:
npm run check
npm run test:e2e
git checkout -b my-change
git commit -am "Describe your change"
git push -u origin my-change
# open a PR against main on GitHub
```

Keep the client framework-free, read user-supplied content through the parsers in [src/deck/](src/deck/), and put it on the page as text, never as HTML. (The one exception, the Markdown description of a library deck, goes through DOMPurify.)

## License

Released into the public domain under the [Unlicense](LICENSE).
