# FreightOS design system

## Philosophy
Industrial intelligence: precise typography, calm density, clear hierarchy, and restrained motion. Marketing is editorial; operations are compact and readable.

Sprint 02 makes the working freight manifest the visual signature: city pairs, status, rates and demo boundaries are shown as operational information. Marketing alternates dark carbon and pale mineral surfaces. The first viewport pairs a decisive headline with a labeled schematic corridor; on mobile the diagram follows the copy so they never overlap. No customer logos, success metrics or live freight claims are fabricated.

## Tokens
Carbon `#0B1015`, steel `#192630`, signal green `#32D6A0`, amber `#E9A23B`, off white `#F4F6F8`. Cross-platform-ready source values and spacing, border, radius, duration and breakpoint tokens live in `packages/design-tokens/tokens.css`. Workspace light/dark semantic surfaces remain in `apps/web/src/app/globals.css`.

## Typography and layout
Space Grotesk for headings and numeric emphasis; DM Sans for interface and prose. Both fonts are served locally through Fontsource. A 4 px spacing rhythm, 1 px borders, square corners, and almost no elevation. Marketing uses broad editorial columns. Workspace uses a 244 px sidebar, 72 px header, and responsive content grid. Mobile freight cards expose route, cargo, rate, pickup and status without horizontal scrolling.

## Components
Primary buttons use signal green; secondary actions use text or outlined treatments. Forms have visible labels and validation messages. Tables keep a compact header, legible row density, keyboard accessible rows and horizontal overflow on small screens. Empty and planned states describe what is available. Errors appear next to forms.

## Maps and charts
The current network graphic is an abstract, illustrative diagram. It is not a map or truck routing service. Future maps should distinguish tile rendering, GPS positions, and truck compliant routing. Charts should label units and sample data, and provide text alternatives.

## Navigation and motion
Navigation keeps the current section visible and uses a compact mobile drawer. Motion should communicate state changes with transforms or opacity; respect reduced motion. Avoid decorative animations in the workspace.

The marketing corridor path draws once with CSS; the mobile menu uses a short CSS transition. Workspace changes use Motion. The corridor is a schematic relationship between named cities, not a geographic map or route. Long-running ambient animation and scroll hijacking are excluded. Reduced motion skips displacement and path drawing.

## Accessibility
Use semantic landmarks, visible focus, keyboard reachable actions, sufficient contrast, and responsive layouts. Recheck contrast and screen reader names before production.
