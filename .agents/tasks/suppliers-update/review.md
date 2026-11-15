# Suppliers module — AI prompt plumbing, parser hardening, and Step 2 UI

The change introduces a constant-backed AI prompt, tightens the message parser against six known failure modes, and upgrades the Step 2 review modal with per-card dropdowns and phone-based supplier matching. The motivation is to let the app guide users through the AI-assisted supplier ingestion workflow end-to-end without leaving the browser. All parser changes are pure functions; the modal additions are purely additive UI state.

**Watch for:**
- `PASTE-PROMPT.txt` was not deleted (confirmed still present) — minor but was an explicit requirement. (**confirmed**)
- `suppliers` prop is typed as `Pick<ClientSupplier, "_id" | "name" | "code">[]`, omitting `phones`. The phone-matching code works around this with a runtime cast (`sup as ... & { phones?: string[] }`), which passes tsc but is weaker than the plan's intended prop widening. (**confirmed**)

**Verdict**: NEEDS_CHANGES

---

## High-level view

`ai-prompt.ts` exports `SUPPLIER_AI_PROMPT` with the full Arabic text verbatim. The Step 1 button, toast state, and instruction line are all in place and structurally correct.

All six parser changes land correctly: `TYPE_WORD_RE` strips the leading type word after `detectCategory` fires; `MARKER_RE` requires a trailing space after the numeric separator, blocking "15.6 full hd" from opening a new block; the header-block filter uses a `hasPrice || hasSpec` gate before calling `parseBlock`; `pi.main === 0` pushes `noPrice`; `selected` is `flags.length === 0` in `parseBlock` with a redundant but harmless second enforcement in the loop; `shortPrice` is now a simple `price > 0 && price < 1000` threshold. All 12 test assertions pass on the live code.

The per-card category/condition dropdowns are present and wire to `patchRow`. The bulk-fill toolbar dropdowns apply to rows where the field is currently empty. Phone-based supplier matching runs before name matching and sets a `phoneMatchBadge` boolean that renders a "مطابقة بالهاتف 📞" badge. The matching code is functionally correct but reaches `phones` via a type cast rather than by widening the prop type, leaving a type-safety gap.

---

<details>
<summary>Issues (2)</summary>

1. **PASTE-PROMPT.txt not deleted** — the file `app/features/suppliers/PASTE-PROMPT.txt` still exists. The requirement was explicit: delete it. Remove the file.

2. **`suppliers` prop missing `phones` field** — `PasteProductsModalProps.suppliers` is typed `Pick<ClientSupplier, "_id" | "name" | "code">[]`. Phone matching accesses `phones` via a runtime cast `(sup as Pick<...> & { phones?: string[] })`. Widen the prop type to `Pick<ClientSupplier, "_id" | "name" | "code" | "phones">[]` so the access is type-checked. Callers already pass full `ClientSupplier` objects, so no call-site changes are needed.

</details>

<details>
<summary>Details</summary>

## `PASTE-PROMPT.txt` deletion missed

The requirement listed deleting `app/features/suppliers/PASTE-PROMPT.txt` as an explicit step alongside creating `ai-prompt.ts`. `ai-prompt.ts` was created correctly and is imported by `PasteProductsModal.tsx`. The old `.txt` file was not removed and remains at `app/features/suppliers/PASTE-PROMPT.txt`. (**confirmed**)

## Phone-matching prop-type cast

The `suppliers` prop is declared as:

```ts
suppliers?: Pick<ClientSupplier, "_id" | "name" | "code">[];
```

Inside `goToReview`, the phone-matching code casts each element:

```ts
(sup as Pick<ClientSupplier, "_id" | "name" | "code"> & { phones?: string[] }).phones?.some?.(...)
```

This is a runtime-safe access because callers already pass `ClientSupplier[]` (which includes `phones: string[]`), but it means TypeScript cannot catch a future change where a caller passes objects without `phones`. The plan explicitly called for widening the Pick to include `"phones"`. The cast is a workaround that achieves the same runtime behavior while skipping the structural fix. (**confirmed**)

## tsc / lint status

No verification artifact was present at the specified path. The 12-assertion test suite was run directly against the live parser and passed. The prop-type cast compiles cleanly under tsc because the cast satisfies the type checker — the issue is structural correctness, not a compile error.

</details>

---

## File map

<details>
<summary>Changed files</summary>

| File | Change |
|------|--------|
| `app/features/suppliers/ai-prompt.ts` | Created — exports `SUPPLIER_AI_PROMPT` with full Arabic prompt |
| `app/features/suppliers/message-parser.ts` | Modified — all 6 parser fixes applied |
| `app/features/suppliers/components/PasteProductsModal.tsx` | Modified — Step 1 copy button, Step 2 per-card dropdowns, bulk toolbar, phone matching |
| `app/features/suppliers/PASTE-PROMPT.txt` | **Not deleted** — still present, should be removed |

</details>
