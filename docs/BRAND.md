# KILN's brand: a business is shaped, then fired

The owner's direction, December 2026: the brand should be tied very strongly to a real kiln. You make
and design a business, and the kiln is where it hardens into something that lasts. Today's front end
does not do this yet beyond the name and an ember accent. It is not final, so weigh every new screen
against this page.

This is about KILN's own interface. The brands KILN makes for customers come from the design engine
and must not look like pottery.

## The idea

Clay can be reshaped until it is fired, and not afterwards. A venture works the same way: early
decisions are cheap to change, and after launch they are set. The interface should make people feel
which side of that line they are on.

## How the product maps onto it

| In the workshop | In KILN | What the screen should convey |
|---|---|---|
| Raw clay | The one-sentence idea | Soft, unfinished, easy to change |
| Throwing and shaping | Intake, validation, strategy | A form appearing as the customer answers |
| Drying | The build plan, before it starts | Last chance to change the shape cheaply |
| First firing | Brand, offer, infrastructure, build | Heat rising, work hardening phase by phase |
| Glazing | Content and visual polish | Surface and colour arriving |
| Witness cones, which bend when a firing has done its work | Quality gates | Proof you can see, one cone per gate |
| Cracked in the firing | A critic rejection or a failed gate | Shown openly, then reworked |
| Opening the kiln | Launch | The one ceremonial moment in the product |
| The finished piece in use | The live venture and its daily digest | Cool, solid, dependable |
| The maker's mark, and taking it home | Handover | It is yours, and it carries your name |

## Visual ideas to try

- **Heat as the progress signal.** Metal and clay glow dull red, then orange, then near white as they
  heat. One ramp built on that could replace the flat progress bar in the Run Theatre. Heat means work
  in progress, so finished things are cool and never glow.
- **Edges that harden.** Drafts have a softer outline and an unglazed, matte surface. Accepted artifacts
  get a crisp edge.
- **Cones for gates.** A row of small cones, upright until each gate passes, then bent. It is drawn from
  a real tool, and it reads without colour.
- **Material.** Firebrick, clay body, ash and glaze suggest the neutrals. Test them against today's cool
  near-black.
- **A mark.** Try the arch of a kiln door with heat behind it. Avoid a flame icon.
- **Sound.** The optional phase tone could be fired ceramic being tapped, which rings when it is sound.

## Limits

- **Plain labels stay.** Navigation says "Runs" and "Approvals". The metaphor lives in form, colour,
  motion and a few well-placed sentences. Nobody should need to know pottery to use the product.
- One accent, borders over shadows, no decorative animation, and `prefers-reduced-motion` respected.
  Heat moves only when work is happening.
- Heat never means danger. Errors keep their own colour and always have words.
- Contrast stays at WCAG AA at every step of the heat ramp, in both themes.
- No textures of flames, smoke or cracked clay behind text.

## Where to start

1. The Run Theatre: phase rail and progress as a firing. It is the screen people pay to watch.
2. Launch as opening the kiln.
3. Quality gates as cones.
4. The mark, then the marketing page and intake.

Try the first one as a prototype and show it to the owner before carrying it further.
