# Controls and accessibility

## Principle

A strategy game can be deep without making its interface the enemy. Axiarch supports expert efficiency and multiple access paths while preserving the same authoritative rules.

Accessibility is a release requirement, not optional polish. Full screen-reader equivalence for a continuous spatial battlefield cannot be presumed; the project must state that limitation honestly while making all non-spatial UI operable and progressively improving tactical alternatives.

## Input contract

Every implemented gameplay command originates as a protocol command, regardless of whether its current adapter is pointer, keyboard, or semantic UI. Future touch or assistive adapters must preserve the same command legality and outcomes.

### Pointer baseline

- primary click selects an entity or interface control;
- drag creates a selection rectangle;
- Shift adds to or removes from selection;
- secondary click issues a context command;
- wheel zooms around the pointer;
- edge pan and middle/alternate drag move the camera;
- a visible ground/target marker acknowledges a context input.

The marker acknowledges input; it is not authoritative acceptance feedback. The current placement ghost also does not preview legal versus illegal tiles. Accepted build actions receive a generic ordered toast, while transport rejection displays the engine's short reason. Placement-validity tinting and corrective rejection guidance are production targets.

### Current keyboard baseline

| Action                        | Default                       | Status            |
| ----------------------------- | ----------------------------- | ----------------- |
| Pause/resume                  | `Space`                       | remapping planned |
| Camera                        | arrows / WASD                 | remapping planned |
| Cancel placement / menu       | `Escape`                      | remapping planned |
| Queue/context modifier        | `Shift`                       | remapping planned |
| Focus command seat            | `Home`                        | remapping planned |
| Select next idle worker       | `.`                           | remapping planned |
| Recall control group          | `1`–`9`                       | remapping planned |
| Assign control group          | `Ctrl` + number               | remapping planned |
| Build/train/formation command | shortcut shown on each button | remapping planned |

The client never relies on a letter hotkey without also exposing a labelled command control. Zoom currently uses the pointer wheel, while speed uses a labelled HUD selector. Full remapping, keyboard zoom, attack-move, patrol, and stop/hold commands remain production gates rather than claims about the present vertical slice. Browser-reserved and operating-system shortcuts should be avoided.

### Pause and speed

Single-player supports pause and bounded speed control. The current client remains commandable while paused. This does not alter simulation rules: queued commands execute in canonical order on the first applicable tick after resume.

## Visual communication

The shipped v0.1 client provides:

- resource color, a distinct resource mark, and a persistent programmatic label; the compact HUD retains visible text abbreviations rather than reducing resources to color alone;
- type-specific procedural unit/building geometry and text in the selection panel;
- optional non-color owner symbols on visible battlefield entities;
- health bars plus numeric health in the selection panel;
- terrain textures and visibly different fog/explored treatment;
- text Atlas entries with confidence labels and evidence progress;
- a high-contrast CSS palette for the semantic HUD and menus.

The Phaser battlefield is not currently restyled by high-contrast mode, and command markers still use color. Full non-color command-state markers, battlefield contrast treatment, and tested color-vision-deficiency recognition remain production requirements. Screenshots are secondary to interaction tests because filters alone do not prove recognition.

## Motion, effects, and audio

The shipped reduced-motion mode:

- disables camera shake;
- removes CSS animation/transition duration;
- snaps entity interpolation to the authoritative position;
- replaces the animated order-marker fade with a brief stable marker;
- never changes authoritative timing.

Every future particle, weather motion, parallax, or large tween still needs an explicit reduced-motion behavior; v0.1 does not claim that unimplemented effects have already been audited.

The current procedural vertical slice ships without gameplay audio, so no critical information depends on hearing. Before audio is added, production requires independent master/interface/ambience/effects/music controls, equivalent visual or text cues for every critical sound, and captions for legitimately available off-screen warnings.

## Text and layout

The current UI scale is adjustable from 80% to 200% independently of browser zoom. Buttons, inputs, and selectable elements have a visible `:focus-visible` outline; settings, controls, HUD regions, Atlas, and results use semantic headings or labels. Core command buttons show their labels and shortcuts without requiring hover.

The 200% browser-zoom matrix has not yet been certified. Small viewports currently hide some strategic panels, so responsive reflow cannot be presented as full 200% support. There are no pinnable tooltips, and modal focus is moved to the close button but is neither trapped nor restored to its opener. Zoom/reflow verification, focus containment/restoration, and any future tooltip pinning are production targets.

## Cognitive accessibility

The world must be complex but not arbitrarily opaque. Shipped support currently includes optional contextual tutorial cards, persistent discovered Atlas entries, labelled controls, pause, 0.5× speed, and command entry while paused.

Current command rejection exposes a short engine reason but does not explain a correction. There is no dedicated novice mode and no general “why?” modifier inspector. Those are proposed accessibility improvements, not v0.1 features. If novice settings are added, they should reduce simultaneous pressure or AI reaction depth without changing rule consistency; difficulty names should describe behavior rather than judge the player.

No interface reports an IQ estimate, diagnosis, or cognitive score.

## Touch and small screens

Desktop browser with keyboard and pointer is the current reference platform. There is no dedicated touch command model or certified phone layout in v0.1; at narrow sizes the responsive CSS hides some panels. The client therefore does not claim touch or phone support.

Future touch support requires minimum target sizes, long-press alternatives, explicit command modes, safe camera gestures, and either a complete small-screen battlefield route or an honest supported-device warning.

## Automated targets

The present repository does not yet automate every browser/accessibility claim below. Before those claims become release guarantees, CI should verify:

- no serious automated accessibility violations on title, settings, HUD and result views;
- complete keyboard route through menus and match start;
- every form control has a programmatic label;
- focus is contained in dialogs and restored after close;
- preferences persist locally;
- reduced-motion media preference is honored on first boot;
- 200% zoom does not hide required controls;
- canvas has a useful accessible name and adjacent state summary.

Automated tools cannot validate battlefield comprehension, switch access, color recognition, screen magnification, or real assistive-technology workflows. Those require manual testing.

## Manual release targets

| Area          | Test                                                                               |
| ------------- | ---------------------------------------------------------------------------------- |
| Keyboard      | start, play, pause, save, resume and finish without pointer for all non-spatial UI |
| Focus         | visible, logical, correctly contained in a modal, and restored after close         |
| Zoom          | 200% browser zoom and maximum supported UI scale                                   |
| Color         | simulated protanopia, deuteranopia, tritanopia and grayscale review                |
| Motion        | OS reduced-motion preference and in-game override                                  |
| Audio         | when audio ships, mute each channel and verify visual equivalents                  |
| Screen reader | title, settings, Atlas, resources, selections, alerts and results                  |
| Performance   | accessibility effects do not produce simulation divergence                         |

## Reporting an accessibility defect

An issue should include the access method, browser/OS, exact screen/state, expected route, actual blocker, and whether an alternative path exists. Do not require a user to disclose a diagnosis. Use the accessibility issue template and mark a defect release-blocking when it prevents a core loop with no reasonable alternative.
