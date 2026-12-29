# Urban Commuto design system

## Product direction

Urban Commuto is a transport tool. Every screen should make the next travel decision clear: where, when, which service, how much, and what happens after confirmation. Keep the existing Shuttle, Commuto, Cab, Wallet, and account flows. Use the brand green for actions and confirmed states, dark ink for hierarchy, and real transport photography only where it helps identify a service.

The interface uses flat, useful surfaces: white backgrounds, one border tone, modest corners, and very little shadow. No green gradients, floating glass cards, decorative badges, or hover movement. Keep copy short and specific. A ride card should show route, time, fare, and status before secondary decoration.

## Foundations

| Token | Value | Use |
| --- | --- | --- |
| `--uc-ink` | `#172620` | Main text |
| `--uc-muted` | `#5d6d64` | Supporting text |
| `--uc-green` | `#197a54` | Primary action and selected state |
| `--uc-green-soft` | `#f1f7f2` | Selected background |
| `--uc-canvas` | `#f7f8f6` | Page background |
| `--uc-surface` | `#ffffff` | Cards and sheets |
| `--uc-border` | `#dfe6df` | All ordinary dividers and outlines |
| `--uc-danger` | `#b42318` | Destructive actions and errors |
| `--uc-radius` | `12px` | Cards |
| `--uc-control-radius` | `8px` | Buttons and fields |

Use a 4px spacing grid (4, 8, 12, 16, 24, 32). Keep a small type scale: page heading, section heading, body, supporting label. Body text should be readable at 14–16px. Use DM Sans already loaded by the app. The logo must come from `CustomerBrand`, not recreated as styled text.

## Primitives

Use `CustomerAction`, `CustomerSurface`, and `CustomerChoice` from `client/components/customer/CustomerPrimitives.tsx` for customer actions, content surfaces, and exclusive choices. Use semantic links through `asChild` on `CustomerAction` or `CustomerSurface`. Use the existing `BookingCalendar` for dates. Existing `.flow-card`, `.flow-option`, `.flow-primary`, `.flow-secondary`, `.cab-sheet`, and `.booking-schedule-panel` are legacy visual primitives and must read the same tokens while screens move to components. Do not introduce page-specific inline color, border, radius, or button styling.

| Primitive | Rule |
| --- | --- |
| Primary action | One main action per booking step, verb first, at least 44px tall |
| Secondary action | Back, edit, or defer; visually quieter |
| Choice | Entire card is clickable; selected state has a border, background, and `aria-pressed` |
| Surface | Border and white fill; no glow or lift |
| Field | Visible label, useful hint or error, clear keyboard focus |
| Calendar | Date cells remain selectable; month controls and selected dates are obvious |
| Status | Pair words with color; never rely on color alone |

## Screen composition

- Dashboard: one clear hero action, then exactly three services in the order Shuttle, Commuto, Cab. The service card is a direct link into its flow.
- Booking: title and progress, then the current decision, then one primary action. Keep route, dates, times, fare, and payment method visible in review.
- Cab: date and time first for scheduled rides; ride details and vehicle choice follow. Emergency request stays in Cab only.
- Commuto: Fixed, Hybrid, and Flexy each move through their existing flow. Show real catalog prices; do not invent pricing or relabel pay per ride as a subscription without the corresponding backend behavior.
- Shuttle: route and stop selection, date, departure, seat, passenger, review, ticket. Show unavailable and taken seats clearly.
- Account and wallet: use the same page width, card edge, type scale, action treatment, and status style as booking.

## Interaction and accessibility

Keyboard focus must be visible. Native buttons, inputs, links, and labels are preferred. Keep controls large enough for touch. A selected option must have a textual or ARIA state, and disabled options must explain why nearby. Avoid visual-only interactions and hover-dependent actions. Preserve app navigation and data behavior when changing presentation.

## References

- [Uber Base: design language](https://base.uber.com/6d2425e9f/v/0/p/76be65-design-language) — tokens and consistent foundations.
- [Uber Base: dimensions](https://base.uber.com/6d2425e9f/p/598458-dimensions) — 4px spacing rhythm.
- [Uber Base: typography](https://base.uber.com/6d2425e9f/v/56139/p/976582-typography/b/98142c) — limited type roles and readable text.
- [Uber Base: accessibility process](https://base.uber.com/6d2425e9f/v/56139/p/4462ce-a11y-first-process) — readable mobile type and touch targets.
- [Stripe: checkout UI strategies](https://stripe.com/resources/more/checkout-ui-strategies-for-faster-and-more-intuitive-transactions) — one obvious next action, visible progress, and a complete review before payment.
- [Stripe: mobile checkout UI](https://stripe.com/resources/more/mobile-checkout-ui) — single-column mobile forms and labels that remain visible.
- [W3C radio group pattern](https://www.w3.org/WAI/ARIA/apg/patterns/radio/) — selected choice semantics. Urban Commuto uses `aria-pressed` on independent button choices unless a full radio group keyboard model is implemented.

These references inform the system; Urban Commuto retains its own branding, copy, photography, and booking flows.
