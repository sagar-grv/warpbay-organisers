# WarpBay Intelligence interface system

## Design intent
The internal event research workspace should feel like an analytical instrument, not a marketing dashboard. Users move from a batch, to evidence, to a company record. The job queue is the principal working surface. Classification counts and capacity support that work rather than competing with it.

## Identity and color
Source: WarpBay's public site (https://warpbay.com/) publishes navy #0A1425, violet #8336E4 / #A55EEA, cool text and neutral surfaces. The locally bundled public wordmark comes from https://warpbay.com/wp-content/uploads/2024/10/White-Logo.svg. Its default black lettering is set to white for contrast on the navy navigation surface; the original purple paths remain intact. No third-party runtime font/image requests. Brand violet is reserved for actions, links and selected filters. The darker #7431C4 is used for small text on light surfaces; dark mode uses pale violet #C7A3FF. Navy establishes a stable workspace rail. Neutral background and borders define groups — no ornamental rainbow cards, heavy shadows, or fabricated charts.

Classification color is semantic: green confirmed, amber needs review, gray excluded, red failure. Keyword qualification is violet as a separate signal; it is never summed into the mutually exclusive outcomes chart. Labels remain visible, so meaning is not conveyed by color alone.

## Typography, grid, spacing
Use device system sans type (Inter if locally available, Segoe UI, Arial), with tabular numeric data. 33px page titles, 20px section titles, 13–14px body, 11–12px labels, 10px uppercase overlines reserved for section hierarchy. 4/8/12/16/24/32 spacing scale. 220px stable desktop navigation, 32px content inset, 24px panel inset; data tables and filters align to the content grid. 6px controls and 8px panels with precise dividers. Responsive navigation and a stacked job-row layout preserve important fields on small screens; the tabular evidence workspace scrolls inside its own container.

## Components and UX
- **Overview:** one full-width composition, outcomes (mutually exclusive counts) and capacity. Current-page scope explicitly identified. Zero results show empty state, never fictitious trends or percentages.
- **Job queue:** searchable and status-filtered within the current server-paginated page, table headings and recent batch name/created/progress/confirmed/status. Empty workflow explains the next steps; viewer actions respect server permission.
- **New job:** clearly labeled import and configuration, accessible file picker/drop zone, paste alternative, actual valid/duplicate/invalid counts, depth choice, explicit submit.
- **Directory:** single row of actionable counts instead of disconnected KPI cards, active filter state with underline and label; actual evidence and contact qualification remain separate, and explanatory details afford review.
- **Admin:** role management and usage limits organized into document sections, with direct anchor navigation and measured usage. No authorization behavior changed.
- **Evidence:** source links and status text in a dialog with established keyboard behavior, horizontal table scrolling and consistent focus outlines. Avoid low-contrast text and hidden action buttons.
- **Sign-in:** official identity, restrained editorial type, actual three-step product workflow; no fake social proof.

No new API requests, AI model calls, analytics libraries, remote fonts, or changes to the crawler, permissions, resource ceilings or production data are required for this visual system.

## Verification
Run the existing regression suite and build, then the optional browser smoke test with Node 22+ and Chrome installed:
- npm test
- npm run lint
- npm run build
- node scripts/ui-smoke.mjs

Set CHROME_PATH if Chrome is installed outside its standard path. The test creates temporary synthetic records, signs into a localhost-only instance, blocks external browser requests, and checks the import form, job list and filters, evidence dialog, directory filters, admin sections, light/dark mode and desktop/mobile overflow. Screenshots are saved to the temporary test directory printed by the script. No live scans or production writes.

## Apple-inspired polish layer
The latest presentation refinement lives in app/polish.css, on top of the established brand and data components. It applies Apple's Human Interface Guidelines as inspiration, not an Apple-branded clone:
- [Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles): preserve the research workflow and give content priority; eliminate redundant labels and gratuitous ornament.
- [Typography](https://developer.apple.com/design/human-interface-guidelines/typography): platform system font stack, clear titles and subordinate labels, readable values. No bundled Apple fonts or remote fonts.
- [Materials](https://developer.apple.com/design/human-interface-guidelines/materials): frosted navigation and toolbar only; data surfaces remain opaque for legibility. Solid fallback for browsers without blur or with reduced-transparency preference. Existing official brand mark adapted to light/dark chrome.
- [Motion](https://developer.apple.com/design/human-interface-guidelines/motion): 150 ms hover/press, 260 ms selection, 320 ms entry and evidence sheet; chart segments and actual progress values animate without invented data or waiting for animation. Loading skeleton pulses only while loading. Reduced motion disables all transitions and animation; keyboard interactions remain unchanged.
- [Layout](https://developer.apple.com/design/human-interface-guidelines/layout): spacious rounded groups, an inset desktop sidebar, a floating compact mobile navigation bar with safe-area clearance, segmented job-result controls, and a mobile evidence sheet. Dense company tables retain legible, stable content.

The browser smoke test checks desktop and mobile, floating navigation, content entry animation, reduced-motion behavior, and the loaded admin controls. No extra dependencies, API calls, or production data changes.

## Signal Studio (owner-selected option 2)
Signal Studio is the default graphite command center with an explicit light-mode toggle. The desktop rail is 205px with a full-height neutral boundary, while mobile retains adaptive floating tabs. The approved visual uses a 151px data-driven circular outcomes chart and two-column outcomes/capacity layout; the legend labels all categories and the chart handles loading, empty, single-category, and mixed results without invented counts. Queue filters remain scoped to the current server-paginated job page. Existing evidence, roles, exports, and free-resource protections are unchanged. The approved concept uses synthetic sample data only; the deployed app uses real API values.
The optional synthetic smoke on studio/ pull requests is limited to one browser run after the standard build and stores screenshots for one day; no live scans or production data are involved.
