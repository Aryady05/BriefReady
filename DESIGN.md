# BriefReady design reference

Approval is pending. This document describes the implemented screen for review and does not establish an independently approved design.

## Layout

The header contains the BriefReady wordmark and theme control. The main heading is followed by one line explaining the paste-to-brief workflow. The workspace places the original request on the left and the review, brief, checklist, and questions on the right.

The content width is capped at 1120px. At 1440px, the two panels use a 5-to-7 column ratio with a 20px gap. At 768px, the two-column layout remains. At 760px and below, the panels stack with a 16px gap. At 375px, the page has 12px side margins and the original request appears before the review.

## Typography and appearance

Geist Sans is used throughout. The main heading scales from 2.1rem to 3.6rem. Panels have 16px corners, a thin border, and a restrained shadow. Controls have visible focus outlines. Body copy and field values wrap within their containers.

The light theme uses a #f6f7f8 page, white panels, #15191f text, and #545d69 secondary text. The dark theme uses a #121519 page, #1a1f25 panels, #eff1f4 text, and #b0b8c3 secondary text. Confirmed, Unclear, and Missing use both written labels and distinct icons. Their colors are green, amber, and neutral respectively.

## Interaction and states

The original request remains beside the review on desktop. Selecting a quoted value focuses its brief field. Selecting a sourced brief field highlights its original quote. Each review item exposes its three verdicts through an expandable Why this label panel.

Empty, loading, limited-mode, and unresolved states provide visible text. Editable outputs share one state store. User changes retain their provenance, support undo, and survive re-analysis through an acceptance dialog. Copy controls support plain text and Markdown.

There are no nonessential animations or transitions. Reduced-motion preferences therefore have no animation to disable.

## Review needed

Approve this reference or provide corrections to layout, spacing, typography, colors, and responsive behavior. Once approved, compare screenshots at 1440px, 768px, and 375px with the reference.
