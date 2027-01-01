# KB UI Audit — Current Pink UI vs Bernard's UI/UX Knowledge Base

Date: 2027-01-01  
Scope: `frontend/src/index.css`, `frontend/src/components/ui.jsx`, and the
page/component structure that consumes them. **Audit only — no code changes.**  
Sources: `~/workspace/ui-ux-reference-kb/UI-UX-DESIGN-GUIDELINES.md` and
`BOOK-ANALYSIS.md`. Citation format follows the KB:
`(BOOK-04, printed p.148)`, `(UIUX-003, Atlassian Design System)`.

Book key: BOOK-01 *Don't Make Me Think* (Krug) · BOOK-02 *Laws of UX*
(Yablonski) · BOOK-03 *The Design of Everyday Things* (Norman) ·
BOOK-04 *Refactoring UI* (Wathan & Schoger) · BOOK-05 *Designing
Interfaces* (Tidwell et al.). UIUX-001 Material Design 3 · UIUX-002 Apple
HIG · UIUX-003 Atlassian Design System · UIUX-004 shadcn/ui · UIUX-005
Nielsen Norman Group.

Contrast ratios below were computed with the WCAG relative-luminance
formula. AA target: normal text ≥ 4.5:1, large text ≥ 3:1
(BOOK-04, printed pp.162–163).

---

## 1. Verdict in one paragraph

The current UI is **structurally sound but chromatically over-committed**.
The skeleton is good: semantic-ish tokens, 44–48px targets, visible focus,
reduced-motion support, empty/loading states, a Myanmar type scale, and a
consistent Visual Framework (BOOK-05, Ch.4, printed p.228). What makes it
read "garish pink" instead of "premium beauty" is not the hue — it is
**saturation applied everywhere at once**: pink background wash + pink
gradients on buttons, panels, wordmark and section bars + pink shadows +
pink icon circles + pink hairlines + pink-tinted text greys. When
everything is the accent, nothing is (Von Restorff effect needs restraint:
BOOK-02, Ch.8, printed p.93; KB §11 conflict 4 — one primary action stands
out per screen). Premium beauty brands signal quality through restraint,
whitespace, typography and photography; the fix is a 70/20/10 colour
budget (§4), not a different saturated colour.

---

## 2. What already complies (keep)

| Strength | Evidence | KB basis |
|---|---|---|
| Token layer exists (light + dark via `data-theme`) | `@theme` block, dark overrides in `index.css` | Token-first (UIUX-003; UIUX-001 color roles) |
| Touch targets ≥44px, inputs 48px, input text `text-base` (no mobile auto-zoom) | `btnCls h-11`, `inputCls min-h-[48px]` | Fitts's Law (BOOK-02, Ch.2, printed p.15); Apple 44pt (UIUX-002) |
| Visible `:focus-visible` outline everywhere | `index.css` | Keyboard-only use (BOOK-05, Ch.1, printed p.24) |
| `prefers-reduced-motion` respected | `index.css` | Platform accessibility settings (UIUX-002; UIUX-001) |
| Empty state with icon + message + optional action | `Empty` in `ui.jsx` | Empty states (BOOK-04, printed p.234) |
| Skeleton loading with `role="status"` | `Loading` | Feedback < ~400ms / progress (BOOK-02, Ch.10, printed p.119; BOOK-05, Ch.8, printed p.409) |
| Status badge = dot + text label, not colour alone | `StatusBadge` | Don't rely on colour alone (BOOK-04, printed p.166; BOOK-02, Ch.8, printed p.93) |
| Confirm dialog for destructive actions, Esc to close | `ConfirmDialog`, `BottomSheet` | Constraints + error recovery (BOOK-03, Ch.4, printed p.141; Ch.5, printed p.198) |
| Myanmar type scale + overflow guards | `index.css` `lang="my"` block | Line-height by size (BOOK-04, printed p.122). KB has no Burmese-typography source (§11 gap) — this local rule fills it |
| One KPI grid rule, titled sections, bottom nav on mobile | `KpiGrid`, `SectionHeader`, ShopLayout | Dashboard/Titled Sections (BOOK-05, Ch.2, printed p.78; Ch.4, printed p.238); Bottom Navigation (BOOK-05, Ch.6, printed p.316) |
| Semantic status colours pass AA | success 5.13, warning 5.93, danger 6.14, info 5.16 (text on soft bg) | Contrast (BOOK-04, printed pp.162–163) |
| Dark theme text pairs mostly pass | ink/bg 15.91, muted/surface 8.36, on-primary/primary 7.02 | Contrast (BOOK-04, printed pp.162–163) |

---

## 3. Findings — where the pink UI breaks KB principles

### F1. Accent saturation everywhere → hierarchy collapse (highest impact)

Pink appears simultaneously as: page background `#fff7fa` plus two radial
pink washes (`body`), gradient buttons (`--btn-gradient`), gradient hero
panels (`--panel-gradient`, used by both `SummaryPanel` and `PlanCard`),
gradient wordmark text, gradient `section-bar` on every `PageHeader`,
pink icon circles with pink rings on every section/KPI/empty state, pink
shadows (`--shadow-soft`, `--shadow-pink`), pink hairlines, pink-tinted
muted/faint text. Each element individually is defensible; together they
violate:

- Visual hierarchy — importance = prominence, related = grouped; if all
  elements shout, scanning fails (BOOK-01, Ch.3, printed p.28).
- Von Restorff with restraint — one distinctive primary action per screen
  (BOOK-02, Ch.8, printed p.93; KB §11.4).
- De-emphasize secondary elements instead of emphasizing everything
  (BOOK-04, Hierarchy, printed pp.36–46).
- Aesthetic–Usability Effect cuts both ways: pretty can mask usability
  problems in testing (BOOK-02, Ch.7, printed p.79) — "premium treatment"
  comments in `index.css` describe decoration, not hierarchy.

Concrete symptom: on the dashboard, `SummaryPanel` (gradient) + KPI icon
circles + gradient section bar + gradient primary button + pink bottom-nav
shadow all compete; the actual primary action is not the most prominent
element. `PlanCard` reuses the same gradient, so two "hero" panels can
appear with equal weight.

### F2. Token leakage — hardcoded hex outside the token layer

Semantic tokens are the KB rule (UIUX-003 color tokens; UIUX-001 color
roles; BOOK-04, printed p.148 — define shades up front, no on-the-fly
lighten/darken). Measured across `frontend/src` (excluding tests):

- `#ec2c7d` ×45, `#d8115f` ×30, `#c2185b` ×20, `#8e1245` ×14,
  `#ffd9e7` ×12, `#b30f57` ×8 — i.e. the palette is re-typed in pages
  (Storefront 40 hex, ShopLayout 55 hex, Platform 22, Assistant 20,
  Orders 18) instead of referenced.
- Extra hues appear ad hoc: purples `#8b3dff/#6d28d9/#f3e8ff` (×18),
  `#e91e7a`, `#f48fb8`, `#2fbf71`, `#e8a13a` — none are tokens. This is
  exactly the "more colours than you think, defined up front" failure
  BOOK-04 warns about (printed pp.142–148): the system needs 8–10 greys
  and 5–10 shades per colour, pre-defined (printed pp.144–145); today
  there is one grey family (pink-tinted) and ~4 near-duplicate pinks
  (`primary #d8115f`, `brand #c2185b`, `secondary/primary-deep #8e1245`,
  gradient stops) with no documented role difference.
- Misnamed tokens carry the old green system: `--color-lime: #ffb9d2`
  (pink), `PlanCard` comment says "dark green". Token names must describe
  role, not history (UIUX-003).
- `BrandLogo` is the approved **emerald** logo (ui.jsx comment) sitting in
  a pink system with a pink gradient wordmark — brand mark and UI identity
  contradict each other on every screen. Convention/consistency is a
  learnability feature (BOOK-03, Ch.4, printed p.145).

### F3. Contrast failures in the light theme (measured)

| Pair | Ratio | AA normal (4.5) |
|---|---:|---|
| White 14px bold button text on lightest gradient stop `#ec2c7d` | **4.02** | ✗ (14px bold is not "large text") |
| White on `--color-primary #d8115f` | 5.04 | ✓ |
| `--color-faint #a06a7e` on surface / background (eyebrows, wordmark sub, search icon) | **4.32 / 4.10** | ✗ |
| `--color-primary` text on `--color-primary-soft` (active chips, ghost hover, role chip) | **4.20** | ✗ |
| `--color-lime #ffb9d2` eyebrow on gradient panel `#d8115f` | **3.15** | ✗ (also fails large-text 3:1 margin at 11px) |
| `#ffd9e7` stat labels / `white/80` hero sub on gradient | **3.92** | ✗ |
| Ink on background | 14.48 | ✓ |
| Muted on background / surface | 6.72 / 7.07 | ✓ |

Basis: BOOK-04, printed pp.162–163. Note the gradient makes contrast
position-dependent — the same button passes at its dark end and fails at
its light end, which is a structural argument against gradient primary
buttons, not just a colour tweak. Grey-on-coloured-background is also
present in reverse: pink-tinted greys (`muted #7a4a5e`, `faint #a06a7e`)
are used as *the* neutral scale, so all secondary text carries hue
(BOOK-04, printed pp.42–45, 158 — tint greys slightly; here the tint is
the whole identity).

### F4. Typography — no enforced scale, weight inflation

- 23 distinct arbitrary sizes in pages/components (`text-[8.5px]` …
  `text-[42px]`); `text-[13px]` ×44, `text-[12.5px]` ×19, `text-[11px]`
  ×18. KB: predefine a type scale and choose only from it (BOOK-04,
  printed pp.102–103; Limit your choices, printed pp.28–30).
- `font-extrabold` is the default for titles, labels, chips, buttons,
  KPI values, eyebrows. KB: hierarchy via weight + colour with **two**
  weights (400/500 + 600/700), avoid relying on size alone (BOOK-04,
  printed pp.38–40). When everything is 800, weight stops signalling.
- Smallest text is below comfortable reading: wordmark sub `8.5px`,
  eyebrow `11px` (10px in MM mode), meta `13px` (12px MM). Myanmar glyphs
  are shrunk a further 1–2px — Bernard's rule that MM text be small is
  honoured, but meta/eyebrow at 10–12px in MM risks legibility; hierarchy
  should come from weight/colour, not from shrinking (BOOK-04, pp.38–40).
- Eyebrow + section-bar + icon-circle + title stack on every section is
  decorative repetition; users scan, they don't read (BOOK-01, Ch.2,
  printed p.20; Ch.3, printed p.28). Omit needless elements as well as
  needless words (BOOK-01, Ch.5, printed p.48).

### F5. Shape/depth — one radius, border + shadow + ring simultaneously

- `rounded-3xl` (24px) cards + pill buttons + pill inputs + pill chips +
  circular icons everywhere: a single soft shape language reads playful/
  consumer, not premium SaaS, and wastes density on data screens
  (Orders/Finance/Platform). SaaS reference is dense, neutral,
  token-driven (UIUX-003; BOOK-05 Dashboard, printed p.78).
- `premium-card` = border **and** pink shadow; inputs = border + shadow;
  icon circles = fill + ring. KB: use fewer borders, separate with
  spacing/background (BOOK-04, printed p.238); shadow = elevation from
  one light source (printed pp.172–186) — a shadow on every card/input
  conveys no elevation information.
- Radius tokens (`--radius-card`, `--radius-control`) exist but utilities
  hardcode `1.5rem`/`999px`, so the token is not the source of truth
  (UIUX-003; BOOK-05, Ch.11, printed p.534 — system enforces consistency).

### F6. Spacing — mostly systematic, with arbitrary leaks

Card padding `p-4 sm:p-5`, KPI `gap-3` are consistent, but arbitrary
values recur (`mt-[26px]`, `p-[22px]`, `px-[7px]`, `rounded-[26px]`,
`max-h-[88dvh]`). KB: spacing from a predefined non-linear scale only
(BOOK-04, printed pp.70–74; UIUX-003 spacing tokens), avoid ambiguous
spacing — proximity implies relationship (BOOK-04, printed p.96).
Start with too much white space and remove (printed pp.66, 76): current
screens fill width with cards instead of letting sections breathe.

### F7. Component-level issues (`ui.jsx`)

- `btnCls` height 44px meets Apple 44pt (UIUX-002) but KB §11.5 decided
  cross-platform web standard = **48px** (UIUX-001). Inputs already 48px;
  buttons/chips/tab rows should match.
- `btnGhostCls` text is `--color-primary` (pink) — secondary actions
  compete with primary (F1) and fail AA on hover tint (F3).
- `Field` has label only — no hint/error slots. KB: persistent input
  hints beside the field, errors next to the originating control with the
  fix (BOOK-05, Ch.10, printed pp.489, 524); top-aligned labels are
  correct already (printed p.472).
- `labelCls` uses `pl-2` to align with pill input curve — a workaround
  that disappears with a 12–14px radius input.
- `Empty` uses one generic layers icon for every context; empty state
  should guide + offer next action (BOOK-04, printed p.234) — action
  slot exists but icon/copy are not contextual.
- `SummaryPanel`/`PlanCard` hardcode `#fff0f5`, `#ffd9e7`, `#ffc2d8`,
  `white/70–80` text — token leakage (F2) + contrast failures (F3), and
  decorative white circles add noise behind data (BOOK-01, Ch.3, p.28).
- `ProfileCard` avatar gradient `lime → primary-soft` with
  `primary-deep` text is another one-off pink treatment.
- `chipCls`/`StatusBadge` are near-duplicates with different sizes
  (11.5px vs 12px) — one badge atom (BOOK-05, Ch.11, printed p.540,
  Atomic Design).

### F8. Storefront-specific

Product photography should be the hero; pink frames, gradient panels and
pink shadows compete with user-uploaded product images whose colours are
uncontrolled. KB: consistent contrast over photos via overlay, beware
user-uploaded content (BOOK-04, printed pp.202, 214). Storefront pattern
should be Feature/Search/Browse + Grid of Equals + Breadcrumb
(BOOK-05, Ch.2, printed p.39; Ch.4, printed p.235; Ch.3, printed p.193)
with the shop's own products providing the colour.

---

## 4. Proposed theme — "Porcelain Emerald & Muted Rose"

### Why this direction

1. **Brand continuity:** the accepted GLOVERA logo is emerald
   (`#1F382E` family) with cream + lime. The UI should extend the logo,
   not fight it (F2). Deep emerald also reads botanical/apothecary —
   premium skincare territory — without pink saturation.
2. **Cosmetic cue retained, disciplined:** a desaturated, darkened rose
   (`#9E435F` light / `#E8A0B4` dark) keeps the beauty signal as an
   *accent* (≤10% of any screen: active states, small highlights, sale/
   featured markers), never as background wash, gradient, or shadow.
3. **Premium = restraint:** warm porcelain neutrals (70%), emerald + ink
   (20%), rose + antique gold hairlines (10%). Quality is carried by
   whitespace, type hierarchy and product photography (BOOK-04,
   printed pp.66, 76; BOOK-02, Ch.7, printed p.79 — aesthetics build
   tolerance when hierarchy is already clear).
4. **SaaS-appropriate:** neutral dense surfaces for data screens
   (UIUX-003), one standout primary action per screen (BOOK-02, Ch.8,
   printed p.93), semantic tokens only (UIUX-001 color roles).
5. **Dark theme** becomes green-charcoal (like a dark apothecary shelf),
   not black-pink; primary flips to a light mint with dark text so
   buttons stay the brightest element.

Rules that come with the palette: no gradients on buttons/panels (flat
primary; gradient reserved, if at all, for one marketing hero), no
coloured shadows (neutral shadow, elevation only), no background wash,
gold only as 1px rule/eyebrow text, rose never for body text or large
fills.

### Tokens (light / dark) with computed AA ratios

| Token | Light | Dark | Role |
|---|---|---|---|
| `background` | `#F7F3EE` | `#121614` | porcelain / green-charcoal page |
| `surface` | `#FFFEFC` | `#1B211E` | cards, nav, inputs |
| `surface-2` | `#EFE7DD` | `#242C28` | grouped rows, disabled, wells |
| `ink` | `#211D1B` | `#F4EFE8` | primary text |
| `muted` | `#5F554E` | `#C8BDB2` | secondary text |
| `faint` | `#6E625A` | `#B3A69B` | meta/eyebrow (still AA) |
| `primary` | `#1F4D3A` | `#8AD0AE` | primary button, links, active nav |
| `primary-hover` | `#173B2D` | `#A3DCC0` | hover/pressed |
| `on-primary` | `#FFFFFF` | `#10251C` | text on primary |
| `accent` (rose) | `#9E435F` | `#E8A0B4` | beauty accent, focus ring |
| `accent-soft` | `#F5E3E7` | `#3A242C` | accent tint fills |
| `gold` | `#7A5514` | `#D9B36A` | eyebrow/rule only |
| `line` | `#E0D5C8` | `#34403A` | hairlines (decorative) |
| `line-strong` | `#8C7B68` | `#6B7D72` | input borders (≥3:1 non-text) |
| `success` / `success-soft` | `#176B45` / `#E1F0E7` | `#8FD6AB` / `#1E3527` | |
| `warning` / `warning-soft` | `#7A4B00` / `#F7EACB` | `#E8C07A` / `#3A2F1A` | also pending |
| `danger` / `danger-soft` | `#9E2B1E` / `#F9E5E0` | `#F0A294` / `#3D2420` | |
| `info` / `info-soft` | `#1D4F91` / `#E3ECF7` | `#9EC5FF` / `#22314D` | |

Computed contrast (WCAG formula; AA normal text ≥ 4.5:1):

| Pair | Light | Dark |
|---|---:|---:|
| ink on background | 15.13 ✓ | 15.96 ✓ |
| ink on surface | 16.58 ✓ | 14.31 ✓ |
| muted on background | 6.56 ✓ | 9.89 ✓ |
| muted on surface | 7.19 ✓ | 8.87 ✓ |
| faint on background | 5.34 ✓ | 7.69 ✓ |
| faint on surface | 5.86 ✓ | 6.89 ✓ |
| on-primary on primary | 9.63 ✓ | 8.99 ✓ |
| on-primary on primary-hover | 12.35 ✓ | 10.40 ✓ |
| primary (text/link) on surface | 9.55 ✓ | 9.13 ✓ |
| accent on surface | 6.09 ✓ | 7.89 ✓ |
| accent on accent-soft | 4.97 ✓ | 6.89 ✓ |
| gold on surface | 6.64 ✓ | 8.27 ✓ |
| success on success-soft | 5.52 ✓ | 7.76 ✓ |
| warning on warning-soft | 6.21 ✓ | 7.65 ✓ |
| danger on danger-soft | 6.14 ✓ | 7.00 ✓ |
| info on info-soft | 6.83 ✓ | 7.36 ✓ |
| muted on surface-2 | 5.92 ✓ | 7.76 ✓ |
| line-strong on surface (non-text, ≥3) | 4.05 ✓ | 3.74 ✓ |
| accent focus ring on background (non-text, ≥3) | 5.56 ✓ | 8.79 ✓ |

Every text pair passes AA in both themes — including the faint/eyebrow
and accent-on-tint pairs that fail today (F3). Shade ramps for states
should be derived in HSL from these anchors and frozen as tokens
(BOOK-04, printed pp.138, 144–148): e.g. emerald 50–900, rose 50–900,
warm grey 50–900 (8–10 steps), defined once in `@theme`, referenced
everywhere, zero hex in pages.

---

## 5. System fixes (apply everywhere before screen work)

1. **Type scale (one, enforced):** 12 meta / 13 label / 14 body-sm /
   16 body / 17 section / 20 title-sm / 24 page title / 32 hero number.
   MM mode: same scale, body 15px, meta floor 12px (do not shrink below),
   line-height 1.6 body / 1.45 headings (keep current MM leading).
   Weights: 400/500 text, 600 labels/buttons, 700 titles/numbers only —
   retire `font-extrabold` as default (BOOK-04, printed pp.38–40,
   102–103). Tabular numbers for all money/KPI (already partial).
2. **Spacing scale:** 4/8/12/16/24/32/48 only (UIUX-003 spacing tokens;
   BOOK-04, printed pp.70–74). Page padding 16 mobile / 24 desktop;
   section gap 24; card padding 16/20; row gap 12. Delete arbitrary
   `mt-[26px]`-style values.
3. **Radius:** cards 16px, inputs/buttons 12px, chips/badges full,
   sheets 24px top. Pills reserved for chips and the mobile bottom nav.
   Wire utilities to `--radius-*` tokens (F5).
4. **Elevation:** flat cards with hairline `line` border on porcelain;
   shadow only for floating elements (bottom nav, sheet, dialog, menu)
   in neutral black at low alpha — one light source (BOOK-04,
   printed pp.172–186, 238).
5. **Buttons:** primary = flat emerald, 48px height (KB §11.5, UIUX-001),
   600 weight; secondary = surface + `line-strong` border + ink text
   (not pink); tertiary = text-only emerald. One primary per screen
   (BOOK-02, Ch.8, printed p.93). Destructive = danger fill, only in
   confirm dialogs (BOOK-03, Ch.5, printed p.198).
6. **Inputs:** 48px, 12px radius, `line-strong` border, focus = accent
   ring 3px; `Field` gains `hint` + `error` slots (BOOK-05, Ch.10,
   printed pp.489, 524); forgiving formats for phone/price
   (BOOK-02, Ch.5, printed p.53; BOOK-05, Ch.10, printed p.477).
7. **Headers:** drop gradient section-bar + icon-circle from every
   section; page title 24/700 ink, subtitle 14 muted, gold 24×2px rule
   optional on marketing/storefront only. Section title 17/600 with
   optional text action right (Titled Sections, BOOK-05, Ch.4, p.238).
8. **Badges:** merge `chipCls`/`StatusBadge` into one 12px/600 badge,
   dot + label, semantic soft fills (BOOK-04, printed p.166).
9. **Icon circles:** remove as decoration; keep only where the icon is
   the content (empty state, avatar). Nav icons: ink/muted, active =
   emerald + label weight change, not pink fill (signifiers,
   BOOK-03, Ch.4, printed p.132).
10. **Wordmark:** emerald logo + ink "GLOVERA" 600, tracking 0.04em;
    sub-label 10px minimum, `faint`, or drop it in-app (BOOK-01, Ch.5,
    printed p.48). No gradient text.
11. **Hero panels:** `SummaryPanel` becomes deep emerald `#173B2D` flat
    (dark theme: `surface-2` with emerald number) with cream text —
    white/cream on `#173B2D` exceeds 12:1; stat labels `muted`-on-dark
    equivalent, not pink. `PlanCard` becomes a normal surface card with
    gold eyebrow so the two never compete (F1).
12. **Token hygiene:** rename `--color-lime` → remove; `brand/secondary`
    collapse into `primary`/`accent`; grep gate: no hex literals in
    `pages/` or `components/` (UIUX-003).

---

## 6. Screen-by-screen fixes

### Global shell (ShopLayout: sidebar, rail, mobile bottom nav, profile sheet)
- Sidebar/rail: porcelain/surface bg, ink labels, active item = emerald
  text + 600 + left 2px emerald bar (or `surface-2` fill); remove pink
  fills/shadows. Persistent nav + "you are here" (BOOK-01, Ch.6,
  printed p.54; Visual Framework, BOOK-05, Ch.4, printed p.228).
- Bottom nav: keep 5 tabs + badge; neutral shadow, active = emerald
  icon+label, inactive muted; labels ≥11px, 48px hit area (UIUX-001;
  BOOK-05, Ch.6, printed pp.316, 325 Generous Borders).
- Profile sheet: grouped rows on surface, hairline dividers, switches
  emerald when on; danger (sign out) as text-danger row, not filled.

### Dashboard (ShopLayout index)
- One hero: emerald summary panel (today's sales/orders) + divided
  stats; below, Titled Sections: "လုပ်စရာ" (pending slips, low stock)
  as action rows with count badges, then chart card, then quick actions
  as plain list rows — delete the 4 decorative KPI icon cards or make
  them flat stat blocks (label 12 faint, value 24/700 tabular, sub 13
  muted). Dashboard = key numbers + actionable work, little scroll
  (BOOK-05, Ch.2, printed p.78). Chart: emerald line, rose only for
  comparison/alert series, neutral gridlines (Data Spotlight,
  BOOK-05, Ch.9, printed p.452).

### Orders list + Order detail
- Status filter tabs: text tabs with emerald underline/count, not pink
  pill track; horizontally scrollable with fade mask (keep), 48px rows.
- Order rows: order ID 14/600 ink, customer 14, total 15/700 tabular
  right-aligned, status badge semantic, time 12 faint. Hairline
  dividers, no per-row card shadow (density, UIUX-003; list patterns
  BOOK-05, Ch.7, printed pp.341–353 — desktop two-panel, mobile
  drilldown/bottom sheet, keep sheet).
- Detail: progress indicator for order lifecycle (BOOK-05, Ch.3,
  printed p.189), one primary next-step button (Prominent Done Button,
  BOOK-05, Ch.8, printed p.396), slip image on neutral well with
  overlay-safe caption (BOOK-04, printed p.202), money rows tabular,
  labels muted 13 / values ink 14 (labels-last data formatting where
  format is self-evident, BOOK-04, printed p.48; KB §11.1).

### Products / Inventory / Central Catalog
- Grid of Equals cards (BOOK-05, Ch.4, printed p.235): photo on
  `surface-2` well (consistent crop), name 14/600 two-line clamp, price
  15/700, stock as small badge (success/warning/danger), no pink frame.
- Search 48px with icon; category chips neutral, selected = emerald
  fill/white text; "add" = the one primary button, FAB only if it is
  that primary (Fitts, BOOK-02, Ch.2, printed p.15).
- Catalog "added" state: success badge + disabled secondary, not pink
  ghost (state must not rely on colour alone, BOOK-04, p.166).
- Bulk/image upload: preview before commit + progress + cancel
  (BOOK-05, Ch.8, printed pp.404, 409, 415).

### Customers / Members
- Rows: avatar initials on `surface-2` (ink text), name 14/600, phone
  13 muted tabular, loyalty points as gold-accent badge; search +
  sort (BOOK-05, Ch.9, printed pp.441–443). Role chips neutral/emerald,
  remove purple one-offs (F2). Invite flow: one primary, forgiving
  phone format (BOOK-02, Ch.5, printed p.53).

### Finance
- Summary panel emerald (as dashboard), period selector as segmented
  control neutral/emerald, ledger rows tabular with income ink /
  expense danger text + sign (not colour alone), section titles 17/600,
  date inputs with hints (BOOK-05, Ch.10, printed p.489). Small
  multiples for period comparison if charted (BOOK-05, Ch.9, p.465).

### Promotions / Subscription (PlanCard)
- Plan card flat surface + gold eyebrow + usage bar emerald on
  `surface-2` track; price 24/700 tabular; upgrade = primary button.
  Promo codes: mono/tabular code chip, copy action with feedback
  <400ms (BOOK-02, Ch.10, printed p.119).

### Assistant
- Chat: user bubble emerald/white text, assistant bubble surface +
  hairline, ink text; suggested prompts as neutral chips; composer
  48px+ with primary send button. Remove purple/pink gradient bubbles
  (F2: 20 hex here). Typing/loading indicator (BOOK-05, Ch.8, p.409).

### Storefront settings / Telegram settings
- Settings Editor with tabs when many settings (BOOK-05, Ch.2,
  printed p.90): grouped rows, label 14/600 + hint 13 muted + control
  right; preview panel showing storefront header with shop logo/banner
  on neutral frame (Preview, BOOK-05, Ch.8, printed p.404); payment
  method rows with KBZPay/WavePay/COD as labelled options, recommended
  highlighted (Hick's Law, BOOK-02, Ch.4, printed p.39).

### Account / Login / Register / auth flows
- Centered card on porcelain, logo + ink wordmark, title 24/700,
  fields with hints/errors inline (BOOK-05, Ch.10, printed p.524),
  one primary submit 48px full-width mobile, secondary text links
  emerald. No pink wash/gradient hero; trust comes from clarity
  (BOOK-01, Ch.7, printed p.84 — answer what/where-to-start fast;
  goodwill, Ch.11, printed p.164). Password strength meter on register
  (BOOK-05, Ch.10, printed p.497).

### Shops list / Marketplace
- Shop cards: logo/banner photo hero, name 16/600, meta 13 muted,
  plan/status badge; Grid of Equals (BOOK-05, Ch.4, printed p.235);
  marketplace header = Feature/Search/Browse (BOOK-05, Ch.2, p.39)
  with neutral search, category chips emerald-selected.

### Storefront (public, `/s/:slug`) — highest brand impact
- Shop identity first: banner/logo, shop name 24–32/700 ink on
  porcelain, search + categories above fold (BOOK-01, Ch.7, p.84;
  BOOK-05, Ch.2, p.39). Product grid: photo-forward cards, price
  15/700, old price muted strikethrough, rose reserved for
  sale/featured badge only. Cart/checkout: progress indicator,
  prominent done button, escape hatch back to shop (BOOK-05, Ch.3,
  printed pp.171, 189; Ch.8, printed p.396); payment choices chunked
  KBZPay/WavePay/COD with one recommended (BOOK-02, Ch.4, p.39;
  Miller chunking, Ch.3, printed p.29). Assistant widget: emerald
  button, surface panel. Footer sitemap fallback (BOOK-05, Ch.3,
  printed p.179). Text over banner photos only with overlay
  (BOOK-04, printed p.202).

### Platform admin (`/platform/*`)
- Most SaaS-dense surface: neutral tables (sortable headers, sticky
  header, row hairlines, tabular numbers), filter bar with dynamic
  queries (BOOK-05, Ch.9, printed pp.441–455), status badges semantic,
  destructive actions danger-text + confirm. Remove gradient panels
  entirely here (UIUX-003 dense neutral; UIUX-004 table patterns).
  MFA screen: structured code input (BOOK-05, Ch.10, printed p.482),
  recovery codes in mono block with copy feedback.

### Empty / loading / error (all screens)
- Empty: contextual icon (muted, no pink ring), one-line explanation,
  one primary next action (BOOK-04, printed p.234). Loading: neutral
  skeleton `surface-2` pulse (keep structure). Error: danger-soft
  panel, message + retry as secondary button (not gradient primary —
  retry is recovery, BOOK-03, Ch.5, printed p.198).

---

## 7. Priority order for implementation (when approved)

1. Token swap + hex purge (F2/F3) — biggest visual change, lowest risk.
2. Button/input/card primitives (§5.3–5.6) — propagates everywhere.
3. Header/wordmark/badge cleanup (§5.7–5.10).
4. Dashboard + Orders + Storefront screen passes (§6).
5. Remaining screens; then visual check on Bernard's phone at 390px,
   MM + EN, light + dark (cheap usability test, BOOK-01, Ch.9,
   printed p.110).

Out of scope for this audit: business logic, API, copy rewrites, logo
redesign. No code was changed.
