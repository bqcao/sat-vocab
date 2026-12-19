# SAT Vocab

An iPhone Home Screen app for studying 1,054 SAT vocabulary words. It works offline and keeps progress on the phone.

- **Flashcards:** today's review (spaced repetition), trouble words, starred, studied or all words; word or definition on the front.
- **Learn:** see a definition, pick the word from four choices; each word repeats until you get it right twice.
- **Quiz:** choose the number of questions and the question types (word → meaning, meaning → word, fill in the blank, synonyms).
- **Words:** search and filter the whole list, hear words read aloud, star them.
- **Progress:** mastery levels, streak, answers per day, a backup code you can copy and restore.

## Install on iPhone

1. Open the site in **Safari**.
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Open **SAT Vocab** from the Home Screen icon. After the first launch it works without a connection.

## Layout

- `docs/`: the app, served by GitHub Pages (`index.html`, `app.js`, `style.css`, `sw.js`, `words.json`, fonts, icons).
- `words/part-*.txt`: the word list source, one entry per line: `word|pos|definition|example with *word*|synonyms`.
- `tools/build_words.py`: checks the word files and writes `docs/words.json`.
- `tools/smoke.mjs`: drives the app in headless Chrome through every mode and saves screenshots.

## Changing the app

1. Edit `words/*.txt` and run `python3 tools/build_words.py`, or edit files in `docs/`.
2. Bump `VERSION` in `docs/sw.js`, or phones keep the cached copy.
3. Commit and push. The app on the phone picks up the update the next time it is opened.

Fonts: DM Serif Display and Figtree, both under the SIL Open Font License.
