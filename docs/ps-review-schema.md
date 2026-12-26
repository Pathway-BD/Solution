# AI Review: review package and draft answers (V4.25)

When the automatic review cannot publish an Auto Formula request, the request is set to **Needs review**. Two things then hold the data needed to finish it outside the app:

- The `[PS Upload]` mail carries the **review package** `ps-review-<UploadID>.json` as an attachment.
- The server keeps the same file in the member's *Board formulas* folder as `AI review <UploadID> package.json`. The sheet column *Review package* holds its id.

To answer by mail, save a Gmail **draft** in the mailbox of the account that owns the Apps Script. Do not send it.

- **Subject:** `[PS Answer] <UploadID>`
- **Text:** the answer JSON below

The trigger `psReviewDrafts` runs every 10 minutes and checks each such draft against the package that the server kept, not against the mail copy:

- **Every check holds:** the answer is published in the member's *My requests* and the draft is deleted.
- **Any check fails:** the draft is renamed `[PS Answer rejected] <UploadID>` with the reasons on top. The request stays *Needs review* and the sheet column *Auto review* records the reasons.

The trigger reads only drafts. It never reads mail received from anyone. Other drafts are left alone.

## The review package (`kind: "ps-review"`)

```json
{
  "v": 1, "kind": "ps-review", "uploadId": "UMY16AL7HG6", "memberNo": "1011", "animal": "broiler",
  "currency": "BDT", "priceNote": "price per kg in BDT (Tk)",
  "nutrients": [{ "k": "ME", "label": "ME", "unit": "kcal/kg" }, { "k": "CP", "label": "CP crude protein", "unit": "%" }],
  "rules": { "totalPct": 100, "fixed": "fixed ingredients stay at the % sent", "free": "...", "nutrients": "every min and max of the standard" },
  "formulas": [{
    "label": "Grower", "sheet": "", "stage": "grower",
    "standard": { "id": "stdBD_BR2", "name": "BD std · Broiler Grower (21–28 d)", "vals": { "ME": { "min": 3050 }, "Ca": { "min": 0.84, "max": 1.0 } } },
    "rows": [{ "name": "Corn", "pct": 55, "id": "f7" }, { "name": "Soya oil", "pct": 4, "id": "tSOIL" }, { "name": "Mystery meal", "pct": 2, "id": null }],
    "problems": ["no price in your RM Matrix: Soya Oil"]
  }],
  "ingredients": [{
    "id": "f7", "name": "Maize", "cat": "Grains & meals", "kind": "Grains & meals", "fixed": false,
    "price": 39, "nut": { "ME": 3300, "CP": 8 }, "maxPct": null, "refDoseGt": null
  }]
}
```

- **formulas:** one entry per formula found in the file, in order.
  - `rows` is the formula as sent, in % of the formula. `id` is the member's matched ingredient, or `null` if it could not be matched.
  - `standard.vals` are the effective min and max for each nutrient key.
- **ingredients:** the member's own ingredients that can be used. These are the ones in the formula plus every priced one, at most 300.
  - `nut` is per kg of the ingredient, in the units of `nutrients`.
  - `price` is per kg in BDT.
  - `fixed: true` covers premixes, additives and enzymes: their % must stay as sent.
  - `maxPct` is a top limit in % (amino acids, salt, soda, MCP/DCP).
  - `refDoseGt`: the ingredient's nutrient values hold only up to this dose in g/t.
- **DEB** is worked out from Na, K and Cl: `Na·10000/22.99 + K·10000/39.1 − Cl·10000/35.45`.

## The answer (draft text)

```json
{
  "uploadId": "UMY16AL7HG6",
  "results": [
    { "label": "Starter",  "ingredients": [{ "id": "f7", "pct": 54.2 }, { "name": "Soya Meal", "pct": 36.1 }], "summary": { "fixed": "ME and Ca brought within BD std", "notes": "Soya Oil left out: no price" } },
    { "label": "Grower",   "ingredients": [{ "id": "f7", "pct": 57.0 }] },
    { "label": "Finisher", "ingredients": [{ "id": "f7", "pct": 60.3 }] }
  ],
  "answerText": "- Short points for the member, one per line"
}
```

- **results:** one result per formula, in the same order as `formulas`. Each ingredient is given by its `id` or its exact `name` from the package.
- **summary:** optional. The server fills in `cost` (before → after, Tk/kg), `fixed` and `changes` when they are missing.
- **answerText:** optional. A standard set of points is used when it is missing.
- **Text-only answer (V4.51):** when no result can be made (for example the formula uses ingredients that are not in the member's list, which are never substituted), send `"results": []` and an `answerText` of at least 20 characters, such as "Please add these ingredients with prices to your list: …". It is published as text and the request leaves review.
- Text before the first `{` and after the last `}` is ignored.

## The checks (all must hold)

1. The request exists, is *Needs review* or *Received*, and has a review package. `uploadId`, if given, matches the subject.
2. There is one result for every formula found in the file: the larger of the package's formulas and the sheet's *Formulas in file*.
3. Every ingredient is one of the member's ingredients in the package. Every % is from 0 to 100, and each result adds up to 100% (± 0.05).
4. Every ingredient that is not fixed has a price above 0. None is above its `maxPct` or `refDoseGt`.
5. Fixed ingredients stay at the % sent (± 0.01). Fixed ingredients that were not sent must not be added.
6. Every min and max of the formula's standard is met, with 0.2% slack for rounding.

## One-time set-up (Apps Script)

1. Paste `server/Board.gs` and `server/Code.gs`, then deploy a new version of the web app.
2. In the editor choose `psInstallReviewTrigger` and click **Run**. Allow the Gmail access it asks for.
3. Write drafts in the mailbox of the account that owns the script; it is named in the result of step 2.

The administrator can also run the check at once from the app (`psReviewDraftsNow`).
