# LAVNA Pro Storefront — Design System (70% Yellow / 30% Green)

A high-contrast, structured e-commerce design system for **LAVNA Շինանյութի Խանութ** (construction materials, power tools, and hardware in Armenian), derived from the Stitch storefront design and calibrated to a **70% Yellow / 30% Green** brand ratio.

---

## 1. Color Ratio & Philosophy (70% Yellow / 30% Green)

To keep product photography crisp while honoring the **70% yellow / 30% green** brand identity:

- **70% Yellow Family (Dominant Brand & Surface Presence):**
  - Warm cream-yellow page canvas (`#FCF8E8`), soft sunlit hero backdrop (`#F6E7A8` → `#FDF8E6`), main navigation bar (`#F7D969`), footer bar (`#F9E69E`), category arrow badges (`#F5C000`), and secondary highlights.
- **30% Green Family (Structural Anchors & Primary Actions):**
  - Deep olive-forest green for the top announcement bar (`#3D4E1E`), primary CTA buttons (`ՏԵՍՆԵԼ ԱՊՐԱՆՔԱՑԱՆԿԸ`, `Ավելացնել` — `#445620`), active filter chips (`Բոլորը`), brand wordmark/icon, and hero display headline (`#272E0A`).
- **Supporting Neutrals (Readability & Product Frames):**
  - Pure white (`#FFFFFF`) for product card containers and search inputs so hardware photos stay true-to-color, paired with warm charcoal text (`#1C1C18`) for WCAG AA+ contrast.

---

## 2. Color Tokens

### Brand & Semantic Tokens (Light Mode)

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--color-yellow-primary` | `#F5C000` | Primary yellow accent, icon buttons, active badges |
| `--color-yellow-nav` | `#F7D864` | Main navigation bar background |
| `--color-yellow-soft` | `#F9E8A2` | Footer bar & soft promo highlights |
| `--color-yellow-hero` | `#F5E6AA` | Hero banner warm gradient start |
| `--color-yellow-canvas` | `#FCF8E8` | Page background (`70%` warm yellow-tinted base) |
| `--color-green-primary` | `#445620` | Primary CTA buttons (`Ավելացնել`, `Տեսնել ապրանքացանկը`) |
| `--color-green-hover` | `#354418` | Hover state for primary green CTAs |
| `--color-green-dark` | `#272E0A` | Deep olive-green for top utility bar & display headings |
| `--color-green-topbar` | `#3D4E1E` | Top announcement bar background |
| `--color-green-success` | `#2E6B34` | In-stock / success status |
| `--color-surface-card` | `#FFFFFF` | Product & category card containers |
| `--color-surface-image` | `#F4F1E6` | Product photo frame background |
| `--color-text-primary` | `#1C1C18` | Primary body & price text |
| `--color-text-muted` | `#5A5B4E` | Subtitles, product descriptions, metadata |
| `--color-border` | `#E3DEC7` | Subtle 1px card & input borders |
| `--color-error` | `#BA1A1A` | Validation & error states |

### Dark Mode Tokens (`[data-theme="dark"]`)

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--color-yellow-canvas` | `#14140E` | Dark olive-charcoal page background |
| `--color-surface-card` | `#1D1E16` | Elevated card container |
| `--color-surface-image` | `#26271D` | Product photo frame |
| `--color-yellow-primary` | `#F5C000` | High-visibility yellow accent |
| `--color-yellow-nav` | `#2A2612` | Muted warm-gold dark nav bar |
| `--color-green-primary` | `#8FA84E` | Accessible olive-green CTA on dark |
| `--color-text-primary` | `#F2EFE4` | Primary light text |
| `--color-text-muted` | `#B8B6A6` | Secondary text |
| `--color-border` | `#3A3B2E` | Subtle dark border |

---

## 3. Typography

- **Display & Prices:** `Red Hat Display` (bold numeric pricing like `450 Դրամ` and geometric display headlines)
- **Armenian & UI Copy:** `Noto Sans Armenian` (crisp legibility across nav links, product titles, and buttons)
- **SKUs & Specs:** `Red Hat Mono` (technical dimensions, pack counts, SKUs)

| Scale | Font | Size | Weight | Line Height |
| :--- | :--- | :--- | :--- | :--- |
| `display-lg` | Red Hat Display / Noto Sans Armenian | `44px` (`30px` mobile) | `800` | `52px` (`38px` mobile) |
| `headline-md` | Noto Sans Armenian | `24px` | `700` | `32px` |
| `title-lg` | Noto Sans Armenian | `18px` | `700` | `26px` |
| `title-md` | Noto Sans Armenian | `15px` | `600` | `22px` |
| `body-md` | Noto Sans Armenian | `14px` | `400` | `20px` |
| `body-sm` | Noto Sans Armenian | `12px` | `400` | `18px` |
| `label-lg` | Noto Sans Armenian | `14px` | `600` | `20px` |
| `label-sm` | Noto Sans Armenian | `11px` | `600` | `16px` |
| `mono-sm` | Red Hat Mono | `12px` | `500` | `16px` |

---

## 4. Layout, Spacing & Shapes

- **Container:** Fixed max-width `1280px` (`max-w-7xl`) with `24px` horizontal page padding.
- **Grid:**
  - Category strip: `3` columns on desktop (`1` on mobile).
  - Product grid: `4` columns on desktop, `2` on tablet, `1` on mobile, `16px`–`20px` gap.
- **Spacing Scale:** `4px` (`xs`), `8px` (`sm`), `16px` (`md`), `24px` (`lg`), `32px` (`xl`), `48px` (`section`).
- **Border Radius:**
  - `4px` (`sm`): small badges
  - `8px` (`default`): product inner image frames, inputs
  - `12px` (`md`): product cards, category cards
  - `16px` (`lg`): hero banner container
  - `9999px` (`full`): category filter pills, circular arrow/wishlist buttons, search input

---

## 5. Elevation & Motion

- **Elevation:** Tonal surface stepping (`#FCF8E8` canvas → `#FFFFFF` cards) + `1px solid #E3DEC7` border + soft hover lift (`0 8px 20px rgba(39, 46, 10, 0.08)`).
- **Motion:** Crisp `120ms ease-out` for button/card hover states; `220ms cubic-bezier(0.2, 0, 0, 1)` for drawers/modals.

---

## 6. Core Components (Matching Stitch Layout)

1. **Top Utility Bar (`--color-green-topbar`):** Full-width slim green strip with delivery notice on the left and `Կոնտակտներ | Մուտք | Զամբյուղ (0)` on the right.
2. **Main Header (`--color-yellow-nav`):** Brand logo (`LAVNA ՇԻՆԱՆՅՈՒԹԻ ԽԱՆՈՒԹ`) on a white/cream left block or clean header + uppercase Armenian nav links (`ԳԼԽԱՎՈՐ`, `ԱՊՐԱՆՔԱՑԱՆԿ`, `ԾԱՌԱՅՈՒԹՅՈՒՆՆԵՐ`, `ՄԵՐ ՄԱՍԻՆ`, `ԿԱՊ`) + pill search bar (`Որոնել...`).
3. **Hero Banner:** Rounded `16px` card with warm yellow-to-house-photo gradient, bold green display headline (`ԼԱՎԱԳՈՒՅՆ ՆՅՈՒԹԵՐԸ ՁԵՐ ՏԱՆ ՀԱՄԱՐ`), subtitle, and solid green pill CTA (`ՏԵՍՆԵԼ ԱՊՐԱՆՔԱՑԱՆԿԸ`).
4. **Category Quick-Links (3-Column Strip):** White cards with square thumbnail, bold title, subtitle, and circular yellow arrow button (`→`).
5. **Product Filter Header:** Section title (`Առաջարկվող ապրանքներ`) + count subtitle on the left; filter pills (`Բոլորը 4`, `Գործիքներ 1`, `Շինանյութ 3`) on the right.
6. **Product Card (4-Column Grid):** White `12px` rounded card, square product image with floating circular wishlist heart button, bold title (`3D խաչուկ 0.8 մմ (100 հատ)`), muted 1-line description, plain bold price (`450 Դրամ`), and full-width green `Ավելացնել` button with cart icon.
7. **Footer (`--color-yellow-soft`):** Warm yellow bar with copyright on the left and utility links (`Առաքում և վճարում`, `Հետադարձ կապ`) on the right.
