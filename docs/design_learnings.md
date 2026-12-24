# Design learnings

What human corrections taught us about the quality, the vision and the attitude
(Haltung) of the apps we build for the Berufsschule.

The style guide says how an app is built: colours, sizes, markup. This file
asks whether it is a good app for the people who use it. A page can follow
every rule of the style guide and still fail here.

**How to read it.** Each learning has a rule, the case it comes from and a
question to ask of any other app. Almost all cases come from the flashcards
app (learning alone, live quiz, vote, library). Where a rule goes further than
what was actually corrected, it says _derived_.

---

## The attitude in short

1. A mistake is the next thing to practise, not a verdict on a person.
2. The class is a team. Comparison is never the point.
3. Attention is scarce. Whatever does not help right now is in the way.
4. Things look like what they are and do what they look like.
5. The teacher teaches. The app supports and does not explain over them.
6. The app is honest: it gives nothing away, promises nothing it cannot keep
   and does not sound more certain than it is.
7. It has a character of its own. Neutral and clean is not yet good.

---

## 1. Mistakes and success

### 1.1 A wrong answer is an invitation to look again

- **Case:** Wrong answers were red at first, "too hard a slap". They became
  soft coral with „Noch nicht richtig“, then the cross became a magnifier. The
  coral box still said "wrong" before anybody read the sign. Now „noch nicht“
  has a quiet sand colour on every page; red tones are left for problems of the
  app itself.
- **Background:** the Lupen-Methode of Caroline von St. Ange. The teacher marks
  a mistake with a magnifier instead of red ink (in one teacher's account it is
  drawn in green), the child looks again, and the magnifier is turned into a
  sun or a flower.
- **Learned:** colour, sign and word each carry a tone. Softening one of them
  is not enough.
- **Ask:** would I put this mark on a student's paper while they watch?

### 1.2 Putting a mistake right is a success of its own

- **Case:** A card that was wrong last time and is right now used to say
  „Richtig“, like any other. Now a tick is drawn into the magnifier:
  „Fehler behoben!“.
- **Learned:** the second half of a method matters as much as the first. A
  magnifier that never turns into anything is only a nicer cross.
- **Ask:** does the app notice that somebody has improved?

### 1.3 Borrow the idea, not the costume

- **Case:** The flower suits primary school. Students in Klasse 10 to 13 need
  something from their own world, so the sign became a tick in the lens and
  the words „Fehler behoben“.
- **Not every part fits every task:** "find the mistake yourself" works for a
  misspelt word. In a multiple-choice question an option is either right or
  wrong, so once it is marked there is nothing left to find. The idea was
  dropped before it was built.
- **Ask:** would a 17-year-old find this childish? Would somebody outside IT
  still understand it?

### 1.4 Partly right is good news

- **Case:** „0 von 1 richtig, 1 zum Teil richtig“ turned a good result into a
  failure. Now one positive sum includes it: „3-mal gepunktet“, „Gemeinsam 67 %
  richtig“.
- **Ask:** does a line start with what is missing, or with what is there?

### 1.5 State facts about the answer, not about the student

- **Case:** Next to the options stood „gefunden“, „hat gefehlt“ and „passt
  nicht“. Each one graded what the student had entered, line by line, and could
  be read as "exactly THIS you did not know". Now green shows what is right and
  „deine Wahl“ shows what was chosen, with the same words either way.
  „Überschätzt“ became „Gut, dass das jetzt auffällt“.
- **Learned:** kind wording can still be a judgement. The student can put the
  two facts together without help.
- **Ask:** read every label in the voice of somebody who wants to hurt you. Does
  it work as an insult?

### 1.6 A number is only full when the result is perfect

- **Case:** „Teilweise richtig, 2 von 2 gefunden“: both right options were
  ticked, and a wrong one too. The number said perfect, the words did not. Now
  it counts out of everything that is right or ticked: „2 von 3 richtig
  ausgewählt“, the same as the score.
- **Learned:** every number on the screen must tell the same story. Try the odd
  cases: everything ticked, nothing ticked, one too many.
- **Ask:** can this line look like full marks when it is not?

### 1.7 Praise the person, compare nobody

- **Case:** Arrows up and down, „24 Punkte hinter …“ and „Platz 9 von 25“ were
  removed. What stays: the class goal, the first five, the biggest leap, and
  your own place on your own phone.
- **Ask:** how does the person in last place feel on this screen?

### 1.8 Certainty is not correctness

- **Case:** „Unsicher / Mittel / Sicher“ had the colours of wrong, partly and
  right. Being unsure looked like a mistake. Now the bars grow and have no
  colour.
- **Ask:** does the app judge something that was only meant as reflection?

### 1.9 Starting to learn deserves a celebration too

- **Case:** The confetti on „Alleine lernen“ was once removed as a "decorative
  delay". It was deliberate: it rewards the decision to start.
- **Ask:** is this delay an accident, or is it there for a reason? Ask before
  you remove it.

### 1.10 Time fills up, it does not run out

- **Case:** The time for a question was a bar that ran empty, with the seconds
  counting down beside it. That says something bad is about to happen. Now the
  bar fills like every other progress in the app, on the board and on the
  phone, and the number is gone. After a lost connection it goes on where it
  was. The send button no longer pulses in the last three seconds either: what
  is ticked is sent anyway, so there was nothing to hurry for.
- **Learned:** the same fact can be shown as a loss or as progress.
- **Ask:** does this show how far I have come, or what is being taken from me?

---

## 2. Tasks and content

### 2.1 Never give the answer away in the question

- **Case:** „Ordne die Städte den richtigen Regionen zu. (Berlin gehört zu
  beiden Regionen. New York gehört zu keiner.)“ The note was the complete
  solution.
- **Why it happens:** the author wants to explain an unusual _rule_ (a tile may
  be used twice, a tile may be left over) and takes the _case at hand_ as the
  example. It feels like help while writing.
- **Rule:** explain the mechanics in general words, and let the app do it, not
  the question. If an example is needed, take one that is not in the task.
- **Other leaks we have met:**
    - the colour of an option: a red C reads as wrong, a green one as right
    - the right option is the longest or the most carefully worded
    - the right option is at the same place too often
    - the number of right answers („Welche zwei …“) where finding it is part of
      the task
- **Also worth checking** _(derived)_: file names and alternative texts of
  images, comments in code, category names, a card that answers its neighbour,
  a button that only wakes up once the answer is complete.
- **Ask:** can somebody who knows nothing about the topic solve this by reading
  closely?

### 2.2 An option shows what it is

- **Case:** „Programm A“ to „Programm D“ pointed to one long listing above.
  Students looked things up instead of thinking. Now the programs are the
  options.
- **Ask:** does the effort go into the subject or into operating the task?

### 2.3 Respect the 20 to 40 seconds

- **Case:** Questions had 247 characters on average and the options were long
  definitions. Target: about 20 words for a question, one to three words for an
  option, one phone screen.
- **Ask:** has the slowest reader finished before the time is half over?

### 2.4 One card, one decisive difference

- **Case:** A deck shrank from 34 to 20 cards, because several of them repeated
  the same insight in a new costume.
- **Ask:** what does this card teach that no other one does?

### 2.5 Only what was taught, only what is needed

- **Case:** Requirement numbers („1.8“), norm numbers and terms the class had
  not met yet stood on cards. They were in the documents, so they looked
  relevant.
- **Ask:** does the student need this, or did the source just contain it?

### 2.6 Several right answers are the normal case

- **Case:** Drafts showed questions with one right answer, and the design only
  worked for those.
- **Ask:** do the examples in the draft show the real, harder case?

### 2.7 One way of addressing people, also in the content

- **Case:** The app says du everywhere, but 16 questions of three decks said
  „Nennen Sie“ and „Ordnen Sie … zu“. The tone changed from one card to the
  next. Now they say „Nenne“ and „Ordne … zu“.
- **Ask:** does the content speak to people the way the app around it does?

---

## 3. Attention

### 3.1 A question screen holds only what helps to answer

- **Case:** Number, topic, „Doppelte Punkte“ and the card box stood beside the
  question. They moved to a screen before it or to the end of the round.
- **Ask:** what could I cover with my hand without losing the question?

### 3.2 One event at a time

- **Case:** Confetti was still flying while the next card came in. Now: act,
  result, closure, next task.
- **Learned:** the confetti was only _one example_. The same overlap was
  expected to be found elsewhere too.
- **Ask:** where do I look right now, and does anything else move?

### 3.3 Explanations are an offer

- **Case:** Explanations stay folded. A click opens one, a key opens all.
- **Ask:** does the app explain something that nobody has asked about yet?

### 3.4 Things stay where they are

- **Case:** Buttons grew under the mouse, the main button moved from card to
  card, and the control for all explanations slid down as they opened.
- **Ask:** can I press the same button ten times without looking?

### 3.5 Use the space, don't fill it

- **Case:** A small card with its own scrollbar in a half-empty window, and a
  column that was empty except for a few facts. Space first goes to the task;
  facts follow in the normal flow.
- **Ask:** does anything scroll although there is room left?

---

## 4. Things look like what they are

### 4.1 A control is not one of the things it controls

- **Case:** „Alle Erklärungen einblenden“ had the box, the width and the arrow
  of the answers and stood right below them, so it read as one more answer. Now
  it stands above them as underlined text with its own sign.
- **Learned:** same shape, same sign and same list mean "same kind". One
  shared component for two roles is enough to cause it.
- **Ask:** if I count the items in this list, do I count something that is not
  one of them?

### 4.2 What can be clicked looks clickable

- **Case:** The way back looked like a title. Now it has a house and is
  underlined.
- **Ask:** would somebody find the way back who has never been here?

### 4.3 A state is not an action

- **Case:** A mark for "this is playing" sat on a button for "choose this".
- **Ask:** does this element say how things are, or what I can do?

### 4.4 One colour, one meaning, on every page

- **Case:** Green stood for the library, for an option and for „richtig“.
  Coloured bars were there only to look nice. Now a colour means something or
  is left out, and a sign and a word always stand beside it.
- **Ask:** what does this colour say? Does it say the same on the next page?

### 4.5 Say what is meant

- **Case:** Progress is called „Lernstand“ and never a grade. Times such as „in
  7 Tagen“ were dropped, because students practise round after round in the
  last days before an exam. They were still on the screen for managing the
  cards and in the tooltips of the rating buttons, until a review looked for
  them everywhere. The times now only decide the order of the cards.
- **Ask:** is this promise true for the way people really use the app?

### 4.6 Claim only what the answers show

- **Case:** One right tick in a multiple-choice question made a card „sitzt“.
  Six questions with two options each, answered once, gave „Alle 6 Karten
  sitzen“, „Deck gemeistert“ and the goal reached, guesses included. Now a
  right answer the app checked makes a card „fast“; it sits when it is right
  again. The student's own „Einfach“ still counts at once: that is a statement,
  not a tick.
- **Ask:** could a lucky guess earn this word?

### 4.7 One word, one meaning

- **Case:** „Thema“ was a category in the library and the whole deck on the
  button „Thema löschen“, whose question then listed file names. Now a deck is
  always a „Deck“, and „Thema“ only ever means a category.
- **Learned:** words need the same care as colours (4.4). A term that comes
  from the code (here: a "topic" of several files) does not belong on screen.
- **Ask:** does this word mean the same on every screen?

### 4.8 A choice can be undone

- **Case:** The theme button switched between light and dark. After one tap
  there was no way back to following the phone, and the sign looked like
  „automatisch“ in the style guide. On phones it was hidden while learning.
  Now it goes through automatisch, hell and dunkel, everywhere.
- **Ask:** can I get back to where I was before I touched it?

---

## 5. Situation and roles

### 5.1 Design for the real situation

- **Case:** Students hold phones, cram one or two days before the exam, and
  come through a link to one deck. Long repetition intervals, gestures that
  only work with a mouse and an invitation to browse the library all missed
  that.
- **Ask:** who uses this, where, on which device, how many minutes before what?

### 5.2 Information goes to the person who acts on it

- **Case:** How many chose each option stood as bars on the board. Only the
  teacher needs it, to decide how much to talk about the question. Now it is a
  small grey number.
- **Ask:** what will this person do differently after reading this?

### 5.3 Leave the teaching to the teacher

- **Case:** Explanations on the solution board were dropped: the teacher
  explains and asks the class.
- **Ask:** does the app take over a conversation that should happen in the
  room?

### 5.4 The serious use sets the standard

- **Case:** The same vote serves for fun and for electing the class
  representative. So it is neutral in tone, and nobody sees a single vote, not
  even the neighbour on the next chair.
- **Ask:** what is the most serious thing this could be used for?

### 5.5 Think in whole lessons

- **Case:** A music loop of 15 to 29 seconds had a clean seam and was still very
  irritating, because it came back after every question.
- **Ask:** what is this like the twentieth time?

### 5.6 Progress counts when it happens

- **Case:** A round was recorded only on its results screen. Whoever stopped at
  card 20 of 47, because the bell rang or the battery was empty, found the
  round neither in the curve nor in „Letzte Runden“. Now every answer counts at
  once, for the cards actually played.
- **Ask:** what is lost if the person leaves right now?

### 5.7 Find the moments that have to be fast

- **Case:** The live quiz seemed impossible on a platform that cannot push:
  every phone would have to ask several times a second. The teacher pointed
  out that a quiz is not a steady conversation. Only the start and the end of
  a question have to be the same for everybody. They are now announced a few
  seconds ahead, while the topic is on the board, and the waiting in the lobby
  is used to prepare. The phones ask every two seconds and still start
  together.
- **Ask:** which moments must be exact, and what can happen before them, while
  people wait anyway?

---

## 6. Character

### 6.1 Clean is not a character

- **Case:** A redesign with grey page, white rounded cards and soft buttons was
  rejected as "AI slop" and taken back. The warmth, the figures and the moments
  to enjoy were there on purpose.
- **Ask:** would I recognise this app without its name?

### 6.2 Less can be the better feature

- **Case:** "Practise only wrong answers" was built and removed, because weak
  cards already come first. A second way to the same thing costs thought and
  adds nothing.
- **Ask:** what does this do that the app does not already do by itself?

---

## 7. How corrections work

- **A correction is an example, not the whole problem.** Look for the same
  pattern elsewhere before calling it fixed.
- **Ask for the rule behind it.** "This looks like an answer" is about one
  button. "A control is not one of the things it controls" helps every app.
- **Softening is not solving.** The wrong answer took four rounds: red, coral
  with a cross, coral with a magnifier, and at last a neutral colour with
  neutral words. When the same spot comes up again, the
  idea is wrong, not the shade.
- **Earlier decisions can be overturned.** Certainty was first meant to have
  colours. Seeing it built showed why not. Replace the old rule and don't keep
  both.
- **Passing tests say nothing about this.** Every case here worked technically.
  Look at the real screen: phone and board, light and dark, before and after
  the answer, the first and the twentieth time.
- **What looks like a flaw may be intended.** Ask before removing it.

### Adding a learning

Write it down when a human corrects something that no rule had caught:

```
### N.N The rule, as one sentence
- **Case:** what it was, why it did not work, what it is now
- **Ask:** one question that would have found it, in any app
```

If it can be checked with a number or a piece of markup, it belongs in the
style guide. If it takes a person to judge it, it belongs here.

---

## 8. Short check for any app

- [ ] I have done the main task myself, on the device people really use
- [ ] I have got something wrong on purpose, and it felt all right
- [ ] I have got it right afterwards, and the app noticed
- [ ] A guess cannot earn a word that means „I know this“
- [ ] I left in the middle, and what I did was still there
- [ ] No label grades the student, and no number looks perfect unless it is
- [ ] The last in the ranking would like to play again
- [ ] No task gives away its answer, in text, colour, length, position or number
- [ ] Everything on the screen helps with what I am doing right now
- [ ] Only one thing moves at a time, and nothing I want to press moves
- [ ] No control looks like content, no state looks like a button
- [ ] Every colour says the same thing on every page
- [ ] Each piece of information reaches the person who can act on it
- [ ] The teacher still has something to say
- [ ] I would recognise the app without its name
