# TWINGS Design System v2.1 — Frontier AI Media Editorial Contract

> **Single Source of Truth:** [`tokens.json`](./tokens.json) · Visual QA Board: `admin.twings.app/design-system` (`/admin/design-system`)
> **Base:** Upgraded **2026-12-08 (v2.1)** from 2026-11-14 Frozen Base — preserving Magnific Pink (`#FF58AE`), 3-Surface theme separation, and WCAG AA compliance while evolving neutral depth, editorial typography, generative UX patterns, and chromeless media craft.

---

## 1. 3-Surface Official Theme Mapping & Adoption Policy

Every TWINGS product surface maps deterministically to one official theme and density pair from `tokens.json`:

| Surface | Host / Route | Theme | Density | Primary Purpose |
| --- | --- | --- | --- | --- |
| **Consumer TWINGS** | `twings.app` (`/[locale]`, `/video`, `/image`, `/t/*`) | **White UI** (`semantic.light`) | `default` (`44px` controls, `24px` cards) | Pure editorial daylight gallery where user portraits and format media carry all color |
| **Brand TWINGS** | `brand.twings.app` & `/[locale]/brands` | **Dark UI** (`semantic.dark`) | `default` (`44px` controls, `24px` cards) | Obsidian off-black (`#08080A`) cinema showcase for motion assets & B2B studio workflows |
| **Admin TWINGS** | `admin.twings.app` (`/admin/*`) | **White UI** (`semantic.light`) | **`compact`** (`36px` controls, `38px` table rows, `8px 12px` cells, `16px` card padding) | High-density operations queues, tables, and `/design-system` QA board |

### Mandatory New-UI Rule (All 3 Surfaces)
1. **No Unrequested Churn on Legacy Screens:** Existing legacy production screens and existing Admin screens are not modified implicitly.
2. **Mandatory New-UI Compliance:** Starting now (enforced in `AGENTS.md`), **every new screen, modal, drawer, media tile, or form built on `twings.app`, `brand.twings.app`, or `admin.twings.app` MUST consume `docs/design/tokens.json` (via `lib/design/tokens.ts` / `--ds-*`) and import canonical components from `components/ui/*`.**
3. **External Reference Verification:**
   - **`seed-design.io` alignment:** Drawer/Modal close triggers adopt **`40×40px`** minimum touch frames, systematic `bg/fg/stroke/action` semantic naming, and dedicated `--ds-accent-focus` focus-ring tokenization. Visual colors remain strictly TWINGS monochrome + `#FF58AE`.
   - **`uibowl.io` UX flow IA check:** Verified complete coverage across the 5 core consumer creation states — Face Upload (`FaceAnchorSlot`), AI Wait (`GenerativeLoader`), Checkout/Confirm Split (`Button variant="magic"` vs `variant="primary"`), Comparison (`MediaCompareSlider`), and Loading/Error/Fallback states (`4:5` skeleton + structured retry mat). *(Note: `uibowl.io/api/mcp` HTTP probe returned 401 Unauthorized without API credentials, so UX IA checklist verification was performed against public `uibowl.io` flow taxonomy.)*

---

## 2. v2.0 → v2.1 Flexible Evolution Upgrade Log

| Dimension | v2.0 Value | v2.1 Upgraded Value | Rationale |
| --- | --- | --- | --- |
| **Action Polarity** | `#FF58AE` used for any `primary` button | **`Button variant="magic"` (`#FF58AE`)** vs **`Button variant="primary"` (`#09090B` / `#EFEFF1`)** | Exclusively reserves pink for one-click AI generation & checkout; standard Confirm/Apply/Save stays crisp monochrome |
| **Light Neutrals** | `#F4F4F5 / #E4E4E7 / #676770` | **`#F6F6F7 / #ECECEF / #63636B`** (`5.95:1` / `5.51:1` AA) | Cleaner daylight gallery background with higher WCAG AA contrast headroom |
| **Dark 3-Step Ladder** | `#09090B → #111113 → #18181B`, ink `#EDEDED`, muted `50%` | **`#08080A → #101013 → #17171C`**, ink `#EFEFF1`, muted **`52%`** (`5.61:1`) | Deeper obsidian contrast on cinema stages while guarding against OLED `#000000` crush |
| **Editorial Type Scale** | Display `48px (-0.03em)`, Heading `30px`, Meta `12px (-0.01em)` | Display **`52px` (`LH 1.08`, `-0.035em`)**, Heading **`28px` (`-0.028em`)**, Meta **`+0.01em`** | Sharper hero poster rhythm paired with airy tabular metadata below media |
| **Concentric Radii** | `8 / 12 / 16 / 24px` | **`10 / 14 / 20 / 28px`** | Generous modern film-frame curvature matching concentric padding steps |
| **Motion Physics** | `160 / 280 / 520ms`, `[0.22, 1, 0.36, 1]` | Added **`120ms` Tactile Detent (`scale(0.985)`)**, Expo-out `[0.16, 1, 0.3, 1]`, **`2200ms` Latent Shimmer** | Crisp physical press without elastic AI bounce |
| **Media Legibility** | Single 3-stop scrim | **4-Stop Eased Scrim (`0% → 40% → 75% → 100%`)** + **Hover Autoplay + 2px hairline progress bar** | Zero mid-frame gray murk while keeping lower-third typography crisp |

---

## 3. Core AI Media Principles & Negative Constraints (Anti-Slop)

1. **Chromeless Media-First:** Strip outer decorative borders, shadows, and nested gray wrappers off photography and video tiles. Media edges carry `20px` radius directly against the canvas, with concise typography below.
2. **Zero Box-in-Box Nesting:** Never stack `outer bordered frame -> inner section card -> preview bordered card`. Use whitespace (`52px` section rhythm), subtle surface changes, or single horizontal/vertical hairlines (`1px solid var(--ds-border-subtle)`).
3. **Pink Magic Exclusivity (`<= 5%` Budget & Max 1/Viewport):** `#FF58AE` belongs **only** to Magic Actions (`"내 얼굴로 만들기"`, `"AI 생성하기"`, `"결제 후 제작"`), active `FaceAnchorSlot` rings, and `:focus-visible` outlines. Normal UI actions (`선택 적용`, `확인`, `저장`) MUST use monochrome `variant="primary"`.
4. **NO `#FFFFFF` on `#FF58AE`:** Solid `#FF58AE` buttons always carry `#09090B` Rich Ink (`6.88:1` AA, `font-weight: 700`).
5. **NO Colored Glows or Arbitrary Gradients:** Zero neon box shadows; only solid luminance shifts and `--ds-media-scrim-eased` on bottom-anchored media overlays.
6. **NO Pure `#000000` Canvas or Pure `#FFFFFF` Dark Text:** Dark mode stays strictly `#08080A` canvas and `#EFEFF1` ink.
7. **NO Sub-AA Neutrals:** Never use `#71717A` on `#F4F4F5`/`#F6F6F7` or white opacity `< 52%` in dark mode.
8. **Tactile Micro-Feedback (`scale(0.985)`):** All interactive buttons, cards, and upload anchors respond in `120ms cubic-bezier(0.2, 0.8, 0.2, 1)`. Zero `transition: all`.
9. **Touch Target Alignment:** All close controls and slider handles meet `40×40px` (`Modal`/`Drawer` close button, `MediaCompareSlider` knob) and primary buttons meet `44px` (`36px` in compact admin).
10. **NO Legacy Color Leakage:** Zero `#0033FF`, `#3875C5`, `#0000EE`, `#E8EFF7`, `#ED1E1E`, or `#FAD204` in new UI chrome.
11. **NO Clutter or Internal Leaks:** Zero decorative emojis, zero circled numerals, zero `"01 · HOT FILM"` fake tags, zero `"AI 생성 표시"` badges, zero internal terms (`Slack`, `RECIPE V2`, `STAGE 01`).
12. **Motion Kill Switch:** `@media (prefers-reduced-motion: reduce)` suppresses transforms, latent shimmer scans, and progress sweeps to `0ms`.

---

## 4. Component Usage Contracts (`components/ui/*` — 11 Primitives)

| Component | Import | When to Use (Do) | When NOT to Use (Don't) | Required States & A11y |
| --- | --- | --- | --- | --- |
| **Button** | `@/components/ui/button` | `magic` (`#FF58AE`) strictly for `"내 얼굴로 만들기"`, `"AI 생성하기"`, `"결제 후 제작"`; `primary` (`#09090B`/`#EFEFF1`) for `"선택 적용"`, `"확인"`, `"저장"`; `secondary`/`ghost`/`destructive` for supporting steps. | Never color Apply/Confirm/Save buttons pink; never place `>=2` `magic` CTAs in one viewport; never put white text on pink. | `default`, `hover`, `active` (`scale(0.985)`), `disabled`, `loading`; `44px` (`36px` compact). |
| **Input / Textarea** | `@/components/ui/input` | Explicit `<label>`, concise helper text, inline validation feedback. | Never omit visible `<label>` or nest opaque gray boxes inside floating glass docks. | `default`, `hover`, `focus`, `error` (`aria-invalid`), `disabled`, `loading` skeleton. |
| **Card** | `@/components/ui/card` | Clean surface panels (`surface`/`elevated`) or borderless aspect-locked `media` frames without multi-box nesting. | Never nest bordered cards 3-deep; never clamp portrait `4:5`/`9:16` people into short landscape tiles. | `default`, `hover`, `active` (`scale(0.985)`), `disabled`, `loading` skeleton. |
| **Badge** | `@/components/ui/badge` | Short 1–3 word telemetry chips (`media` translucent dark glass) or semantic status tags. | Never exceed 2 overlay chips per media tile; never use fake `"01 · HOT"` tags or `"AI 생성 표시"`. | `tabular-nums`, minimum `4.5:1` contrast, compact pill radius. |
| **Modal** | `@/components/ui/modal` | Checkout sheets (`magic` CTA) or focused confirmations (monochrome `primary` CTA) in native `<dialog>`. | Never stack two modals; never shrink close target below `40×40px`. | Native focus trap, `40×40px` close target, `Esc` + backdrop dismissal, scroll containment. |
| **Drawer** | `@/components/ui/drawer` | Desktop right contextual panel or mobile bottom sheet (`Apply`/`Confirm` uses monochrome `primary`). | Never pin an unsolicited activity rail alongside Brand workspace tabs. | `40×40px` close frame, drag handle (`bottom`), `280ms --ease-symmetric`. |
| **Tabs** | `@/components/ui/tabs` | Segmented pills or editorial underline tabs for in-place view switching. | Never color active tabs `#FF58AE` or hijack URL routing. | `role="tablist"` / `role="tab"`, ArrowLeft/ArrowRight navigation, loading shimmer. |
| **GenerativeLoader** | `@/components/ui/generative-loader` | AI creation wait stages: blurred source preview (Latent Blur) + light scan shimmer + step progress (`얼굴 매핑 → 장면 합성 → 영상 렌더링`). | Never render generic rainbow AI gradients, fake percentages, or internal job IDs. | `role="status"`, `aria-live="polite"`, exact `aspect-ratio` lock (`CLS=0`), reduced-motion static fallback. |
| **FaceAnchorSlot** | `@/components/ui/face-anchor-slot` | User selfie slot lifecycle: empty hairline prompt -> registered circle + `#FF58AE` active ring -> hover/focus `교체 / 삭제`. | Never stretch faces (`object-position: 50% 15%` required) or bury replacement controls. | Focus-within & hover reveal, `44px+` primary upload hit area, keyboard reachable actions. |
| **MediaCompareSlider** | `@/components/ui/media-compare-slider` | Interactive Before/After comparison for relighting, skin fidelity, and template output verification. | Never scale Before/After inconsistently or block faces with opaque chrome. | `role="slider"`, `aria-valuenow`, ArrowLeft/ArrowRight keys, `40×40px` glass handle. |
| **DurationSlider** | `@/components/ui/duration-slider` | Continuous video duration scrubber (2–45s / 4–15s) with milestone dots, clickable ticks, and compact popover chip trigger in monochrome + `#FF58AE` scrubber bar. | Never replace numeric length ranges with flat 1-row grid buttons where scrubbing fits; never use neon green/lime fills or `transition: all`. | `role="slider"`, `aria-valuemin`/`aria-valuemax`/`aria-valuenow`, Arrow/Page/Home/End keys, `tabular-nums`, `Escape` popover dismiss. |

---

## 5. Media, Scrim & Hover Autoplay Standard

- **6 Official Ratios:** `21:9` (Cinematic), `16:9` (Widescreen/Showreel), `4:3` (Editorial), `1:1` (Square Product/Zoom), `4:5` (Catalog Feed & Face Proof), `9:16` (Vertical Reels/Shorts).
- **4-Stop Eased Scrim (`--ds-media-scrim-eased`):**
  `linear-gradient(to top, rgba(8, 8, 10, 0.82) 0%, rgba(8, 8, 10, 0.46) 40%, rgba(8, 8, 10, 0.12) 75%, rgba(8, 8, 10, 0) 100%)` anchored to the bottom `54%` of overlay media so photography breathes without gray haze.
- **Hover Autoplay + 2px Hairline Progress:** Video tiles (`16:9`, `9:16`, or video-mode previews) trigger muted playback on pointer hover/focus and track elapsed time with a crisp `2px` bottom progress bar (`#EFEFF1` on `rgba(255,255,255,0.22)`). Clicking Play pins playback cleanly.
- **Zero-CLS Loading & Structured Fallbacks:** Loading renders aspect-matched shimmer (`GenerativeLoader` for active creation, monochrome shimmer for network loads); media error renders a structured Light/Dark retry mat or `TypographicPoster`.

---

## 6. Admin Operate System (`v2.2` — Internal Operations Tier)

Admin TWINGS (`admin.twings.app`) shares the monochrome neutral foundation with Consumer White UI while introducing a strict `semantic.operate` token contract calibrated for high-density workflows, keyboard navigation, and zero visual distraction:

1. **Zero Pink / Blue Leaks Outside QA Preview:** `--accent` and `--color-blue` resolve to monochrome `#09090B` everywhere inside `.admin-console`, and brand tokens (`--ys-accent`, `--ys-blue`, `--ys-red`) are neutralized inside `html[data-admin-console][lang]`. Magnific Pink (`#FF58AE`) is restored exclusively inside `[data-ds-preview-root]` on `/admin/design-system`.
2. **Action vs Selection vs Status Polarity:**
   - **Primary CTA (`.admin-btn-primary`):** Solid `#09090B` + `#FFFFFF` — maximum ONE dominant primary CTA per header/section.
   - **Selected State (Filter / Segmented Chip):** Neutral `#ECECEF` fill + `#09090B` `600` ink + `1px` ring (NEVER solid black).
   - **Semantic Status Pills (`.admin-pill[data-tone]`):** Subtle tinted pills paired with a `5px` status dot and WCAG AA ink (`done` `#177245` / `#ECFDF5`, `warn` `#8A4B06` / `#FFFBEB`, `fail` `#A3392F` / `#FEF2F2`, `progress` `#3C3C44` / `#F6F6F7`, `action` `#09090B` / `#ECECEF`, neutral `hold` `#505058` / `#F6F6F7`) — never overloaded with solid black button fills or alarm yellow for neutral metadata.
   - **Validation & Error Messaging:** Explicitly styled with `.admin-text-danger` (`#A3392F`), never relying on `#FF58AE`.
3. **Operate Density & Typography Scale:** Geist UI first with Pretendard Hangul fallback (`word-break: keep-all`, `tabular-nums`), fixed 6-step ramp (`title 20px` identical on desktop & mobile, `section 14.5px`, `body 13px`, `meta 12px`, `micro 11px`, `numeral 22px`), `28px` `.admin-btn[data-size="sm"]`, and `38px` compact table rows.
4. **Cross-Console Productivity Primitives:** Topbar `⌘K` Command Palette (`AdminCommandPalette`, mounted outside `<main>` to keep SSR news snapshots immutable), `CopyIdButton` (8-char monospace code + one-click full UUID copy), `AdminTabs` (segmented tabs), and zero-collapse `QueueCard`.
---

## 7. Brand Operations Obsidian Extension (`v2.3`)

- **Specular Active Selection (`--ys-selected-bg` / `--ys-selected-ring`):** Selected cards, option tiles, and schedule slots on `brand.twings.app` Campaign Operations screens use `rgba(255, 255, 255, 0.07)` fill with `0 0 0 1px rgba(255, 255, 255, 0.24)` rim instead of jarring white background floods or pink radio halos.
- **Magnific Pink Exclusivity:** Active statuses, progress dots, unread inbox switches, and notification counters resolve to semantic emerald (`#4ADE80`) or obsidian monochrome (`#EFEFF1` / `#09090B`), preserving `#FF58AE` strictly for primary commission/approval creation CTAs.
- **Hairline Action Queues:** Multi-item brand queues group rows inside one bordered obsidian surface separated by `1px` `rgba(255, 255, 255, 0.08)` hairlines with unified waiting counts across header, KPI strip, and queue rows.
- **Pure-CSS Workflow Motion Explainers:** `CampaignModeExplainer`, `ProductionPipelineStrip`, and `TemplateSeatRing` communicate 1-to-N locked formats, multi-ratio freestyle bounds, winner funnels, pipeline playheads, and seat saturation using zero runtime animation overhead and full `prefers-reduced-motion` compliance.

---

## 8. Obsidian Personal Creation & Creator Profile Extension (`v2.4`)

| Surface | Host / Route | Theme | Purpose |
| --- | --- | --- | --- |
| **Twing Studio** | `twings.app/[locale]/direct` | **Obsidian Dark (`v2.4`)** | Collapsible session rail, centered floating composer, below-composer `Recreate` / `My projects` showcase |
| **My Profile & Public Profile** | `twings.app/account`, `twings.app/[locale]/makers/[handle]` | **Obsidian Dark (`v2.4`)** | Wide owner-editable cover banner, 2-column identity rail + segmented showcase with inline blog expand |
| **Consumer Discovery & Reading** | `/[locale]`, `/video`, `/image`, `/t/*`, `/blog` | **Paper White (`#FFFFFF`)** | Editorial daylight gallery and full-page reading remain Paper White |

1. **Obsidian 3-Step Dark Ladder:** Canvas `#08080A` -> Surface `#101013` -> Elevated Panel `#17171C`; Primary Ink `#EFEFF1`; Muted Ink `rgba(239, 239, 241, 0.52)`; Hairline `1px solid rgba(255, 255, 255, 0.08)`. Never use pure `#000000` canvas, pure `#FFFFFF` text on dark, legacy blues, YAGI red, or box-in-box nesting.
2. **Magic Pink Restraint:** `#FF58AE` with `#09090B` Rich Ink is reserved strictly for the primary generative action (maximum 1 solid `#FF58AE` button per initial viewport). Secondary actions (`Recreate`, `Apply`, `펼쳐 보기`, tabs, chips) stay obsidian monochrome.
3. **Zero Unconfirmed / Cluttered Claims:** Never surface unconfirmed revenue-share numbers (such as `80%`) or upfront closed pack price tables on Twing Studio, never show fake social follower counts on creator profiles, and never leak internal identifiers or hidden maker prompts.
