# Outside-list coverage plan: prizes, challenges, programmes, published targets and goal lists

November 27, 2026. Approved by the owner on November 30, 2026, with the decisions listed at the end; step 1 (worklists) began the same day. It adds to the atlas the science behind the Nobel Prizes, the Abel Prize, other major science and engineering prizes, the engineering challenges, the programmes of DARPA and ARPA-E, the targets that outside bodies publish (the last two added at the owner's request the same day), and the goals in Convergent Research's Gap Map (added at the owner's request on November 30), each as a breakthrough or as a milestone of one. Counts marked "measured" were taken from `atlas/core/`, the Nobel Prize API and the Gap Map's published dataset. Counts marked "estimate" are from memory, as is the existence and current state of every list not yet fetched; step 1 replaces them.

## Goal

Every entry of every list in scope ends in one of three states, recorded in git: **covered** by an existing breakthrough or milestone, **added** as a new breakthrough, or **not added** with a reason. Done means a coverage check prints no unplaced entry for a list.

The unit is the discovery, not the prize or the person. Laureates who share one citation are one entry. A prize split between unrelated work is two entries. A discovery honoured by several prizes is one entry that cites all of them. There are no laureate pages.

## What the atlas already holds (measured)

- 67 fields, 807 breakthroughs, every one with a page; 760 published.
- 22 pages have a met completion test. Two are historical proofs added by hand (MAT-16 Poincaré, MAT-17 Fermat), so a reached breakthrough with the milestones that led to it is an existing shape, with a completion date found by `atlas.page dates`.
- 18 pages have a completion test set by a prize or challenge (the Clay problems, XPRIZE Healthspan, the NIH TARGETED Challenge and others), and 40 active milestones are set by one.
- Three milestones already rest on a Nobel Prize: the 2011 Physics prize on AST-04.m1 and PHY-05.m1, and the 2026 Physics prize on AST-09. They use `set_by_kind: prize` with the committee's own passage as `threshold_quote`.
- Prize sites are barely cited: 1 reference to nobelprize.org, 3 to abelprize.no, 2 to the Lasker Foundation.
- The research agencies are already the atlas's largest outside source of tests, found one page at a time by the page writer:

  | Agency | Pages resting on it | Completion tests | Milestones | Goal statements | References to its site |
  |---|---|---|---|---|---|
  | DARPA | 61 | 27 | 165 | 108 | 120 |
  | ARPA-H | 15 | 4 | 44 | 3 | 46 |
  | ARPA-E | 16 | 7 | 32 | 17 | 14 |
  | ARIA (UK) | 5 | 2 | 7 | 7 | 9 |
  | IARPA | 4 | 0 | 12 | 1 | 4 |

  Several of those completion tests are marked as the Atlas's own combination of an agency goal with something else ("Atlas fallback using DARPA's HAPTIX goal").

- 561 of the 760 published pages (74%) have a completion test the Atlas set itself, because no outside test was found. By region:

  | Region | Atlas-set completion tests |
  |---|---|
  | Mind and Society | 36 of 40 (90%) |
  | Chemistry and Materials | 67 of 79 (84%) |
  | Computing and Information | 54 of 66 (81%) |
  | Life Sciences | 104 of 134 (77%) |
  | Engineering and Energy | 93 of 126 (73%) |
  | Earth and Space | 32 of 47 (68%) |
  | Mathematics and Physics | 39 of 58 (67%) |
  | Medicine | 136 of 210 (64%) |

  Machine Learning, Bioinformatics, Neuroscience, Civil and Structural Engineering, Economics and Agriculture have no outside-set completion test at all. Only 4 completion tests in the atlas come from a standards body.

So every placement below exists in the atlas today. This plan makes them systematic.

## Five kinds of list

| Kind | Examples | What the outside body gives | How it maps |
|---|---|---|---|
| **Honour**: awarded after the work | Nobel, Abel, Fields, Turing, Lasker, Draper | A citation and an account of what was shown and what led to it | A reached breakthrough, or a met milestone of an open one |
| **Challenge**: a test published in advance | Millennium Prize Problems, XPRIZE, DARPA challenges, Longitude Prize, Hilbert's problems | The completion test itself | A breakthrough whose completion test is the challenge's rule; reached if won, open if not |
| **Programme**: a funded effort with published technical targets | DARPA programmes, ARPA-E programmes | Targets in the solicitation (ARPA-E's funding announcement, DARPA's broad agency announcement), often as a table of metrics by phase | A breakthrough whose completion test is the programme's end target and whose milestones are its phase targets, with `set_by_kind: government_programme` |
| **Published target**: a threshold a body states for a goal, outside any prize or programme | DOE Energy Earthshots, WHO target product profiles, the criteria for redefining the second, CASP | A number with units, a table of minimal and optimal criteria, or a scoring rule with a pass mark | A completion test or milestone on the matching breakthrough, with the `set_by_kind` of the body (`standards_body`, `government_programme`, `professional_society`, `regulator`, `community_convention`); a new breakthrough only when none matches |
| **Goal list**: goals a body names without a test | Convergent Research's Gap Map | The goal, the gap it would close, and links to the papers, roadmaps and groups working on it | A breakthrough whose completion test and milestones come from the atlas's own research (`atlas.page define`), which looks for an outside body's threshold first and sets an Atlas test only when it finds none |

The other sources fit the first four. An open-problem list is a challenge with or without money attached. A list of landmarks or of a journal's breakthroughs of the year is an honour. Another country's or charity's funded programmes are programmes.

A challenge or programme with no test ("make solar energy economical", NAE Grand Challenges, a programme whose targets are unpublished) creates no page. It is quoted on the matching breakthrough under `goal.statements`, where bodies that named the goal already go.

**The Gap Map is the exception** (decided by the owner on November 30). It states no tests, but it is a list of goals in its own right, so each entry is placed like any other: covered by an existing page, or added as a new breakthrough. The targets are not taken from the Gap Map. They come from the research the page writer already does for every page: it searches for a threshold an outside body has published, and only when it finds none does it set the narrowest Atlas test consistent with the statements it quoted. The Gap Map's own resources for the entry (1,080 links in all, measured: 336 papers and reviews, 24 roadmaps, 59 funding programmes and others) are given to the writer as starting sources.

**Programmes and projects.** The entry is the programme, not the project (decided November 27). ARPA-E has funded well over a thousand projects, but the projects in one programme all work to that programme's targets, so a page per project would repeat about a hundred tests. Each project's published outcome is a result judged against its programme's targets, which is what the `results` pass already does with any source. A programme ending does not make its breakthrough reached: completion is judged from results against the target, never from the programme's status. Programmes with classified or unpublished targets are out of scope.

## Placement rule

For each entry, the first test that passes decides.

1. **It is an existing breakthrough.** The discovery is what that page's completion test asks for. Add the prize body's record and the primary papers as results against the completion test (`atlas.page add`). Example: Abel 2016 on MAT-17.
2. **It is a stage of an existing breakthrough.** The page's completion test asks in full for what this discovery showed in a first or restricted case. If a milestone already states it, judge the sources against that milestone. If none does, add one (`atlas.page revise`) with `set_by_kind: prize` and the committee's passage as the threshold quote. Example: Physics 2011 on AST-04. General background does not qualify: quantum mechanics is not a milestone of fault-tolerant quantum computing.
3. **Otherwise it is a new breakthrough** in its home field (`atlas.core new`, then `atlas.page define`, `results`, `dates`). Its completion test is the discovery as the prize body states it, unless a stronger outside test exists (a regulator's approval, a standard). Its milestones are the earlier results that the body's own background account names as the path. This is where "the science that led to the prize" is recorded.
4. **Not added**, with the reason, when the work was later shown wrong (Medicine 1926, Fibiger) or the citation names no result that can be stated as a test. Expected to be rare. Nothing is dropped silently.

Awards for a body of work (Abel, Turing, Wolf) yield one entry per result the citation names, and no entry for the career.

For a programme or a published target, test 1 has a second use. When the matching page's completion test is Atlas-set (584 of 807 are) and the body's published target states the same goal, the placement proposes that target as the outside test, applied through `atlas.page revise`. This replaces an Atlas-set threshold with one an outside body set, which the page principles prefer. It is the main purpose of the published-target waves: most of their entries should change an existing page and add no new one.

For a goal-list entry, test 1 passes when an existing page's completion test would be met by building what the entry describes; the Gap Map's passage is then added to that page's goal statements (a page holds at most eight since December 2, 2026; five before). Test 2 does not apply, because the entry states no result. Under test 3 the new breakthrough is created with the entry's text as its note and its resource links as sources, and `atlas.page define` researches the completion test and milestones. Test 4 applies when the entry is not a capability that a test can be written for.

When two bodies set different thresholds for one goal, the page keeps one as its completion test and states the other as a milestone; the revision says which and why.

## Lists and order

| Wave | Lists | Size |
|---|---|---|
| 1 | Nobel Prizes in Physics, Chemistry, Physiology or Medicine, 1901 to 2026 | 408 entries: 145, 133 and 130 distinct citations. Economics adds 65 (measured) |
| 2 | Abel Prize, Fields Medal, Turing Award: mathematics and computing, which the Nobels omit | 152 entries: 24, 68 and 60 (measured) |
| 3 | Engineering honours: Draper Prize, Queen Elizabeth Prize for Engineering, Millennium Technology Prize. Also the Crafoord Prize (astronomy, geosciences, biosciences) and the Lasker clinical award | 181 entries: Draper 26, Queen Elizabeth 10, Millennium Technology 17, Crafoord 53, Lasker clinical 75 years with names but no citation (measured) |
| 4 | Challenges: Hilbert's 23 and Smale's 18 problems, DARPA challenges, every XPRIZE, Longitude Prizes, NASA Centennial Challenges, Kremer, Orteig, Feynman, Netflix, and the machine-learning prizes. The seven Millennium problems are already in | 117 entries before repeats: Hilbert 24 (with the unpublished 24th), Smale 18, XPRIZE 24 past and 9 on its own site, NASA Centennial 13, DARPA challenges 4 current, single prizes 25 (measured; see the gaps below) |
| 5 | ARPA-E programmes, 2009 to date. First of the agencies because its funding announcements publish metric tables | ARPA-E 105, of which 87 are focused programmes and 18 are open calls, scale-up rounds or untyped; ARPA-H 42 (measured) |
| 6 | DARPA programmes: current ones first, then past programmes with published targets and outcomes (ARPANET, the Grand Challenges' parent programmes, ADEPT) | 782 programmes: 233 current and 549 completed (measured) |
| 7 | Prizes that mostly repeat wave 1: Lasker basic award, Breakthrough, Kavli, Wolf, Shaw, Gairdner, Japan and Kyoto Prizes | 775 entries: Breakthrough 108, Kavli 30, Wolf 253, Shaw 71, Japan 86, Kyoto 84, Lasker basic 75 and Gairdner 68 years with names but no citation (measured) |
| 8 | Published targets in energy and industry: DOE Energy Earthshots, the DOE hydrogen programme's multi-year targets, US Advanced Battery Consortium goals, the IRDS semiconductor roadmap, the ITU's 6G requirements | Energy Earthshots 8 targets; USABC 9 goal tables with 123 rows; ITU 6G framework 15 capabilities, 9 with numbers. The DOE hydrogen plan (about 8 target tables) and the IRDS tables are not counted (measured from their sites) |
| 9 | Published targets in health: WHO target product profiles and preferred product characteristics, WHO criteria for certifying elimination or eradication of a disease, CEPI's 100 Days Mission | WHO directory of target product profiles: 199 records, by WHO and by others, 114 active (measured; worklist built). WHO elimination and eradication criteria: a criteria document found for 14 diseases. CEPI: one target |
| 10 | Community assessments and benchmarks: CASP, CAFA, the DREAM challenges, machine-learning benchmarks with a published pass mark, RoboCup's 2050 goal | CASP 17 editions, CAFA 6, DREAM 85 challenges; none publishes a pass mark. Machine-learning prizes with a stated winning condition: 8 found. RoboCup: one goal (measured from their sites) |
| 11 | Decadal surveys and mission requirements: the National Academies decadal surveys, the particle-physics P5 report, top-level requirements of NASA, ESA and ITER missions | The five decadal surveys and the P5 report rank priorities and set no measurable targets. Mission requirement documents do: ITER 6 goals, LISA about 24, Roman 6, SKA1 54, High-Luminosity LHC 2, Rubin 29 tables (measured from their sites) |
| 12 | Standards-body criteria: the criteria for redefining the second, the IUPAC and IUPAP criteria for recognising a new element, and others found in step 1 | Redefining the second: 8 mandatory criteria. Recognising a new element: 12 criteria. Three more found: the kilogram and kelvin conditions (already met), the 5G minimum requirements (13) and the criteria for a geological boundary (8) (measured from their sites) |
| 13 | Open-problem lists: DARPA's 23 Mathematical Challenges, Science's 125 questions (2005 and 2021), chemistry's "holy grails", the Erdős problems | Erdős problems with a cash prize: 114, of which 48 are open (measured). The other lists are not yet fetched |
| 14 | Lists of reached breakthroughs, handled as honours: IEEE Milestones, ASME landmarks, ACS National Historic Chemical Landmarks, Science's Breakthrough of the Year, the Collier Trophy, the Gordon Bell Prize | 779 entries: IEEE Milestones 268, ASME landmarks 278, ACS landmarks 91, Breakthrough of the Year 30, Collier Trophy 112 (measured). Gordon Bell Prize not fetched |
| 15 | Other programme funders, handled as programmes: Japan's Moonshot R&D goals, Germany's SPRIND challenges, Wellcome Leap, the NIH BRAIN Initiative, the Gates Grand Challenges in Global Health | Japan Moonshot 10 goals, SPRIND 25 challenges, Wellcome Leap 18 programmes, NIH BRAIN 7 priority areas, Gates 14 original challenges and 254 since (measured from their sites) |
| 16 | Goal list: Convergent Research's Gap Map, version 1.0.0 (data exported July 29, 2026; public JSON under the MIT licence) | 369 foundational capabilities under 103 gaps in 20 fields, 1 to 13 capabilities per gap, median 3 (measured) |

Wave numbers are the order the lists were asked for, not the order they run. **Run order** (decision 10): the Gap Map (wave 16) first, then the Nobel sciences (wave 1) and the Economics prize, then waves 8 to 10, which mostly revise existing pages and address the 74% of Atlas-set tests, then the rest.

**The Gap Map.** It is the closest outside work to the atlas and the only list here made of open goals. It was first planned as a completeness check; it is now a list like the others, with entries in the ledger. Its 20 fields include three the atlas treats differently: Social Science (9 gaps), Metascience (5) and Biosecurity (5). The entry is the capability, not the gap (decision 13).

**Mind and Society.** No source above covers psychiatry, economics or finance well; few bodies in those fields publish thresholds. Those pages are expected to stay Atlas-set.

Two additions from the decisions: the Economics prize (58 prizes, 65 citations, measured) runs after wave 1, in ECO and FIN; ARPA-H programmes run beside ARPA-E in wave 5. IARPA and ARIA wait until the first three agencies are done.

Many programme entries will place on existing pages, since 61 pages already rest on DARPA and 16 on ARPA-E; step 1 counts how many programmes those pages already cite.

## Step 1: what the worklists show (measured November 30, 2026)

`python3 -m atlas.prizes fetch` wrote 45 worklists with 4,088 entries, before repeats between lists are removed. `python3 -m atlas.prizes sizes` prints the current count of each.

- **DARPA is far larger than estimated.** Its site lists 782 programmes, against an estimate of 250. That one list is nearly the size of the atlas (807 breakthroughs).
- **Twelve lists are read from their own publisher**: the four Nobel categories, the Gap Map, ARPA-E, ARPA-H, DARPA, the WHO profile directory, XPRIZE's current competitions, DARPA's current challenges and the Erdős problem database. Their entries carry the body's own page.
- **Thirty-three lists are read from their English Wikipedia article**, because the body publishes no table that can be read whole (1,991 entries). Wikipedia is the index only. Each such entry has no `url` until the body's own page is found at placement, and nothing on a page cites Wikipedia.
- **Three honours give names without citations**: both Lasker awards and the Gairdner award. Their entries are one per year; the citation is read from the foundation's own page at placement.
- **Not fetched.** The Gordon Bell Prize (the ACM site refuses automated readers). DARPA's 23 Mathematical Challenges, Science's 125 questions and chemistry's "holy grails" (no index found yet). DARPA's past challenges (its site lists only the four current ones). NASA's Centennial Challenges and the XPRIZE history come from Wikipedia and may be incomplete.
- **Waves 8 to 12 and 15 were checked against their publishers** by two research passes that wrote no worklist except the WHO directory; their notes are kept with the worklists (`research/`). Their findings are a reading of the publishers' pages and were spot-checked, not rechecked in full.
  - **The Energy Earthshots programme page is gone.** `energy.gov/earthshot` and six of the eight per-Shot pages return 404, with no notice of cancellation found. The April 2024 fact sheet and January 2025 report that state all eight targets are still served, and two Shot pages are live. A page that takes an Earthshot as its test cites the dated document, and the placement notes that the programme's status is unknown.
  - **The decadal surveys and the P5 report set no measurable targets.** They rank priorities, so they go to `goal.statements`. Wave 11's tests come from mission requirement documents instead (ITER, LISA, Roman, SKA, Rubin, the High-Luminosity LHC). The Habitable Worlds Observatory has no public requirements document yet.
  - **The 6G requirement values are not public.** The ITU framework gives research targets, not requirements; the requirements draft is members-only until its approval, expected in December 2026.
  - **Two sources are between editions.** The DOE hydrogen plan's page says a replacement is coming, and the IRDS 2026 edition has posted 2 documents; the 2024 edition is the last full set.
  - **The new-element criteria are guidelines for judgement**, not pass or fail; the final 2020 report could not be read, only the 2018 provisional one.
  - **The community assessments publish no pass mark.** CASP, CAFA and the DREAM challenges score entrants but state no threshold for success, so they cannot set a completion test. Their results are evidence to judge against a test set elsewhere. Wave 10 shrinks to the eight machine-learning prizes with a stated winning condition (ARC Prize, the AI Mathematical Olympiad prize, the Vesuvius Challenge and others) and RoboCup's goal.
  - **Japan's Moonshot goals and the BRAIN Initiative's priorities are qualitative.** They go to `goal.statements`, not to completion tests. SPRIND and Wellcome Leap state goals in prose with a few numbers; only a sample of their pages was read.
  - **WHO elimination criteria** were found for poliomyelitis, dracunculiasis, malaria, measles and rubella, yaws, lymphatic filariasis, onchocerciasis, trachoma, sleeping sickness, mother-to-child transmission of HIV, syphilis and hepatitis B, viral hepatitis, leprosy, and maternal and neonatal tetanus. None was found for rabies, Chagas disease or schistosomiasis, and the one for visceral leishmaniasis was not read.
  - **The Gates Grand Challenges** are 254 funding calls, most without a test; only the 14 original challenges of 2003 are in scope.
- **The Gap Map shares little wording with the atlas.** The no-model shortlist (`python3 -m atlas.prizes shortlist gap-map`) finds no capability with a page at the duplicate threshold (0.25), and 255 of 369 below 0.08. Gap Map entries are one or two sentences in their own vocabulary, so this does not show that the atlas lacks them. It shows that the shortlist cannot place them and the placement call must.
- **Fields.** The Gap Map's 20 fields include some with no home in the atlas's 67: Geophysics and Climate (40 capabilities; the atlas has Geology and Oceanography but no climate or atmosphere field), Ecology (18), Social Science beyond economics (38), Metascience (18) and Biosecurity (23). See decision 14.

## Data: no new record kind

- **The ledger is each field's existing `original_dispositions`.** It already records what happened to each entry of an outside list: `original_title`, `status` (`covered`, `added`, `not_added`), `concept_ids`, `reason`. A prize entry is appended to its home field with the list, year and citation as its title. One optional key is added, `url`, holding the prize's own page. The alternative is a new `atlas/core/prizes.jsonl`, a sixth record kind; the plan avoids it.
- **The worklist is working data** in git-ignored `atlas/data/prizes/`, like every other call record.
- **Pages carry the rest** in fields that exist: `set_by`, `set_by_kind: prize`, `threshold_quote`, `references`, `results`, `completed`.
- **Sources.** The Nobel Prize API gives every prize and citation and is public. nobelprize.org holds a presentation speech and lecture for every year, and a scientific background paper for recent decades, so even a 1905 discovery has a text that can be saved and quoted. Other bodies publish citations on their own sites. The Gap Map publishes its whole dataset as JSON (`gap-map.org/data/gapmap-data.json`), with a version and export date to cite.

## New work

One new kind of model pass, which needs the owner's decision: **one placement call per entry.** `atlas.similar` first shortlists the closest existing pages without a model. As built, the call sees the 12 closest pages in full (title, definition, completion test), the title of every other published page, and the other entries placed with it. When it points at a page it saw by title only, it is asked once more with that page in full, so an entry can take two calls. The call then picks test 1, 2, 3 or 4 and names the page or milestone. It writes nothing to `atlas/core/`; the owner reviews the output as a table before anything is applied. Everything after it uses passes already decided (`define`, `results`, `dates`, `revise`, `add`).

Code, all small:

- `atlas/prizes.py`: build the worklists, shortlist, run the placement call, apply approved placements, and `check` coverage.
- A command to create a field. `python3 -m atlas.core new` refuses a field that does not exist, and the one field added since the first import (Health and Lifestyle, November 15) was made by hand: a `field.json`, a colour, and its region in `atlas/store.py`. A `new-field` command does the same three things and nothing else. The placement call may answer "no home field"; it never creates one (decision 14).
- Three-digit IDs. Physics and Chemistry could pass 99 breakthroughs each (21 and 13 today). `new_breakthrough` already formats `PHY-100`; the pattern in `atlas/add.py:52` and the data reference say two digits. Widen and test the site with one.
- The catalog is 156 KB for 807 breakthroughs against a 300 KB budget, about 190 bytes each. 600 more fits; 800 more does not. The plan as a whole will pass that (decision 11).

## Steps and gates

0. **Decisions** (below).
1. **Worklists.** Fetch each list, split into entries, count. No model call, no write to the core. Output: exact sizes for every wave. Done on November 30 (`atlas/prizes.py`); results above. Waves 1 to 7, 9 (the WHO directory), 14 and 16 and part of 13 have worklists. The rest of waves 8 to 12 and 15 are counted from their publishers' pages but have no worklist yet, because their targets sit in documents and tables that must be read one by one.
2. **Pilot of 20 entries** chosen to hit every case: a covered entry, a new milestone, a new breakthrough from before 1950, a split prize, a body-of-work award, a refuted prize, a won challenge, an expired challenge, one the biology filter is likely to refuse, three programmes (an ARPA-E programme with a metric table, a DARPA programme that replaces an Atlas-set test, and a past DARPA programme whose target was met), and three published targets that each replace an Atlas-set test (an Energy Earthshot, a WHO target product profile and a community assessment), and two Gap Map capabilities (one that an existing page covers, and one that becomes a new page, to see whether the research finds an outside target for it). That makes 20. Measures the placement call's accuracy, the quota per entry, and how old sources save. Gate: the owner reads the 20 results.
   **Narrowed by the owner on November 30** to the Gap Map's Space Engineering field: 9 capabilities under 3 gaps. The placement call (`python3 -m atlas.prizes place gap-map --field "Space Engineering"`, Codex Sol at high effort) was run twice, 10 calls and under a minute each time. Second run: 3 covered by existing pages (ROC-01, AER-02, AER-03), 4 new (3 in AER, 1 in BME), 2 the same as an earlier entry, none needing a new field. The first run rejected the two terraforming entries for stating no end state; the rule was then changed to match decision 12, and the call was given each entry's linked resources. Six of the nine placements were the same in both runs. The owner approved the table as proposed, and it was applied the same day (`apply`, then `atlas.page define` and `results`, then `state`): four new records (AER-11, AER-12, AER-13, BME-19) with pages and first results, nine ledger rows, and the Gap Map's passage on the goal statements of six pages. What it showed: (1) one of the four new pages found an outside test (BME-19, a NASA NIAC roadmap); the other three are Atlas-set. (2) The page writer narrowed AER-12 to abiotic warming, so the biological entry folded into it by "same as" is no longer covered; a placement that folds routes together needs a route-neutral title, or the fold must be checked after the page is written. (3) Two of four pages were rejected on the first run for uncited references and passed on a second. (4) A covering page that already has five goal statements (AER-03) gets none. (5) The Gap Map's capability pages are too short to count as a readable saved copy, so statements cite the gap's page, which repeats the passage. The new pages are not published.
   **Review of the pilot pages (December 1).** The owner asked for the biological terraforming entry to be placed again; it is now AER-14. A review of the pages then changed the rules, so that the remaining Gap Map entries do not repeat the faults:
   - *The page writer* (`atlas/page.py`, define and revise prompts). A criterion states the test and no results. A general maturity scale (technology readiness levels and the like) is not a milestone unless a document about this capability names the level as a stage and says what must be demonstrated; a stage with no condition for passing is not a milestone. An Atlas-set test must be decidable from published facts, with no comparison against a hypothetical alternative and no relative term without a quoted number. The capability the record names stays the subject when only narrower tests are found.
   - *The placement call* (`atlas/prizes.py`). Two routes are the same capability only when a test of the first would be met by success along the second. A new entry is titled by its end state, not by one route to it.
   - *Questions before verdicts (December 2).* The placement call now answers four questions in its schema before it chooses an outcome: the entry's end state, the nearest page's completion test, how the two differ, and whether an earlier entry has the same end state. Both placement faults of the pilot were answers the call was never asked for. The page writer's questions gained three and one was reworded: whether the test found covers the whole capability, what decides the matter when no body has published a test, and what must be demonstrated to pass each stage; the question about results that already meet the test now says no result goes into the completion. The prose rules above stay until a batch shows the questions do the work. Placement runs on Sol 6.2. Pages are written and judged by Sol 6.2: the owner moved page writing off Astra 6.2 the same day, because Astra uses too much of the weekly Codex limit.
   - *A confirm step* (`python3 -m atlas.prizes confirm LIST`). Once a page is written, the placement call is asked again about each entry recorded on it, with that page shown in full. It writes nothing to the core; an entry that no longer fits is placed again. The Gap Map's passage goes onto a new page only after its entry is confirmed. On the pilot it confirmed seven placements and found that "Leverage Commercial Approaches" no longer fits AER-13, whose page requires assembly or expansion in orbit.
   - *The order of work for a batch* is now: place, owner reviews, apply, write the pages, confirm, state, check.
   - *The four pilot pages were revised* from one review note each (`atlas.page revise`, gpt-6.2-astra), and their results judged again. The generic readiness levels gave way to thresholds that documents about these capabilities state: safety factors from NASA's guidelines for crewed inflatable structures, the crew and stay length of NASA's Mars analogue and of its first lunar surface habitat, the international roadmap's lunar target. So outside thresholds existed for these pages; the first pass did not look for them because a general scale was to hand.
   - *AER-14 was written under the new rules* and has no readiness ladder and no results in its criteria. One page is not proof; the next batch is the test.
   - *A revision that changes milestones leaves the core check failing* (references the old wording cited are uncited) until `atlas.page results` judges the page again. Run the two together, and run nothing else that rebuilds the atlas in between.
   - *Open:* an entry that is not added has no home field for its ledger row yet. The other pilot cases (honours, challenges, programmes, published targets) are not yet piloted, and their placement rules are not yet written.
3. **Wave 1**, by category and decade, newest first. Placement table reviewed per batch, then applied. Batches are sized to the week's Codex quota.
4. **Waves 2 to 16**, same loop. After each wave the owner sees how many entries were covered, added and not added before the next begins.
5. **Keeping current.** Rerun step 1 after each announcement season; the check lists the new entries.

## Cost

A base page costs about 0.3 to 0.4% of the weekly Codex limit (measured on the November 21 batch), before its results pass. If 60% of wave 1 became new pages, that is about 245 pages, roughly one to one and a half weekly limits; milestone additions and attached sources cost less. These are estimates until the pilot measures them. Wave 1 spans several weeks of quota at any pace. The programme waves (5 and 6) are about as many entries as wave 1, but more of them should place on existing pages, where a revision or added results costs less than a new page. If half of the Gap Map's 369 capabilities became new pages, that is about 185 pages, roughly 0.6 to 0.75 of a weekly limit (estimate; the share is unknown until the pilot).

**Scale of the whole plan.** The worklists fetched so far hold 4,088 entries before repeats are removed, against 807 breakthroughs today (measured), and the published-target waves and three unfetched lists add to that. Many will repeat one another or place on existing pages, but how many become new pages cannot be known before step 1 and the pilot. A full revision of a page to replace its completion test costs about as much as a new page (measured November 20), so waves 8 to 12 are not cheap either. This is many months of Codex quota in total, which is why each wave is gated.

## Risks

- **A Nobel discovery shown as incomplete.** The writer states a test broader than what the laureates showed, and the judge then finds it unmet. The pilot checks for this; the completion test for an honour is held to the prize body's own statement.
- **Wrong merges.** `atlas.review auto` merges pages that read alike, and a discovery reads like the open goal it began. Test 2 avoids most such pairs; the rest are marked with `atlas.review distinct` before auto runs.
- **Milestone bloat.** Pages have 2 to 6 milestones. Test 2 is strict so that a page gains a prize milestone only for a direct stage.
- **The chart.** Hundreds of reached breakthroughs change a sky that is mostly dark today, and a constellation of 100 stars needs a layout check. This is a design review after the pilot, not a blocker for the data.
- **Refused biology.** Entries the OpenAI filter refuses take the existing Opus and DeepSeek route.
- **Programme targets that moved.** Agencies amend solicitations and revise targets between phases. The page cites the dated version it quotes, as existing pages do ("revision 2 of 2 July 2025"), and a later version is a tracked revision.
- **Lists named from memory.** Every list in waves 2 to 15 was named without being fetched. Step 1 has since fetched and counted waves 1 to 7, 14 and 16, and checked waves 8 to 12 and 15 against their publishers. Step 1 confirms that each exists, is public and still current, and drops or replaces any that is not.
- **A replaced test that changes a page's status.** Swapping an Atlas-set test for an outside one can turn a reached page into an open one, or the reverse. Every such page is re-judged, and a newly met one goes through the completed-breakthrough standard.
- **Targets written for a product, not a capability.** A WHO profile or a roadmap row can be narrower than the breakthrough it lands on. It then becomes a milestone, not the completion test.
- **Goal-list pages that end with an Atlas-set test.** The Gap Map states no thresholds, so a new page from it has an outside test only if the research finds one elsewhere. Where it does not, the wave adds to the 74% of Atlas-set tests. The pilot and the wave's counts report how many end each way.
- **Gap Map entries that are not breakthroughs.** Some capabilities are a dataset, a facility or a change in how research is organised. Each is still placed; those no test can be written for are not added, with the reason.
- **The Gap Map changes.** It is version 1.0 and invites contributions. The ledger records the version placed, and step 5 lists entries added since.
- **Programme outcomes are thinly published.** Agency pages announce starts more often than results. A programme whose performers published nothing leaves its breakthrough open with no results, which is accurate.

## Decisions

Decisions 1 to 13 are decided; decision 14 is open. On November 30, 2026 the owner accepted the recommendation on decisions 1 to 6, 8, 9 and 11, and set decisions 10, 12 and 13.

1. **Which lists.** Decided as recommended: the waves above.
2. **Economics.** Decided as recommended: include after wave 1, in ECO and FIN, and drop entries whose citation states no testable result.
3. **The ledger.** Decided as recommended: `original_dispositions` plus one optional `url` key, not a new file.
4. **The placement call**, one per entry, as a new kind of model pass. Decided as recommended: yes; without it placement is done by hand for about 4,000 entries.
5. **The completed-breakthrough standard.** Every met completion now gets a Fable rewrite and an Astra re-judge. Decided as recommended: apply it in full to the pilot, then decide from the pilot's change rate whether wave 1 gets it in full or by sample. Astra re-judging and dating stay for every page.
6. **Other agencies.** ARPA-H already sets tests on 15 pages, more than ARPA-E's 16 in milestones (44 against 32). Decided as recommended: add ARPA-H as a wave beside ARPA-E; leave IARPA and ARIA until the first three are done.
7. **Programme, not project, as the entry.** Decided by the owner on November 27, 2026: the programme is the entry, and each project's outcome is a result on its programme's breakthrough.
8. **The purpose line.** The plan of record says the atlas maps breakthroughs "people should work towards". Decided as recommended: add that it also maps those already reached, with the milestones that led to them.
9. **The Erdős problems.** About 1,100 problems would outnumber the atlas. Decided as recommended: take only those Erdős attached a cash prize to, and leave the rest out of scope.
10. **Order of the waves.** Set by the owner on November 30, 2026: the Gap Map (wave 16) first. Then, as recommended, the Nobel sciences (wave 1), then waves 8 to 10 (published targets and assessments) ahead of the remaining honours, because they replace Atlas-set tests on pages that already exist.
11. **The catalog budget.** The plan as a whole will pass the 300 KB limit on `catalog.json`. Decided as recommended: decide after wave 1, when the real number of new pages per wave is known.
12. **The Gap Map as a source of goals.** Decided by the owner on November 30, 2026: its entries are placed as goals, and their targets come from the atlas's own research, not from the Gap Map.
13. **Gap Map entry: capability or gap.** A gap names a problem ("Bioengineering is still done manually"); its capabilities name what could be built to close it ("AI-assisted programming of lab robots"). Decided by the owner on November 30, 2026: the capability is the entry (369), because a breakthrough is a capability and a test can be written for one. The gap's text is quoted as the reason it is a goal. Capabilities under one gap that an existing page or one another cover are placed on the same page.
14. **New fields.** Open. Some Gap Map entries have no home field (step 1 results). Recommended: the placement table lists such entries under "no home field", and the owner decides each new field, because a field changes the sky map. Likely candidates: a climate and atmosphere field, and an ecology field. Metascience entries are mostly changes in how research is organised and are expected to be not added.

## Owner decisions on the full Gap Map (December 2, 2026)

All 369 entries are now in the ledger. The owner accepted these recommendations:
- **Two new fields**, holding only Gap Map entries for now: Climate and Atmospheric Science (CLI, 16 records) and Ecology (ECL, 8). The research pipeline can add to them later.
- **Placed in existing fields:** entries whose placement asked for a missing field that an existing one holds well. These are DNA-synthesis screening (GEN), auditable voting (CRY), executable policy (SWE), cohorts, biobanks and food composition (HLT), tutoring and teaching tools (HCI) and archaeology (GEO).
- **Not added:** 125 entries, each recorded on its nearest Atlas field. Most are datasets, methods or ways of organising and funding research, or are about publishing, misinformation and governance, and none names an end state a test could check.
- **Routes:** three fusion approaches go on NUC-01, three brain-imaging approaches on OPT-05 and two electron-microscopy approaches on NEU-02.
- **Moved after the pages were written:** 12 entries became records of their own because `confirm` found a distinct capability, and one moved to CLM-11. Their passages were taken off the old pages. Where confirm disagreed with the review on any other entry, the review's call stands (`review.kept`).
- **Widened:** NEU-23, BME-19 and AER-13, the pages written from entries they turned out narrower than, are revised to the entry's end state, keeping the old test as a milestone.
- **Statement limit:** a page may hold eight goal statements, up from five. The writer is still asked for 2 to 5.

