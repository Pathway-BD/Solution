# PathwaySolution changelog

## V4.56 (2026-12-26)

- **Profile icons: feed and livestock icons added** – egg, goat, two-hump camel, shrimp and fish (for catfish: there is no catfish emoji). Corn, chicken, duck and camel were already in. 75 icons × 20 colours = 1,500 combinations.
- **Server change:** Code.gs.

## V4.55 (2026-12-26)

- **Profile icons: nine more removed** (odd or negative in a business setting): pig, snail, snake, shark, crocodile, bat, fire, lightning, chili. 70 icons × 20 colours remain. Members who had one get a new icon at random the next time they sign in, open My account or appear on the board. Chicken and rooster stay.
- **Server change:** Code.gs.

## V4.54 (2026-12-26)

- **Profile icons: the mushroom is removed.** It is no longer offered or given (79 icons × 20 colours). A member who had it gets a new icon at random the next time they sign in, open My account or appear on the board; until then the plain person icon shows.
- **Server change:** Code.gs.

## V4.53 (2026-12-26)

- **Profile icons.** Every member has an icon and a colour: 80 icons × 20 colours = 1,600 combinations.
  - A new member ID (added by the admin, an approved request, a trial, a self-serve trial) gets one at random that no other member has, and a different icon from the others while icons are left.
  - Members from before get one the next time they sign in, open My account or appear on the board.
  - Shown next to the author on board posts, comments and formula revisions, and next to the member number at the top. The Pathway team shows a green "P".
  - Members change it under Settings → My account → **Profile icon** (pick an icon and a colour, or Random, then Save icon).
  - Stored on the server with the member record ("icon.colour"). Plain emoji: no icon font or outside service.
- **Server change:** Code.gs (new psSetAvatar), Board.gs.

## V4.52 (2026-12-26)

- **DORB (de-oiled rice bran) available P corrected: 1.7 % → 0.22 %** in the built-in ingredient list (index.html SEED) and the Bangladesh defaults (BdDefaults.gs, bd_defaults_2026-12.json). 1.7 % is about the total P of rice bran; most of it is phytate P. Reference: NRC (1994) *Nutrient Requirements of Poultry*, Table 9-1, rice bran: non-phytate P about 0.2 %.
- With the corrected value, two Bangladesh layer default formulas fell short of their AvP minimum and were rebalanced with DCP (limestone lowered to keep Ca):
  - BD Layer Grower (7–16 wk): DCP 9.35 → 14.7 kg, LSP 16.75 → 13.55 kg, DORB 64.5 → 62.35 kg (AvP 0.403 %, Ca 0.905 %, ME 2752).
  - BD Layer Pre-layer: DCP 15.65 → 16.15 kg, LSP 19.85 → 19.55 kg (AvP 0.424 %).
  - All standards are still met; package check values and costs recalculated.
- Not changed (no clear entry error; to check): DDGS ME 3200 kcal (NRC 1994 lists about 2480 for corn DDGS with solubles), DORB ME 1286 (the same as wheat bran), DDGS Ca 0.10 %.
- Members' own lists and the master data (0000) are not changed.
- **Server change:** BdDefaults.gs.

## V4.51 (2026-12-26)

- **AI Review: text-only answers.** When no result can be made (the formula uses ingredients missing from the member's list; they are never substituted), the team can publish an answer with no result formula, e.g. "Please add these ingredients with prices to your list: …". The request leaves "In review" and the member sees the message.
  - Admin screen: leave the result formulas out and write at least 20 characters.
  - Gmail "[PS Answer] <id>" drafts: `"results": []` with an `answerText` of at least 20 characters.
  - An answer WITH results must still cover every formula found and pass every check, as before.
- **Server change:** Board.gs.

## V4.50 (2026-12-26)

- **Members window on smaller laptops** (1280–1440 px, 125 % zoom): the tables stay inside the white card.
  - The card is wider (up to 1180 px). Each row shows **Open** (and **+7 days** for trials); Make full member, Re-seed data, Edit, New password, Pause / Activate and Archive are under **More ▾**, which opens over the table.
  - Long emails are cut with "…" (full email on hover). "Last saved" shows the date (who saved it on hover). Numbers and dates do not wrap.
  - Below 900 px the members, archived-members and account-request tables scroll sideways inside the card instead of spilling out.
- No server change.

## V4.49 (2026-12-25)

- **Trial accounts: one sodium bicarbonate.** The master has "Sodium Bi carb" next to "Sodibicurb / Soda". A trial now keeps one, the one the default formulas use, named "Sodium Bicarbonate (Soda)" (Minerals), with a test-based price. The same for choline chloride ("Choline Chloride"). Formulas point to the kept one.
- **Default values for every member:** names such as "Sodibicurb / Soda", "Sodium Bi carb", "Sodium Bicarbonate (Soda)", "bicarb" and "NaHCO3" find sodium bicarbonate (each part of a name such as "A / B" or "A (B)" is tried). When the lab table and Feedtables give nothing, pure chemicals use their composition: sodium bicarbonate Na 27.37 %, salt Na 39.34 % and Cl 60.66 %.
- **Server change:** Code.gs, Board.gs. TR1114: Re-seed once more.

## V4.48 (2026-12-25)

- **Fix – Re-seed showed the old data (TR1114).** The page opens the data file it had open last, by its id. Re-seed renamed the old file to .bak but left it in the member's folder, so the same old file was opened again (13 formulas, duplicate additives).
  - The server now never opens a file that is not a .json data file, even by its id; it opens the newest data file instead. Saving to a replaced file is refused, so the old data cannot be written back.
  - Re-seed moves every old data file of the account (and any .bak from before) to the subfolder "Backups" (kept, not deleted) and seeds the one new data.json directly.
  - If the administrator has the account open, it reloads at once after Re-seed.
- **Server change:** Code.gs. TR1114: run Re-seed once more after deploying (its earlier .bak copies go to Backups too).

## V4.47 (2026-12-25)

- **"Try free for 7 days"** on the sign-in box: a visitor makes a trial account themselves (full name, company / farm and email, all required).
  - The same trial as one the administrator makes: TRnnnn, 7 days from the first sign-in, AI Review up to 3, Bangladesh default formulas, indicative prices, our additives only with no price, "Request full account" at the end.
  - The member number and password are shown once on the screen ("Copy both", "Sign in now"); they are never emailed.
  - Limits: one account per email address (also any member who already has it), at most 5 in an hour and 15 in a day for everyone, and a hidden robot field.
  - The administrator gets a mail "[PS Trial] New self-serve trial: TRnnnn <company>" (no password).
- **Server change:** Code.gs.

## V4.46 (2026-12-24)

Trial accounts, as set out (live check of V4.45):
- **Formulas:** only the 9 Bangladesh default formulas; the master's working formulas are no longer copied.
- **Additives:** one clean entry per Pathway product with its proper name (misspelled copies such as "Edopower Plus" and "Yeamuneup" are merged, and formulas point to the kept one), no price. Choline chloride and soda are raw materials (Minerals) with a test-based price like the others.
- **Prices:** the notice after "Create trial account" says how many raw materials got a price and which have none in the test data; the admin list shows "N no price" (the names are in its tooltip).
- **Re-seed data** (trial rows in Members): starts a trial's data again from the trial set-up. The old file is kept as a .bak in its folder.
- **Default values:** a plain "Soya" / "Soya meal" / "Soybean meal" takes the regular soybean meal from Feedtables, not the oil-rich, full-fat or expeller one. "Full fat soya" goes to the full-fat entry.
- **Server change:** Code.gs, Board.gs.

## V4.45 (2026-12-24)

- **7-day trial accounts.** Members → "Create trial account" (name / company, optional email) makes a member number TRnnnn and a password, shown once. Nothing is mailed.
  - Starts like a new member: Bangladesh default formulas; only our own additives, with no price.
  - Raw-material prices are taken from the test account (Script Property `PS_TRIAL_PRICES_FROM`, default: the first member whose number or name contains "test"; else the master prices) and each is moved 5–10 % up or down, so real prices are never shown as they are.
  - 7 days from the first sign-in. AI Review: at most 3 requests.
  - The page shows "Trial · N days left" next to the name, and a bar 2 days before the end.
  - After the end: no sign-in (old sessions end too); the sign-in box shows "Request full account", which mails the administrator (at most once a day).
  - Admin list: trial status, days left, AI requests used, "asked for full"; **+7 days** and **Make full member** (all data kept).
  - Trial requests are marked and left out of the 7-day numbers (shown as "Trial n").
- **90-day archive (daily job).** Requests answered more than 90 days ago move from "Uploads" to "Uploads_archive" (same book), and their Drive files (result formulas, review package, uploaded copy) move to the folder "archive". Nothing is deleted. Received and Needs review requests stay, however old. Members and the team still see archived requests (marked "archived") and can open the answers. Trials that ended more than 30 days ago are paused and archived (data kept; delete by hand if wanted). The daily trigger sets itself up the first time the administrator opens My requests, or run `psInstallDailyTrigger` once.
- **Default values:** "Loading default values…" from the start (no flash of "not in your list"). "Soya" (and Soy, Soyabean meal …) finds the soybean meal defaults. Premix, vitamins, soda/bicarb and other additives are "kept as sent" instead of being flagged as missing.
- **Server change:** Code.gs, Board.gs.

## V4.44 (2026-12-24)

Live persona test (P1 / P2):
- **Phone (≤ 760 px):** the side menu is a 48 px icon bar; the menu button opens it as a drawer over the page. Lists stack above the page, so labels are no longer cut. Before, the menu took 156 px of 390.
- **The administrator can send a TEST request** from AI Review (with Master data 0000). It is handled like a member's request (automatic review, Needs review, Try in formula), has no limit, is marked **TEST** in the list and the mail, and is left out of the 7-day statistics. The form shows "Admin: sent as TEST".
- **Publishing:**
  - "Publish this answer as it is" asks first and says when it is done.
  - The list's filter follows the request, so it stays in view (Answered).
  - The second button is now **"Publish my answer"**, with a note on what it replaces.
  - After publishing, the old automatic-review text is marked "(before it was published)".
- **Reading files:** a "No." column under a title row, or a serial number with gaps (1, 2, 3, 5 …) or a later start, is no longer read as a formula. The nearest header counts, and "Item no.", "Code" and "ID" are recognised too.
- **Cl / DEB:** the notes say "Cl and DEB not checked – no Cl values in the RM Matrix" when no ingredient has Cl, instead of claiming they were checked.
- **% with 2 decimals everywhere:** the default is now 2, and data still on 1 moves to 2 once. Other decimals set in Settings stay.
- **The uploaded file is kept in Drive** (in the member's folder), and the team opens it from the request ("View uploaded file"). Older requests: see the mail.
- **Paste preview:** under "Enter formula manually" the page shows what it read before Submit (formulas, totals, ingredients not found).
- **Data Input:** "Import customer Excel" is now **"Import filled-in template"**, with a note that a member's own file goes through AI Review.
- The admin's Try in formula says "not in the member's list".
- **Server change:** Board.gs (new sheet column "Uploaded file", added by itself).

## V4.43 (2026-12-24)

Persona walkthrough (small farm owner on a tablet, nutritionist on a desktop, administrator), fixes:
- **Tablet:** Try in formula stacks its two halves below 1000 px wide. No more sideways scrolling, and Max and "Find lowest cost" are no longer cut off.
- **Answer card:**
  - The result name ("Starter – least cost") keeps its room, and the standard line shortens first.
  - The stage is not repeated when the standard already names it.
- **"Fixed" in the summary is now "Corrected"** (it was read as "fixed ingredient").
- **Main changes use 2 decimals,** like every other % in AI Review.
- **Narrow side menu:** My requests has an icon instead of an empty highlight.
- **Administrator:** an empty filter says how many requests there are in all, with a "Show all" button.

## V4.42 (2026-12-24)

Review pass after the day's updates:
- **Apply keeps the formula whole.** An ingredient of the answer that is not in the member's RM Matrix is added to it on Apply, with internal data – recommended default values where available. It has no price, so the price is entered in Library. The confirmation says so. Before, it was left out and the formula no longer added up to 100%.
- Dead code removed: the old click-to-copy action of the Uploaded column.
- **Checked, no change needed:**
  - Every sheet write on the server runs under the script lock (requests, answers, decisions, the Gmail draft check), so the draft trigger and a publish from the app cannot write at the same time.
  - A choice (Apply / Decline) is blocked while one is being saved.
  - Members never receive other members' prices, the reference tables or upload IDs (the team's view alone carries the member's package data).
  - Uploads are checked for type and size (2 MB) in the page and on the server.
- **Size:** index.html is 696 KB, 214 KB as served (gzip). The largest parts are the breed guides (46 KB) and the start-up data (10 KB). A page load makes no server call before sign-in.

## V4.41 (2026-12-24)

- **Default values work without a click, with ±5%.** An ingredient missing from the member's RM Matrix gets default values in the automatic review, Try in formula and Find lowest cost.
  - It stays at the amount sent.
  - A nutrient outside the standard by no more than 5% of what the default ingredients add is accepted; beyond that the request goes to review as before. Values that rely on defaults show "≈" with ±5% in the tooltip.
  - If a needed default value is missing, the request goes to review.
  - The answer text says when defaults were used. "Add to my matrix" stays.
- **One name for the source:** members see only "Internal data – recommended default values". The team (admin) still sees the actual table and whether the reference file was found.
- **Reference file location:** the server now finds "…Matrix_reference_….xlsx" or "feedtables_reference_…" in PathwaySolution_V4_members itself (or its folder Reference), newest first.
  - A Google Sheet is read directly.
  - An .xlsx is turned into a Google Sheet once (Advanced Drive service), and the result is cached for 6 hours.
- **Answer card: Uploaded | Proposed | Diff.** The table compares the formula sent with the proposal. The Uploaded column has a light grey shade, also in Try in formula (both tables).
- **Uploaded formula not available:** the column stays, headed "Uploaded (N/A)" with N/A in each cell, under a clear notice at the top of the card and of Try in formula.
- **Apply, Decline and Try in formula stay on one line.** On a narrow screen the labels shrink instead of wrapping.
- **Same rule everywhere:** Try in formula now checks what must stay as sent (premix, additive, default values, soda without a Library limit), and lets minerals and amino acids go down to half, exactly like the automatic review. L-lysine 0.21 → 0.19 is no longer flagged.
- **Navigation:**
  - AI Review in the side menu always opens the form, and only the current item is highlighted.
  - The folder tabs "AI Review | My requests" are gone; the side menu is the one way to switch.
  - The address shows the page (#upload, #myreq…), so the browser's Back and Forward move between pages.
- **Server change:** Board.gs.

## V4.40 (2026-12-24)

- **Try in formula: Uploaded values are display only.** Clicking one no longer copies it into Trial.
- **Ingredients not in the RM Matrix get default values** (e.g. MCP). The server looks them up and returns only those rows; the tables never go to the browser or into this repository.
  - Lookup order: the member's RM Matrix first, then the **company lab average** (CP, EE, CF, Ca), then **Feedtables (INRAE-CIRAD-AFZ)** for everything else (ME, AvP, Na, amino acids, and feeds the lab table lacks).
  - Lab table fixes: the ash column is not used (100 was a placeholder for Ca carbonate and DCP), and generic maize uses the US corn row. Names like MCP, DCP, LS, soya oil, sodium bi carb and salt are matched by alias.
  - The row shows **ⓘ default**. Its tooltip says the ingredient is not in your matrix, names the source, and lists the values with no default; none are made up. Incomplete defaults also appear under Check.
  - Without a price the row shows a "no price, enter Tk/kg" box. Find lowest cost keeps such an ingredient at its amount until a price is entered.
  - **Add to my matrix** saves the ingredient, with the default values and any price entered, into the RM Matrix after a confirmation in the same row.
  - If the Feedtables file is not found, the window says so plainly.
- **Server change:** Board.gs (`psRefDefaults`) and Code.gs (action list). The company lab table is a separate file, **LabAverage.gs**, that goes only into the Apps Script project, not GitHub (ignored in .gitignore).
- **Feedtables file:** a Google Sheet named `feedtables_reference_…`, with sheets PS_compare and Mapping, in the folder **Reference** inside PathwaySolution_V4_members. An .xlsx must be opened in Google Sheets and saved as a Google Sheet.

## V4.39 (2026-12-24)

Live admin check of V4.38:
- **The team's Try in formula uses the member's own data.** Uploaded, Proposed and Trial, with their cost, nutrients and Find lowest cost, all use the requesting member's RM Matrix (prices and nutrients from the request's package), the data the answer was worked out with. Before, an admin saw the costs of the master data (51.92 instead of the 50.61 on the answer card). The window header says which prices are used.
  - The server now keeps the package for every request that has one, not only for Needs review; it goes with the mail only for review.
  - For older requests without a package, the header says the admin's master data is used.
- **Find lowest cost totals exactly 100.00%.** An ingredient left outside the calculation (not in the data) keeps its amount and takes its share of the 100%. Before: 100.19% when the master data had no premix.
- **Every ingredient % in AI Review uses 2 decimals** (more if Settings asks for more): Uploaded, Proposed, Diff, Trial, total and answer cards. No more 25.14 next to 25.3. ME stays a whole number.
- **"fixed" label for sodium bicarbonate without a Library limit,** the same in every view, and the Library limits a member saved travel with the package.
- **Server change:** Board.gs.

## V4.38 (2026-12-24)

- **Try in formula: uploaded vs proposed at a glance.** The columns are **Uploaded | Proposed | Diff | Trial %**. Diff is Proposed − Uploaded, blue for up and orange for down.
- The nutrient panel shows **Uploaded, Proposed and Trial** side by side against Min/Max, with a **cost/kg** row for each. Values outside the standard are red.
- **Older answers too:** when an answer has no stored upload (made before V4.34), the server takes the formula as uploaded from the request's review package in Drive, matched by label, else by position. While it loads, the window shows "Loading uploaded formula…".
  - Only when nothing is stored does a short note say so. That is the case for requests published at once before V4.34: the original file was only mailed, and received mail is never read.
- Decimals follow the V4.37 rule.
- **Server change:** Board.gs (`psUploadGet` fills in the uploaded formula).

## V4.37 (2026-12-24)

- **Decimals in AI Review follow Settings.** % use the "%" decimals (default 1), nutrients their own setting (ME 0), and cost the cost setting. Stored values keep full precision; only the display rounds.
  - Two exceptions: amounts under 1% (premixes, additives, amino acids) show at least 2 places, so 0.23% never reads 0.2%; and a value with 2 places or fewer (as sent, e.g. 1.35) shows as it is.
  - Applies to Try in formula (Sent, Answer, Trial, total, nutrients with their min/max), the answer cards, the "kept as sent" and Library-limit notes, and the review messages.
- **Find lowest cost rounds its result to the decimals shown and makes it exactly 100%.** Minerals and amino acids round up, so they never land just under a minimum; the largest grain takes the rest. If that rounding would break the standard, it tries one or two more places.
- No server change.

## V4.36 (2026-12-24)

- **Try in formula – Find lowest cost** (left of "Add an ingredient"). It works out the lowest cost for the trial ingredients with the same safeguards as the automatic review: premixes and additives stay, Library limits apply, sodium bicarbonate stays as sent without one, other minerals and amino acids keep at least half, Na and Cl stay near the formula sent, and the standard is met. It starts from the amounts sent.
- **Fixed (live): in Try in formula, cost and nutrients kept their first values** while the total changed. The calculation was cached under one id; it is now worked out on every change.
- **Answer window:** while the result formulas load it shows "Loading…" with a spinner, not the red "could not be opened" message. That message appears only if loading really fails.
- No server change.

## V4.35 (2026-12-24)

- **Library limits in the automatic review.** Live check: sodium bicarbonate was cut to half of what was sent (0.34 → 0.17%) and salt rose to make up the sodium.
  - The Library holds no general inclusion guideline for bicarbonate or salt. The default data has no dose and no saved Usual range for them, and the BD standards have Na but no Cl or DEB.
  - Now, for minerals, amino acids and additives, a limit in the member's own Library wins: the **dose in the RM Matrix** (kg/t, additives) or a limit **saved in Usual ranges**.
  - Without one, **sodium bicarbonate stays as sent**. Premixes and additives stay as sent (V4.32), and other minerals and amino acids may still move, but not below half of what was sent.
  - **Na and Cl** stay within ±10% of the formula sent, unless the standard sets them. A result whose **DEB** (Na+K−Cl) moves more than 10% (at least 15 mEq/kg) goes to review.
  - The notes of each result list the Library limits used. The review package carries minPct/maxPct from the Library, and draft answers are checked against them.
  - New headlines: Salt balance (Na/Cl/DEB), Outside Library limit.
- **Fixed (live): no review package when auto-publish was off.** The page made the package only when its own checks failed, so with PS_AUTO_PUBLISH = off the mail had no ps-review-<ID>.json. The package now always goes with the request, and the server keeps it (Drive and mail) whenever the request waits for review.
- **Server change:** Board.gs.

## V4.34 (2026-12-24)

- **Try in formula:** a button on every answer formula, for the member (also on Declined ones) and the team. It opens the result as an unsaved trial, with three columns side by side: **Sent** (the formula as sent; click a value to use it), **Answer**, and **Trial %** (editable).
  - It shows total, cost/kg and every nutrient against the standard, updated as you type.
  - It also lists the problems: not 100%, outside the standard, an ingredient sent but left out, a premix not as sent, not in the RM Matrix, no price.
  - You can add an ingredient or reset. **Save as new formula** adds "<name> (adjusted)". Closing changes nothing.
  - New automatic answers carry the formula as sent, with names and % only and no prices; older answers show Answer and Trial only.
- **Reasons at a glance:** why a request waits for review is sorted into short headlines: Ingredient not in your list, Missing price, Below standard, Ingredient dropped (premix/additive), No matching standard, Amounts don't add up, File unreadable, Formula count mismatch, Consulting – manual, Auto-publish off.
  - The ingredients concerned are listed with each headline.
  - The member sees friendly wording ("Some ingredients have no price in your RM Matrix: Soya Oil") in My requests and the answer window.
  - The team sees the headline in the list and the detail, with the technical details on hover. The [PS Upload] mail subject ("Auto: Needs review – Missing price") and a "WHY:" line in the body carry it too.
  - A rejected "[PS Answer]" draft gets the headline in its subject and a "WHY:" line.
- **Decline with a reason:** the member picks Too expensive, Nutrient concern, Ingredient not available, Not practical or Other, and can add a short note. The reason shows as a headline on the answer card, for the member and the team. Stored in a new sheet column, "Decline reasons".
- **Server change:** Board.gs.

## V4.33 (2026-12-24)

- **Off switch for automatic publishing.** Set Script Property `PS_AUTO_PUBLISH` = `off` (any case). The server then sends every automatic answer to Needs review, even when the page says it passed, with the reason "automatic publishing is switched off". The member sees "In review". The results and the review package stay, and Gmail drafts and "Publish the answer" keep working. When the property is unset or holds anything else, automatic publishing is on.
- **Server change:** Board.gs.

## V4.32 (2026-12-24)

Live QA: an automatic answer cut a "Vitamin & Minerals Premix" (0.23%) and sodium bicarbonate to 0%. Both were filed under Minerals, so they were treated as free minerals. About Tk 1.38 of the Tk 3.41 "saving" came from leaving the premix out, while the answer text said premixes were kept.
- **Fixed by name, whatever the category:** premixes, vitamins, trace-mineral premixes, coccidiostats and other medications, enzymes, toxin binders, acidifiers, pro- and prebiotics, antioxidants, choline, betaine, emulsifiers, flavours, pigments and yeasts keep the amount sent. This applies in every least-cost run, not only in AI Review, and in the review package for draft answers.
- **Minerals and amino acids** (salt, soda, DCP/MCP, limestone, Met, Lys, Thr …) may still be adjusted, but not below half of what was sent.
- **New safeguard, in the page and again on the server:** an automatic answer is published only if no ingredient that was sent is left out and every fixed ingredient is exactly as sent. Otherwise it goes to Needs review with the names. An older page that does not report this check is never published.
- The answer text now says "Every ingredient you sent is kept; premixes and additives at the amount you sent", and each result lists them with their % ("kept as sent: Vitamin & Minerals Premix 0.23%").
- **Server change:** Board.gs.

## V4.31 (2026-12-24)

- **Test accounts without the daily upload limit.** Script Property `PS_UPLOAD_LIMIT_EXEMPT` holds member numbers or login names, separated by commas, e.g. `1011, ahmed-test` (any case). Members in it skip the limit of 5 requests in 24 hours. The limit of 60 requests a day for everyone together stays. With the property empty or missing, nothing changes.
- **Server change:** Board.gs.

## V4.30 (2026-12-24)

QA pass of the whole AI Review flow. A new end-to-end test (tests/e2e.test.js) runs the real page against the real server code, with 35 checks.
- **Fixed: Excel files were not read by the automatic review.** The .xlsx reader was given the wrong kind of buffer, so every Excel request went to Needs review with "The file could not be read". Only CSV and pasted text had been tested. A 3-stage Excel fixture is now in the tests.
- The administrator's request detail shows the upload **ID** (to match the mail and "[PS Answer] <ID>" drafts), the number of formulas in the file, and Handled by.
- No server change.

## V4.29 (2026-12-24)

- **Answers from Gmail drafts, cost line:** the cost of the formula sent is compared only when every ingredient in it has a price. An unpriced or unmatched item (e.g. Soya oil) used to count as 0, which made the old formula look cheaper and the new one look dearer. In that case it now reads "49.44 Tk/kg (no comparison: no price in the formula sent for Soya Oil, …)". A cost written in the draft is not used then. Items without a price in the result (premixes) are named: "not costed: Premix".
- **Server change:** Board.gs.

## V4.28 (2026-12-24)

- **AI Review form on one screen**, with no scrolling, at 1366×768 and 1440×900 with the sidebar open; Submit ends near y=640.
  - The service cards are shorter: icon beside the title, short text.
  - Each step's heading and hint are on one line.
  - Step 2 (upload or type) and step 3 (Animal, Stage, Target, Note) sit side by side, with Submit full width under them.
  - Narrow windows put step 3 under step 2, and phones keep one column. No change to what is sent.

## V4.27 (2026-12-24)

- Automatic review, ingredient names: when several of the member's ingredients fit a name, the one **with a price** is taken first, then the one named most like the line sent, then a plain item over a feed-mix item. In the live test "Sodium Bicarbonate" took the unpriced "Sodibicurb / Soda" although a priced "Sodium Bi carb" was there. More names for sodium bicarbonate: Sodium Bicarbonate, Sodium Bi carb, Soda bicarb, NaHCO3, Bicarbonate.
- No server change.

## V4.26 (2026-12-24)

- **No internal ids for members.** Upload ids (e.g. UMY14JR0WK8) are no longer shown to members: not on the thank-you box (it shows type, file and time), not in result names, tabs or the answer window. Ids stay in the administrator's views, the mails and the sheet.
- An applied result formula is named "<Stage> – <type> (<date>)", e.g. "Grower – Auto Formula (24 Dec 2026)", with any id taken out; its note says "From AI Review, answered <date>".
- **Who answered it:** the Uploads sheet records *Handled by* (Auto / Claude draft / Admin) and *Handled at*. The [PS Upload] mail has a line "Handled by: Auto" or "Handled by: waiting (…)". An answer from a Claude draft or from the administrator sends the owner a short mail "[PS Upload][Answered] <id> · Handled by: …", so a weekly count can be taken from Gmail.
- The administrator's All requests page shows the **last 7 days**: received, Auto (%), Claude draft, Admin, Needs review. Each Claude draft is a request where Claude was used.
- The sidebar page **Review** is now called **Data Input** (entering customer data in the template), so it is not mixed up with AI Review. It works as before.
- **Server change:** Board.gs (two more Uploads columns, added automatically).

## V4.25 (2026-12-24)

- **Answers from Gmail drafts, without using the app's screens.** A request that the automatic review cannot publish keeps a **review package**: the formulas as sent, the member's ingredients with nutrients and prices, and the standard of each formula. It goes into the member's Drive folder and is attached to the [PS Upload] mail as `ps-review-<id>.json`.
  - The answer is saved as a Gmail **draft** (not sent) in the script owner's mailbox, subject `[PS Answer] <id>`, with the answer JSON as its text.
  - The new trigger `psReviewDrafts` runs every 10 minutes and checks each such draft against the package kept on the server: one result per formula, the member's own ingredients only, 100%, priced, premixes and additives as sent, within the top limits, every nutrient within its standard.
  - It publishes the answer and deletes the draft, or renames the draft `[PS Answer rejected] <id>` with the reasons and writes them to the sheet.
  - Drafts only: mail received from others is never read. Format and checks: `docs/ps-review-schema.md`.
- **Server change:** Board.gs (package in `psUploadSend`, a new *Review package* column, `psReviewDrafts`, `psInstallReviewTrigger`, `psReviewDraftsNow`) and Code.gs (registers `psReviewDraftsNow`).
- **One-time step:** run `psInstallReviewTrigger` in the editor and allow Gmail access.

## V4.24 (2026-12-24)

Fixes from the live test of the automatic review (member 1011, a pasted 3-stage formula that went to Needs review):
- A serial-number column (No., #, S/N, Sl, Sr, or plain 1, 2, 3 …) is no longer read as a formula (it gave "total 107" and "0 of 4 formulas").
- Pasted tables separated by spaces ("1. Corn 52% 55% 58%") and a heading line ("No. Ingredient Starter Grower Finisher") are read column by column; an empty first cell keeps the columns in line.
- Stage per formula from its column heading (Pre-starter, Starter, Grower, Finisher, Pre-lay, Layer 1/2 …), so Stage can be left blank.
- More names: Soya / Soybean / Soy = soybean meal; Soya oil / Soybean oil (no longer taken for Soya Meal); Palm oil on its own; any "… Premix" (e.g. "Vitamin & Minerals Premix") finds the premix, linked premixes included. An ingredient with no price still sends the request to review, naming it ("no price in your RM Matrix: Soya Oil"); premixes and additives need no price (kept as sent).
- Older answers with one result formula (V4.17–V4.20) open again: the server reads the snapshot in any of its forms and, if the file id in the sheet cannot be opened, finds the file "AI review <id>.json" in the member's Board formulas folder. If it still cannot be read, the member gets "Try again"; the administrator also sees the reason.
- **Server change:** Board.gs only. Paste it and deploy a new version.

## V4.23 (2026-12-24)

- **Automatic AI Review (Auto Formula).** When a member sends a request, their own page reads the file or pasted text (xlsx, csv, txt): every formula in it is found (each stage column or sheet; price columns and the total row are left out), the ingredients are matched to the member's RM Matrix (names and common aliases: corn → Maize, SBM → Soya Meal, DL-Methionine → L-Meth …; of two matches the priced one), the standard is chosen from the animal and stage (BD std · Broiler Starter / Grower / Finisher …), and the least-cost formula is worked out with the member's own prices. Grains, meals and oils move at most ±5 points from the formula sent (±10 if needed); minerals and amino acids follow the optimizer's limits; premixes and additives stay as sent.
- **Safeguards – published only when all hold, checked again on the server:** a formula was found; one result for every formula found (3 sent → 3 answered); every ingredient matched and priced; every result adds up to 100%; every nutrient within its standard. Otherwise the request is "Needs review" with the reasons (member sees "In review"); the results found so far are kept as a draft for the team. Technical Consulting and Nutrient Check with a matrix always go to the team. Publishing or answering by hand is refused while a formula found in the file has no result.
- The member's thank-you box says "Your answer is ready in My requests" when it was published at once, otherwise "within 24 hours". The [PS Upload] mail says "Auto: Published" or "Auto: Needs review" with the reasons; the Uploads sheet gets "Formulas in file" and "Auto review".
- **Optimizer:** "Feed mix items" now count by their sub-category: MCP, sodium bicarbonate (also when filed under Additives), Lys, Meth and other mineral sources and synthetic amino acids are free to move (with an automatic top: amino acids 0.5%, soda 0.5%, salt 0.6%, MCP/DCP 3%), while premixes, additives (Lipidol, Endo-Power, choline …) and enzymes keep their amount. No member data needs changing.
- **Master data (0000)** gets the BD default standards (Broiler, Layer) when the administrator opens it, once; no prices. Master data is the administrator's workspace for AI Review working formulas: members never see it.
- **Server change:** Board.gs (automatic review check in `psUploadSend`, count safeguard in `psUploadAnswer` / `psUploadSetStatus`, 2 more Uploads columns added automatically), BdDefaults.gs (`psBdStandards`), Code.gs (registers it). Paste the three files and deploy a new version. No new trigger or permission.

## V4.22 (2026-12-24)

- **My requests** is its own page under AI Review (sidebar: "└ My requests"; also a tab next to AI Review). It lists the requests as a board: received, type, file, number of result formulas, status, answered. Clicking a row opens the whole answer in the wide window. The right-side panel is gone; the AI Review form has the page to itself (max 960 px, centred).
- **New answers are announced:** a count on "AI Review" in the sidebar and on the My requests tab, a "New" mark on the row, and after sign-in a notice "You have 1 new answer from AI Review – View". Opening the answer clears it (kept in this browser). No email.
- After sending, the thank-you box has a "My requests" button.
- **Needs review:** the administrator can hold a request ("Needs review"); the member then sees "In review" and no answer until it is published ("Publish the answer").
- Administrator: "All requests" (the My requests tab) with filters (Open / Needs review / Answered / All, by type) and oldest-first order, so requests are handled in the order received; Technical Consulting rows are marked.
- **Server change:** Board.gs (`psUploadSetStatus`; members see "In review" with no answer while a request needs review) and Code.gs (registers `psUploadSetStatus`). Paste both and deploy a new version.

## V4.21 (2026-12-24)

- AI Review answers no longer squeeze into the narrow My requests panel. The panel card shows a short summary (answered date, number of result formulas, choices made) and a **View answer** button; the answer opens in a wide window (880 px).
- **Several result formulas per answer** (e.g. starter, grower and finisher sent in one file). Each has a label (the stage) and a short summary: Cost (before → after), Fixed, Main changes, Notes. The window shows them as tabs, with Apply / Decline per formula and **Apply all**; each choice is recorded (status "Chosen 1/3", then "Applied 2/3", "Applied" or "Declined").
- The answer text shows as a list: one point per line.
- Administrator: the answer form takes up to 8 result formulas, each with a label and the four summary fields ("+ Add result formula").
- **Server change:** Board.gs: `psUploadAnswer` takes `results` (still takes one `formula`), `psUploadGet` returns `results`, `psUploadDecide` takes `index` (one formula) or none (every one not yet chosen); the Uploads sheet gets 2 more columns, "Result formulas" and "Decisions", added automatically. Earlier answers read as one result. Paste Board.gs and deploy a new version. Until then the app works as before: one result formula per answer (the first one is saved).

## V4.20 (2026-12-24)

- AI Review layout: set widths instead of stretching. What over-expanded before: the page grid (no max width), the form column (everything left of a fixed 340 px panel), the three cards and the upload / manual columns (1fr each with no limit), and the manual textarea (grew with the column).
  - The page is at most 1200 px wide and centred; the form takes the rest and My requests is 280–320 px (`clamp`), 16 px apart.
  - Service cards: three equal columns with 12 px padding and smaller icons; equal heights.
  - Upload and manual entry: 50:50, 170–190 px high (`clamp`), the textarea no longer grows or resizes; compact drop area.
  - Spacing on an 8 / 12 / 16 / 24 px scale.
- Widths: from about 1000 px of work area (most desktops, 1280–1920) the panel sits on the right; below that (tablets) it goes under the form, full width, and folds to a bar. When the form itself is narrower than 600 px, cards, upload / manual and dropdowns become one column (container query). No horizontal scrolling at 800–1920 px.
- Client only; no server file changed.

## V4.19 (2026-12-24)

- AI Review: **My requests** is now a panel on the right of the form (members). It folds to a thin "My requests (n)" bar with one click and opens again the same way; the choice is kept in this browser. Each request is a compact card (type, status, file, date) that opens in place with the answer and result formula.
- The form keeps its rows with the panel open: 3 service cards in one row, upload | OR | manual side by side, 3 dropdowns in one row (checked at 1280, 1366 and 1920 wide). If the window is too narrow for both, the panel folds by itself; opening it then lays it over the form instead of squeezing it.
- Client only; no server file changed.

## V4.18 (2026-12-24)

- AI Review send form redesigned (modern, minimal):
  1. **Select a service**: three cards with icon, title and short description – Auto Formula (calculator), Nutrient Check (bar chart), **Technical Consulting** (chat; renamed from Consulting everywhere). The selected card has a green frame, light green fill and a check badge.
  2. **Upload your formula**: a large drag-and-drop area with "Browse files" is the main way; an "OR" divider separates "Enter formula manually" (example placeholder). The Nutrient Check matrix row stays (also takes a dropped file).
  3. **Additional information (optional)**: Animal, Stage and Target / concern dropdowns and a Note with practical examples.
  - Full-width "Submit request →" button. The form now uses the full width; My requests is below it.
- Server (Board.gs): Animal, Stage and Target / concern go into the mail body and three new columns of the Uploads sheet (added automatically); "Technical Consulting" in the mail. Paste Board.gs and deploy a new version.

## V4.17 (2026-12-24)

- **AI Review** is now its own page, with its own sidebar button (sparkle icon) after Library. Review keeps only Customer requests.
- The page shows the send form (left) and **My requests** (right): date, type (Auto Formula / Nutrient Check / Consulting), file, status (Received / Answered / Applied / Declined). Click a row to see the note, the answer and the result formula.
- **Result formula:** the administrator opens AI Review (all members' requests), writes the answer and can pick one of their own formulas as the result. It is stored price-free (same snapshot as board formulas) in the member's "Board formulas" folder; the Uploads row gets Status = Answered, the answer, the time and the file id. Answer and Status can also be typed into the sheet by hand.
- The member clicks **Apply to my formulas** (adds it as a new formula "<name> (AI Review)"; ingredients not in their RM Matrix are left out and named) or **Decline**. The choice and time are written to the Uploads row (Decision, Decided). A new answer clears an earlier choice.
- **Server change:** Board.gs (new `psUploadList`, `psUploadGet`, `psUploadAnswer`, `psUploadDecide`; Uploads sheet gets 5 more columns, added automatically; request IDs get 2 random characters) and Code.gs (`doPost` registers the four). Paste both and deploy a new version.

## V4.16.1 (2026-12-24)

- Ask Pathway, shorter choices under "What would you like to do?":
  - **Auto Formula**: Formula suggestion & least-cost formula.
  - **Nutrient Check**: Check nutrient levels and energy of your current formula. A second slot "Nutrient matrix" appears with "Please upload your nutrient matrix too. Without it, we handle this as Auto Formula." Sent without a matrix, the server handles it as Auto Formula (mail subject `[L1]`, body "Nutrient Check asked, no matrix file sent", sheet Level "L1 (from L2, no matrix)").
  - **Consulting**: Get a consulting proposal. Our team will review it and contact you for an online meeting. Please include details and supporting data.
- After sending: Auto Formula / Nutrient Check show "Thank you. Your answer will be sent by email in about 30 minutes to 1 hour."; Consulting shows "Thank you. Our team will review your request and contact you about the consulting."
- File rules, limits and the Gmail/sheet flow are unchanged; the matrix file follows the same rules and is attached to the same mail.
- **Server change (Board.gs only):** `psUploadSend` takes the matrix file and the new level names; new helper `upFile_`. Paste Board.gs into Apps Script and deploy a new version.

## V4.16 (2026-12-24)

- **Ask Pathway** (Review → Ask Pathway): a member sends a formula file to Pathway and gets the answer by email.
  1. First they choose what they want: **L1 Tidy up my formula** (standard layout, ingredient names matched), **L2 Nutrient check vs. standard**, or **L3 Improvement suggestions** (ingredients / cost). File and text fields stay locked until a level is chosen.
  2. One Excel or text file (.xlsx, .xls, .csv, .txt) up to 2 MB, or pasted text, plus an optional note. A larger file, a PDF, a picture or any other type is refused with: "Only Excel and text (memo) files up to 2 MB are accepted. If your file is larger, contains large images, or is a PDF, please contact us separately." The server checks again, including the first bytes, so a renamed PDF is refused too.
  3. After sending: "Received. We'll reply by email." with a reference number and how many files are left. Up to 5 files per member in 24 hours (60 in total).
- Server (Board.gs, new `psUploadSend`, registered in Code.gs `doPost`): mails the file as an attachment to the Gmail of the account that runs the script (`Session.getEffectiveUser()`; no address in index.html), subject `[PS Upload][L2] <member no> <file name>`, body with member number, name, email, level, note, time and reference; Reply goes to the member's email. Each upload is logged in the sheet "Uploads" of the new spreadsheet "PathwaySolution uploads" (made in the members folder on the first upload): time, ID, member, level, file name, size, note, Status = Received. No third-party service is used.
- **Server change:** paste Code.gs and Board.gs into Apps Script and deploy a new version (details in the PR). Until then, sending shows "Sending files is not available yet."

## V4.15.6 (2026-12-23)

- The phone screen is the existing "Please use a desktop or tablet" page (smartphones only; tablets and desktops open the app as before). Under its **Leave page** button there is now **Send link to desktop** with **Send via WhatsApp** (`wa.me/?text=…`) and **Send via Email** (`mailto:`), message "PathwaySolution - open this link on your computer: <page URL>" from the current address. There is no way to continue on the phone.
- The separate screen added in V4.15.5 (with "Continue on this phone") is removed.
- Analytics: only the event names `mobile_gate_whatsapp`, `mobile_gate_email`, `mobile_gate_leave`.
- Client only; no server file changed.

## V4.15.5 (2026-12-23)

- Phone "open on desktop" screen for people who scan the brochure QR code: on a touch device with a screen narrower than 768px, a card with the Pathway logo is shown before the sign-in screen – "PathwaySolution works best on a computer".
  - **Send via WhatsApp** opens `https://wa.me/?text=…` (pick your own chat, "Message yourself"); **Send via Email** opens a new mail (`mailto:`) with subject and text, ready for your own address. The message is "PathwaySolution - open this link on your computer: <page URL>", built from the current address (`location.origin + location.pathname`).
  - **Leave page** goes back (or closes the tab / opens about:blank when there is no history); **Continue on this phone** hides the screen for this browser session only.
  - Analytics: only the event names `mobile_gate_whatsapp`, `mobile_gate_email`, `mobile_gate_continue`, `mobile_gate_leave` – no personal data.
  - Computers (wider than 768px, with or without touch) never see it.
- Client only; no server file changed.

## V4.15.4 (2026-12-23)

- Formula history · Compare: the newest version (left) is marked **Current** with a green frame. The kg / % / Tk buttons moved up into the top bar, next to Summary / Compare. Date and time sit on two lines under each version so all 10 versions fit, and the table uses the full width.
- Formula history · Summary: the raw-cost chart no longer starts at 0 – it leaves room around the values (the spread or 5% of the cost, whichever is larger), so changes are visible without looking bigger than they are. The values stay on each point.
- Summary: "Top 3" is now **Main ingredients** – the 3rd largest is in it only when it reaches 20% of the batch; otherwise it is in Other ingredients.
- Client only; no server file changed.

## V4.15.3 (2026-12-18)

- Formula history · Summary: the raw-cost chart starts at 0 (top set automatically), and each point shows its value with 1 decimal, without hovering.
- Formula history · Compare: buttons under the table switch between **kg**, **%** (share of the batch; change in percentage points) and **Tk** (each ingredient's cost in the batch = kg × its price when that version was saved; 1 decimal, none from 100 up), with a Batch cost row in the Tk view. The newest version stays on the left.
- Client only; no server file changed.

## V4.15.2 (2026-12-18)

- Formula history: the Key changes sheet is gone; it opens on **Summary**, then **Compare**.
- Summary and Compare show the raw cost only at the prices of the day each version was saved (the "today's prices" line and row are gone); the cost chart is a little taller.
- Compare: the newest version is on the left.
- Fix: the V4.15 card style reused a class name of the Board's comment box (`.fxc`); removed with the Key changes sheet.
- Client only; no server file changed.

## V4.15.1 (2026-12-18)

- New **Fit Min/Max** button next to Add ingredient (shown once any Min or Max is typed): it changes the kg so every ingredient is inside its own Min/Max, with as little change as possible – the balancer moves first; feed-mix items and additives without limits keep their amount. No nutrient targets are used. Undo puts it back. When the limits cannot all be met, it names them (e.g. "The Min values add up to 100.5% … Largest: Soya Meal 99.5%, Salt 1.0%").
- Fix – Auto-formulate said "Limits conflict" with no real reason: with "keep usual ranges" on, the automatic usual Max of an ingredient could be lower than the Min the user typed. The user's Min now wins over the automatic range; if the closest-possible search still fails with the automatic ranges, it is tried without them; and an ingredient whose lowest amount is above its highest is named. The general message now points to Fit Min/Max.
- Client only; no server file changed.

## V4.15 (2026-12-18)

- Formula history has three sheets, switched with buttons at the top (next to X):
  - **Key changes** (opens first): one card per save, newest first – which ingredients changed (kg before → after, added / removed), the raw cost change, and the date and time of the save (and its note).
  - **Summary**: raw cost per kg on the left; on the right two charts – the top 3 ingredients, and the other ingredients on their own scale (so small changes show).
  - **Compare**: the kg table per version, with date and time under each version.
- Only the latest 10 versions are shown ("Latest 10 of 12 versions").
- Shorter texts in Formula history and Price simulation.
- Price simulation: the per-batch box opens on one bag (e.g. 50 kg); the 50 kg button comes first. "Price now" and "New price" show the unit (Tk/kg).
- Client only; no server file changed.

## V4.14.9 (2026-12-18)

- New versions go in by themselves: when the site is updated, an open page (and a page opened from the cache) reloads on its own to the new version – no Reload button to click. It waits while something could be lost (cloud changes not saved yet, a popup open, or typing in a box) and reloads as soon as that is over. Right after such a reload it does not reload again; in that rare case the old "new version" bar is shown instead.
- Newer data from another computer already loads on its own when this browser has no unsaved changes (only then is the "Newer data on the server" bar shown).
- Price simulation: the left and right columns are the same height – the pie card stretches to fill, so there is no empty space beside or under it.
- Client only; no server file changed.

## V4.14.8 (2026-12-18)

- Price simulation: "Cost effect /kg" shows 1 decimal.
- "Change all prices by" moved to the right column, above the pie chart and as wide as it; the cost boxes and the ingredient table fill the full left column, and the popup is a little wider – no empty gap in the middle.
- Client only; no server file changed.

## V4.14.7 (2026-12-18)

- Price simulation: the Margin box is gone. The pie chart card now starts at the top on the right, beside the cost boxes, "Change all prices by" and the ingredient table, so the space beside the boxes is used.
- Pie legend in two even columns (2 × n): names line up, each % right beside its name column; a long name is shortened with "…" (full name on hover).
- Client only; no server file changed.

## V4.14.6 (2026-12-18)

- Price simulation: the Total cost /kg box is gone (it added the packing etc. costs, not needed here). The cost boxes now have their own soft colour (green, blue, yellow) with a coloured edge, and the difference sits in a small pill next to the new value.
- "Change all prices by" sits beside the boxes instead of on its own row; the pie chart is in a tinted card.
- Pie legend: each % sits right after its ingredient name, and the names flow in rows, so there is no empty gap between name and % and the list is shorter.
- Client only; no server file changed.

## V4.14.5 (2026-12-18)

- Price simulation pie: **Tk / %** buttons switch between the share of the raw cost (at the new prices) and the share of the batch by weight. The 3 largest ingredients (and any of 30% or more) carry their name and % on the chart; the smaller ones share one green tone in different strengths. The cost in the middle shows 1 decimal (e.g. Tk 51.4).
- Price simulation summary: amounts with 1 decimal, and none from 100 up (e.g. Tk 53.3, Tk 53,339). Each box shows Now → New and the difference, with a note on what it includes (raw cost: ingredients only; total cost: raw cost + wastage, packing, mfg, transport, loading, commission, marketing). The per-batch box has buttons for the whole batch (e.g. 1,000 kg) or one bag (the formula's bag size, e.g. 50 kg).
- Price simulation buttons (RM, Change RM, Update RM with new prices) moved from the bottom to the top bar, next to a new X close button; the bar stays in view while scrolling, and the RM message shows under it.
- Default decimals: inclusion % now 1 place, nutrient values 2 places. Data still on the old defaults (% 2, nutrients 3) moves to the new ones once; other numbers set in Settings → Decimal places stay.
- Client only; no server file changed.

## V4.14.4 (2026-12-18)

- Google Tag Manager (GTM-WF6W245L, from V4.14.2) removed: visits are counted once, in GA4 G-VTL7HPKJYM.
- The member number is kept as the GA4 user property `member_no` (`admin` for the administrator): from a saved sign-in before the first page view (so "Keep me signed in" visits count per member), and at sign-in; cleared on Sign out. Still only the number – no name, email or password. To see it in reports, register `member_no` as a user-scoped custom dimension (and `member_no` / `board` as event-scoped) in GA4 Admin → Custom definitions.
- Sign-in screen: the box now reads just "Keep me signed in on this computer" (the 12 months are no longer shown; the sign-in is still kept for 12 months).
- Client only; no server file changed.

## V4.14.3 (2026-12-18)

- **Google Analytics 4** (gtag.js, measurement ID G-VTL7HPKJYM) in the page head, only on the published site pathway-bd.github.io. Page views carry `page_path` (/Solution/…) so this program's traffic can be filtered from the other site on the same stream.
- Events: `login` (with `member_no` only – never name, email or password; `admin` for the administrator), `formula_save` (Save version, Package), `formula_calculate` (Find lowest cost), `board_post` (new post, with `board`: notice/free). No formula data, prices or personal details are sent.
- The Google Tag Manager container from V4.14.2 stays.
- Client only; no server file changed.

## V4.14.2 (2026-12-18)

- Visit counting with **Google Tag Manager** (container GTM-WF6W245L), only on the published site pathway-bd.github.io (also when opened as the installed app). Not loaded on test copies, localhost or the Apps Script page. Nothing about the member is sent. For visits to show in Google Analytics, the container needs a GA4 tag (Google tag with the G-… measurement ID) that fires on all pages, and the container must be published. Client only.

## V4.14.1 (2026-12-18)

Price simulation popup:
- Type the **new price** of each ingredient (instead of a % change); the % change is shown next to it. "Change all prices by %" still fills every new price.
- The chart on the right is now a **pie (donut) of each ingredient's share of the raw cost** at the new prices.
- The bottom bar stays visible (the Close button was cut off). It has **RM** (choose an RM) + **Change RM** on the left and **Update RM with new prices** on the right; close with × at the top or by clicking outside.
- **Update RM with new prices** writes the typed prices into the RM the formula uses (customer RM rows, or our ingredient prices with an entry in the price history), after a check that lists every change (Back / Update RM). Feed-mix ingredients keep their feed-mix price.
- **Change RM** makes the formula use the chosen RM. If that RM has no data for an ingredient of the formula, it says which ones ("… has no data for …. This formula cannot be changed to this RM.") and does not change it.
- Client only; no server file changed.

## V4.14 (2026-12-18)

**Formula history and price simulation** (two buttons under Save version and Find lowest cost, each opens a popup):
- **Formula history**: all saved versions of the formula (and the current one if it changed since), with a chart of the raw cost per kg by version (at the prices when each version was saved, and at today's prices), a chart of each ingredient's share of the batch, and a table of kg per version with the change from the version before.
- **Price simulation**: change ingredient prices by % (one by one or all at once) and see the raw cost per kg, per batch, total cost and margin. The formula stays as it is and nothing is saved. A chart shows which ingredients' prices matter most (+10% each).

**Start-up from this browser** (target: data on screen in under 1 second):
- After each load from or save to the server, the member's data, its version and the Notices / Free board lists are kept in this browser (IndexedDB; localStorage if that fails), only for the member who is signed in.
- With a saved sign-in, the work screen and board lists show from there at once; the page then asks the server (psOpen) in the background whether the version is still current. Unchanged: nothing visible changes. Changed: the new data is swapped in quietly; if there are unsaved edits, a "Newer data on the server – Reload" bar is shown instead and nothing is overwritten.
- Saving waits until the server has confirmed the version ("Syncing…" → "Up to date" in the save status).
- The kept data is removed on Sign out, password change, when another member signs in, and when the server says the session or member is no longer valid (then the sign-in screen shows).
- Service worker: the page, manifest and icons now open from the cache (cache-first); a newer page is fetched in the background for the next visit and a "A new version is ready – Reload" bar is shown. The data server is not touched.
- Board lists and the admin member list load after the first paint when the screen already shows data.
- Browser console: `first data on screen: N ms` and `sync done: N ms`.
- Fix: since V4.13 the file opened at start-up lost its id, so the first save after opening the page could make a new Drive file instead of updating the open one.
- Client only; no server file changed. Tests: `tests/localfirst.test.js`, `tests/sw.test.js`, `tests/history.test.js`.

## V4.13.3 (2026-12-18)

- **Install suggestion on the 1st and 5th visit**: the "Install app" banner now shows on a person's first visit in a browser and again on the 5th. A visit is opening the page; a reload in the same tab does not count. "Not now" only closes it for that visit. It never shows once the app is installed or when the page is opened as the installed app. The **Install app** button in the menu always works. Replaces the old 30-day snooze. Client only; test `tests/install.test.js`.

## V4.13.2 (2026-12-18)

- Formula header: **Save version** and **Find lowest cost** have the same height (46 px) and line up top and bottom. Client only.

## V4.13.1 (2026-12-18)

- **Save version** moved from the top bar into the formula header, left of **Find lowest cost**. It shows the version it will save ("as v2") or that the formula is saved ("v2 saved"). Same action as before. Client only.

## V4.13 (2026-12-18)

Faster loading. Each request to the Apps Script server costs about 0.6–1.5 s before any work is done (measured on the live server), so the main change is fewer requests in a row.

- **Start-up in one request**: after sign-in (or a page reload) the page asks `psOpen` once for the folder, the open file's version and, only if this browser does not already have that version, its data. Before, it took two or three requests in a row (`psInfo`, then `psMeta` and `psLoad`, or `psList` and `psLoad`). With an older server the page falls back to the old steps.
- **Board lists load together with the data**: Notices and Free board are requested right after sign-in, at the same time as the data, instead of after it.
- **No download to check a version**: each save stores the version token and size in the file description, so start-up and the save conflict check read only the description. A file changed outside the program (size differs) is still read in full.
- **Saves write compact JSON** (no indentation): smaller files, faster to load. Saves no longer read the file back after writing.
- **Board server**: the board spreadsheet's sheet and header check runs once every 6 hours instead of on every request. Attached formula and suggestion files, which never change, are kept in the script cache. The Members page uses each member's last-saved time from the cache when there is one.
- Needs the updated `server/Code.gs` and `server/Board.gs` (see `server/배포_안내_V4.6.md`, V4.13).

## V4.12 (2026-12-18)

- **Keep me signed in (12 months)**: the sign-in page has a *Keep me signed in on this computer (12 months)* box, ticked by default; the last choice is remembered.
  - **Ticked:** the sign-in lasts 12 months and survives closing the browser.
  - **Not ticked:** it lasts 6 hours and ends when the tab or browser closes (as before).
- **Sign-in tokens are now signed** (HMAC-SHA256 with a random key the server makes once, script property `sessKey`), because the script cache cannot keep anything longer than 6 hours.
- **A sign-in still ends:**
  - on **Sign out** (that token is refused from then on);
  - on every device when the **password changes**;
  - when the member is **paused, archived or deleted**.
- Sign-ins made before this update keep working until their 6 hours are over.
- Needs the updated `server/Code.gs` in Apps Script (see `server/배포_안내_V4.6.md`, V4.12).

## V4.11.1 (2026-12-18)

- **Archive** button on the Members page is red (red text, border and tint), so it no longer looks like *Activate* next to it.
- **10 rows a page**: the Members list, Archived members, Account requests and the board post lists (Free board, All notices) show 10 rows at a time, with a page bar (‹ 1 2 3 ›, "11–20 of 34") under the list. The 5 newest notices on the Notices page are unchanged. Client only.

## V4.11 (2026-12-18)

- **Members page: archive, then delete.**
  - A **paused** member now has an **Archive** button. Archived members move to a separate *Archived members* section below the member list. They stay paused (cannot sign in) and keep all their data.
  - In the archive, **Restore** puts a member back in the list, still paused. An archived member cannot be activated until restored.
  - **Delete…** works only in the archive and asks the admin to type the member number. It removes the account and its sign-in count, so the number can be used again. The member's Drive folder goes to the Drive trash, where it can be restored for 30 days. Board posts keep the author's name.
- New server requests `psAdminArchive`, `psAdminDelete` in `server/Code.gs` (see `server/배포_안내_V4.6.md`, V4.11).

## V4.10.2 (2026-12-18)

- **Board formula popup, compact**: the popup is as wide as its two tables (at most 960 px, centered) instead of stretching across the screen. Both tables size their columns to the content, with the numbers right next to the names, small cell padding and a 24 px gap between the tables. The 💬 comment icon sits right after the value / status and shows faintly until the row is hovered (rows with comments keep it bold). Below 760 px wide the two tables stack. Behaviour is unchanged; client only.

## V4.10.1 (2026-12-18)

- **Board formula popup**: narrower (at most 900 px wide) so the % and values sit next to their names; the Close button stays in view at the bottom.
- The popup ends with **All comments**: every comment on the post, oldest first, each with who wrote it, where (the ingredient or nutrient row, or *General*) and the text. Clicking a row name highlights that row's comments and opens the comment box for it.

## V4.10 (2026-12-18)

- **Formula review on the Free board.**
  - **Import formula** in the new-post editor lists your own formulas (not customer review requests). The chosen formula is copied at that moment. Later edits to the formula do not change the copy.
  - **No prices:** the copy holds only ingredient names, inclusion % and nutrient values against the formula's standard. The server rebuilds it from those fields only, so prices, costs, amounts, supplier, sale price and customer name are never saved, whatever the page sends.
  - **Storage:** the copy is a JSON file in a `Board formulas` subfolder of the author's member folder on Drive. The post row keeps only the file id.
  - **Visibility per post:** *Public (all members)* or *Private (author and admin only)*. The server enforces it for the post, its formula, its comments and its suggested revisions; private posts are not listed for other members. The author can change it when editing.
  - **Popup viewer:** click the attached formula to open the inclusion table and nutrients vs target (OK / Low / High).
  - **Line comments:** the 💬 marker on an ingredient or nutrient row comments on that row. Markers show the count; such comments are listed under the post as "on <row>".
  - **Suggested revision:** a reviewer can change the inclusion rates in the popup (they must add up to 100%) and save them with a note, also price-free.
  - **Apply to my formula:** the author sees each suggestion's changed rows (posted %, suggested %, change). This button saves the suggestion as a **new version** of the original formula. If the formula had changes not saved as a version, they are saved first as their own version, so nothing is overwritten silently.
- Needs the updated `server/Board.gs` and `server/Code.gs` in Apps Script (see `server/배포_안내_V4.6.md`, V4.10).
- Tests: `node --test tests/server.test.js` (price stripping, visibility, revision checks, old sheets) and `node --test tests/board.test.js` (Chromium: import, line comment, suggest, apply as new version).

## V4.9.1 (2026-12-18)

- **My account** (Settings and the admin's My account page): the **Change password** and **Email for password reset** sections fold and are closed by default. Each shows only its title row with a chevron; click it, or press Enter or Space on it, to open (`aria-expanded`, `aria-controls`). An error or success message opens its section, so it is always seen. Fields and behaviour are unchanged.
- UI test: `node --test tests/account.test.js` (Chromium, server stubbed).

## V4.9 (2026-12-18)

- **Bangladesh default formulas for new members**: accounts created after this update start with 9 recommended formulas (broiler Pre-starter, Starter, Grower, Finisher; layer Starter, Grower, Pre-layer, Layer 1 peak, Layer 2 post-peak). Each formula comes with its own nutrient standard (group "Bangladesh defaults (Pathway 2026-12)"), and maize is the balancer. They are listed above the admin's own formulas.
- **Prices in Taka**: new members see prices in Tk. Prices from December 2026 market reports (BPICC / Dhaka Tribune, bdnews24) are filled in only where the master price is 0 or empty. A master price is never overwritten. Estimated prices are marked *est.* with their source. Pathway additives, choline chloride and soda stay at 0 (V4.6.2 rule).
- **Generic vitamin-trace mineral premix** (`bd_vtm`, Minerals, no nutrient values) is added as a placeholder for the member's own premix.
- **Server only**: the defaults live in `server/BdDefaults.gs`, which is generated from `server/bd_defaults_2026-12.json` by `node tools/gen-bd-defaults.js .`. The public page holds no formulas or prices. Existing members are not changed. The "Blank prices" start gets the formulas without prices.
- `checkBdDefaultsV49` (run once from the Apps Script editor) lists any ingredient whose master values differ from those the formulas were made with.
- Needs `server/Code.gs` and a new `server/BdDefaults.gs` in Apps Script (see `server/배포_안내_V4.6.md`, V4.9).

## V4.8.1 (2026-12-18)

- **Members page**: Last sign-in and Last saved show dates as year.month.day, e.g. `26.12.17 14:03`.

## V4.8 (2026-12-18)

- **Member sign-ins**: every successful member sign-in is recorded on the server: last sign-in, total count, and a count per month (kept for a later year / month summary). Wrong passwords and admin sign-ins are not counted.
- **Members page** (admin): new **Last sign-in** and **Sign-ins** columns.
- Needs the updated `server/Code.gs` in Apps Script (see `server/배포_안내_V4.6.md`, V4.8). Counting starts from that update.
- Server tests: `node --test tests/server.test.js`.

## V4.7 (2026-12-18)

- **Formula package (.xlsx)**: a **Package** button in the Formulas ribbon (next to Print) and **Package (.xlsx)** on the Review detail page. One file serves both the internal review report and the file sent to the customer:
  - *Info*: formula, customer, stage, batch, version, status (Approved only when the review is approved), prepared by, approved by/at, exported at, standard, matrix used (ours / customer), amino acid basis, currency and rate, raw cost per t, missing prices, notes.
  - *Formula*: Ingredient, Inclusion kg, Inclusion %, Price (USD/kg), Cost contribution (USD/t), Flag. Total row; rows with price 0 are flagged "Price 0".
  - *Nutrients*: Nutrient, Unit, Calculated, Target min, Target max, Difference, Status (OK / Low / High).
  - *Matrix*: only the ingredients in this formula, one column per nutrient they carry, plus Basis, Source and Estimate.
  - Column headers are fixed English so other tools can map them. Prices are in USD at the USD rate in Settings (BDT if no USD rate is set).
  - File name: `Customer_Formula_vN_YYYYMMDD.xlsx`.
- **Formula version**: the version is the formula's latest **Save version**. The formula header shows **v3**, or **v4 draft** once ingredients or kg change after v3. If the formula has changed, Package first offers **Save vN and export** (or **Export as draft**), so the file, the print-outs and Version history carry the same number.
- **Print-outs**: Formulation Sheet, Production Order and Formula Review show the version.
- **Review history** records who approved, commented or rejected (when signed in); the Review print-out shows it.
- Excel files written by the app now include the default "Normal" cell style.
- Tests: `node --test tests/package.test.js` (headers, totals, zero-price flag, openpyxl read-back, and the real page in Chromium).

## V4.6.2 (2026-12-17)

- **Add ingredient picker keeps its place**: after adding an ingredient (or closing the picker), it opens again at the same spot in the list instead of at the top. The added ingredient leaves the list, so the next one in RM Matrix order takes its place.
- **Number cells format as soon as you leave them**: a value typed into Min %, Max %, kg or any other number cell shows with its decimals (30 → 30.00) right away, instead of only after a later edit.
- **Titles confirm like Enter**: press Enter (or click away) after renaming a formula and the name flashes green with "✓ Saved". Esc undoes the typing.
- **Find lowest cost with a target cost**: the optimizer now always proposes the lowest-cost formula first, even when your target cost is higher. A green box then shows the room to your target (e.g. Tk 6.04/kg, Tk 6,042 per 1,000 kg) and what spending it would buy (every minimum +4.63% as a safety margin), with a **Use the room** button. Before, it went straight to the target-cost formula.
- **Nutrients card**: the **Show all N** / **Only what needs attention** switch moved from the bottom of the table to the card header, next to the standard badge. On small laptops the header buttons wrap inside the card.
- **Nutrient order** (Nutrients card, optimizer result, print): follows the University of Georgia WUFFDA workbooks. Amino acids: Lys, Thr, Met, Met+Cys, Trp, then Arg, Ile, Val. Minerals: Ca, AvP, K, Cl, Na, then DEB. The RM Matrix columns and the Excel template keep their order.
- **Formula Request template on the Review page**: **Download template** saves the blank Excel form customers fill in, and **Copy link** copies a download link to send by WhatsApp or email. The file is `templates/PathwaySolution-Formula-Request-Template.xlsx`. Because the site is public, its price column is empty: customers enter their own prices. Nutrient values and drop-downs are kept.
- **Additives in shared data**: the built-in ingredient list, the customer template and every member's data now hold only our own additives (Lipidol Plus, Endopower Plus, ProBe-Bac PE, Genikan, Coccilock, Q-life, Growmax, Fermkito, Endophos Plus, StreX, Yeamune-Up), all at price 0. Other companies' additives are removed, also from formulas, feed mixes, saved versions, customer RM Matrices and the price log. Choline chloride and sodium bicarbonate stay as plain nutrient sources. Supplier names are cleared in the built-in list. The admin's master data (0000) is unchanged. Server: new members are cleaned automatically; run `cleanMemberDataV462()` once for existing members.
- **Customer data stays with the admin**: new members no longer get the admin's customer requests, customer formulas (with a customer name or on a customer RM Matrix) and their saved versions, customer RM Matrices, customer target standards or ingredients added from customer files. The admin's other formulas are still copied. The one-time clean-up of existing members touches only additives, since their customer formulas may be their own.

## V4.6.1 (2026-12-17)

- **Account request acknowledgement**: right after a request is saved, the applicant gets an automatic email ("We received your PathwaySolution account request") with their Wanted ID and name, saying the request is under review and a confirmation will follow. A mail failure never blocks the request. The admin notice is unchanged.
- **Sender name**: emails to applicants (acknowledgement, approved, declined) come from "PathwaySolution (no-reply)".
- **Sign-in while pending**: signing in with an ID that is still a Pending account request says "Your account request is still under review. You will receive an email once it is approved." instead of "Wrong member number or password." Failed attempts are still counted.
- **Request sent** page: now says a confirmation email was sent.
- Server tests: `node --test tests/server.test.js`.

## V4.6 (2026-12-17)

Fixes from the QA pass by test account Test2, plus new features.

- **Board**: Notices and Free board, with comments. Only admin writes notices; new notices show a badge.
- **Board layout**: the Notices page shows the 5 latest notice titles at the top, with the Free board right below. "All notices (N)" opens the full notice list, and a post opened from there goes back to the same page.
- **Board tabs**: the Free board tab is gone, since the Free board is now on the Notices page. A **User statistics** tab holds the place for a later page and shows "To be continued…".
- **Account requests**: "Request an account" on the sign-in page. Requests go to a Google Sheet and to the admin by email; admin approves or declines them under Members.
- **Nutrients**: K, Cl and Choline added, plus DEB (Na + K − Cl, mEq/kg), calculated and read-only. Salt has Cl 60.6. Choline Chloride 60% has Choline 522,000 mg/kg (an estimate).
- **Amino acid basis**: a Settings option, Total or SID, which changes the amino acid labels. The default is Total.
- **Wheat bran AvP**: corrected to 0.29; the old value 1.12 was total P. The unusual-value check now flags AvP above 0.6 in plant grains and by-products.
- **Matrix value at reference dose** (additives and enzymes): click **@** on the row in the RM Matrix. Enter the reference dose in g/t and what the product adds to the feed at that dose (e.g. ME +87 kcal/kg at 300 g/t). The effect scales with the actual dose and, by default, stops growing above the reference dose; the optimizer does not go above it. Old per-kg values keep working for the other nutrients.
- **Source, note and estimate per ingredient**: a new Info column in the RM Matrix. Click **i** to enter the source of the values and a note, or to mark the values as an estimate (an **est.** tag appears). RM Matrix Excel export and import have optional Source, Note and Estimate columns.
- **Import formulas from Excel** (Formulas page, under the formula list): reads a wide sheet, with ingredient names in one column and one column per phase (kg, or % that adds up to 100). Spec rows below the ingredients (CP, ME, Ca, AvP, …) can become a standard per phase with Min/Max = spec ± a tolerance. A preview shows the phases, the ingredients not in the RM Matrix (create, leave out or use an existing one) and the ignored cells, such as a stray number outside the phase columns. One formula is made per phase.
- **One save status**: when signed in, the ribbon shows one status – *Saved to cloud HH:MM*, *Saving…*, *Offline – saved in browser*, *Not saved to cloud* or *Conflict*. Click it to save now or to see your cloud files. The old "☁ data ●" button, "Save to Drive", the file Save button with its orange dot and "Saved in browser" are gone. Ctrl+S saves to the cloud; backup files are under Settings → Data & backup.
- **Missing prices**: a warning for used ingredients without a price, and the raw cost is marked "incomplete".
- **Review import**: if the customer file has an empty Matrix sheet, no RM Matrix is created, and the check says the formula was calculated with our RM Matrix.
- **Sign-in**:
  - Nothing of the app shows before you sign in.
  - The sign-in page shows who signed in last, with a "Not you?" link.
  - The form has proper username/password autocomplete.
- **Version history**: the "Archive" tab is renamed "Version history", and the ribbon button is now "Save version". The list group is now "Archived formulas", and both have tooltips.
- **Categories**: "Oils & fats" and "Enzymes" added, including import names. Enzymes work like additives (dose columns).
- **Dose warnings**: missing doses are flagged only for additives used in an active formula.
- **Ribbon**: when the window is too narrow (e.g. 1280–1440 px), secondary buttons show only their icon.
- **Install card**: "Not now" closes it on the first click, and it stays hidden for 30 days.
- **Formula nutrient panel**: names are left-aligned.
