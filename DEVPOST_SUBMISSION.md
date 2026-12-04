# Flag Call Devpost Submission

## Elevator pitch

Flag Call turns wet bulb globe temperature heat safety into a playable decision game: read the weather, call the right flag for every activity block, and see exactly how unsafe undercalls cost points. A built in Audit Lab then stress tests five calling policies across five realistic heat days with exportable, digest checked evidence.

## Links

- Live demo: <https://aariv.xyz/flag-call/>
- Repository: <https://github.com/draarivpatel-ui/flag-call>

## 60 second judge demo script

1. Open the live demo and click **Run 30s Judge Demo** in the first view. The live proof card loads the Houston outdoor practice emergency, recomputes the exact Danger tier, lists the hydration and rest schedule for every block, and seals the verdict with a SHA-256 audit digest above the fold.
2. Click **Start the Day 1 Walkthrough** and use **Next** to see the coach panel spotlight the city snapshots, weather inputs, heat readout, flag scale, schedule, judge shortcuts, and report card. Then enter **Free Play** and move the four labeled weather sliders to show the live WBGT readout.
3. In **Practice Card**, leave the schedule on **Two A Day Opener** and call flags for blocks such as **7:30 AM Walk Through**, **10:00 AM Varsity Practice**, and **1:30 PM Scrimmage** using the five radio choices: Normal, Watch, Caution, Warning, and Danger. The score marks each call as Exact, Cautious, Overcautious, Undercall, or Critical.
4. Open **See an Unsafe Plan** to show a deliberately dangerous plan and its violations. Close it, then open **Show the Safe Call** to reveal the recommended flag and reason for every block. Finish the remaining calls and show the **Day Report** grade, streak bonus, point total, and unsafe call count.
5. Scroll to the **Audit Lab**. Choose **Gulf Surge**, **Desert Oven**, **Blue Front**, **Steam Dawn**, or **Evening Hang** in the heat day scenario selector. Move the **Stress shift** slider to run the day up to 20 degrees hotter or cooler. The SVG stress chart, policy comparison table, and policy bar chart update live.
6. Click **Export JSON**, **Export CSV**, or **Export Markdown**. The export lands in the verification box with a SHA-256 digest line. Click **Verify Brief** to show tamper detection, then click **Run Self-Tests** for the in page checks. Finally click **Copy Bookmark Link** to show the strict state restoring URL hash.

## Inspiration

Heat illness prevention rules often exist as charts, PDFs, or a single temperature threshold that misses humidity, sun load, and wind. Flag Call was inspired by the moment a coach, athletic trainer, band director, or game official has to turn a changing weather picture into a real activity decision. The project makes that decision tangible enough to practice before anyone is standing on a hot field.

## What it does

Flag Call is a static browser game and policy workbench. Players choose one of eight representative Texas heat snapshots or dial in custom conditions with four sliders. The engine computes wet bulb globe temperature using 70 percent wet bulb, 20 percent globe, and 10 percent air temperature, maps the reading to five activity flag bands, and scores calls across complete practice schedules.

The game includes eight city snapshots, eight activity schedule templates, a nine step Day 1 walkthrough, one tap unsafe and safe plan views, a sticky mobile run bar, and a report card with grades, streak bonuses, and unsafe call counts. The above the fold judge demo button turns the Houston heat emergency into a live proof card with the peak flag tier, block by block care schedule, tier mix, and SHA-256 audit digest.

Below the game, the Audit Lab compares five deterministic calling policies across five scripted heat day scenarios. It reports points, percent of benchmark, grade, unsafe undercalls, worst flag gap, worst temperature exposure, over restriction count, and delta from the benchmark. JSON, CSV, and Markdown audit briefs carry an unkeyed SHA-256 digest for tamper detection, and strict URL hash bookmarks restore scenario, policy focus, and stress shift state.

## How we built it

The app is dependency free vanilla HTML, CSS, and JavaScript. `index.html` carries the semantic interface, `styles.css` carries the design tokens and responsive layout, and `js/engine.js` holds the pure heat math, presets, schedules, scoring, plans, and walkthrough copy. The Stull wet bulb approximation is cross checked in tests against an independent psychrometric solver at representative points.

The Audit Lab is split into pure logic and DOM adapter modules. `js/sha256.js` is a standalone FIPS 180-4 implementation shared by browser and Node. `js/lab.js` runs scenarios, policies, metrics, exporters, verification, bookmark encoding, and self tests. `js/lab-ui.js` renders the charts, table, export workflow, and state restoration without a charting library or network service.

## Challenges

The hardest product challenge was making a safety model playable without hiding its uncertainty. The globe temperature term is a simplified educational model, so the interface and documentation repeatedly state that the game is not a substitute for calibrated instruments or current league policy. Scoring also needed the right safety direction: calling below the recommended flag is the dangerous undercall and is punished much harder than overcautious calls.

The hardest engineering challenge was keeping the Audit Lab deterministic and auditable in a zero dependency static page. Exports need stable canonical data, CSV cells are neutralized against spreadsheet formula injection, JSON verification replays values through the real engine, and malformed bookmark hashes fall back safely instead of corrupting state.

## Accomplishments

- A complete playable game with guided onboarding, free play, scoring, judge shortcuts, mobile access to the live reading, and a one click judge proof card driven by the real heat engine.
- A 592,704 combination automated bot sweep covering every pairing of 8 city presets, 8 practice cards, and 21 humidity, 21 sunlight, and 21 wind levels.
- A default `npm test` suite with 686 node:test tests, plus separate DOM wiring smoke checks and a headless Chromium audit script.
- Static accessibility checkpoints that inspect landmarks, labels, heading order, keyboard access, focus styles, copy hygiene, mobile affordances, and computed token contrast.
- A full Audit Lab with deterministic scenario comparisons, live stress shifting, SVG charts, digest checked exports, replay verification, self tests, and URL hash bookmarking.
- No runtime dependency, build step, server side state, or external network request in the application page.

## What we learned

We learned that educational safety software earns trust by being explicit about model boundaries. It is better to show wet bulb, globe, and air temperature components than to present one unexplained number. We also learned that small integrity details matter: canonical exports, CSV injection neutralization, strict bookmark parsing, and deterministic replay turn a demo feature into evidence a judge can inspect.

## What is next

Next steps are a real browser and screen reader review, field feedback from athletic trainers and coaches, clearer separation between educational game bands and any local league policy, optional print friendly practice plans, and expansion beyond Texas inspired heat snapshots. The model should not be treated as operational guidance until domain experts validate it against current local rules and calibrated measurements.

## AI assistance disclosure

AI coding assistance helped review implementation details, documentation, and submission readiness for this project. The application itself is deterministic local JavaScript; it does not send user input to an AI service, generate weather data at runtime, or replace human safety judgment. Automated tests and repository documentation were used to check the final behavior and claims.

## Verification

Requires Node 18 or newer. No package install is needed.

```
npm test
```

Useful optional checks available in the repository:

```
npm run test:smoke
npm run test:audit
```

The browser audit additionally requires a compatible Chrome or Chromium binary and a Node runtime with built in WebSocket support, as documented in the README.
