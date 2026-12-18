# PathwaySolution changelog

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
