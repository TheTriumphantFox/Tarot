# Signal Tarot

Signal Tarot is a completely local Windows desktop prototype, with a version that
runs in the browser. It combines a
session nonce with the values, ordering, direction, and high-resolution timing
of control movements. The resulting seed selects a Major Arcana card and its
upright or reversed orientation.

The deck contains all 78 Major and Minor Arcana cards, each with original
Thorn Reliquary artwork inspired by worn early-medieval illuminated
manuscripts. It has no networking, accounts, analytics, or runtime generative
AI. Optional narration uses the built-in Windows speech engine and remains
entirely local.

## Use it in a browser

**https://thetriumphantfox.github.io/Tarot/** runs the same instrument on a
computer or phone, with no install. The code is in `web/`: plain HTML, CSS and
JavaScript, with no server side.

- The v4 seed protocol is ported step for step. `tests/test_web_parity.py` gives
  both versions the same nonce, clock and entropy and requires the same seeds,
  cards and orientations. Fresh entropy comes from the browser's cryptographic
  generator, and the browser's clock is coarser than the Windows one.
- Two optional switches add live sensors. `MOTION + COMPASS` reads a phone's
  movement, tilt and heading; it turns itself on where the browser needs no
  permission, and iPhones ask first. `MICROPHONE` is always off until it is
  switched on, and turns off when the page is hidden. Every reading is hashed on
  the device as it arrives, then dropped: never recorded, saved or sent. Draws
  with a sensor on use the web-only seed protocol v5; without one they are v4,
  the same as the Windows app.
- Keep the page open while it listens. Browsers slow the timers of a hidden page,
  so switching away stops the measurement without drawing any cards.
- There are no accounts, ads or analytics, and readings are never saved or sent.
  The page loads its own files from GitHub Pages. All the small card faces are
  fetched up front; opening a card's detail view fetches its large image, unless
  `SAVE ALL ART FOR OFFLINE` has already stored the deck.
- Once loaded it also works offline and can be added to a phone's home screen.
- Narration only uses voices that run on the device, and shows `VOICE
  UNAVAILABLE` when there are none.

After changing the cards, spreads or artwork, run `python tools/build-web.py`
(needs ImageMagick; `--data-only` skips the art). Every push to `main` that
touches the web version is tested and published by `.github/workflows/pages.yml`.

## Run it on Windows

For the standalone Windows release, download and run `Signal Tarot 0.7.exe`.
It contains the Python runtime, deck data, card thumbnails, and local speech
helper, so no installation or network connection is required. Release builds
use a trailing version number in the filename, incremented with every update.

To run from source, use the python.org Windows build of Python 3.11 or newer
with Tkinter.

- Double-click `run.bat`, or
- Open a terminal in this folder and run `python main.py`.

Move at least one dial or lever before the first draw. Then choose a pattern
from the spread selector and use the dynamically labeled `DRAW` button. The
library contains 44 spreads ranging from one to twelve cards. It includes quick
daily prompts; relationship, career, financial, creative, healing, shadow-work,
and decision readings; plus traditional layouts such as the Horseshoe, Celtic
Cross, Tree of Life, Year Ahead, and Zodiac Wheel. Spatial spreads are dealt in
their own cross, arc, branch, mirror, pyramid, grid, compass, tree, or wheel
arrangements rather than flattened into a row. Selecting a spread displays a
concise description of its purpose above the card layout. Multi-card readings present
each card's theme, orientation, and meaning under its named position. Every card
uses the same 200 × 300 display size in every spread and detail view. The few
layouts that remain wider than the card area use compact spacing and a
horizontal scrollbar. Click any card in the spread to inspect it; use the Left
and Right arrow keys to inspect adjacent cards, then select `VIEW FULL SPREAD`
or press Escape to return.
Cards do not repeat during a session. `RESET DECK`
returns all cards to the deck and creates a new session sigil.

Single-card readings display one illustrated face. Multi-card readings display
their named positions together using the same card dimensions. A selected card
opens in a focused detail view without changing its size. Reversed cards are
shown upside-down as well as labeled, while the resting screen shows the
non-directional deck back. After each measurement, the selected cards are
dealt face down from the top of the window and revealed one at a time before
the interpretation appears. Full-resolution masters live in
`assets/deck/faces`; the application loads smaller local copies from
`assets/deck/thumbnails` to keep reveals responsive.

The `MEASUREMENT WINDOW` dial offers 1, 3, 5, 7, and 10 seconds. A draw captures
one sample immediately and another every 0.2 seconds, or five times per second.
Every sample receives a fresh 32-byte value from Windows in addition to the live
controls, rolling interaction digest, and high-resolution timing. Frequency,
Resonance, Drift, Direction, and Filter remain live during measurement. The
ordered sample seeds, final control state, interaction digest, draw sequence,
and timing are fused into the master seed used to select the card or spread.

| Measurement window | Sample seeds |
| ---: | ---: |
| 1 second | 6 |
| 3 seconds | 16 |
| 5 seconds | 26 |
| 7 seconds | 36 |
| 10 seconds | 51 |

While samples are being collected, the result panel is covered and displays
only `Concentrate on Your Question`. It returns when seed fusion begins.

`VOICE OFF / ON` enables or disables narration. Voice is off when the app
starts. Enabling it reads the current result, and later readings are narrated
after their reveal. Turning it off immediately stops active narration.

## Test it

```powershell
python -m unittest discover -s tests -v
```

The tests pin the session nonce and high-resolution clock, which makes the seed
protocol reproducible. They verify that changed interactions change the seed,
identical inputs reproduce the reading, repeat draws work with unchanged
controls, three-card spreads contain unique cards, cards do not repeat within
a session, and every card has its full-resolution face plus upright and
reversed display thumbnails.

## Privacy

The Windows program deliberately makes no network requests and stores no readings or
interaction history. The rolling interaction digest stays in memory until the
application closes or the reading is reset.

Signal Tarot is a reflective spiritual tool. It does not claim to verify spirit
communication and should not replace medical, legal, financial, or mental-health
advice.

## License

Signal Tarot is released under the [MIT License](LICENSE).
