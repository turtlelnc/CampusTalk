# Interface design

[Architecture](architecture.md) · [Development](development.md)

A teacher reviewing work needs to see **what changed, why it matters and
what confirming will do**. Keep the evidence next to the decision. In the
[math review example](assets/space.png), the trend occupies the main area
and the review queue identifies each item as a fact, inference or plan.

Use [Apple's Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/)
for interaction, hierarchy, user control and accessibility. Apply
[Claude's frontend-design guidance](https://github.com/turtlelnc/design-standards/blob/main/frontend-design/SKILL.md)
to typography, layout and copy. Follow the
[platform guidance](https://github.com/turtlelnc/design-standards/tree/main/human-interface-guidelines)
for native keyboard, touch and navigation conventions. When aesthetic advice
conflicts with usability, prioritize the HIG.

## Make the decision clear

- Lead with the task and the relevant school, class or student. Keep one
  primary action visible. Put supporting metadata and history a step away.
- Use the same verb throughout a flow in each locale. For a grading confirmation,
  name the assignment, student, files and destination. Give cancel and review
  actions clear labels. Preserve drafts when opening model settings.
- Distinguish pending, confirmed and failed states with text and shape.
  Explain recovery. On an uncertain submission, guide the teacher to check the
  original record. A retry button could create a duplicate.
- For charts, pair units and labels with keyboard-accessible values and a
  readable table. Avoid relying on color or hover alone.

## Use the existing visual language

Reuse [the web stylesheet](../apps/web/src/style.css). The system font stack
supports Chinese and Latin text. Use `#182c2b` for primary text, `--muted` for
secondary text and `--green` for emphasis. Group related information with
spacing and alignment. Reserve borders for real boundaries, such as table
rows or an approval preview. Keep motion short and tied to the user's action.

## Review a change

Run `pnpm e2e`, then inspect the affected flow at desktop and phone widths
using fictional data. Verify keyboard order, visible focus, Escape and focus
return, screen reader labels, enlarged text, contrast, touch targets and
reduced motion. Check empty, loading, error, conflict and success states.
Include screenshots of changed layouts in the PR after checking for personal
data. For documentation, provide descriptive alt text and a text route to
the same example.

## CampusRelay comparison view (v0.5.0)

The 「同一份记录，两种结果」 view keeps the shared scan record on top and two physical-item grids side by side. Slots that agree stay quiet; the differing slot is outlined and announced as a sentence (for screen readers: 「扫码时 A07 正确，入柜时变为 B01」). Buttons expose the reason a rule cannot tell, move verification to hand-in, re-run the engine and show old versus new steps; every number comes from the same `/relay/verify` engine used by tests. Trials and formal adoption remain visibly separate. Styles use semantic tokens with independent dark values, 44 px targets, visible focus, reduced-motion support and a four-column grid that stays readable at 320–390 CSS px.

### Duty, proposals and points surfaces (v0.5.0)

- 今日班务 cards show status as text plus shape/colour; a task returned as 需补证 exposes 「补充佐证并重新提交」 to its assignee and re-enters 待核验 for teacher review. Colour is never the only carrier of status.
- The 班级积分 settle form renders only the references required by the selected points kind: completed duty task (履职分), proposal (改进分), trial id + evidence reference (验证分), rule version + goal reference (公共积分); individual recipients are chosen from active class members instead of raw ids. Submitting is disabled until the required references are present, and the server re-validates them.
- New labels and error paths are localised in Simplified Chinese, Traditional Chinese and English; interactive targets stay at 44 px and dark-mode tokens include the application shell around the Relay pages.

## Workspace and class navigation

[Tokens](../apps/web/src/tokens.css) define shared foreground, surface, border and focus colors across appearances. Keep the login illustration decorative. At phone widths place the language and account controls on their own line below the image. The primary sidebar is collapsible. Tab reaches the skip link, arrow keys move between class tabs, Escape dismisses a dialog and focus returns to its opener. Retain form input on recoverable failures and discard class-specific drafts on a class switch. Use a persistent local-test indicator for fictional fixtures.

[Sign-in](assets/login-v060.png) · [Workspace](assets/home-v060.png) · [Rule comparison](assets/rules-v060.png) · [Narrow dark ledger](assets/mobile-points-v060.png). These Chromium captures use fictional data. Test phone, keyboard, reduced motion, contrast and translated labels again on each changed surface.

## Learning and rule simulation

The publication dialog shows the recipient list and three projections before confirmation. The learning dashboard keeps progress, the next action and source evidence together. A student sees unread deliveries by class and stays in the selected class after marking a record read. The parent dashboard puts teacher notices above record questions. Source details and learning history use native disclosure controls.

Browser fixtures exercise Escape and focus return, keyboard switching in the class tablist, narrow dark and reduced-motion layouts, and Simplified Chinese, Traditional Chinese and English interface labels. The screenshots use fictional accounts. [Teacher preview](assets/v0.7.0/teacher-preview.png) · [Student review](assets/v0.7.0/student-review.png) · [Parent dashboard](assets/v0.7.0/parent-dashboard.png) · [Class simulator](assets/v0.7.0/class-simulator.png)
