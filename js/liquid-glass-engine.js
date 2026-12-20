/* XTJ Liquid Glass Engine — verbatim WebGL2 optical glass from bilalgursen/liquid-glass (MIT) + XTJ vanilla adapters */
(function () {
  "use strict";
  var __engine = (function () {
// Liquid Glass engine — one shared WebGL2 context that draws every glass surface on the
// page and copies each result into the surface's own 2D <canvas>, so a page full of
// glass never hits the browser's WebGL context limit.
//
// Zero dependencies. A GLSL lens with tinted glass, a 1 px border, a frosted resting
// state, an opt-in gooey droplet and an opt-in frosted blur (cards). The rim mirrors what
// surrounds the glass: a colourful neighbour shows on the side that faces it.
//
// Cost model: the loop runs only while a spring moves, a surface is dirty or the
// cursor light changes; at rest it stops completely. Off-screen surfaces are not
// drawn, and neither is a frame that would come out exactly as the one on the canvas:
// nothing is asked of the GPU for it, and a frame that is drawn sends only what changed.
// `prefers-reduced-motion` freezes every spring at its target.
// If WebGL2 is missing or the context is lost, every surface falls back to plain CSS.
//
// COPY THIS FILE VERBATIM. Do not rewrite or "simplify" the shader: the look comes
// from the exact constants below. MIT — https://github.com/bilalgursen/liquid-glass

                                          
                                                   

/** One frame of one glass shape. Lengths in CSS px; origin = the canvas's top-left. */
                         
                                                                    
              
             
               
                
                                                                                   
              
                                   
            
            
            
            
                
                                                                                                                                                 
                                            
                                                                                
               
                                                                                                
                                               
     
                                                                                          
                                                                                                
                                                                     
     
                                                             
     
                                                                                               
                                                                                             
                                                   
     
          
             
             
              
              
             
             
                                                                                                                                                                            
                                   
                                                                                                                                                   
                                            
       
                                                                                              
                                                                                       
                                                                                                 
                                                                                             
                                                                                             
                                            
       
                                                                                                                                                                                      
   
                                    
               
     
                                                                                      
                                                                                       
                                                                         
     
               
                
                        
                      
                                                                                                                                                 
                       
                                                                       
                  
            
              
                                                                          
                   
              
                                                     
                      
                                                        
                      
                                                                                                                                              
                                                        
                                                              
                
       
                                                                                                
                                                                                  
                                                                                            
       
                                                                                              
                   
                   
                      
                      
                    
                                                           
                 
                                                                                                                 
                 
                                                                            
                    
       
                                                                                          
                                                                                                     
                                                                                                    
       
                   
       
                                                                                                   
                                                                                                  
                                                                                                 
                                                                                                 
                                                                                                   
                                                                                                  
                                                                                                  
                                                                                                      
       
                                                                                          
       
                                                                                             
                                                                                                  
                                                                                          
                                                                                                  
                                                                                                   
                                                                                                 
                                           
       
                  
   
     
                                                                                                                     
                                                                                                  
                                                                                                  
                                                                                              
                                                                                                  
                                                                                                
                                                                                               
                                                                      
     
                                                                                                                   
                                                                                                 
          
                                                          
                
                     
                                                                                                             
                    
                  
                       
                    
                                                                                                               
                   
                                                                                                    
                      
                      
                                                                            
                       
                      
   
                                            
                      
     
                                                                                              
                                                                                                                   
                                                                                                                    
                                                                         
                                                                                             
     
                                                                                                                               
                                                                                                                                            
                        
     
                                                                                              
                                                                                                  
                                                               
     
                     
                                                            
                 
                 
     
                                                                                        
                                                                                                      
     
                
 

                         
                           
                               
                
     
                                                                                                
                                                                                                   
     
                   
                  
                                                                 
                                                       
                                                                                   
                                              
                                            
                    
                                                               
                  
     
                                                                                                  
                                                                                                           
     
                
                                                                                                                             
                
     
                                                                                              
                                                                                             
                                            
     
               
     
                                                                                                
                                                                                                 
                                                                                                
                                                                      
     
                  
                                                                                          
                     
     
                                                                                                  
                                                                                                 
     
                   
     
                                                                                               
                                                                                                  
                                                                                   
     
                                                           
     
                                                                                               
                                                                                            
                                                                                  
     
                  
 

                           
                                
                                   
                                                                       
                  
     
                                                                                                
                                                                                                
                                                                                                
                                                                                            
                                                                                            
                                                                         
     
                                                      
     
                                                                                                 
                                                                                              
                                                                                                
                                                                                            
                                                                                                
                                                                                        
                                                                                                   
                                                                           
     
                                                                                                
     
                                                                                                   
                                                                                                
                                                         
     
                                   
                                                               
                                     
 

/** Damped spring. `omega` = speed (rad/s), `zeta` = damping ratio (< 1 bounces). Returns true while moving. */
                                             
function stepSpring(s        , target        , { omega, zeta }                                 , dt        ) {
  const d = s.x - target
  if (zeta > 0.9995) {
    const b = s.v + omega * d
    const e = Math.exp(-omega * dt)
    s.x = target + (d + b * dt) * e
    s.v = (s.v - omega * b * dt) * e
  } else {
    const wd = omega * Math.sqrt(1 - zeta * zeta)
    const b = (s.v + zeta * omega * d) / wd
    const e = Math.exp(-zeta * omega * dt)
    const cos = Math.cos(wd * dt)
    const sin = Math.sin(wd * dt)
    const x = (d * cos + b * sin) * e
    s.x = target + x
    s.v = e * wd * (b * cos - d * sin) - zeta * omega * x
  }
  // Thresholds scale with the target so pixel springs do not idle on an invisible tail.
  const scale = Math.max(1, Math.abs(target))
  const settled = Math.abs(s.x - target) < 5e-4 * scale && Math.abs(s.v) < 0.005 * scale
  if (settled) {
    s.x = target
    s.v = 0
  }
  return !settled
}

/**
 * The light of a press. The rule, kept here and applied by the engine:
 *
 * - A button is lit by GLOW: a press lets light in where it lands, the light holds a moment and
 *   fades as it spreads. A view says `button: true` and the engine does the rest (Button, Action
 *   Button and Button Group, through GlassLayer). The control of a surface that opens (GlassPopup)
 *   is a button too and brings the same light itself (`glow` on its lens), because there it goes
 *   on to open the surface.
 * - A surface is lit by LIGHT alone: a soft white light where the press lands, for as long as it
 *   is held. Every glass that is not a button is a surface: a card, a menu or a list that has
 *   opened, a lens, a thumb, a badge. Nothing asks for it; `pointerLight: false` on a lens opts out.
 * - A surface that holds choices also lights up around a choice pressed in it, with GLOW's
 *   `select` values: a wide, soft light that stays inside the glass. A choice is an option, a
 *   menu item, or anything marked `data-glass-item` or `data-glass-pick`. The engine does it for
 *   every surface (a menu, a submenu, a card with rows); the lists of a Select, a Dropdown Menu
 *   and a Popover bring the same light themselves (theirs leaves with the surface) and say
 *   `choices: false`.
 * - A button takes LIGHT too, beneath its GLOW. No light follows the pointer, and a pointer that
 *   only rests on the glass lights nothing.
 * - A button that swells by itself at the end of something (GlassLayer's `pulse`: an action that
 *   has succeeded) takes the same GLOW at its centre, as if pressed there once: the swell is a
 *   press nobody made, and it is lit as one. So is the thumb of a slide that has ended in a
 *   success. A surface that lands by itself (a lens arriving on an option, an accordion's item
 *   that opens) takes the soft light of a choice at its centre. The engine does all of it
 *   (`light`); a component says when it has landed, and never draws the light.
 *
 * A new component follows the rule by saying what it is: it never draws a light of its own.
 *
 * GLOW: a press lets light into the glass where it lands. The light paints nothing: it brightens what
 * is already there, keeping its colour (luminance L becomes L^(1 / (1 + amount)) at the centre,
 * so black stays black and white stays white). These are
 * the values for wider controls; GLOW_SMALL, below, holds the same set for small ones.
 */
const GLOW = {
  /** One press, at the centre of the light. Presses that land before the last has faded add up, to `stack` presses at most. */
  amount: 3.55,
  stack: 3,
  /**
   * A choice made inside an open surface: this much of a press, and a light of its own size. It
   * is a wide, soft light around the choice (`selectReach` at first, `selectSpread` more as it
   * fades, both × the control's height) and it leaves as the surface starts back in.
   */
  select: 0.45,
  selectReach: 1.6,
  selectSpread: 1.2,
  /** A choice's light is gone once the surface is this far back in (0–1 of the way open; higher = it leaves sooner). */
  selectLeave: 0.5,
  /** The light's reach at first, and how much further it spreads as it fades (both × the control's height). */
  reach: 1.65,
  spread: 3,
  /** It stays for at least this long (seconds), comes up at `riseSpeed`, fades at `fadeSpeed` and spreads at `spreadSpeed` (springs: higher = faster). */
  hold: 0.2,
  riseSpeed: 60,
  fadeSpeed: 5.5,
  spreadSpeed: 5,
  /**
   * The press that opens a surface: its light grows with the surface until it covers it whole
   * (its reach ends at `cover` × the surface's diagonal). It lets go once the surface is this
   * far open (0–1) and fades at `coverFadeSpeed`: a flash, not a wash.
   */
  cover: 0.9,
  coverUntil: 0.1,
  coverFadeSpeed: 10,
  /** How much of the light spills past an open surface's edge (0 = none). */
  halo: 0.35,
}
/**
 * What the rim mirrors of the page around the glass. Each point of the rim looks outwards and
 * takes the colour of what it faces, where that differs from the surface the glass sits on: an
 * orange button above a control shows as an orange edge along its top. Only clear glass
 * mirrors: glass in its own colour (tinted, or a lens frosted over at rest) shows nothing.
 * These values are the look.
 */
const MIRROR = {
  /**
   * How much of a neighbour shows on the rim's line (1 at most: the line is the rim light's own,
   * as thin as the one that leans towards the cursor), and in the band that begins inside it.
   */
  line: 1,
  band: 0.7,
  /**
   * How deep that band goes: this × the glass's shorter half (or its reach, on taller glass).
   * The rim's edge looks `reach` far; the look shortens with depth and ends here, so a
   * neighbour's picture fills the band where it is near and thins out where the rim turns
   * away from it: a crescent on a round glass.
   */
  depth: 0.58,
  /** How fast the picture fades from the rim inwards, an exponent (1 = evenly, higher = it keeps closer to the rim). */
  fall: 1,
  /** How soft the picture is: the patch each point gathers, × the reach (0 = a sharp mirror). */
  soft: 1,
  /** How much more than its plain difference from the surface a neighbour counts. */
  gain: 1.8,
  /** How much a darker neighbour dims the rim (× the above; 0 = not at all). */
  dim: 0.65,
  /**
   * Glass that lies on a picture (a photo, a coloured block) mirrors what differs from that
   * picture, not from the page: what is under it shows through and is no neighbour, so the tint
   * covers the glass to its edge. The picture counts from this much difference from the page's
   * surface (0–1; below it, it is a neighbour's colour reaching in), and in full from `underFull`.
   */
  under: 0.08,
  underFull: 0.24,
  /** How far the rim's edge looks: this × the glass's height, between `reachMin` and `reachMax` px. */
  reach: 0.55,
  reachMin: 24,
  reachMax: 96,
  /** What a point gathers along its look: shares from its near part, from further out and from its far end. */
  near: 0.25,
  mid: 0.35,
  far: 0.4,
  /** The rim light's far side: its brightness (× the lit side's), and how much of the surroundings' colour it takes (0 = always white). */
  bounce: 0.6,
  tint: 1,
}

/**
 * The same light on a small control: a single icon, or a label of about five letters (up to
 * roughly twice as wide as it is tall, as in GOOEY). In between the two sets are blended. The
 * light stays close to the press there, comes up slower and holds until the surface is half open.
 */
const GLOW_SMALL              = { ...GLOW, reach: 0.7, spread: 0.7, riseSpeed: 24, coverUntil: 0.5 }

/**
 * The light of a glass lit once by itself and briefly (`light(view, { brief: true })`): the Tabs
 * lens as it lands, a Slide to Confirm thumb that has ended in success. It peaks at once, holds
 * barely and fades fast; these replace GLOW's timing for that one light, whatever the glass's size.
 */
const GLOW_BRIEF = { hold: 0.05, riseSpeed: 90, fadeSpeed: 11, spreadSpeed: 10 }

/** The light on a morphing control (Popover): GLOW's, staying longer and adding up a little further. */
const MORPH_GLOW              = { ...GLOW, stack: 3.5, hold: 0.5 }
const MORPH_GLOW_SMALL              = { ...GLOW_SMALL, stack: MORPH_GLOW.stack, hold: MORPH_GLOW.hold }

/**
 * LIGHT, the light every glass takes under a press and the only one a surface takes (the rule is
 * above GLOW): glass lit from within, beginning where the press landed. A press (any
 * pointer, or Space / Enter on the focused control) brings it up, and it stays at that point of
 * the glass for as long as the press is held, wherever the pointer goes; let go, it sinks back.
 * It follows nothing, and a pointer that only rests on the glass lights nothing. It is white laid over the
 * glass: strongest at that point, falling off evenly to nothing at its radius, and it never
 * leaves the glass. Every glass takes it: the kit's controls, and a surface that opens
 * (GlassPopup), on top of its own light (GLOW). A lens that says `pointerLight: false` does not,
 * and `on: false` turns it off everywhere. The light and its numbers are those of Glass HQ's liquid-glass 0.0.2 (MIT,
 * https://github.com/Glass-HQ/liquid-glass). Read on every frame: do not tune them casually.
 */
const LIGHT = {
  on: true,
  /** How white the glass is under the pointer at full light (0–1): on a light page, and on a dark one. */
  strength: 0.3,
  strengthDark: 0.16,
  /** How much of the full light a press brings. */
  press: 1,
  /** The light's radius: `size ×` the glass's longer side, between `sizeMin` and `sizeMax` px. */
  size: 0.9,
  sizeMin: 36,
  sizeMax: 180,
  /** A press comes up in about `rise` seconds, overshooting a little (`riseBounce`: 0 = none), and sinks back in `fade` seconds, without bounce. */
  rise: 0.24,
  riseBounce: 0.2,
  fade: 0.42,
}

/** Every spring the kit uses. Hover width/height bounce out of phase: the glass wobbles like a drop. */
const SPRINGS = {
  press: { omega: 16, zeta: 0.6 },
  hoverX: { omega: 17, zeta: 0.42 },
  hoverY: { omega: 12, zeta: 0.34 },
  /** A droplet separating from the body: slow, one small overshoot. */
  dropletOut: { omega: 5, zeta: 0.72 },
  /** The droplet melting back in (pointer leaves or presses). */
  dropletIn: { omega: 13, zeta: 0.7 },
  /** A row of droplets budding off (BUD): the body pulling back, a droplet on its way out, and all of it going back in. */
  budBody: { omega: 9, zeta: 0.6 },
  budOut: { omega: 10.8, zeta: 0.75 },
  budIn: { omega: 31.46, zeta: 1 },
  /** A lens sliding to the newly selected option. */
  slide: { omega: 14, zeta: 0.75 },
  /** A dragged lens following the finger. */
  drag: { omega: 40, zeta: 0.999 },
}         

/**
 * Glass that a held pointer pulls after itself: press it, drag away, and it follows a little way
 * through a rubber band, stretches along the pull and thins across it, then swings back like gel
 * when let go. It is for buttons: the engine does it for glass whose view says `pull: true`
 * (GlassLayer does, so Button, Action Button and Button Group; `pull={false}` there keeps one in
 * its place), the innermost one under the press, by moving and stretching its host (CSS
 * `translate` and `scale`, content included). The control of a surface that opens (GlassPopup:
 * Select, Dropdown Menu, Popover, Menu) is a button too while it is shut, and opens when the press
 * is let go on it. No other glass is pulled, and `on: false` here turns it off everywhere. The motion and its numbers are those of Glass HQ's liquid-glass 0.0.2 (MIT,
 * https://github.com/Glass-HQ/liquid-glass). Read on every frame: do not tune them casually.
 */
const PULL = {
  on: true,
  /**
   * Glass whose longer side is at most this (px) is small: it follows the pointer from the point
   * it was pressed at. Larger glass moves only once the pointer is past its edge, by how far past.
   */
  smallUntil: 72,
  /** The furthest the pull moves small glass, px: `smallReach + smallReachPerPx × its longer side`. */
  smallReach: 4,
  smallReachPerPx: 0.15,
  /** The same for larger glass, `reachMax` at most. */
  reach: 3,
  reachPerPx: 0.04,
  reachMax: 10,
  /** How fast the band stiffens: 0.55 is a scroll view's. */
  resistance: 0.55,
  /** Following the pointer takes `follow + followPerPx × the longer side` seconds, without bounce (larger glass is heavier). */
  follow: 0.18,
  followPerPx: 5e-4,
  /** Let go: back to rest in about `release` seconds, overshooting like gel (`releaseBounce`: 0 = none, towards 1 = more). */
  release: 0.5,
  releaseBounce: 0.42,
  /**
   * The stretch along one axis: `stretch × the pull ÷ the glass's size that way`, plus
   * `stretchPerSpeed ×` the pull's own speed and `stretchPerDrift ×` the speed the glass's place
   * on the page moves at (px/s). Small glass stretches by `smallStretchMax` at most, larger by
   * `stretchMax`. Across, the glass thins by the square root of the stretch.
   */
  stretch: 0.5,
  stretchPerSpeed: 7e-5,
  stretchPerDrift: 5e-5,
  smallStretchMax: 0.2,
  stretchMax: 0.12,
  /** The drift speed is smoothed in at this rate while held, and dies out at `driftOut` (per second). */
  driftIn: 12,
  driftOut: 10,
}

/**
 * Cohesion: the glass of two buttons that come near each other melts into one body, as two drops
 * of liquid do. Within reach the sides that face each other lean out, nearer still a bridge forms
 * between them, and it thins and lets go as they part, whatever brings them together: a pull, a
 * swell, the layout. It is for buttons: the engine does it for glass whose view says
 * `button: true` (GlassLayer's, so Button, Action Button and Button Group). A surface (a card, a
 * menu, a lens) never melts, and a button never melts into glass it sits inside. Each canvas
 * draws its own side of the bridge, up to the line where the two glasses are as near, and across
 * the bridge they share their looks (bevel, bend, tint, shadow), so the line does not show. Joined,
 * the light of a press on one runs on into the other (`light` says how much of it), as far as it
 * reaches (GLOW and LIGHT, measured from where the press landed). The shape is a smooth union of
 * the glasses' distance fields, the fusion of Liquid Glass Studio (MIT,
 * https://github.com/iyinchao/liquid-glass-studio). `on: false` turns it off everywhere. Read on
 * every frame: do not tune them casually.
 */
const COHESION = {
  on: true,
  /**
   * How soft the bridge is: `reach ×` the shorter glass's height, between `reachMin` and
   * `reachMax` px. Two glasses begin to melt once the gap between them is under this (it eases in
   * until the gap is half of it), and join into one once the gap is under half of it.
   */
  reach: 1.2,
  reachMin: 2,
  reachMax: 6,
  /**
   * How much of the light of a press on one glass runs on into a glass it has melted into, once
   * the bridge between them has some body (0 = none: each keeps its own light; 1 = all of it, as
   * one body). Short of that, the light crosses only where the two meet.
   */
  light: 0.07,
  /** That light fades as it goes into the other glass, as a reflection would: it is down to a third this far from where the two meet (× that glass's half height). */
  lightFade: 1,
}

/** The bridge's softness between glass of this height (px) and glass as tall or taller (COHESION); 0 while it is off. */
function cohesionSoftness(height        ) {
  if (!COHESION.on) return 0
  return Math.min(Math.max(COHESION.reach * height, COHESION.reachMin), Math.max(COHESION.reachMin, COHESION.reachMax))
}

/**
 * Budding: a row of droplets let out of a body's end as one chain (GlassLayer with more than one
 * `data-glass-drop`; GlassSearch's layers). The body pulls back, and its end leaves the first
 * droplet behind where that one belongs: it swells there and pinches off. The others come out
 * of the first one's far side as one small string, and grow as they spread to their places,
 * letting go of each other on the way. Going back in is one quick motion (SPRINGS.budIn). Each
 * droplet's own element rides with it (GlassLayer writes where it is and how far out). These
 * values are the look: do not tune them casually.
 */
const BUD = {
  /**
   * The body has pulled back for this long (seconds) before the first droplet shows. The others
   * follow it together, `lead` later, each of them `stagger` after the one before: the first is
   * out and free of the body while the rest are still a small cluster at its end.
   */
  wait: 0.117,
  lead: 0.05,
  stagger: 0.02,
  /** Where the others start from: this share of the way from the first droplet's place to their own (0 = all out of the first, 1 = each in its place). */
  from: 0.5,
  /** A droplet's size as it comes out (× its own). It is full size this far along its way (0–1), each one after the first that much later. */
  seed: 0.35,
  grown: 0.55,
  grownStep: 0.05,
  /** The furthest a droplet swings past its place (× its way there). The canvas keeps room for it. */
  overshoot: 0.06,
  /** The bridge between a droplet and what it buds from: its softness at most, × the glass's height at rest. */
  softness: 0.26,
}

/**
 * Presses the kit sends itself: GlassPopup keeps a press that would open its surface and hands it
 * on when it is let go. Such a press is no pointer holding the glass: nothing is pulled or lit by
 * it, and no release follows it. Whoever dispatches one adds it here first.
 */
const HANDED_ON = new WeakSet       ()

/**
 * The kit's two tempos. `default`: every motion at the time it was made with. `quick`: the same
 * motions in less time, after Emil Kowalski's rules for interface motion: a list or a menu that opens
 * is in place within 2% by 250 ms and gone by 200 (closing a little faster than opening), a
 * disclosure by 300, a label that changes by 250. Only the time changes, never the shape. The page's tempo is `setGlassTempo`'s
 * (it also marks <html data-glass-tempo>); a component's `tempo` prop overrides it for that one.
 */
                                            
/** What `quick` plays the motions at. Popups: × their pace. Menu: its spring times (seconds). */
const QUICK = {
  /** The stretch (Select, Dropdown Menu): 2.12 × as fast opening (in place by 250 ms), 1.12 × closing (gone by 200 ms). */
  stretch: { open: 2.12, close: 1.12 },
  /** The morph (Popover, Dropdown Menu `over`): the way down included, in place by 250 ms; back in by 200 ms. */
  morph: { open: 3.4, close: 2.08 },
  /** The growing menu (Menu): MENU.open and MENU.close in place of Glass HQ's 0.42 and 0.32. */
  menu: { open: 0.4, close: 0.27 },
}
let tempoNow             = 'default'
const tempoListeners = new Set            ()
/** The page's tempo. */
const glassTempo = () => tempoNow
/** Sets the page's tempo, for every component that has no `tempo` of its own. */
function setGlassTempo(tempo            ) {
  tempoNow = tempo
  if (typeof document !== 'undefined') {
    if (tempo === 'quick') document.documentElement.dataset.glassTempo = 'quick'
    else delete document.documentElement.dataset.glassTempo
  }
  tempoListeners.forEach((l) => l())
}
/** Told whenever the page's tempo changes (for React: useGlassTempo in glass-layer.tsx). */
function onGlassTempo(listener            ) {
  tempoListeners.add(listener)
  return () => void tempoListeners.delete(listener)
}
/** A component's tempo: its own `tempo` prop, else the page's. */
const tempoOf = (own             ) => own ?? tempoNow
/**
 * The CSS times `quick` changes, as custom properties: a label or an icon that changes (GlassSwap,
 * Action Button's letters, a popup control's label). The nearest `data-glass-tempo` decides, so a
 * component's own `tempo` wins over the page's.
 */
const TEMPO_CSS = `[data-glass-tempo=quick]{--glass-swap-time:.25s;--glass-swap-ease:cubic-bezier(0.23,1,0.32,1);--glass-letter-time:.25s;--glass-letter-ease:cubic-bezier(0.23,1,0.32,1)}
[data-glass-tempo=default]{--glass-swap-time:.38s;--glass-swap-ease:cubic-bezier(.2,.8,.2,1);--glass-letter-time:.4s;--glass-letter-ease:ease-out}`

/** A rubber band: a short pull follows almost one to one, a long one nears `limit` and never reaches it. */
function rubberBand(offset        , limit        , resistance = 0.55) {
  if (!(limit > 0)) return 0
  return Math.sign(offset) * limit * (1 - 1 / ((Math.abs(offset) * resistance) / limit + 1))
}

/**
 * The gooey popup: a surface (a list, a menu, a popover) that swells out of its anchor as one
 * body of glass, holds on by a neck that thins and snaps, and plays the same motion backwards to
 * close. Used by GlassPopup (`glass-popup.tsx`). These values are the look: do not tune them casually.
 */
const GOOEY = {
  /** How heavy the two halves are. Heavier glass is thrown less by a jolt and swings back slower. */
  weight: 6,
  /** The panel opening: speed, and damping (below 1 it overshoots as it lands). */
  openSpeed: 11,
  openDamping: 1,
  /** Closing replays the opening backwards, at closeSpeed / openSpeed × its pace (equal = the same pace). */
  closeSpeed: 26,
  /** The panel lets go of the trigger once it is this far open (0–1). */
  detachAt: 0.1,
  /** How fast the neck thins once it lets go (lower = a slower snap). */
  snapSpeed: 5.6,
  /** Bridge softness in px at full strength, and how far the panel leans back towards the trigger. */
  neckSoftness: 50,
  neckPull: 11,
  /** The jolt when the neck snaps: its strength, how fast it swings, how soon it dies out (higher = sooner). */
  kick: 6,
  recoilSpeed: 4,
  recoilDamping: 1,
  /** How far each half is thrown by a jolt, and how far the trigger sags while attached (px). */
  triggerJolt: 0,
  panelJolt: 0,
  triggerSag: 6,
  /** The list: how far open the panel is when the first option appears (0–1), the delay between options and each one's fade (seconds). */
  itemsAt: 0.85,
  itemsGap: 0.06,
  itemsFade: 0.22,
  /**
   * Small controls only: a single icon, or a label of about five letters (up to roughly twice as
   * wide as they are tall). The bridge is as wide as the whole control there, so it gets its own
   * softness in px (in place of neckSoftness), a fade of that softness towards the control's far
   * edge (0–1, and how far in it recovers, × the height) and a neck no thinner than this × the
   * height, at first and once it has gathered. Wider controls keep the values above.
   */
  smallNeckSoftness: 14,
  smallEdgeFade: 1,
  smallEdgeReach: 0.5,
  smallNeck: 0.6,
  smallNeckWide: 1.2,
}

/**
 * The morphing popup: a control that becomes its surface. The surface (Card's glass, as in the
 * gooey popup) comes out over the control itself: round all the way, a little past its own box,
 * then settled, while the control lets go of its label and its glass gives way to the card. The
 * surface's content comes into focus inside it as it grows. Closing is a calmer motion of its
 * own: the content goes first and the surface slides back into the control, slowing as it lands. Used by GlassPopup with `opening: 'morph'` (`glass-popup.tsx`). These values are the
 * look: do not tune them casually.
 */
const MORPH = {
  /** The side that grows the most: its speed, and damping (below 1 it lands past the surface and comes back). */
  openSpeed: 30,
  openDamping: 1,
  /** The other side follows on a slower spring with more bounce. */
  crossSpeed: 16,
  crossDamping: 0.58,
  /**
   * While the first side runs ahead of the other, the glass is this much thinner across (× how
   * far ahead, 0–1); as the other catches up and passes it, as much wider.
   */
  pinch: 0,
  /** Corners, frost and the content's focus follow at this speed, without a bounce. */
  calmSpeed: 12,
  /** Closing replays the opening backwards, at this × its pace. */
  closePace: 1.7,
  /** The control's label is gone once the surface is this far out (0–1). */
  labelOut: 0.02,
  /** The content fades in with the calm follow, and is fully visible once that is this far (0–1). */
  contentFade: 0.75,
  /** How soft the label gets as it goes, and the content as it starts (a blur, CSS px). */
  labelBlur: 0,
  contentBlur: 5.5,
  /** How much of the surface's growth the content takes: 1 = it is as small as the glass is, 0 = full size from the start, only cut to the glass. */
  zoom: 1,
  /**
   * Not gooey: the surface and the control are two shapes laid over each other, with a clean
   * edge where they meet. `gooey: 1` melts them there instead, by `softness` CSS px.
   */
  gooey: 0,
  softness: 40,
  /** How the surface starts, in the control's middle: 0 = a circle as tall as the control, 1 = the control's own box. */
  seed: 1,
  /** It stays round all the way until the calm follow is this far (0–1); its own corners come after. */
  cornersFrom: 0.3,
  /**
   * Its weight. At the press the control is thrown down (`kick`: how hard; `throw`: how far a
   * throw of 1 carries it, CSS px) and swings back at `swingSpeed`, dying out by `swingDamping`
   * (below 1 it swings to and fro). Heavier glass is thrown less and swings slower.
   */
  weight: 8,
  kick: 8,
  swingSpeed: 17.5,
  swingDamping: 0.6,
  throw: 80,
  /** The surface comes out this long after the press (seconds): the control is thrown first. */
  openDelay: 0.1,
  /**
   * The surface's way into place: as it grows it is carried up to `drop` CSS px above its place
   * (negative: below), and comes down `dropDelay` seconds after the press on a soft spring
   * (`dropSpeed`; `dropDamping` 1 = no bounce). 0 px = it grows where it is.
   */
  drop: 60,
  dropDelay: 0.2,
  dropSpeed: 9,
  dropDamping: 1,
  /** Asked to close, the surface stays as it is this long (seconds) before it goes back in. */
  closeDelay: 0,
  /**
   * `closeSoft: 1`: closing is a motion of its own (`0`: the opening played backwards). The
   * surface goes back into the control on one spring with no bounce (`closeSpeed`), slowing as it
   * lands, and the control stays still: it is not thrown, does not swell and does not light up. The content
   * does not wait for the glass: it is gone `closeFade` seconds after the close begins. A choice's
   * light comes into the control with the surface and narrows to `closeGlowReach` (× the control's
   * height) as it does, so it does not flood the control. `closeKick`:
   * with the opening played backwards, how much of the throw the control takes once the surface
   * is back in (× `kick`; 0 = it stays still).
   */
  closeSoft: 1,
  closeSpeed: 14,
  closeFade: 0.12,
  closeGlowReach: 1,
  closeKick: 1,
  /** The control's own glass (clear, lit) gives way to the card's between these two points of the calm follow (0–1). */
  frostFrom: 0,
  frostTo: 0.05,
}

/**
 * The growing popup: a control whose glass becomes its menu. One shape on one spring: the
 * control's own outline grows into the menu's, wherever the menu lies (below, above or beside
 * it), and shrinks back along the same path to close. The side the menu lies on runs ahead and
 * the other follows, so the glass pours towards its place instead of scaling up. The control's
 * label goes as the glass leaves it; the menu's content stays where it is and the glass opens
 * over it. A close that is interrupted carries on from where it is, at the speed it has. It takes
 * no light from a press (GLOW is not used here). Used by
 * GlassPopup with `opening: 'grow'` (`glass-popup.tsx`). The motion and its numbers are those of
 * Glass HQ's liquid-glass 0.0.2 (MIT, https://github.com/Glass-HQ/liquid-glass). These values
 * are the look: do not tune them casually.
 */
const MENU = {
  /**
   * The opening spring's period in seconds (`open`); it lands a little past the menu (`openBounce`:
   * 0 = not at all, towards 1 = more). 0.94 settles in about 0.59 s, as Popover's shape does.
   */
  open: 0.94,
  openBounce: 0.18,
  /** Closing: the same, on its own spring. 0.56 settles in about 0.42 s, as Popover's closing does. */
  close: 0.56,
  closeBounce: 0.1,
  /**
   * The side the menu lies on leads and the other follows, both as exponents: the leading side
   * goes as 1 − (1 − p)^lead, the other as p^follow (1 and 1: both sides grow evenly).
   */
  lead: 1.6,
  follow: 1.4,
  /**
   * On the way the corners stay round: no tighter than `round` × the shape's shorter side, until
   * the motion is `roundFrom` of the way (0–1), easing to the menu's own corners by `roundUntil`.
   */
  round: 0.34,
  roundFrom: 0.35,
  roundUntil: 0.8,
  /** The control's label goes between these two points of the way (0–1), softening by `labelBlur` CSS px. */
  labelFrom: 0.02,
  labelTo: 0.3,
  labelBlur: 3,
  /** The menu's content shows between these two points, coming out of a blur of `contentBlur` CSS px (0 = none: the cheapest). */
  contentFrom: 0.4,
  contentTo: 0.9,
  /** Closing, the content does not wait for the glass: it is gone this long (seconds) after the close begins. */
  closeFade: 0.12,
  contentBlur: 6,
  /** The control's glass (clear, lit) gives way to the card's between these two points. Done by `labelTo`, so the label is gone before the menu's layer takes the glass over. */
  frostFrom: 0,
  frostTo: 0.3,
}

const lerp =(a        , b        , t        ) => a + (b - a) * t
const clamp = (v        , a = 0, b = 1) => Math.max(a, Math.min(b, v))
const smooth = (a        , b        , v        ) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mixRgb = (a     , b     , t        )      => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const rgbCss = (c     ) => `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`

const isVisibleColor = (c        ) => !!c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c)

/** The colour an element sits on: the first ancestor with a painted background. */
function surfaceColorOf(el                )         {
  for (let a = el; a; a = a.parentElement) {
    const c = getComputedStyle(a).backgroundColor
    if (isVisibleColor(c)) return c
  }
  return getComputedStyle(document.documentElement).colorScheme.includes('dark') ? 'black' : 'white'
}

/** The lens is designed 120 units tall; every optic below is in those units. */
const DESIGN_HEIGHT = 120

/** The shader's uniforms for a row of droplets (GlassLens.droplets): four at most. */
const DROP_NAMES = ['uDrops[0]', 'uDrops[1]', 'uDrops[2]', 'uDrops[3]']

const VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }
`

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uSize, uCenter, uHalf, uLightDir;
uniform float uUnit, uDevicePx, uRadius, uBevel, uBodyX, uBand, uFieldRadius;
// The body's four corners, where they differ (GlassLens.corners): top left, top right, bottom
// right, bottom left. uCorners is their radius, uFieldCorners the radius the bend follows at each
// (as uRadius and uFieldRadius, which all four equal on every other glass).
uniform vec4 uCorners, uFieldCorners;
uniform vec3 uDrop;
// More droplets (GlassLens.droplets), four at most: centre, radius, bridge softness.
uniform vec4 uDrops[4];
uniform float uDropCount;
uniform vec4 uBlob;
uniform vec2 uBlobShape, uBlobNeck, uBlobFade;
uniform float uRim, uCaustic, uInner, uTopRefl, uTopBase, uRimWidth, uFresnel;
uniform float uShadow, uShadowSoft, uShadowOffset, uShadowFlush;
uniform float uLightMix, uEdgeClear;
uniform vec3 uSurface, uColor, uBorder;
uniform float uBorderWidth, uBorderAlpha;
// An outline (GlassLens.outline): its colour and opacity, and its width.
uniform vec4 uOutline;
uniform float uOutlineWidth;
uniform sampler2D uBack, uFront;
uniform float uTextured, uRefract, uMag, uDisp, uBlurCenter, uBlurEdge, uBlurShift, uFrost, uFrostBlur, uFrostMix;
uniform float uFrostEdge, uSaturation, uBendCurve, uEdgeBand;
uniform vec2 uRadial;
uniform vec4 uBezel;
uniform float uBezelShine;
uniform vec4 uGlow;
uniform vec2 uGlowHalo;
uniform float uGlowBlob;
uniform vec4 uLight;
uniform vec4 uBlobMat;
uniform vec4 uBlobLine;
uniform vec4 uBlobLook;
// The frost of large glass, worked out beforehand at a fraction of the size (FROST_PASS in the
// engine). uFrostPass.x: 0 = no such picture, the frost is worked out here as ever; 1 = this draw
// is that picture; 2 = this draw reads it. Then how many pixels one of its texels covers each
// way, and 1 / (that x the picture's size), to find a pixel in it.
uniform sampler2D uFrostPic;
uniform vec4 uFrostPass;
// How many halvings smaller the picture of the page was painted (BACK_SKIP in the engine): its
// mip levels are read that many lower.
uniform float uBackSkip;
uniform vec4 uBackUv;
uniform float uCssPx;
uniform sampler2D uAround;
uniform vec4 uAroundBox;
uniform float uAroundScale, uReach;
uniform vec4 uMirror, uSeen;
uniform vec2 uBounce;
uniform float uFall, uSoft;
uniform vec2 uUnder;
// The glass this one melts into (COHESION), up to four, in this glass's design units. uNear: centre
// (from the lens centre) and half size. uNearShape: corner radius, the radius its bend follows (as
// uFieldRadius), the bridge's softness, bevel. What the two share across the bridge: uNearTint
// (tint colour and how much of it covers clear glass, or the colour of tinted glass), uNearLine
// (rim line colour and opacity), uNearLook (bend, 1 = clear, rim line width, cursor light angle),
// uNearShade (shadow, its softness and offset, its design unit in this glass's), uNearMirror (as
// uMirror.z, uReach and uSoft, and how much it mirrors, × this glass's) and the light of a press,
// uNearGlow and uNearLight (as uGlow and uLight).
// uNearPair: 1 = that glass's canvas lies over this one's; how joined the two are (0 = apart, 1 =
// the bridge between them has some body: the light of a press on either fills both).
uniform float uNearCount;
uniform vec4 uNear[4], uNearShape[4], uNearTint[4], uNearLine[4], uNearLook[4], uNearShade[4], uNearMirror[4], uNearGlow[4], uNearLight[4];
uniform vec2 uNearPair[4];
// How far the light of a press runs into the glass it reaches before it has faded (× its half height).
uniform float uNearFade;
out vec4 outColor;

// design units -> texture uv (textures are uploaded flipped: top row at v = 1)
vec2 toUv(vec2 d) {
  vec2 q = d * uUnit;
  return clamp(vec2(q.x / uSize.x, 1.0 - q.y / uSize.y), vec2(0.0005), vec2(0.9995));
}
vec3 backdrop(vec2 st, float lod) {
  vec2 uv = clamp(st * uBackUv.xy + uBackUv.zw, vec2(0.0005), vec2(0.9995));
  vec4 c = textureLod(uBack, uv, max(lod - uBackSkip, 0.0));
  return c.rgb + (1.0 - c.a) * uSurface;
}
// What surrounds the glass (GlassLens.reflection), at a point of the canvas in design units and
// blurred over spread. Where the picture is empty, or there is none, it is the surface colour.
vec3 around(vec2 d, float spread) {
  vec2 st = clamp((d - uAroundBox.xy) / uAroundBox.zw, vec2(0.002), vec2(0.998));
  vec4 c = textureLod(uAround, vec2(st.x, 1.0 - st.y), log2(max(spread * uAroundScale, 1.0)));
  return c.rgb + (1.0 - c.a) * uSurface;
}
// Frosted glass: the backdrop under a gaussian blur of deviation sigma (design units),
// gathered from 32 taps on a golden-angle spiral out to 2.5 deviations. Each tap reads a
// mip about as wide as the gap between taps, so the frost stays smooth while the backdrop moves.
vec3 frosted(vec2 p, float sigma) {
  float lod = max(log2(sigma * 0.8 * uUnit) - 0.5, 0.0);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = float(i) + 0.5;
    float r = sqrt(f / 32.0) * 2.5 * sigma;
    float a = f * 2.39996323;
    float w = exp(-0.5 * r * r / (sigma * sigma));
    sum += backdrop(toUv(p + r * vec2(cos(a), sin(a))), lod) * w;
    total += w;
  }
  return sum / total;
}
// The sharp bend: the backdrop at p pushed by bend, its colours split slightly.
vec3 bent(vec2 p, vec2 bend, float split, float lod) {
  return vec3(
    backdrop(toUv(p + bend * (1.0 + split)), lod).r,
    backdrop(toUv(p + bend), lod).g,
    backdrop(toUv(p + bend * (1.0 - split)), lod).b);
}
float roundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// The body: a rounded box with a radius of its own in each corner. (The four distances agree
// where the quadrants meet: away from a corner, a rounded box does not depend on its radius.)
float bodyRect(vec2 p, vec4 r) {
  return roundRect(p, uHalf, p.x < 0.0 ? (p.y < 0.0 ? r.x : r.w) : (p.y < 0.0 ? r.y : r.z));
}
float melt(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(a, b, h) - k * h * (1.0 - h);
}
// The glass shape: a pill body, smoothly unioned with a separating droplet.
float bodyShape(vec2 p) {
  float body = bodyRect(p - vec2(uBodyX, 0.0), uCorners);
  if (uDrop.y > 0.0) {
    float d = length(p - vec2(uDrop.x, 0.0)) - uDrop.y;
    float k = max(uDrop.z, 1e-3);
    float h = clamp(0.5 + 0.5 * (d - body) / k, 0.0, 1.0);
    body = mix(d, body, h) - k * h * (1.0 - h);
  }
  // A row of droplets: each melts into the body and the droplets before it, so they leave as a chain.
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uDropCount) break;
    body = melt(length(p - uDrops[i].xy) - uDrops[i].z, body, max(uDrops[i].w, 1e-3));
  }
  return body;
}
// ...and with the optional second box (uBlobShape.y = its bridge softness, 0 = none).
float blobSoft(vec2 p) {
  float k = uBlobShape.y;
  if (uBlobNeck.y > 0.0) {
    float n = (p.x - uBlobNeck.x) / uBlobNeck.y;
    // A peaked falloff: as the softness drops, the bridge thins into a thread before it breaks.
    k *= exp(0.2 - sqrt(n * n + 0.04));
  }
  // On a small body the bridge belongs to the side that faces the second box: towards the far
  // edge the softness fades out (uBlobFade: how much, and how far in), or it raises a ridge there.
  if (uBlobFade.x > 0.0) {
    float back = smoothstep(-uHalf.y, -uHalf.y + 2.0 * uHalf.y * max(uBlobFade.y, 0.01), p.y * sign(uBlob.y));
    k *= mix(1.0, back, uBlobFade.x);
  }
  return max(k, 1e-3);
}
// The glass's own shape: the body, its droplet and its blob.
float selfShape(vec2 p) {
  float s = bodyShape(p);
  if (uBlobShape.y <= 0.0) return s;
  return melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), s, blobSoft(p));
}
// A glass this one melts into (COHESION): a rounded box.
float nearBox(int i, vec2 p) {
  return roundRect(p - uNear[i].xy, uNear[i].zw, uNearShape[i].x);
}
// The shape: its own, melted into every glass within reach.
float shape(vec2 p) {
  float s = selfShape(p);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uNearCount) break;
    s = melt(nearBox(i, p), s, max(uNearShape[i].z, 1e-3));
  }
  return s;
}
// What casts the drop shadow: the body alone once a blob has a glass of its own.
float caster(vec2 p) {
  return uBlobShape.y > 0.0 && uBlobLine.z > 0.5 ? bodyShape(p) : shape(p);
}
// The body with corners at least as round as the bend is deep (see uBand in main).
float field(vec2 p) {
  float f = bodyRect(p - vec2(uBodyX, 0.0), uFieldCorners);
  if (uBlobShape.y > 0.0) f = melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), f, blobSoft(p));
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uNearCount) break;
    f = melt(roundRect(p - uNear[i].xy, uNear[i].zw, uNearShape[i].y), f, max(uNearShape[i].z, 1e-3));
  }
  return f;
}
// The reference darkens linear colour; on sRGB values the same factor is k^(1/2.2).
float dim(float k) { return pow(clamp(k, 0.0, 1.0), 1.0 / 2.2); }
vec3 dim(vec3 k) { return pow(clamp(k, 0.0, 1.0), vec3(1.0 / 2.2)); }
float height(vec2 p, float bevel) {
  float t = pow(clamp(-shape(p) / bevel, 0.0, 1.0), 1.0 / 1.4);
  return sqrt(1.0 - (1.0 - t) * (1.0 - t));
}
// Radial bend (the SVG card's): towards the centre, strongest at the rim, fading over the
// half size. uRadial is the full bend per axis (design units); uEdgeBand / 0.35 = bendDepth.
float radialRatio(float d) {
  return clamp(1.0 - abs(d) / (min(uHalf.x, uHalf.y) * uEdgeBand / 0.35), 0.0, 1.0);
}
// d = shape(q): the caller has it already.
vec2 radialBend(vec2 q, float d) {
  vec2 c = q - vec2(uBodyX, 0.0);
  float k = pow(radialRatio(d), uBendCurve) * smoothstep(1.5 * uCssPx, -0.5 * uCssPx, d);
  return -c / max(length(c), 1e-4) * k * uRadial;
}
// Frost after the bend: every tap is bent on its own, and taps outside the glass are left
// out (the SVG filter saw nothing beyond the card), so the rim keeps its colour.
vec3 frostedRadial(vec2 q, float dq, float sigma) {
  float lod = max(log2(sigma * 0.8 * uUnit) - 0.5, 0.0);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = float(i) + 0.5;
    float r = sqrt(f / 32.0) * 2.5 * sigma;
    float a = f * 2.39996323;
    vec2 t = q + r * vec2(cos(a), sin(a));
    // One shape per tap: it masks the tap and bends it.
    float dt = shape(t);
    float w = exp(-0.5 * r * r / (sigma * sigma)) * step(dt, 0.0);
    sum += backdrop(toUv(uCenter + t + radialBend(t, dt)), lod) * w;
    total += w;
  }
  return total > 1e-4 ? sum / total : backdrop(toUv(uCenter + q + radialBend(q, dq)), lod);
}
// How much of the frost this deep in the glass is read from the picture (0 = worked out here).
// Within four of the picture's texels of the rim it is worked out in full: it changes too fast
// there for a smaller picture. The picture fades in over the inner half of that band.
float frostDeep(float d) {
  if (uFrostPass.x < 1.5) return 0.0;
  float band = 4.0 * uFrostPass.y * uDevicePx;
  return 1.0 - smoothstep(-band, -0.5 * band, d);
}
vec3 frostPicture() {
  return texture(uFrostPic, gl_FragCoord.xy * uFrostPass.zw).rgb;
}

void main() {
  // The frost's own pass draws one texel for every uFrostPass.y pixels each way, and a little
  // past the rim, so that a pixel on the rim finds its neighbours in the picture.
  bool pre = uFrostPass.x > 0.5 && uFrostPass.x < 1.5;
  vec2 fc = pre ? gl_FragCoord.xy * uFrostPass.y : gl_FragCoord.xy;
  float frostReach = pre ? 1.0 + 2.0 * uFrostPass.y * uDevicePx : 1.0;
  vec2 px = vec2(fc.x, uSize.y - fc.y);
  vec2 local = px / uUnit - uCenter;
  float dist = shape(local);

  // Melted into other glass (COHESION), both canvases draw one body: each its own side of the line
  // where the two glasses are as near (side: how much nearer the nearest neighbour is here). What
  // the look depends on is shared across the bridge: a neighbour takes r / (1 + Σ r) of it, none
  // deep in this glass, half on that line, all of it deep in its own glass. Both canvases work out
  // the same values on the line, so it does not show. Without neighbours, each is this glass's own.
  float side = -1.0;
  float share = 1.0;
  float mine = dist;
  float nearTotal = 1.0;
  float nearT[4] = float[4](0.0, 0.0, 0.0, 0.0);
  float nearD[4] = float[4](0.0, 0.0, 0.0, 0.0);
  float scale = 1.0;
  float bevel = uBevel;
  float refract = uRefract;
  float blurShift = uBlurShift;
  float shadowAmount = uShadow;
  float shadowSoft = uShadowSoft;
  float shadowOffset = uShadowOffset;
  float ny = local.y / uHalf.y;
  float nx = (local.x - uBodyX) / uHalf.x;
  float ly = local.y;
  vec2 lightDir = uLightDir;
  vec3 lineColor = uBorder;
  float lineAlpha = step(1e-4, uBorderWidth) * uBorderAlpha;
  float lineWidth = uBorderWidth;
  vec3 mirrorShape = vec3(uMirror.z, uReach, uSoft);
  float glowNear = 0.0;
  float lightNear = 0.0;
  float ownLight = 1.0;
  if (uNearCount > 0.0) {
    mine = selfShape(local);
    float nearest = 1e9;
    float sumScale = 1.0;
    float sumBevel = uBevel;
    float sumRefract = uRefract;
    vec3 sumShadow = vec3(uShadow, uShadowSoft, uShadowOffset);
    vec3 sumPlace = vec3(ny, nx, ly);
    vec2 sumDir = uLightDir;
    vec3 sumLine = uBorder * lineAlpha;
    float sumAlpha = lineAlpha;
    float sumWidth = uBorderWidth * lineAlpha;
    vec3 sumMirror = mirrorShape;
    float apartAll = 0.0;
    float glowJoined = 0.0;
    float lightJoined = 0.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      float d = nearBox(i, local);
      nearD[i] = d;
      nearest = min(nearest, d);
      // How far this point has gone over to the neighbour: 0 to 1 across the bridge's softness.
      float t = clamp(0.5 + (mine - d) / max(uNearShape[i].z, 1e-3), 0.0, 1.0);
      nearT[i] = t;
      float r = t / max(1.0 - t, 1e-4);
      nearTotal += r;
      vec4 n = uNear[i];
      sumScale += r * uNearShade[i].w;
      sumBevel += r * uNearShape[i].w;
      sumRefract += r * uNearLook[i].x;
      sumShadow += r * uNearShade[i].xyz;
      sumPlace += r * vec3((local.y - n.y) / n.w, (local.x - n.x) / n.z, local.y - n.y);
      sumDir += r * vec2(cos(uNearLook[i].w), sin(uNearLook[i].w));
      float a = uNearLine[i].w;
      sumLine += r * a * uNearLine[i].rgb;
      sumAlpha += r * a;
      sumWidth += r * a * uNearLook[i].z;
      sumMirror += r * uNearMirror[i].xyz;
      // The light of a press on either glass: shared like the rest while they are apart, and all of
      // it everywhere once they are joined, so it runs on through the whole body.
      // ...fading as it goes deeper into this glass from the line between them, as a reflection would.
      float join = uNearPair[i].y * exp(-max(d - mine, 0.0) / max(uHalf.y * uNearFade, 0.5));
      float apart = r * (1.0 - join);
      apartAll += apart;
      vec2 gd = (local - uNearGlow[i].xy) / max(uNearGlow[i].z, 1.0);
      float glow = uNearGlow[i].w * exp(-dot(gd, gd));
      float light = uNearLight[i].w * max(1.0 - length(local - uNearLight[i].xy) / max(uNearLight[i].z, 1e-3), 0.0);
      glowNear += apart * glow;
      lightNear += apart * light;
      glowJoined += join * glow;
      lightJoined += join * light;
    }
    side = mine - nearest;
    share = clamp(0.5 - side / (4.0 * uDevicePx), 0.0, 1.0);
    // Lengths built into the look (in design units) follow the shared design unit.
    scale = sumScale / nearTotal;
    bevel = sumBevel / nearTotal;
    refract = sumRefract / nearTotal;
    blurShift = uBlurShift + log2(max(scale, 1e-3));
    shadowAmount = sumShadow.x / nearTotal;
    shadowSoft = sumShadow.y / nearTotal;
    shadowOffset = sumShadow.z / nearTotal;
    ny = sumPlace.x / nearTotal;
    nx = sumPlace.y / nearTotal;
    ly = sumPlace.z / nearTotal;
    if (dot(sumDir, sumDir) > 1e-6) lightDir = normalize(sumDir);
    lineAlpha = sumAlpha / nearTotal;
    if (sumAlpha > 1e-4) {
      lineColor = sumLine / sumAlpha;
      lineWidth = sumWidth / sumAlpha;
    }
    mirrorShape = sumMirror / nearTotal;
    glowNear = glowNear / nearTotal + glowJoined;
    lightNear = lightNear / nearTotal + lightJoined;
    ownLight = 1.0 - apartAll / nearTotal;
  }

  // Drop shadow: tight + ambient, kept near the glass, faded before the canvas edge.
  float vFade = smoothstep(-0.1, 0.9, ny) * 0.92 + 0.08;
  // (uShadowFlush: the shadow is whole from the edge on, with no lighter band between it and the glass.)
  float outside = mix(smoothstep(-4.0 * scale, 14.0 * scale, dist), 1.0, uShadowFlush);
  float near = 1.0 - smoothstep(-6.0 * scale, shadowSoft, caster(local - vec2(0.0, shadowOffset)));
  float far = 1.0 - smoothstep(-10.0 * scale, shadowSoft * 1.5, caster(local - vec2(0.0, shadowOffset * 1.6)));
  float border = min(min(px.x, px.y), min(uSize.x - px.x, uSize.y - px.y));
  float sh = clamp((near + far) * shadowAmount * vFade * outside, 0.0, 0.85) * smoothstep(0.0, 14.0, border);
  vec4 outsideCol = vec4(0.0, 0.0, 0.0, 1.0 - dim(1.0 - sh));

  // Glow (see below): its strength here. It stays inside the glass unless a halo is asked for
  // (uGlowHalo: 1 = around the body, 2 = around the blob; and how much).
  float glowAt = 0.0;
  if (uGlow.w > 0.0) {
    vec2 gd = (local - uGlow.xy) / max(uGlow.z, 1.0);
    glowAt = uGlow.w * exp(-dot(gd, gd));
    if (uGlowHalo.x > 0.5) {
      // Past that edge it brightens the page the same way: the page's own colour at its
      // brightest, laid over just thick enough to lift the surface colour to L^(1 / (1 + halo)).
      float edgeDist = uGlowHalo.x > 1.5 ? roundRect(local - uBlob.xy, uBlob.zw, uBlobShape.x) : bodyRect(local - vec2(uBodyX, 0.0), uCorners);
      float halo = glowAt * uGlowHalo.y * exp(-max(edgeDist, 0.0) / 28.0) * smoothstep(0.0, 14.0, border);
      float pageL = max(dot(uSurface, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
      float pageMax = max(max(uSurface.r, uSurface.g), uSurface.b);
      float cover = clamp((pow(pageL, 1.0 / (1.0 + halo)) / pageL - 1.0) * pageMax / max(1.0 - pageMax, 1e-3), 0.0, 1.0);
      outsideCol = vec4(uSurface / max(pageMax, 1e-3) * cover, cover + outsideCol.a * (1.0 - cover));
    }
  }

  // Outside the glass the shadow (and the halo) is the whole pixel: about half of every canvas
  // stops here, before the bevel, the bend and the light are worked out.
  float aa = max(fwidth(dist), 1e-4);
  float mask = 1.0 - smoothstep(-aa, aa, dist);
  // Past the line, the neighbour's own canvas draws the body: here only this glass's share of the
  // shadow the two cast together. Along the line the two canvases cross-fade over a few px: the
  // one beneath draws its glass a little past the line, and the one above fades in over it, so
  // what little the two pictures differ by (each blurs its own picture of the page) does not show
  // as a line. cover: how much of the glass this canvas draws here.
  float cover = 1.0;
  if (uNearCount > 0.0) {
    outsideCol *= share;
    float fade = 4.0 * uCssPx;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      float s = mine - nearD[i];
      if (uNearPair[i].x > 0.5) cover *= step(s, fade + 2.0 * uDevicePx);
      else cover *= smoothstep(fade, -fade, s);
    }
    if (cover <= 0.0 && !pre) {
      outColor = outsideCol * (1.0 - mask);
      return;
    }
  }
  if (mask <= 0.0 && !pre) {
    outColor = outsideCol;
    return;
  }

  // The lighting belongs to the body. A melted blob takes none of it (no reflection, inner
  // shading, rim light or caustic): its face stays flat, and the light fades out where it begins.
  float lit = 1.0;
  if (uBlobShape.y > 0.0) lit = 1.0 - smoothstep(-2.0, 8.0, bodyRect(local - vec2(uBodyX, 0.0), uCorners));
  // A blob with a glass of its own: its tint, frost and bend take over where the light leaves.
  float own = (1.0 - lit) * uBlobLine.z;
  float frostCover = mix(uFrost, uBlobMat.x, own);
  float frostBlur = mix(uFrostBlur, uBlobMat.y, own);
  float bendCurve = mix(uBendCurve, uBlobMat.z, own);
  float edgeBand = mix(uEdgeBand, uBlobMat.w, own);

  // Surface normal from the bevel height field.
  float e = 1.25 * scale;
  float h = height(local, bevel);
  vec2 grad = vec2(height(local + vec2(e, 0.0), bevel) - h, height(local + vec2(0.0, e), bevel) - h) / e;
  vec3 normal = normalize(vec3(-grad * 42.0 * scale, 1.0));
  float depth = clamp(1.0 - h, 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.0, bevel * edgeBand, -dist);
  vec2 dir = normalize(vec2(shape(local + vec2(e, 0.0)) - dist, shape(local + vec2(0.0, e)) - dist) + 1e-6);

  vec3 glass;
  if (uTextured > 0.5 && uBezel.x > 0.0) {
    // Bezel bend (Glisse's optics, MIT). uBezel: the bevel's width, the pull at the very edge
    // (design units), the zoom, and how far apart the colours are read along the pull.
    // The way in from the rim turns smoothly round each corner: that of a shape whose corners
    // are at least as round as the bevel is wide (the field; see uFieldRadius).
    float fd = field(local);
    vec2 way = normalize(vec2(field(local + vec2(e, 0.0)) - fd, field(local + vec2(0.0, e)) - fd) + 1e-6);
    float x = clamp(-dist / uBezel.x, 0.0, 1.0);
    float pull = uBezel.y * (1.0 - sqrt((2.0 - x) * x));
    vec2 middle = uCenter + vec2(uBodyX, 0.0);
    vec2 base = middle + (local - vec2(uBodyX, 0.0)) / uBezel.z - way * pull;
    vec2 spread = way * pull * uBezel.w;
    // (Read apart by under a fifth of a device px, the colours are one reading.)
    bool split = dot(spread, spread) * uUnit * uUnit >= 0.04;
    if (frostBlur > 0.0 && dist < frostReach) {
      // Frosted: each colour gathers its own patch, where the weight of its readings lies.
      // (Deep in large glass it is read from the frost's own picture, as on every other bend.)
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) {
        vec3 here = split
          ? vec3(frosted(base + spread * 0.7778, frostBlur).r, frosted(base, frostBlur).g, frosted(base - spread * 0.7778, frostBlur).b)
          : frosted(base, frostBlur);
        frost = mix(here, frost, deep);
      }
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = frost;
    } else if (split) {
      // Seven readings along the bend: red weighted to the far end, blue to the near, green
      // between, each as soft as the readings are apart, so the colours run into each other.
      float wide = max(log2(max(length(spread) * uUnit / 3.0, 1.0)), 0.0);
      vec3 a = backdrop(toUv(base + spread), wide);
      vec3 b = backdrop(toUv(base + spread * 0.6667), wide);
      vec3 c = backdrop(toUv(base + spread * 0.3333), wide);
      vec3 d = backdrop(toUv(base), wide);
      vec3 f = backdrop(toUv(base - spread * 0.3333), wide);
      vec3 g = backdrop(toUv(base - spread * 0.6667), wide);
      vec3 k = backdrop(toUv(base - spread), wide);
      glass = vec3(
        (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
        (b.g * 0.3333 + c.g * 0.6667 + d.g + f.g * 0.6667 + g.g * 0.3333) / 3.0,
        (f.b * 0.3333 + g.b * 0.6667 + k.b) * 0.5);
    } else {
      glass = backdrop(toUv(base), 0.0);
    }
    if (uSaturation != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, uSaturation), 0.0);
  } else if (uTextured > 0.5 && (uRadial.x > 0.0 || uRadial.y > 0.0)) {
    // Radial bend, then frost: the old SVG card's rim.
    float ratio = radialRatio(dist);
    float sharpLod = max(uBlurShift, 0.0);
    if (uFrostBlur > 0.0 && dist < frostReach) {
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) frost = mix(frostedRadial(local, dist, uFrostBlur * mix(1.0, uFrostEdge, pow(ratio, 1.3))), frost, deep);
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = uFrostMix < 1.0 ? mix(bent(uCenter + local, radialBend(local, dist), uDisp * 0.35, sharpLod), frost, uFrostMix) : frost;
    } else {
      glass = bent(uCenter + local, radialBend(local, dist), uDisp * 0.35, sharpLod);
    }
    if (uSaturation != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, uSaturation), 0.0);
  } else if (uTextured > 0.5) {
    // Refraction: magnify the middle, bend inwards at the rim, split colours slightly.
    // A lens with square corners (uBand > 0) bends deeper than its corner radius. The
    // bend then follows a shape whose corners are at least that round: on the real
    // shape its direction would break along the diagonals. Mask and light keep the real shape.
    float bendEdge = edge;
    vec2 bendDir = dir;
    if (uBand > 0.0) {
      float fd = field(local);
      bendDir = normalize(vec2(field(local + vec2(e, 0.0)) - fd, field(local + vec2(0.0, e)) - fd) + 1e-6);
      bendEdge = 1.0 - smoothstep(0.0, uBand, -fd);
    }
    vec2 magnified = local / (uMag * h + 1.0);
    vec2 bend = -bendDir * refract * pow(bendEdge, bendCurve);
    float split = uDisp * 0.35 * (1.0 - own);
    float lod = max(mix(uBlurCenter, uBlurEdge, pow(bendEdge, 1.3)) + blurShift, 0.0);
    vec2 at = uCenter + magnified;
    if (frostBlur > 0.0 && dist < frostReach) {
      // Frosted (inside the glass only: outside, nothing of it shows). The frost hides the
      // colour split, so one bent point is enough; uFrostMix lets the sharp bend show through.
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) frost = mix(frosted(at + bend, frostBlur * mix(1.0, uFrostEdge, pow(bendEdge, 1.3))), frost, deep);
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = uFrostMix < 1.0 ? mix(bent(at, bend, split, lod), frost, uFrostMix) : frost;
    } else {
      glass = bent(at, bend, split, lod);
    }
    // Vibrancy: what shows through, more (or less) saturated; a blob's own glass has its own.
    float vivid = mix(uSaturation, uBlobLook.w, own);
    if (vivid != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, vivid), 0.0);
  } else {
    // Tinted glass: its own colour in the middle, thinning towards the rim.
    glass = mix(uSurface, uColor, 1.0 - edge * uEdgeClear);
  }

  // (The frost's own pass ends here: where there is no frost, its picture is empty.)
  if (pre) {
    outColor = vec4(0.0);
    return;
  }

  // Top reflection.
  float top = ((1.0 - smoothstep(-0.05, 0.75, ny)) * (1.0 - nx * 0.12) * uTopRefl * 0.6 + uTopBase) * lit;
  vec3 topDim = dim(1.0 - vec3(1.0, 1.0, 0.72) * top);
  glass *= topDim;
  vec3 seenThrough = glass;

  // Frosted resting state: a still lens is the flat highlight colour.
  glass = mix(glass, mix(uColor, uBlobLook.rgb, own), frostCover * step(0.5, uTextured));
  // Melted into a neighbour (COHESION), the glass turns into that one's tint or colour across the
  // bridge. Clear glass beside tinted turns all the way by the line, for the tinted side cannot
  // draw what lies behind: that one keeps its own look, and the clear side meets it there.
  float mirrorShare = 1.0;
  if (uNearCount > 0.0) {
    vec3 sumLook = glass;
    float sumW = 1.0;
    float sumMirrors = 1.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      bool clearNear = uNearLook[i].y > 0.5;
      float t = clearNear == (uTextured > 0.5) ? nearT[i] : (clearNear ? 0.0 : min(1.0, 2.0 * nearT[i]));
      float w = t / max(1.0 - t, 1e-4);
      vec3 look = clearNear ? mix(seenThrough, uNearTint[i].rgb, uNearTint[i].a) : mix(uSurface, uNearTint[i].rgb, 1.0 - edge * uEdgeClear) * topDim;
      sumLook += w * look;
      sumW += w;
      sumMirrors += w * uNearMirror[i].w;
    }
    glass = sumLook / sumW;
    // What it mirrors is shared the same way: towards tinted glass, which mirrors nothing, it fades
    // out. Each canvas mirrors its own picture of the surroundings, so the mirror fades out across
    // the bridge too, to nothing on the line: the middle of one body mirrors nothing anyway.
    mirrorShare = sumMirrors / sumW;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      mirrorShare *= 1.0 - 4.0 * nearT[i] * (1.0 - nearT[i]);
    }
  }

  // Inner shading: just inside the rim, a wide band on the left, a deep ring.
  float up = clamp(-dir.y, 0.0, 1.0);
  float right = clamp(dir.x, 0.0, 1.0);
  float left = clamp(-dir.x, 0.0, 1.0);
  float down = clamp(dir.y, 0.0, 1.0);
  float inner = uInner * lit;
  float innerBand = smoothstep(bevel * -0.19, bevel * -0.024, dist);
  glass *= dim(1.0 - innerBand * (up + left * 0.6 + right * 0.3 + down * 0.15) * inner * 2.2);
  float deepBand = smoothstep(bevel * -0.73, bevel * -0.13, dist);
  glass *= dim(1.0 - deepBand * left * inner * 2.0);
  float hx = (dist + bevel * 0.45) / (bevel * 0.26);
  float ring = exp(-hx * hx);
  glass *= dim(1.0 - ring * (right * 0.9 + up * 0.5 + left * 0.4 + down * 0.3) * inner * 1.5);

  // Rim light + fresnel; leans a little towards the cursor when there is one.
  float fresnel = pow(clamp(1.0 - normal.z, 0.0, 1.0), 6.0);
  float rimW = max(uDevicePx * 1.1, scale) * uRimWidth;
  float rimLine = 1.0 - smoothstep(0.0, rimW * 1.6, abs(dist + rimW * 1.8));
  float fall = exp(-(ly / (30.0 * scale)) * (ly / (30.0 * scale)));
  float studio = right * right * fall * 0.9 + down * down * 0.2 + left * left * 0.55;
  float lightCos = dot(dir, lightDir);
  float facing = clamp(lightCos, 0.0, 1.0);
  float away = clamp(-lightCos, 0.0, 1.0);
  float aimed = facing * facing * 0.9 + away * away * 0.55;
  float lean = uLightMix * 0.4;
  float rimDir = mix(studio, aimed, lean);
  float front = mix(right, facing, lean);
  float back = mix(left, away, lean);
  // What this point of the glass mirrors. The bevel is a curved mirror: its very edge looks far
  // out, the way the rim faces there, and the look shortens with depth, down to nothing at the
  // band's inner end (uMirror.z). So a neighbour's picture is squeezed into the rim, deepest
  // where it is nearest and thinner as the rim turns away from it: a crescent on a round glass,
  // on a pill a band that tapers round the ends. Each point gathers a soft patch of the
  // surroundings (uSoft wide) at three places along its look, so the picture has no hard edge.
  // What the glass lies on is gathered the same way on the rim's inner side, as far in as the
  // look goes out (no further than the glass's shorter half): the mirror shows what differs from
  // that, so a picture the glass lies on is not taken for a neighbour. It counts once it differs
  // from the page's surface by more than a neighbour's colour can reach in through those soft
  // patches (uUnder: from where, and where in full): on a plain page it is the surface itself.
  float into = clamp(-dist / mirrorShape.x, 0.0, 1.0);
  float look = mirrorShape.y * (1.0 - into);
  vec2 rimAt = uCenter + local - dir * dist;
  vec2 across = vec2(-dir.y, dir.x) * mirrorShape.z * 0.7;
  bool mirrors = uMirror.x + uMirror.y > 0.0 && into < 1.0;
  float inside = min(uHalf.x, uHalf.y);
  vec3 seen = vec3(0.0);
  vec3 under = mirrors ? vec3(0.0) : uSurface;
  for (int i = 0; i < 3; i++) {
    float ahead = look * (0.4 + 0.3 * float(i));
    vec2 at = rimAt + dir * ahead;
    seen += (around(at, mirrorShape.z) * 0.4 + around(at + across, mirrorShape.z) * 0.3 + around(at - across, mirrorShape.z) * 0.3) * uSeen[i];
    if (mirrors) {
      vec2 below = rimAt - dir * min(ahead, inside);
      under += (around(below, mirrorShape.z) * 0.4 + around(below + across, mirrorShape.z) * 0.3 + around(below - across, mirrorShape.z) * 0.3) * uSeen[i];
    }
  }
  vec3 lies = abs(under - uSurface);
  under = mix(uSurface, under, smoothstep(uUnder.x, uUnder.y, max(max(lies.r, lies.g), lies.b)));
  // The light is white where it lands; the far side and the bottom are lit by what bounces back
  // from the surroundings, and take their colour (white from anything dark or grey).
  float seenMax = max(max(seen.r, seen.g), seen.b);
  vec3 bounce = mix(vec3(1.0), seen / max(seenMax, 1e-3), smoothstep(0.08, 0.5, seenMax) * uBounce.y);
  vec3 rimCol = mix(vec3(1.0), bounce, down * 0.6);
  rimCol = mix(rimCol, bounce * uBounce.x, back * 0.85);
  glass += rimCol * (rimLine * rimDir * uRim + fresnel * front * uFresnel * step(0.001, uRim)) * lit;

  // Reflection: the rim mirrors what differs from what the glass lies on (the page's surface, or
  // the picture under it). A neighbour of another colour shows on the rim that faces it; a darker
  // one dims it a little. What lies under the glass itself shows through it and is mirrored
  // nowhere: the tint covers the glass to its edge.
  // (uMirror: on the line, in the band inside it, that band's depth, the dimming. uSeen.w: the gain.)
  // much: how far what is seen differs from what is under; hue: that difference at full strength.
  vec3 differs = (seen - under) * uSeen.w;
  float much = max(max(abs(differs.r), abs(differs.g)), abs(differs.b));
  vec3 hue = differs / max(much, 1e-4);
  much = min(much, 1.0);
  // On the rim it is the rim light's own line, no thicker; the band begins inside that line.
  float band = pow(1.0 - into, uFall) * uMirror.y * smoothstep(0.0, rimW * 1.8, -dist);
  float mirror = min(lit * max(rimLine * uMirror.x, band), 1.0) * much * mirrorShare;
  // What it lacks of the colour under the glass is taken out of the glass; then the glass is
  // lifted towards the neighbour's colour: dark glass mirrors it on any page.
  glass *= 1.0 - max(-hue, 0.0) * mirror * uMirror.w;
  glass += max(clamp(under + hue, 0.0, 1.0) - glass, 0.0) * mirror;

  // Glow: light let in at one point, fading smoothly with distance. It brightens whatever glass
  // is near, evenly from the middle to the rim, a melted blob included (the halo is above),
  // unless the light is kept to the body (uGlowBlob: how much of it the blob takes).
  // Melted, the light of a press on a neighbour runs on into this side of the bridge.
  float glassL = max(dot(glass, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  float glowHere = glowAt * mix(uGlowBlob, 1.0, lit);
  if (uNearCount > 0.0) glowHere = glowHere * ownLight + glowNear;
  glass *= pow(glassL, 1.0 / (1.0 + glowHere)) / glassL;

  // Pointer light (LIGHT): white laid over the glass, strongest where the press landed and falling
  // off evenly to nothing at its radius. (uLight: its centre, its radius, how white.)
  float white = uLight.w > 0.0 ? uLight.w * max(1.0 - length(local - uLight.xy) / max(uLight.z, 1e-3), 0.0) : 0.0;
  if (uNearCount > 0.0) white = white * ownLight + lightNear;
  if (white > 0.0) glass = mix(glass, vec3(1.0), min(white, 1.0));

  // Caustic: warm light gathering inside the bottom edge.
  glass += vec3(1.0, 0.92, 0.86) * smoothstep(0.72, 0.98, depth) * down * uCaustic * lit;

  // Bordered body (outline buttons): a flat line just inside the edge.
  glass = mix(glass, lineColor, smoothstep(-lineWidth - aa, -lineWidth + aa, dist) * lineAlpha);
  // An outline on the very edge, over that line: what is left of the line shows just inside it.
  if (uOutlineWidth > 0.0) glass = mix(glass, uOutline.rgb, smoothstep(-uOutlineWidth - aa, -uOutlineWidth + aa, dist) * uOutline.a);
  // The light on a bezel's rim (Glisse's, as iOS draws it): a line brightest at the very edge
  // and gone 1.22px in, slightly bowed. A light from the upper left lights the left side and the
  // top, its echo the right side and the bottom; it fades out over the corners between and is a
  // little wider on the two it faces.
  if (uBezelShine > 0.0) {
    float toLight = abs(dir.x + dir.y);
    float along = max(-dist, 0.0) / (1.22 * uCssPx * sqrt(max(1.0, toLight)));
    if (along < 1.0) glass = mix(glass, vec3(1.0), uBezelShine * pow(min(1.0, toLight), 1.5) * (1.0 - pow(along, 1.5)));
  }
  // ...and the line of a blob with its own glass, in its own shade.
  glass = mix(glass, vec3(uBlobLine.w), smoothstep(-uBlobLine.x - aa, -uBlobLine.x + aa, dist) * uBlobLine.y * own);
  vec4 col = mix(outsideCol, vec4(clamp(glass, 0.0, 1.0), 1.0), mask * cover);
  // Front layer (selected labels) sits on the frosted pill and fades as the lens clears.
  vec4 fg = texture(uFront, gl_FragCoord.xy / uSize) * mask * cover * uFrost * step(0.5, uTextured);
  outColor = fg + col * (1.0 - fg.a);
}
`

function createEngine()                     {
  const glCanvas = document.createElement('canvas')
  const gl = glCanvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
  if (!gl) return null
  const maxTexSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096, 4096)
  const compile = (type        , src        ) => {
    const s = gl.createShader(type)
    if (!s) return null
    gl.shaderSource(s, src)
    gl.compileShader(s)
    return s
  }
  const vs = compile(gl.VERTEX_SHADER, VERTEX)
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT)
  const program = gl.createProgram()
  if (!vs || !fs || !program) return null
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  // A shader's own status is asked for only when linking fails: every such question waits for
  // the GPU, and a program that linked has answered it.
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    for (const s of [vs, fs]) if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('[liquid-glass] shader failed to compile', gl.getShaderInfoLog(s))
    return null
  }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const attr = gl.getAttribLocation(program, 'a')
  gl.enableVertexAttribArray(attr)
  gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0)

  // Shared canvases for textured lenses: what lies beneath, and what rides on top.
  // Each view keeps its own pair of textures, so a frame that only moves the light re-uses them.
  const layer = () => {
    const canvas = document.createElement('canvas')
    return { canvas, ctx: canvas.getContext('2d') }
  }
  const filters = (mipmapped         ) => {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmapped ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  }
  const texture = (mipmapped         ) => {
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    filters(mipmapped)
    if (mipmapped) gl.generateMipmap(gl.TEXTURE_2D)
    return tex
  }
  /** A picture on the GPU, and the size its storage was made for (0 = none yet). */
                                                                   
  /** A part of a picture, in its px, the top row first. */
                                                            
  /** The part to upload, copied out of its canvas pixel for pixel (see `upload`). */
  const strip = layer()
  /**
   * Puts a canvas into a picture, on the texture unit that is active. Its storage is made once
   * for a size (with every mip level, where the picture is seen blurred) and a canvas of that size
   * is then written into it in place: asking for a new image on every upload makes the GPU give
   * the texture new storage each time.
   * With `part`, only that part of the canvas is written, once the storage is there: the part it
   * wrote is returned, null for all of it. (The part is copied into a canvas of its own size and
   * that one is uploaded: browsers do not agree on which part of a canvas a sub-rectangle upload
   * takes once it is flipped, as these are.)
   */
  const upload = (to         , from                   , mipmapped         , part              )              => {
    const w = from.width
    const h = from.height
    if (!to.tex || to.w !== w || to.h !== h) {
      if (to.tex) gl.deleteTexture(to.tex)
      to.tex = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, to.tex)
      filters(mipmapped)
      gl.texStorage2D(gl.TEXTURE_2D, mipmapped ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, gl.RGBA8, w, h)
      to.w = w
      to.h = h
      part = null
    } else gl.bindTexture(gl.TEXTURE_2D, to.tex)
    if (part && strip.ctx) {
      // The canvas it is copied into only grows (a canvas given a new size is made anew): a part
      // smaller than it is widened to its size, more of the picture and never less.
      const sw = Math.min(w, Math.max(strip.canvas.width, part.w))
      const sh = Math.min(h, Math.max(strip.canvas.height, part.h))
      if (strip.canvas.width !== sw || strip.canvas.height !== sh) {
        strip.canvas.width = sw
        strip.canvas.height = sh
      }
      part = { x: Math.min(part.x, w - sw), y: Math.min(part.y, h - sh), w: sw, h: sh }
      const c = strip.ctx
      c.globalCompositeOperation = 'copy'
      c.imageSmoothingEnabled = false
      c.drawImage(from, part.x, part.y, part.w, part.h, 0, 0, part.w, part.h)
      // Flipped, the part's bottom row lands as many rows up as there are beneath it.
      gl.texSubImage2D(gl.TEXTURE_2D, 0, part.x, h - part.y - part.h, gl.RGBA, gl.UNSIGNED_BYTE, strip.canvas)
    } else {
      part = null
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, from)
    }
    if (mipmapped) gl.generateMipmap(gl.TEXTURE_2D)
    return part ?? null
  }
  const back = layer()
  const front = layer()
  if (!back.ctx || !front.ctx) return null
  // The pair is kept per size, for the sizes last drawn: one pair sized to every view in turn was
  // given a new backing store for each of them, on every frame. The front canvas is made when a
  // painter first asks for one.
                                       
                                                                  
  const LAYER_SIZES = 12
  const layersOf = new Map                ()
  let layerUse = 0
  const sized = (w        , h        ) => {
    const l = layer()
    l.canvas.width = w
    l.canvas.height = h
    return l
  }
  const layersFor = (w        , h        , fw        , fh        ) => {
    const key = `${w}x${h}|${fw}x${fh}`
    let l = layersOf.get(key)
    if (!l) {
      if (layersOf.size >= LAYER_SIZES) {
        // The size drawn longest ago gives its canvases back.
        let oldest = ''
        let least = Infinity
        for (const [k, o] of layersOf) if (o.used < least) [oldest, least] = [k, o.used]
        const gone = layersOf.get(oldest)
        for (const o of gone ? [gone.back, gone.front] : []) if (o) o.canvas.width = o.canvas.height = 0
        layersOf.delete(oldest)
      }
      layersOf.set(key, (l = { back: sized(w, h), front: null, used: 0 }))
    }
    if (fw && !l.front) l.front = sized(fw, fh)
    l.used = ++layerUse
    return l
  }
  /**
   * Glass frosted all over shows nothing of the page sharper than its frost: every reading of the
   * page is at mip level log2(0.8 × the frost's softness in device px) − 0.5 or above (frosted in
   * FRAGMENT). The levels beneath that are never read. So the page is painted that many halvings
   * smaller to begin with, `most` at most, and the shader reads it that many levels lower
   * (uBackSkip): a quarter or a sixteenth of the pixels to paint, upload and build mipmaps from,
   * on every frame of live glass. Glass that shows the page sharp anywhere (no frost, a frost
   * mixed with the sharp bend, a blob with a glass of its own) keeps the full picture.
   */
  const BACK_SKIP = { most: 2 }
  const backSkipOf = (m           , dpr        ) => {
    const r = m.refraction
    if (!r || m.blob?.material || clamp(r.blurMix ?? 1) < 1) return 0
    const soft = Math.max(0, r.blur ?? 0) * Math.min(1, Math.max(0.05, m.tune?.frostEdge ?? 1)) * dpr
    return soft > 0 ? clamp(Math.floor(Math.log2(soft * 0.8) - 0.5), 0, BACK_SKIP.most) : 0
  }
  /** `held`: what of the page's picture its texture holds (refraction.part), null = all of it. */
                                                                                                                     
  const painted = new Map                    ()
  // A third, small one for what surrounds a lens (its reflection), and each view's own texture of it:
  // where the picture was taken (the canvas's box then, CSS px) and how far past it it reaches.
  const around = layer()
  if (!around.ctx) return null
  /** `busy`: a picture is due (or was taken) while something on the page moved or was lit: it is taken once all is still. */
                                                                                                                                                          
  /** The pictures of the surroundings taken on this frame. */
  const pictured             = []
  const mirrored = new Map                     ()
  /** Texels per CSS px of that picture: it is only ever seen blurred. */
  const AROUND_SCALE = 0.5
  /** It is taken again this often, at most (ms). */
  const AROUND_EVERY = 400
  /**
   * While something on the page moves or is lit, a picture already taken is kept, at most this long
   * (ms), and taken again once all is still: taken half way, it would keep a neighbour lit by a
   * press after its light has gone (until something took it again). `live` glass does not wait.
   */
  const AROUND_WAIT = 2000
  /** Something on the page moved or was lit on the last frame, or so far on this one. */
  let busy = false
  let ranLast = false
  // What a lens without layers samples (and ignores): a texture unit is never left empty.
  const blank = { back: texture(true), front: texture(false) }
  // (The frost's picture has a texture unit of its own, never left empty either.)
  gl.activeTexture(gl.TEXTURE3)
  gl.bindTexture(gl.TEXTURE_2D, blank.front)
  gl.activeTexture(gl.TEXTURE0)
  /** The page behind a still lens is read again this often while only the light moves (ms). */
  const REPAINT_EVERY = 120
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.uniform1i(gl.getUniformLocation(program, 'uBack'), 0)
  gl.uniform1i(gl.getUniformLocation(program, 'uFront'), 1)
  gl.uniform1i(gl.getUniformLocation(program, 'uAround'), 2)
  /**
   * The frost's own pass. Frost is 32 readings of the page for every pixel of the glass, most of
   * what the GPU does for a frosted card. From `area` device px of glass up, and where the frost
   * is at least `sigma` device px soft, it is first worked out into a picture a fraction of the
   * size: one texel for every (its softness ÷ `texel`) px each way, `most` at most, since a frost
   * that soft has nothing finer to show. The glass then reads that picture, except along its rim
   * (frostDeep in FRAGMENT). Smaller glass gains nothing from a second pass and keeps the one.
   * Measured on the same cards drawn both ways, the two pictures differ by 5 levels in 255 at
   * most, and by more than 1 on fewer than one pixel in a thousand. A blob with a glass of its own (a surface that opens)
   * frosts by a different amount at every point, and keeps the one pass too.
   */
  const FROST_PASS = { area: 150_000, sigma: 5, texel: 2.5, most: 3 }
  gl.uniform1i(gl.getUniformLocation(program, 'uFrostPic'), 3)
  const frostPassAt = gl.getUniformLocation(program, 'uFrostPass')
  /** What uFrostPass.x holds now. */
  let frostPassHeld = 0
  const frostPic = { tex: null                       , fbo: null                           , w: 0, h: 0, broken: false }
  /** Makes room in the frost's picture for w × h texels (it only grows). False where this GPU cannot draw into it. */
  const frostRoom = (w        , h        ) => {
    if (frostPic.broken) return false
    if (frostPic.tex && frostPic.w >= w && frostPic.h >= h) return true
    const tw = Math.max(frostPic.w, w)
    const th = Math.max(frostPic.h, h)
    if (frostPic.tex) gl.deleteTexture(frostPic.tex)
    frostPic.tex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, frostPic.tex)
    filters(false)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, tw, th)
    frostPic.fbo ??= gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frostPic.fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, frostPic.tex, 0)
    // Asked once for each size the picture grows to: the answer waits for the GPU.
    frostPic.broken = gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    frostPic.w = tw
    frostPic.h = th
    return !frostPic.broken
  }
  const locations = new Map                                     ()
  const u = (name        ) => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name))
    return locations.get(name) ?? null
  }
  // Every uniform of a frame goes through `set`, which keeps the values: a view whose frame
  // would come out exactly as the one already on its canvas is not drawn again, and nothing is
  // asked of the GPU for it. A frame that is drawn sends them with `send`: only those that differ
  // from what the program (one for every view) already holds.
  const sent           = []
  const names           = []
  const sizes           = []
  const set = (name        , a        , b         , c         , d         ) => {
    names.push(name)
    sizes.push(b === undefined ? 1 : c === undefined ? 2 : d === undefined ? 3 : 4)
    sent.push(a, b ?? 0, c ?? 0, d ?? 0)
  }
  const held = new Map                                          ()
  const send = () => {
    for (let i = 0; i < names.length; i++) {
      const at = i * 4
      const a = sent[at]
      const b = sent[at + 1]
      const c = sent[at + 2]
      const d = sent[at + 3]
      let h = held.get(names[i])
      if (h && h[0] === a && h[1] === b && h[2] === c && h[3] === d) continue
      if (!h) held.set(names[i], (h = [a, b, c, d]))
      else [h[0], h[1], h[2], h[3]] = [a, b, c, d]
      const to = u(names[i])
      if (sizes[i] === 1) gl.uniform1f(to, a)
      else if (sizes[i] === 2) gl.uniform2f(to, a, b)
      else if (sizes[i] === 3) gl.uniform3f(to, a, b, c)
      else gl.uniform4f(to, a, b, c, d)
    }
  }
  /** What a view's canvas shows now: its uniforms (empty = nothing usable) and its CSS box. */
  const shown = new WeakMap                                            ()

  const views = new Set           ()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let dead = false

  // Colour resolving: paint any CSS colour into a 1×1 canvas and read it back.
  const probeCanvas = document.createElement('canvas')
  probeCanvas.width = probeCanvas.height = 1
  const probe = probeCanvas.getContext('2d', { willReadFrequently: true })
  // A colour that means the same on every page and in every theme is resolved once: a scroll
  // or a hover asks for the same few again and again, and asking touches the DOM.
  const ABSOLUTE = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|black|white|transparent)$/i
  const resolved = new Map              ()
  const resolveColor = (css        )       => {
    if (!probe) return [1, 1, 1, 1]
    const fixed = ABSOLUTE.test(css) && !/currentcolor/i.test(css)
    const known = fixed ? resolved.get(css) : undefined
    if (known) return [known[0], known[1], known[2], known[3]]
    const span = document.createElement('span')
    span.style.color = css
    // Measured on <body>, never inside a host whose children are observed.
    document.body.appendChild(span)
    const computed = getComputedStyle(span).color
    span.remove()
    probe.clearRect(0, 0, 1, 1)
    probe.fillStyle = computed
    probe.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
    if (fixed) {
      if (resolved.size > 400) resolved.clear()
      resolved.set(css, [r / 255, g / 255, b / 255, a / 255])
    }
    return [r / 255, g / 255, b / 255, a / 255]
  }

  // Cursor light: shared, fades in on the first mouse move, out when the pointer leaves.
  const pointer = { x: 0, y: 0, active: false, moved: false, mix: 0 }

  // Pointer light (LIGHT). `beam` is the pointer that lights: where it is, what it is over
  // and which pointer is held (`id`, -1 = none).
  // Each lit view keeps its own light: how bright (a spring), where on the glass, and why.
  const beam = { x: 0, y: 0, over: null                      , id: -1 }
              
                
                                                                    
             
             
                  
                
                                                                                                         
                 
                                                                                                   
              
              
              
              
                 
                                                                                                                                            
                                                                 
                                                                          
                   
   
  const lights = new Map                ()
  let relit = false
  const hostOf = (v           ) => v.canvas.parentElement
  /** The pointer is on this glass: inside its body, and on its host (not on something lying over it). */
  const onBlob = (s     ) => !!s.blob && Math.abs(beam.x - (s.sx - s.bodyX + s.blob.x)) <= s.blob.hx && Math.abs(beam.y - (s.sy + s.blob.y)) <= s.blob.hy
  const under = (v           , s     ) => {
    if ((Math.abs(beam.x - s.sx) > s.hx || Math.abs(beam.y - s.sy) > s.hy) && !onBlob(s)) return false
    if (s.free) return true
    const host = hostOf(v)
    return !!host && beam.over instanceof Node && host.contains(beam.over) && !host.matches(':disabled, [data-disabled], [aria-disabled="true"]')
  }
  /** A press belongs to the innermost glass under it: a button on a card lights up, the card does not. */
  const innermost = (v           ) => {
    const host = hostOf(v)
    for (const [other, s] of lights) {
      const inner = hostOf(other)
      if (other !== v && !s.free && other.visible && host && inner && inner !== host && host.contains(inner) && under(other, s)) return false
    }
    return true
  }
  /** Advances a view's light; true while it still changes. */
  const stepLight = (v           , dt        , still         ) => {
    const s = lights.get(v)
    if (!s) return false
    const held = s.press || s.key
    const target = LIGHT.on && held ? LIGHT.press : 0
    if (still) {
      const changed = s.glow.x !== target
      s.glow.x = target
      s.glow.v = 0
      return changed
    }
    return stepSpring(s.glow, target, held ? { omega: (2 * Math.PI) / Math.max(LIGHT.rise, 0.01), zeta: clamp(1 - LIGHT.riseBounce, 0.05, 1) } : { omega: (2 * Math.PI) / Math.max(LIGHT.fade, 0.01), zeta: 1 }, dt)
  }

  // The flash of a press on a button (GLOW): the rule above GLOW, applied. A view that says
  // `button: true` is lit where a press lands on it (or at its centre, by Space / Enter): the
  // light comes up, holds for as long as the press does (`hold` at least) and fades as it
  // spreads. Each button keeps its own: how bright, how far it has spread, where it landed (from
  // the host's centre, px), how long it still holds, how many presses' worth is asked for, how
  // small the glass is (which set of values it takes), its height, and what holds it.
  // A surface keeps one too, for a choice pressed in it (`choice`): the same light with GLOW's
  // `select` values, measured in the choice's own height.
                                                                                                                                                                                                           
  /** What counts as a choice inside a surface. */
  const CHOICES = ':is([role=option],[role=menuitem],[data-glass-item],[data-glass-pick])'
  const flashes = new Map                  ()
  const flashTune = (small        , brief = false)              => {
    if (brief) return { ...flashTune(small), ...GLOW_BRIEF }
    if (small <= 0) return GLOW
    if (small >= 1) return GLOW_SMALL
    const mixed = { ...GLOW }
    for (const name of Object.keys(mixed)                         ) mixed[name] = lerp(GLOW[name], GLOW_SMALL[name], small)
    return mixed
  }
  /**
   * Light on this glass at this point (viewport px), or at its centre. Presses that land before
   * the last has faded add up. `choice`: the element chosen inside a surface, whose light it is.
   */
  const flash = (v           , x         , y         , choice              , on              , halo = false, brief = false) => {
    const host = hostOf(v)
    if (!host) return null
    let f = flashes.get(v)
    if (!f) flashes.set(v, (f = { glow: { x: 0, v: 0 }, spread: { x: 0, v: 0 }, x: 0, y: 0, hold: 0, level: 0, small: 0, height: 0, by: -1, key: false, choice: false, halo: false, brief: false }))
    const r = host.getBoundingClientRect()
    // A light that is still bright keeps spreading from where it is: only a fresh one starts small.
    if (f.glow.x < 0.08) f.spread.x = f.spread.v = 0
    f.x = x === undefined ? 0 : clamp(x - (r.left + r.width / 2), -r.width / 2, r.width / 2)
    f.y = y === undefined ? 0 : clamp(y - (r.top + r.height / 2), -r.height / 2, r.height / 2)
    f.choice = !!choice
    f.halo = halo
    f.brief = brief
    // (`on`: what the light is measured on, when that is not the host: a thumb in its track.)
    f.height = (choice ?? on ?? host).offsetHeight
    // (A surface takes the wide set of values, whatever its own shape.)
    f.small = choice ? 0 : 1 - smooth(2, 2.4, (on ?? host).offsetWidth / Math.max(f.height, 1))
    const tune = flashTune(f.small, f.brief)
    f.level = Math.min(Math.max(f.glow.x, 0) + (choice ? tune.select : 1), tune.stack)
    f.hold = tune.hold
    wake()
    return f
  }
  /** Advances a button's flash; true while it still changes. */
  const stepFlash = (v           , dt        , still         ) => {
    const f = flashes.get(v)
    if (!f) return false
    if (still) {
      const changed = f.glow.x !== 0
      f.glow.x = f.glow.v = f.spread.x = f.spread.v = f.hold = 0
      return changed
    }
    const lit = f.by !== -1 || f.key || f.hold > 0
    const holding = f.hold > 0
    f.hold = Math.max(0, f.hold - dt)
    const tune = flashTune(f.small, f.brief)
    const a = stepSpring(f.glow, lit ? f.level : 0, { omega: lit ? tune.riseSpeed : tune.fadeSpeed, zeta: 1 }, dt)
    const b = stepSpring(f.spread, lit || f.glow.x > 0.004 ? 1 : 0, { omega: tune.spreadSpeed, zeta: 1 }, dt)
    // A press held still changes nothing: the loop rests until the hold runs out or the press ends.
    return holding || a || (b && f.glow.x > 0.004)
  }
  /** The flash as a lens's `glow`, for a lens that brings none of its own. (The canvas is scaled with the host: the light is measured on the page, so it is divided by that scale.) */
  const flashOf = (v           )                    => {
    const f = flashes.get(v)
    if (!f || f.glow.x <= 0.004) return undefined
    const tune = flashTune(f.small, f.brief)
    const k = Math.max(0.5, v.grow ?? 1)
    const far = clamp(f.spread.x)
    const reach = f.choice ? tune.selectReach + tune.selectSpread * far : tune.reach + tune.spread * far
    // (A thumb's light spills past its edge, as an open surface's does: white glass has nothing left to brighten in itself.)
    return { x: f.x / k, y: f.y / k, r: f.height * reach, amount: Math.max(0, f.glow.x) * tune.amount, blob: 1, halo: f.halo ? { around: 'body', amount: tune.halo } : undefined }
  }

  // Pull (PULL): glass a held pointer drags after itself, where the view asks for it (buttons).
  // One pointer holds one glass, the innermost under the press. The engine moves its host (CSS `translate`) and stretches it (CSS
  // `scale`, times the view's own `grow`), and lets go when the pointer does.
                 
                                                                       
             
             
                                                                                                     
                                                                                                                                                   
                                                                                        
                  
                  
                                                                                     
                        
                                                  
                 
                  
   
  const pulls = new Map                   ()
  const pulledOf = (v           ) => {
    let p = pulls.get(v)
    if (!p) pulls.set(v, (p = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 }, by: null, driftX: 0, driftY: 0, own: null, moved: '', scaled: '' }))
    return p
  }
  /** The centre of the glass on screen where it rests, without the pull. */
  const restOf = (host             , p        ) => {
    const r = host.getBoundingClientRect()
    return { x: r.left + r.width / 2 - p.x.x, y: r.top + r.height / 2 - p.y.x }
  }
  const letGo = (v           , p        ) => {
    p.by = null
    v.held = false
  }
  /** Advances a view's pull and writes its host's `translate` and `scale`; true while it still moves. */
  const stepPull = (v           , dt        , still         ) => {
    const p = pulls.get(v)
    if (!p && v.grow === undefined) return false
    const host = hostOf(v)
    if (!host) return false
    const s = p ?? pulledOf(v)
    if (s.by && (v.pull !== true || !PULL.on)) letGo(v, s)
    let sx = 1
    let sy = 1
    let moving = false
    if (still) {
      s.x.x = s.x.v = s.y.x = s.y.v = s.driftX = s.driftY = 0
    } else if (s.by || s.x.x !== 0 || s.y.x !== 0 || s.x.v !== 0 || s.y.v !== 0 || s.driftX !== 0 || s.driftY !== 0) {
      const w = Math.max(host.offsetWidth, 1)
      const h = Math.max(host.offsetHeight, 1)
      const size = Math.max(w, h)
      const small = size <= PULL.smallUntil
      let tx = 0
      let ty = 0
      const by = s.by
      if (by) {
        const at = restOf(host, s)
        // Small glass: how far the pointer has gone since the press. Larger: how far past the edge it is.
        const dx = small ? by.nowX - by.x - (at.x - by.cx) : by.nowX - clamp(by.nowX, at.x - w / 2, at.x + w / 2)
        const dy = small ? by.nowY - by.y - (at.y - by.cy) : by.nowY - clamp(by.nowY, at.y - h / 2, at.y + h / 2)
        const limit = small ? PULL.smallReach + PULL.smallReachPerPx * size : Math.min(PULL.reachMax, PULL.reach + PULL.reachPerPx * size)
        tx = rubberBand(dx, limit, PULL.resistance)
        ty = rubberBand(dy, limit, PULL.resistance)
        if (dt > 0) {
          s.driftX += ((at.x - by.lastX) / dt - s.driftX) * Math.min(1, dt * PULL.driftIn)
          s.driftY += ((at.y - by.lastY) / dt - s.driftY) * Math.min(1, dt * PULL.driftIn)
        }
        by.lastX = at.x
        by.lastY = at.y
      } else {
        s.driftX = Math.abs(s.driftX) < 1 ? 0 : s.driftX * Math.exp(-dt * PULL.driftOut)
        s.driftY = Math.abs(s.driftY) < 1 ? 0 : s.driftY * Math.exp(-dt * PULL.driftOut)
      }
      const spring = by ? { omega: (2 * Math.PI) / (PULL.follow + PULL.followPerPx * by.size), zeta: 1 } : { omega: (2 * Math.PI) / PULL.release, zeta: 1 - PULL.releaseBounce }
      const mx = stepSpring(s.x, tx, spring, dt)
      const my = stepSpring(s.y, ty, spring, dt)
      const most = small ? PULL.smallStretchMax : PULL.stretchMax
      const along = (pull        , length        , drift        ) =>
        Math.min(most, (PULL.stretch * Math.abs(pull.x)) / length + PULL.stretchPerSpeed * Math.abs(pull.v) + PULL.stretchPerDrift * Math.abs(drift))
      const kx = along(s.x, w, s.driftX)
      const ky = along(s.y, h, s.driftY)
      sx = (1 + kx) / Math.sqrt(1 + ky)
      sy = (1 + ky) / Math.sqrt(1 + kx)
      moving = !!by || mx || my || s.driftX !== 0 || s.driftY !== 0
    }
    const on = Math.abs(s.x.x) > 0.01 || Math.abs(s.y.x) > 0.01
    const px = `${s.x.x.toFixed(3)}px`
    const py = `${s.y.x.toFixed(3)}px`
    const moved = !on ? '' : s.own ? `calc(${s.own[0]} + ${px}) calc(${s.own[1] ?? '0px'} + ${py})` : `${px} ${py}`
    const grow = v.grow ?? 1
    const even = Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4
    const scaled = even ? (grow === 1 ? '' : grow.toFixed(4)) : `${(grow * sx).toFixed(5)} ${(grow * sy).toFixed(5)}`
    // The frame that brings the host to rest is still drawn: a view that draws the pull itself (see `pulled`) must see it end.
    if (moved !== s.moved || scaled !== s.scaled) moving = true
    if (moved !== s.moved) host.style.translate = s.moved = moved
    if (scaled !== s.scaled) host.style.scale = s.scaled = scaled
    const at = v.pulled ?? (v.pulled = { x: 0, y: 0, sx: 1, sy: 1 })
    at.x = on ? s.x.x : 0
    at.y = on ? s.y.x : 0
    at.sx = even ? 1 : sx
    at.sy = even ? 1 : sy
    return moving
  }

  /** The way the cursor light comes from for a lens (uLightDir, as an angle), and how much the rim leans to it (uLightMix). */
  const aimOf = (m           ) => {
    const dx = pointer.x - m.screenX
    const dy = pointer.y - m.screenY
    const d = Math.hypot(dx, dy)
    // The light turns in half-degree steps (one step is less than a level of rim light on an
    // 8-bit screen), and stays put while it is off: a cursor moving far away, or over glass
    // without cursor light, leaves the frame as it is.
    const mix = m.cursorLight ? pointer.mix : 0
    const aim = mix > 0 && d > 0.5 ? (Math.round(Math.atan2(dy, dx) * (360 / Math.PI)) * Math.PI) / 360 : -Math.PI / 2
    return { aim, mix }
  }
  /** A glass's light of a press (LIGHT) as its shader takes it (uLight): centre and radius (canvas px, from the lens centre) and how white; null while it is out. */
  const shineOf = (lit     , m           )                                          => {
    const shine = LIGHT.on && m.pointerLight !== false ? clamp(lit.glow.x) : 0
    if (shine <= 0) return null
    const pageL = 0.2126 * m.surface[0] + 0.7152 * m.surface[1] + 0.0722 * m.surface[2]
    // (A press on a surface beside the control takes the surface's size, not the control's.)
    const side = lit.onBlob && lit.blob ? Math.max(lit.blob.hx, lit.blob.hy) : Math.max(m.hx, m.hy)
    const span = clamp(LIGHT.size * 2 * side, LIGHT.sizeMin, Math.max(LIGHT.sizeMin, LIGHT.sizeMax))
    return [lit.x, lit.y, span, shine * clamp(lerp(LIGHT.strengthDark, LIGHT.strength, smooth(0.25, 0.6, pageL)))]
  }

  // Cohesion (COHESION): buttons near each other melt into one body. On a frame that changes a
  // button, every button on screen is measured as it is (its body on the page, and what its look
  // depends on), and each takes the ones within reach, nearest first, four at most. `nears` holds
  // what its shader is given for them (uNear… in FRAGMENT): NEAR_VALUES numbers (nine vec4) for each.
               
                
                
                 
                                                                                              
             
              
              
                                                                                                     
             
             
              
              
             
              
                                                                           
                
              
   
  const NEAR = 4
  const NEAR_NAMES = Array.from({ length: NEAR }, (_, i) =>
    ['uNear', 'uNearShape', 'uNearTint', 'uNearLine', 'uNearLook', 'uNearShade', 'uNearMirror', 'uNearGlow', 'uNearLight'].map((name) => `${name}[${i}]`),
  )
  const NEAR_PAIR = Array.from({ length: NEAR }, (_, i) => `uNearPair[${i}]`)
  /** Per neighbour: its vec4s, then whether its canvas lies over this one's and how joined the two are. */
  const NEAR_VALUES = NEAR_NAMES[0].length * 4 + 2
  /** How much a lens mirrors of its surroundings (see `mirror` in `draw`): only clear glass does. */
  const mirrorOf = (m           ) => (m.refraction ? m.strength * Math.max(0, m.tune?.mirror ?? 1) * clamp((1 - m.refraction.frost) / 0.4) : 0)
  /** How far into the glass the mirrored band goes, how far the rim looks, and how soft the picture is (CSS px; see uMirror.z, uReach and uSoft). */
  const mirrorShapeOf = (m           ) => {
    const reached = m.reflection ? clamp(m.reflection.height * MIRROR.reach, MIRROR.reachMin, Math.max(MIRROR.reachMin, MIRROR.reachMax)) : 0
    const deep = Math.max(0.01, MIRROR.depth) * Math.max(1, Math.min(m.hx, m.hy, reached || Infinity))
    return { deep, reach: mirrorOf(m) > 0 && m.reflection ? reached : 0, soft: Math.max(0, MIRROR.soft) * reached }
  }
  const nears = new Map                     ()
  /** The buttons that were on screen when they were last measured: one that comes or goes changes its neighbours. */
  let shownButtons = new Set           ()
  let meltsChanged = false
  const measure = (v           , m                              )              => {
    const host = hostOf(v)
    if (!host || !m || m.width < 2 || m.height < 2) return null
    const g = m.scale && m.scale > 0 ? m.scale : 1
    const radius = Math.max(0, Math.min(m.radius, m.hx - 0.5, m.hy - 0.5))
    const band = m.refraction ? (m.band ?? 0) * m.unit : 0
    return {
      v,
      m,
      host,
      g,
      sx: m.screenX,
      sy: m.screenY,
      x: m.screenX + m.bodyX * g,
      y: m.screenY,
      hx: Math.max(m.hx, 0.5 * m.unit) * g,
      hy: Math.max(m.hy, 0.5 * m.unit) * g,
      r: radius * g,
      fr: Math.min(Math.max(radius, band), Math.max(0, Math.min(m.hx, m.hy) - 0.5)) * g,
      rest: DESIGN_HEIGHT * m.unit * g,
      du: m.unit * g,
    }
  }
  /**
   * What glass `a` takes for its neighbour `b` (see uNear… in FRAGMENT), in a's design units, at
   * bridge softness `k` (screen px), the two `join`ed this much (0 = apart, 1 = one body for the light).
   */
  const nearValues = (a      , b      , k        , join        , out          ) => {
    const to = 1 / a.du
    const m = b.m
    const r = m.refraction
    const width = m.border ? Math.max(0, m.borderWidth ?? 1) : 0
    const line = m.border ?? m.color
    out.push((b.x - a.sx) * to, (b.y - a.sy) * to, b.hx * to, b.hy * to)
    out.push(b.r * to, b.fr * to, Math.max(k * to, 1e-3), Math.max(m.bevel, 2) * b.du * to)
    out.push(m.color[0], m.color[1], m.color[2], r ? clamp(r.frost) : 0)
    out.push(line[0], line[1], line[2], width > 0 ? clamp(m.borderAlpha ?? 1) : 0)
    out.push((r?.refract ?? 0) * b.du * to, r ? 1 : 0, width * b.g * to, aimOf(m).aim)
    out.push(m.shadow * m.strength, m.shadowSoftness * b.du * to, m.shadowOffset * b.du * to, b.du * to)
    const shapeB = mirrorShapeOf(m)
    const mine = mirrorOf(a.m)
    out.push(shapeB.deep * b.g * to, shapeB.reach * b.g * to, shapeB.soft * b.g * to, mine > 0 ? mirrorOf(m) / mine : 0)
    // Its light of a press, where it is on screen.
    const glow = m.glow ?? flashOf(b.v)
    if (glow) out.push((b.sx + glow.x * b.g - a.sx) * to, (b.sy + glow.y * b.g - a.sy) * to, glow.r * b.g * to, Math.max(0, glow.amount))
    else out.push(0, 0, 1, 0)
    const lit = lights.get(b.v)
    const light = lit ? shineOf(lit, m) : null
    if (light) out.push((b.sx + light[0] * b.g - a.sx) * to, (b.sy + light[1] * b.g - a.sy) * to, light[2] * b.g * to, light[3])
    else out.push(0, 0, 1, 0)
    // Glass later on the page is painted over glass before it.
    out.push(a.host.compareDocumentPosition(b.host) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : 0, join)
  }
  /**
   * Measures every button on screen and works out each one's neighbours. `lensOf` holds the lenses
   * already read this frame; any other is read now. Returns the views whose neighbours (as their
   * shaders take them) changed, and those whose `near` changed, which must paint what lies behind again.
   */
  const cohere = (lensOf                                  ) => {
    const pool         = []
    const showing = new Set           ()
    for (const v of views) {
      if (v.button !== true || !v.visible) continue
      showing.add(v)
      let m = lensOf.get(v)
      if (m === undefined) lensOf.set(v, (m = v.lens(false)))
      const at = measure(v, m)
      if (at) pool.push(at)
    }
    shownButtons = showing
    const changed = new Set           ()
    const regrouped = new Set           ()
    const melted = new Set           ()
    for (const a of pool) {
      const found                                                      = []
      for (const b of pool) {
        if (b === a || a.host.contains(b.host) || b.host.contains(a.host)) continue
        const soft = cohesionSoftness(Math.min(a.rest, b.rest))
        if (soft <= 0) continue
        const gap = Math.max(Math.abs(b.x - a.x) - a.hx - b.hx, Math.abs(b.y - a.y) - a.hy - b.hy)
        // The bridge eases in as they near each other: none at `soft` apart, all of it at half that.
        const k = soft * (1 - smooth(0.5, 1, gap / soft))
        // Joined from the moment the bridge forms (half of `soft` apart), fully once it has some body
        // (a quarter of `soft` apart); for the light, by as much as COHESION.light lets it run on.
        if (k > 0.05) found.push({ b, gap, k, join: (1 - smooth(soft / 4, soft / 2, gap)) * clamp(COHESION.light) })
      }
      found.sort((p, q) => p.gap - q.gap)
      const values           = []
      const hosts            = []
      for (const { b, k, join } of found.slice(0, NEAR)) {
        nearValues(a, b, k, join, values)
        hosts.push(b.host)
      }
      const was = nears.get(a.v)
      if ((was?.length ?? 0) !== values.length || values.some((x, i) => x !== was [i])) changed.add(a.v)
      if (values.length) {
        nears.set(a.v, values)
        melted.add(a.v)
      } else nears.delete(a.v)
      const before = a.v.near ?? []
      if (before.length !== hosts.length || hosts.some((h) => !before.includes(h))) {
        a.v.near = hosts.length ? hosts : undefined
        regrouped.add(a.v)
      }
    }
    // A button that has left the screen (or the page) melts into nothing any more.
    for (const v of [...nears.keys()]) {
      if (melted.has(v)) continue
      nears.delete(v)
      changed.add(v)
    }
    return { changed, regrouped }
  }

  /**
   * Where glass with `refraction.part` reads its picture of the page, in device px of its canvas:
   * null where that is not bounded (see `part`), or is most of the canvas anyway.
   * The shader reads the page (`bent` in FRAGMENT) only where the glass covers the pixel, within
   * under 1.5 CSS px of its edge, at `uCenter + local / (uMag·h + 1)`, pushed `refract·(1 + 0.35
   * uDisp)` design units at most, and down the mip levels to max(blurCenter, blurEdge) +
   * uBlurShift: a reading of level k and its neighbours come from within 2^(k+2) px of level 0,
   * on canvases of odd sizes too. The part is rounded out to PART.grain px, so that the canvas it
   * is copied into (which only grows) reaches its size in a few steps.
   */
  const PART = { grain: 32, most: 0.85 }
  const partOf = (v           , m           , dpr        , devW        , devH        , skip        )              => {
    const r = m.refraction
    if (!r?.part || skip || (r.blur ?? 0) > 0 || (r.radial ?? 0) > 0 || (r.bezel && r.bezel.depth > 0) || r.magnify <= -1) return null
    if (m.blob || (m.droplet && m.droplet.r > 0) || m.droplets?.length) return null
    if (v.button === true && COHESION.on && nears.get(v)?.length) return null
    const unit = m.unit
    const s = r.magnify >= 0 ? 1 : 1 / (1 + r.magnify)
    const hx = Math.max(m.hx, unit / 2) + 2
    const hy = Math.max(m.hy, unit / 2) + 2
    const push = Math.abs(r.refract) * (1 + 0.35 * Math.abs(r.dispersion)) * unit
    const lod = Math.max(r.blurCenter, r.blurEdge) + Math.log2(Math.max((unit * dpr) / 2.27, 1e-3))
    const reach = 2 ** (Math.ceil(Math.max(lod, 0)) + 2) + 4
    // (A reading past the canvas is one of its edge.)
    const span = (lo        , hi        , size        ) => {
      const from = Math.max(0, Math.floor(clamp(lo * dpr, 0, size) - reach))
      const to = Math.min(size, Math.ceil(clamp(hi * dpr, 0, size) + reach))
      const length = Math.min(size, Math.ceil((to - from) / PART.grain) * PART.grain)
      return [Math.max(0, Math.min(from, size - length)), length]
    }
    const [x, w] = span(m.cx + Math.min(0, s * (m.bodyX - hx)) - push, m.cx + Math.max(0, s * (m.bodyX + hx)) + push, devW)
    const [y, h] = span(m.cy - s * hy - push, m.cy + s * hy + push, devH)
    return w * h < PART.most * devW * devH ? { x, y, w, h } : null
  }
  /** The texture holds all of what the glass reads (a part of the picture, or all of it). */
  const holds = (held             , part             ) =>
    !held || (!!part && held.x <= part.x && held.y <= part.y && held.x + held.w >= part.x + part.w && held.y + held.h >= part.y + part.h)

  /**
   * Where a frame of the glass is anything but empty, in device px of its canvas (the top row
   * first): the body and the shadow it casts. Null: all of the canvas, or most of it anyway.
   * Past the body's edge (under two device px of it, where the edge is smoothed) the shader writes
   * the shadow alone, and the shadow is nothing where the body is further off than it reaches: its
   * near part ends `shadowSoftness` design units from the body moved down by `shadowOffset`, its
   * far part 1.5 × that from the body moved down by 1.6 × that (`near` and `far` in FRAGMENT; a
   * rounded box is never nearer than the box around it). So only that much of the canvas is asked
   * of the GPU and copied out: on a canvas much larger than its glass (a thumb that travels along
   * a track) the rest was worked out pixel by pixel to come out empty.
   * Not bounded this way: a halo (light past the edge), a blob or droplets (more than the body),
   * glass melted into another.
   */
  const SHOWN = { pad: 3, most: 0.85 }
                                                             
  const shownOf = (m           , dpr        , devW        , devH        , melted        , halo         )               => {
    if (melted || halo || m.blob || (m.droplet && m.droplet.r > 0) || m.droplets?.length) return null
    const unit = m.unit
    // (Design units, as the shader has them: uHalf, uShadowSoft, uShadowOffset.)
    const hx = Math.max(m.hx / unit, 0.5)
    const hy = Math.max(m.hy / unit, 0.5)
    let side = hx
    let up = hy
    let down = hy
    if (m.shadow * m.strength > 0) {
      const soft = m.shadowSoftness
      const off = m.shadowOffset
      if (!(soft > 0) || !Number.isFinite(off)) return null
      side = hx + 1.5 * soft
      up = hy + Math.max(0, soft - off, 1.5 * soft - 1.6 * off)
      down = hy + Math.max(0, soft + off, 1.5 * soft + 1.6 * off)
    }
    const k = unit * dpr
    const cx = (m.cx + m.bodyX) / unit
    const cy = m.cy / unit
    const x0 = Math.max(0, Math.floor((cx - side) * k) - SHOWN.pad)
    const x1 = Math.min(devW, Math.ceil((cx + side) * k) + SHOWN.pad)
    const y0 = Math.max(0, Math.floor((cy - up) * k) - SHOWN.pad)
    const y1 = Math.min(devH, Math.ceil((cy + down) * k) + SHOWN.pad)
    if (!(x1 > x0 && y1 > y0)) return null
    return (x1 - x0) * (y1 - y0) < SHOWN.most * devW * devH ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
  }

  const draw = (v           , refresh         , repaint         , read                   ) => {
    const m = read !== undefined ? read : v.lens(refresh)
    let on = shown.get(v)
    if (!on) shown.set(v, (on = { sent: [], box: '', lastOnly: null }))
    if (!m || m.width < 2 || m.height < 2) {
      v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height)
      on.sent.length = 0
      on.lastOnly = null
      return
    }
    // The canvas's box is written only when it changes.
    const box = `${m.left}|${m.top}|${m.width}|${m.height}`
    if (box !== on.box) {
      on.box = box
      const st = v.canvas.style
      st.left = `${m.left}px`
      st.top = `${m.top}px`
      st.width = `${m.width}px`
      st.height = `${m.height}px`
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const devW = Math.max(2, Math.round(m.width * dpr))
    const devH = Math.max(2, Math.round(m.height * dpr))
    if (v.canvas.width !== devW || v.canvas.height !== devH) {
      v.canvas.width = devW
      v.canvas.height = devH
      on.sent.length = 0
      on.lastOnly = null
    }

    // Nothing is asked of the GPU until this frame is known to differ from the one on the canvas:
    // the layers are painted here, on plain 2D canvases, and put into their textures at the end.
    const unit = m.unit
    const r = m.refraction
    /** The layers are the ones this view was last drawn with. */
    let fresh = true
    let p                     
    /** The layers painted on this frame, to upload. */
    let layers                    
    /** Optional direct source canvas (e.g. Dock tallSnap) uploaded once and panned via uBackUv on GPU. */
    let directCanvas = null
    // A painter that takes only `back` has no front layer: none is cleared or uploaded.
    const direct = !!r && r.direct === true
    const fronted = !!r && !direct && r.paint.length > 1
    const skip = direct ? 0 : backSkipOf(m, dpr)
    /** What of the page's picture the glass reads (`refraction.part`): null = all of it. */
    const part = !direct && r?.part ? partOf(v, m, dpr, devW, devH, skip) : null
    if (r) {
      p = painted.get(v)
      if (!p) painted.set(v, (p = { back: { tex: null, w: 0, h: 0 }, front: { tex: null, w: 0, h: 0 }, w: 0, h: 0, skip: 0, at: 0, held: null }))
      const now = performance.now()
      if (direct) {
        fresh = !repaint && !!p.back.tex && now - p.at < REPAINT_EVERY
        if (!fresh) {
          const backHint = p.back.tex ? { canvas: { width: p.back.w, height: p.back.h } } : null
          const res = r.paint(backHint)
          if (res && res.width && res.height) {
            directCanvas = res
            fresh = false
            p.w = res.width
            p.h = res.height
            p.skip = 0
            p.at = now
          } else {
            fresh = !!p.back.tex
            if (fresh) p.at = now
          }
        }
      } else {
        const sized = p.w === devW && p.h === devH && p.skip === skip
        // (A texture that holds only a part of the picture is painted again once the glass reads past it.)
        const held = holds(p.held, part)
        fresh = !repaint && sized && held && now - p.at < REPAINT_EVERY
        if (!fresh) {
          // The page's picture, smaller where the frost never reads it at full size (BACK_SKIP),
          // and fitted to its canvas, so that it covers the glass's canvas exactly as before.
          const bw = skip ? Math.max(2, Math.ceil(devW / 2 ** skip)) : devW
          const bh = skip ? Math.max(2, Math.ceil(devH / 2 ** skip)) : devH
          const l = layersFor(bw, bh, fronted ? devW : 0, fronted ? devH : 0)
          l.back.ctx .setTransform(1, 0, 0, 1, 0, 0)
          l.back.ctx .clearRect(0, 0, bw, bh)
          if (skip) l.back.ctx .setTransform(bw / m.width, 0, 0, bh / m.height, 0, 0)
          else l.back.ctx .setTransform(dpr, 0, 0, dpr, 0, 0)
          if (fronted && l.front) {
            l.front.ctx .setTransform(1, 0, 0, 1, 0, 0)
            l.front.ctx .clearRect(0, 0, devW, devH)
            l.front.ctx .setTransform(dpr, 0, 0, dpr, 0, 0)
          }
          // A painter that says nothing changed keeps the textures it already has.
          fresh = r.paint(l.back.ctx , (l.front ?? front).ctx ) === false && sized && held
          if (!fresh) {
            layers = l
            p.w = devW
            p.h = devH
            p.skip = skip
            p.at = now
          }
        }
      }
    }
    sent.length = names.length = sizes.length = 0
    // The surroundings, for the reflection. The picture is taken when it is first needed, and
    // again when sizes and colours are re-read or the canvas changes size, AROUND_EVERY apart at
    // most (a change that comes sooner waits its turn). A scroll takes none: what surrounds the
    // glass rides along. Until then the picture stays where it was taken, even if the canvas has
    // moved since.
    // Only clear glass mirrors: in full while its own colour covers it no more than a clear
    // button's tint does (0.6), less as the cover grows, and not at all once the glass is its
    // own colour (tinted glass, a lens frosted over at rest, a control painted in its fill).
    // Unlit glass mirrors nothing either. Glass that mirrors nothing takes no picture.
    // (Unlit is a strength of 1e-4, never 0: the shadow is divided by it. A mirror that faint is
    // under a thousandth of a level on screen, and its picture was a walk of the page for nothing.)
    const clear = r ? clamp((1 - r.frost) / 0.4) : 0
    const mirror = m.strength * Math.max(0, m.tune?.mirror ?? 1) * clear
    const f = mirror > 1e-3 ? m.reflection : undefined
    if (refresh && m.reflection && !f) {
      const idle = mirrored.get(v)
      if (idle) idle.due = true
    }
    /** A picture of the surroundings taken on this frame, to upload. */
    let picture                      
    if (f) {
      let a = mirrored.get(v)
      if (!a) mirrored.set(v, (a = { pic: { tex: null, w: 0, h: 0 }, w: 0, h: 0, at: 0, left: 0, top: 0, reach: 0, due: true, timer: 0, busy: false }))
      const taken = a
      const reach = clamp(f.height * MIRROR.reach, MIRROR.reachMin, Math.max(MIRROR.reachMin, MIRROR.reachMax))
      const aw = Math.max(2, Math.ceil((m.width + 2 * reach) * AROUND_SCALE))
      const ah = Math.max(2, Math.ceil((m.height + 2 * reach) * AROUND_SCALE))
      const now = performance.now()
      if (refresh || (f.live && repaint) || a.w !== aw || a.h !== ah || a.reach !== reach) a.due = true
      if (a.due && a.w && busy && !f.live && now - a.at < AROUND_WAIT) {
        // It waits for all to be still (see AROUND_WAIT): the picture it has is kept meanwhile.
        a.busy = true
      } else if (a.due && a.w && now - a.at < AROUND_EVERY) {
        if (!a.timer)
          a.timer = window.setTimeout(
            () => {
              taken.timer = 0
              if (mirrored.get(v) !== taken) return
              v.repaint = true
              wake()
            },
            AROUND_EVERY - (now - a.at),
          )
      } else if (a.due) {
        a.due = false
        if (around.canvas.width !== aw || around.canvas.height !== ah) {
          around.canvas.width = aw
          around.canvas.height = ah
        }
        const c = around.ctx 
        c.setTransform(1, 0, 0, 1, 0, 0)
        c.clearRect(0, 0, aw, ah)
        c.setTransform(AROUND_SCALE, 0, 0, AROUND_SCALE, reach * AROUND_SCALE, reach * AROUND_SCALE)
        f.paint(c, reach)
        picture = a
        a.w = aw
        a.h = ah
        a.at = now
        a.left = m.left
        a.top = m.top
        a.reach = reach
        pictured.push(a)
        fresh = false
      }
      set('uAroundBox', (a.left - m.left - a.reach) / unit, (a.top - m.top - a.reach) / unit, a.w / AROUND_SCALE / unit, a.h / AROUND_SCALE / unit)
      set('uAroundScale', AROUND_SCALE * unit)
      set('uReach', reach / unit)
    } else {
      set('uAroundBox', 0, 0, 1, 1)
      set('uAroundScale', 1)
      set('uReach', 0)
    }
    set('uTextured', r ? 1 : 0)
    set('uRefract', r?.refract ?? 0)
    set('uMag', r?.magnify ?? 0)
    set('uDisp', r?.dispersion ?? 0)
    set('uBlurCenter', r?.blurCenter ?? 0)
    set('uBlurEdge', r?.blurEdge ?? 0)
    // Blur level follows screen density (reference: 2.27 device px per design unit).
    set('uBlurShift', Math.log2(Math.max((unit * dpr) / 2.27, 1e-3)))
    set('uFrost', r?.frost ?? 0)
    set('uBackSkip', skip)
    const backUv = r?.backUv
    if (backUv) set('uBackUv', backUv[0], backUv[1], backUv[2], backUv[3])
    else set('uBackUv', 1, 1, 0, 0)
    set('uFrostBlur', Math.max(0, r?.blur ?? 0) / unit)
    set('uFrostMix', clamp(r?.blurMix ?? 1))
    // Radial bend: a share of the viewport per axis, as the SVG card's map was.
    const radial = Math.max(0, r?.radial ?? 0)
    set('uRadial', (radial * window.innerWidth) / unit, (radial * window.innerHeight) / unit)
    // Bezel bend: the bevel's width and the pull at the edge, in design units.
    const bezel = r?.bezel && r.bezel.depth > 0 ? r.bezel : undefined
    set('uBezel', bezel ? bezel.depth / unit : 0, bezel ? bezel.bend / unit : 0, bezel ? clamp(bezel.zoom ?? 1, 0.25, 8) : 1, bezel ? Math.max(0, bezel.split ?? 0) : 0)
    set('uBezelShine', bezel ? clamp(bezel.shine ?? 0) : 0)
    set('uCssPx', 1 / unit)
    set('uSize', devW, devH)
    set('uUnit', unit * dpr)
    set('uDevicePx', 1 / (unit * dpr))
    set('uCenter', m.cx / unit, m.cy / unit)
    set('uHalf', Math.max(m.hx / unit, 0.5), Math.max(m.hy / unit, 0.5))
    const radius = Math.max(0, Math.min(m.radius, m.hx - 0.5, m.hy - 0.5) / unit)
    set('uRadius', radius)
    // (A bezel turns its way in round corners at least as round as it is wide.)
    const band = r ? (bezel ? bezel.depth / unit : (m.band ?? 0)) : 0
    set('uBand', band)
    const field = (corner        ) => Math.min(Math.max(corner, band), Math.max(0, (Math.min(m.hx, m.hy) - 0.5) / unit))
    set('uFieldRadius', field(radius))
    // Each corner's own radius, where the lens gives one; the body's radius in all four otherwise.
    const [tl, tr, br, bl] = m.corners ? m.corners.map((corner) => Math.max(0, Math.min(corner, m.hx - 0.5, m.hy - 0.5) / unit)) : [radius, radius, radius, radius]
    set('uCorners', tl, tr, br, bl)
    set('uFieldCorners', field(tl), field(tr), field(br), field(bl))
    set('uBodyX', m.bodyX / unit)
    set('uDrop', (m.droplet?.x ?? 0) / unit, (m.droplet?.r ?? 0) / unit, (m.droplet?.k ?? 0) / unit)
    const drops = m.droplets
    const dropCount = drops ? Math.min(DROP_NAMES.length, drops.length) : 0
    set('uDropCount', dropCount)
    for (let i = 0; i < dropCount; i++) set(DROP_NAMES[i], drops [i].x / unit, drops [i].y / unit, drops [i].r / unit, drops [i].k / unit)
    const blob = m.blob
    set('uBlob', (blob?.x ?? 0) / unit, (blob?.y ?? 0) / unit, (blob?.hx ?? 0) / unit, (blob?.hy ?? 0) / unit)
    set('uBlobShape', (blob?.r ?? 0) / unit, (blob?.k ?? 0) / unit)
    set('uBlobNeck', (blob?.neck?.x ?? 0) / unit, (blob?.neck?.w ?? 0) / unit)
    set('uBlobFade', blob?.fade?.amount ?? 0, blob?.fade?.reach ?? 0.5)
    const mat = blob?.material
    set('uBlobMat', clamp(mat?.frost ?? 0), Math.max(0, mat?.blur ?? 0) / unit, Math.max(0.05, mat?.bendCurve ?? 1.6), 0.35 * Math.max(0.05, mat?.bendDepth ?? 1))
    set('uBlobLine', Math.max(0, mat?.borderWidth ?? 0) / unit, clamp(mat?.borderAlpha ?? 0), mat ? 1 : 0, clamp(mat?.borderShade ?? 1))
    // (Without a colour or a saturation of its own, the blob's glass has the body's.)
    const look = mat?.color ?? m.color
    set('uBlobLook', look[0], look[1], look[2], Math.max(0, mat?.saturation ?? m.tune?.saturation ?? 1))
    set('uBevel', Math.max(m.bevel, 2))
    const k = m.tune ?? {}
    set('uRim', 0.55 * m.strength * (k.rim ?? 1))
    set('uCaustic', 0.08 * m.strength * (k.caustic ?? 1))
    set('uInner', 0.1 * m.strength * (k.inner ?? 1))
    set('uTopRefl', 0.3 * m.strength * (k.reflection ?? 1))
    set('uTopBase', 0.02 * m.strength * (k.reflection ?? 1))
    set('uRimWidth', Math.max(0.05, k.rimWidth ?? 1))
    set('uFresnel', 0.02 * (k.fresnel ?? 1))
    // The band is as deep as a share of the glass's shorter half, and of its reach on glass taller than that.
    const reached = m.reflection ? clamp(m.reflection.height * MIRROR.reach, MIRROR.reachMin, Math.max(MIRROR.reachMin, MIRROR.reachMax)) : 0
    const deep = (Math.max(0.01, MIRROR.depth) * Math.max(1, Math.min(m.hx, m.hy, reached || Infinity))) / unit
    set('uMirror', clamp(MIRROR.line) * mirror, MIRROR.band * mirror, deep, clamp(MIRROR.dim))
    set('uSoft', (Math.max(0, MIRROR.soft) * reached) / unit)
    const shares = Math.max(MIRROR.near + MIRROR.mid + MIRROR.far, 1e-3)
    set('uSeen', MIRROR.near / shares, MIRROR.mid / shares, MIRROR.far / shares, Math.max(0, MIRROR.gain))
    // The far side of the rim light takes the surroundings' colour on clear glass only.
    set('uBounce', Math.max(0, MIRROR.bounce), clamp(MIRROR.tint) * clear)
    set('uFall', Math.max(0.05, MIRROR.fall))
    set('uUnder', Math.max(0, MIRROR.under), Math.max(MIRROR.under + 1e-3, MIRROR.underFull))
    set('uBendCurve', Math.max(0.05, k.bendCurve ?? 1.6))
    set('uEdgeBand', 0.35 * Math.max(0.05, k.bendDepth ?? 1))
    set('uSaturation', Math.max(0, k.saturation ?? 1))
    set('uFrostEdge', Math.max(0.05, k.frostEdge ?? 1))
    set('uShadow', m.shadow * m.strength)
    set('uShadowSoft', m.shadowSoftness)
    set('uShadowOffset', m.shadowOffset)
    set('uShadowFlush', m.shadowFlush ? 1 : 0)
    set('uSurface', ...m.surface)
    set('uColor', ...m.color)
    set('uEdgeClear', m.edgeClear)
    set('uBorder', ...(m.border ?? m.color))
    // Under an outline the border line is as much wider as the outline covers of it.
    const outlined = m.outline && m.outline.alpha > 0 ? Math.max(0, m.outline.width) : 0
    set('uBorderWidth', m.border ? (Math.max(0, m.borderWidth ?? 1) + outlined) / unit : 0)
    set('uOutline', ...(m.outline?.color ?? m.color), outlined ? clamp(m.outline .alpha) : 0)
    set('uOutlineWidth', outlined / unit)
    set('uBorderAlpha', clamp(m.borderAlpha ?? 1))
    const { aim, mix: lightMix } = aimOf(m)
    set('uLightDir', Math.cos(aim), Math.sin(aim))
    set('uLightMix', lightMix)
    const glow = m.glow ?? flashOf(v)
    set('uGlow', (glow?.x ?? 0) / unit, (glow?.y ?? 0) / unit, (glow?.r ?? 0) / unit, Math.max(0, glow?.amount ?? 0))
    set('uGlowHalo', glow?.halo ? (glow.halo.around === 'blob' && blob ? 2 : 1) : 0, clamp(glow?.halo?.amount ?? 0))
    set('uGlowBlob', clamp(glow?.blob ?? 1))
    // Pointer light: what the pointer is doing to this glass is worked out here, where the
    // glass's place on screen is fresh; the light itself is advanced once a frame (stepLight).
    let lit = lights.get(v)
    // A glass that continues another takes that one's light (see `lightOf`), measured from here.
    const shared = m.lightOf && m.lightOf !== v ? lights.get(m.lightOf) : undefined
    if (shared) {
      lit = { ...shared, x: shared.x + shared.sx - shared.bodyX - m.screenX, y: shared.y + shared.sy - m.screenY }
    } else if (LIGHT.on && m.pointerLight !== false) {
      if (!lit) {
        const host = hostOf(v)
        lit = { glow: { x: 0, v: 0 }, x: 0, y: 0, press: false, key: false, free: !!host && getComputedStyle(host).pointerEvents === 'none', sx: 0, sy: 0, hx: 0, hy: 0, bodyX: 0, blob: null, onBlob: false }
        lights.set(v, lit)
      }
      lit.sx = m.screenX + m.bodyX
      lit.sy = m.screenY
      lit.hx = m.hx
      lit.hy = m.hy
      lit.bodyX = m.bodyX
      lit.blob = blob ? { x: blob.x, y: blob.y, hx: blob.hx, hy: blob.hy } : null
      // A held pointer lights the glass it is on, or comes onto (a lens arriving under it), until it lets go.
      // The light stays at the point of the glass it began at: it does not follow the pointer.
      const press = lit.press || (beam.id !== -1 && under(v, lit) && innermost(v))
      if (press !== lit.press) {
        relit = true
        if (press) {
          lit.x = beam.x - m.screenX
          lit.y = beam.y - m.screenY
          lit.onBlob = onBlob(lit) && (Math.abs(beam.x - lit.sx) > lit.hx || Math.abs(beam.y - lit.sy) > lit.hy)
        }
      }
      lit.press = press
    }
    const light = lit ? shineOf(lit, m) : null
    if (light) set('uLight', light[0] / unit, light[1] / unit, light[2] / unit, light[3])
    else set('uLight', 0, 0, 1, 0)
    // The glass it melts into (COHESION), as its shader takes them (see uNear in FRAGMENT).
    const near = v.button === true && COHESION.on ? nears.get(v) : undefined
    const count = near ? Math.min(NEAR, near.length / NEAR_VALUES) : 0
    set('uNearCount', count)
    if (count) set('uNearFade', Math.max(0.01, COHESION.lightFade))
    for (let i = 0; i < count; i++) {
      const names = NEAR_NAMES[i]
      for (let j = 0; j < names.length; j++) {
        const at = i * NEAR_VALUES + j * 4
        set(names[j], near [at], near [at + 1], near [at + 2], near [at + 3])
      }
      set(NEAR_PAIR[i], near [i * NEAR_VALUES + NEAR_VALUES - 2], near [i * NEAR_VALUES + NEAR_VALUES - 1])
    }
    // The same layers and the same uniforms as the frame on the canvas: nothing to draw.
    if (fresh && on.sent.length === sent.length && sent.every((value, i) => value === on.sent[i])) return
    on.sent = sent.slice()
    // The shared GL canvas only grows; each view is drawn into its bottom-left corner.
    if (glCanvas.width < devW || glCanvas.height < devH) {
      glCanvas.width = Math.max(glCanvas.width, devW)
      glCanvas.height = Math.max(glCanvas.height, devH)
    }
    gl.viewport(0, 0, devW, devH)
    // What lies beneath, what rides on top and what surrounds the glass: the pictures taken on
    // this frame are uploaded, the others are the ones this view already has.
    gl.activeTexture(gl.TEXTURE0)
    if (p && directCanvas) p.held = upload(p.back, directCanvas, true, null)
    else if (p && layers) p.held = upload(p.back, layers.back.canvas, true, part)
    else gl.bindTexture(gl.TEXTURE_2D, p?.back.tex ?? blank.back)
    gl.activeTexture(gl.TEXTURE1)
    if (p && layers?.front && fronted) upload(p.front, layers.front.canvas, false)
    else gl.bindTexture(gl.TEXTURE_2D, (fronted && p?.front.tex) || blank.front)
    gl.activeTexture(gl.TEXTURE2)
    if (picture) upload(picture.pic, around.canvas, true)
    else gl.bindTexture(gl.TEXTURE_2D, (f && mirrored.get(v)?.pic.tex) || blank.back)
    send()
    // The frost's own pass (FROST_PASS): on large, softly frosted glass the frost is drawn first,
    // into a smaller picture that the glass then reads.
    const sigma = r && !blob?.material ? Math.max(0, r.blur ?? 0) * Math.min(1, Math.max(0.05, k.frostEdge ?? 1)) * dpr : 0
    const texel = sigma >= FROST_PASS.sigma && 4 * m.hx * m.hy * dpr * dpr >= FROST_PASS.area ? Math.min(FROST_PASS.most, Math.floor(sigma / FROST_PASS.texel)) : 0
    const fw = texel >= 2 ? Math.ceil(devW / texel) + 1 : 0
    const fh = texel >= 2 ? Math.ceil(devH / texel) + 1 : 0
    if (texel >= 2 && frostRoom(fw, fh)) {
      const sx = 1 / (texel * frostPic.w)
      const sy = 1 / (texel * frostPic.h)
      // The picture is not bound while it is drawn into.
      gl.activeTexture(gl.TEXTURE3)
      gl.bindTexture(gl.TEXTURE_2D, blank.front)
      gl.bindFramebuffer(gl.FRAMEBUFFER, frostPic.fbo)
      // Nothing of what it held is kept: a GPU that draws in tiles need not load it back.
      gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0])
      gl.viewport(0, 0, fw, fh)
      gl.uniform4f(frostPassAt, 1, texel, sx, sy)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, devW, devH)
      gl.bindTexture(gl.TEXTURE_2D, frostPic.tex)
      gl.uniform4f(frostPassAt, 2, texel, sx, sy)
      frostPassHeld = 2
    } else if (frostPassHeld) {
      gl.uniform4f(frostPassAt, 0, 1, 0, 0)
      frostPassHeld = 0
    }
    // Only where this frame is anything but empty (see `shownOf`): the rest of the canvas is cleared.
    const only = shownOf(m, dpr, devW, devH, count, !!glow?.halo)
    if (only) {
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(only.x, devH - only.y - only.h, only.w, only.h)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (only) {
      gl.disable(gl.SCISSOR_TEST)
      v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height)
      on.lastOnly = only
      v.ctx.drawImage(glCanvas, only.x, glCanvas.height - devH + only.y, only.w, only.h, only.x, only.y, only.w, only.h)
    } else {
      on.lastOnly = null
      v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height)
      v.ctx.drawImage(glCanvas, 0, glCanvas.height - devH, devW, devH, 0, 0, devW, devH)
    }
    v.drawn?.()
  }

  /** Motion handed over from outside (see `drive` on GlassEngine): stepped first on every frame, until it rests. */
  const drivers = new Set                         ()
  const stepDrivers = (dt        ) => {
    let moving = false
    for (const step of [...drivers]) {
      if (step(dt)) moving = true
      else drivers.delete(step)
    }
    return moving
  }
  // Without the engine (its context is lost) that motion goes on, on frames of its own: nothing
  // draws, but the hosts still have to get where they were going.
  let coasting = false
  let coastedAt = 0
  const coast = (now        ) => {
    const dt = coastedAt ? Math.min((now - coastedAt) / 1000, 1 / 30) : 1 / 60
    coastedAt = now
    coasting = stepDrivers(dt)
    if (coasting) requestAnimationFrame(coast)
    else coastedAt = 0
  }
  const startCoast = () => {
    if (coasting || !drivers.size) return
    coasting = true
    requestAnimationFrame(coast)
  }

  let raf = 0
  let last = 0
  const frame = (now        ) => {
    raf = 0
    if (dead) return
    const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60
    last = now
    const still = reduced.matches
    const target = pointer.active && !still ? 1 : 0
    const before = pointer.mix
    pointer.mix += (target - pointer.mix) * Math.min(1, dt * 6)
    if (Math.abs(pointer.mix - target) < 0.002) pointer.mix = target
    const relight = pointer.moved || pointer.mix !== before
    pointer.moved = false
    let running = pointer.mix !== target
    busy = ranLast || running
    // Motion from outside the engine first: the glass it moves is measured and drawn after it, on this frame.
    if (stepDrivers(dt)) running = busy = true
    // Buttons melt into each other (COHESION): they are drawn after the rest, once every one has
    // been measured, so each melts into the others as they are on this frame.
    const melting = COHESION.on
    if (!melting && nears.size) {
      for (const v of nears.keys()) {
        v.near = undefined
        v.dirty = true
      }
      nears.clear()
    }
    const due                                                         = []
    let regroup = meltsChanged
    meltsChanged = false
    for (const v of views) {
      const stepped = v.step(dt, still)
      // After the view's own springs: its `grow` is this frame's.
      const pulled = stepPull(v, dt, still)
      const moving = stepped || pulled
      // (Both lights of a press: what a surface takes, and a button's flash.)
      const lit = stepLight(v, dt, still)
      const flashing = stepFlash(v, dt, still)
      const glowing = lit || flashing
      if (moving || glowing) running = busy = true
      const melts = melting && v.button === true
      if (melts && v.visible !== shownButtons.has(v)) regroup = true
      if (!v.visible) continue
      const again = v.repaint === true
      if (moving || glowing || v.dirty || again || relight) {
        const refresh = v.dirty
        v.dirty = false
        v.repaint = false
        // Only the light moved: the layers are as they were, so they are not painted again.
        if (melts) due.push({ v, refresh, repaint: moving || refresh || again })
        else draw(v, refresh, moving || refresh || again)
      }
    }
    if (melting && (due.length || regroup)) {
      const lensOf = new Map                             ()
      for (const d of due) lensOf.set(d.v, d.v.lens(d.refresh))
      const { changed, regrouped } = cohere(lensOf)
      // A button whose neighbours moved is drawn again too; one that melts into other glass now (or
      // no longer) paints what lies behind it again, leaving that glass out (or taking it back in).
      for (const d of due) draw(d.v, d.refresh, d.repaint || regrouped.has(d.v), lensOf.get(d.v))
      for (const v of changed) if (v.visible && !due.some((d) => d.v === v)) draw(v, false, regrouped.has(v), lensOf.get(v))
    }
    // A view may have woken the engine during this frame (a popup that has just gone back in
    // does): the next frame is then already asked for, and asking again would start a second
    // loop beside this one, for as long as anything on the page moves.
    // A draw found the pointer on (or off) some glass: its light starts on the next frame.
    if (relit) running = true
    relit = false
    // Pictures of the surroundings that waited while something moved or was lit (or were taken
    // then, having waited as long as they may) are taken once all is still, at once: the glass
    // that takes one is drawn again on the next frame.
    if (running) for (const a of pictured) a.busy = true
    pictured.length = 0
    ranLast = running
    if (running) wake()
    else {
      if (!raf) last = 0
      let again = false
      for (const [v, a] of mirrored) {
        if (!a.busy) continue
        a.busy = false
        a.due = true
        a.at = 0
        v.repaint = true
        again = true
      }
      if (again) wake()
    }
  }
  const wake = () => {
    if (!raf && !dead) raf = requestAnimationFrame(frame)
  }
  const invalidateAll = () => {
    for (const v of views) v.dirty = true
    wake()
  }

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.active = true
      pointer.moved = true
      wake()
    },
    { passive: true },
  )
  document.documentElement.addEventListener('pointerleave', () => {
    pointer.active = false
    pointer.moved = true
    wake()
  })
  // Pull (PULL): a press holds the innermost glass under it that asks to be pulled, and it is
  // followed over the whole window until it lets go.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!PULL.on || e.button !== 0 || reduced.matches || !(e.target instanceof Node) || HANDED_ON.has(e)) return
      let held                   = null
      let heldHost                     = null
      for (const v of views) {
        const host = hostOf(v)
        if (v.pull !== true || !host || !host.contains(e.target) || host.matches(':disabled, [data-disabled], [aria-disabled="true"]')) continue
        if (pulls.get(v)?.by) return
        if (!heldHost || heldHost.contains(host)) {
          held = v
          heldHost = host
        }
      }
      if (!held || !heldHost) return
      const p = pulledOf(held)
      // The host's own translate is read while the pull's is off it.
      if (!p.moved) {
        const own = getComputedStyle(heldHost).translate
        p.own = !own || own === 'none' ? null : own.split(' ')
      }
      const at = restOf(heldHost, p)
      p.by = { id: e.pointerId, x: e.clientX, y: e.clientY, nowX: e.clientX, nowY: e.clientY, cx: at.x, cy: at.y, lastX: at.x, lastY: at.y, size: Math.max(heldHost.offsetWidth, heldHost.offsetHeight) }
      p.driftX = p.driftY = 0
      held.held = true
      wake()
    },
    { passive: true, capture: true },
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      for (const p of pulls.values()) {
        if (p.by?.id !== e.pointerId) continue
        p.by.nowX = e.clientX
        p.by.nowY = e.clientY
        wake()
      }
    },
    { passive: true, capture: true },
  )
  const unhold = (e              ) => {
    for (const [v, p] of pulls) {
      if (p.by?.id !== e.pointerId) continue
      letGo(v, p)
      wake()
    }
  }
  window.addEventListener('pointerup', unhold, { passive: true, capture: true })
  window.addEventListener('pointercancel', unhold, { passive: true, capture: true })
  // Pointer light (LIGHT): where the lighting pointer is, what it is over and whether it is held.
  // Which glass that lights is decided when each glass is drawn, so every change asks for a frame.
  const lightMoved = () => {
    pointer.moved = true
    wake()
  }
  window.addEventListener(
    'pointermove',
    (e) => {
      // Only the held pointer counts (a lens may come under it): one that moves over the page without pressing asks for nothing.
      if (!LIGHT.on || e.pointerId !== beam.id) return
      beam.x = e.clientX
      beam.y = e.clientY
      beam.over = e.target
      lightMoved()
    },
    { passive: true, capture: true },
  )
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!LIGHT.on || e.button !== 0 || HANDED_ON.has(e)) return
      beam.x = e.clientX
      beam.y = e.clientY
      beam.over = e.target
      beam.id = e.pointerId
      lightMoved()
    },
    { passive: true, capture: true },
  )
  const lift = (e              ) => {
    if (e.pointerId !== beam.id) return
    beam.id = -1
    for (const s of lights.values()) s.press = false
    lightMoved()
  }
  window.addEventListener('pointerup', lift, { passive: true, capture: true })
  window.addEventListener('pointercancel', lift, { passive: true, capture: true })
  // A button's flash (GLOW): a press lights the innermost button under it where it lands, and
  // holds it until that pointer lets go; Space or Enter lights the focused button's centre.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 || HANDED_ON.has(e) || !(e.target instanceof Node)) return
      // A choice pressed inside a surface lights that surface around it.
      const choice = e.target instanceof Element ? e.target.closest             (CHOICES) : null
      const chosen = choice && !choice.matches('[data-disabled], [aria-disabled="true"]') ? choice : null
      let hit                   = null
      let hitHost                     = null
      for (const v of views) {
        const host = hostOf(v)
        if (!host || host.matches(':disabled, [data-disabled], [aria-disabled="true"]')) continue
        if (v.button === true ? !(v.pressArea ?? host).contains(e.target) : !chosen || v.choices === false || !v.visible || !host.contains(chosen)) continue
        if (!hitHost || hitHost.contains(host)) {
          hit = v
          hitHost = host
        }
      }
      const f = hit && flash(hit, e.clientX, e.clientY, hit.button === true ? undefined : (chosen ?? undefined))
      if (f) f.by = e.pointerId
    },
    { passive: true, capture: true },
  )
  const unflash = (e              ) => {
    for (const f of flashes.values()) {
      if (f.by !== e.pointerId) continue
      f.by = -1
      wake()
    }
  }
  window.addEventListener('pointerup', unflash, { passive: true, capture: true })
  window.addEventListener('pointercancel', unflash, { passive: true, capture: true })
  const flashKey = (e               ) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    const down = e.type === 'keydown'
    if (down && e.repeat) return
    if (!down) {
      for (const f of flashes.values()) f.key = false
      return wake()
    }
    const focused = document.activeElement
    if (!focused) return
    // On a surface, the key chooses the focused choice: the light starts at its middle.
    const choice = focused.closest             (CHOICES)
    const chosen = choice && !choice.matches('[data-disabled], [aria-disabled="true"]') ? choice : null
    let surface                   = null
    let surfaceHost                     = null
    for (const v of views) {
      const host = hostOf(v)
      if (!host || host.matches(':disabled, [data-disabled], [aria-disabled="true"]')) continue
      if (v.button === true) {
        if (!focused.contains(v.canvas)) continue
        const f = flash(v)
        if (f) f.key = true
      } else if (chosen && v.choices !== false && v.visible && host.contains(chosen) && (!surfaceHost || surfaceHost.contains(host))) {
        surface = v
        surfaceHost = host
      }
    }
    if (surface && chosen) {
      const r = chosen.getBoundingClientRect()
      const f = flash(surface, r.left + r.width / 2, r.top + r.height / 2, chosen)
      if (f) f.key = true
    }
    wake()
  }
  window.addEventListener('keydown', flashKey, true)
  window.addEventListener('keyup', flashKey, true)
  window.addEventListener(
    'focusout',
    () => {
      for (const f of flashes.values()) f.key = false
      wake()
    },
    true,
  )
  // Space or Enter on the focused control lights the middle of its glass while the key is down.
  const key = (e               ) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    const down = e.type === 'keydown'
    if (down && (!LIGHT.on || e.repeat)) return
    const focused = document.activeElement
    for (const [v, s] of lights) {
      const held = down && !s.free && !!focused && focused.contains(v.canvas)
      if (held && !s.key && !s.press) {
        s.x = s.bodyX
        s.y = 0
      }
      s.key = held
    }
    wake()
  }
  window.addEventListener('keydown', key, true)
  window.addEventListener('keyup', key, true)
  window.addEventListener(
    'focusout',
    () => {
      for (const s of lights.values()) s.key = false
      wake()
    },
    true,
  )
  // Theme switches (class="dark", data-theme, color-scheme) re-read every colour.
  new MutationObserver(invalidateAll).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style'],
  })
  new MutationObserver(invalidateAll).observe(document.body, { attributes: true, attributeFilter: ['data-theme'], subtree: true })
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', invalidateAll)
  // A radial bend scales with the viewport.
  window.addEventListener('resize', invalidateAll, { passive: true })
  glCanvas.addEventListener('webglcontextlost', (ev) => {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault()
    dead = true
    for (const v of Array.from(views)) {
      v.lost()
      v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height)
    }
    // No frame comes after this: the hosts get back what the engine wrote on them.
    for (const [v, p] of pulls) {
      const host = hostOf(v)
      v.held = false
      if (host && p.moved) host.style.translate = ''
      if (host && p.scaled) host.style.scale = ''
    }
    pulls.clear()
    startCoast()
    engine = undefined
    try { window.dispatchEvent(new CustomEvent('xtj:glass-context-lost')) } catch (_) {}
  })
  glCanvas.addEventListener('webglcontextrestored', () => {
    try { window.dispatchEvent(new CustomEvent('xtj:glass-context-restored')) } catch (_) {}
  })

  return {
    add: (v) => {
      views.add(v)
      meltsChanged = true
      wake()
    },
    remove: (v) => {
      views.delete(v)
      lights.delete(v)
      flashes.delete(v)
      // The glass that melted into it lets go.
      if (v.button === true) {
        meltsChanged = true
        wake()
      }
      nears.delete(v)
      shownButtons.delete(v)
      v.near = undefined
      const pulled = pulls.get(v)
      if (pulled) {
        pulls.delete(v)
        v.held = false
        const host = hostOf(v)
        if (host && pulled.moved) host.style.translate = ''
        if (host && pulled.scaled) host.style.scale = ''
      }
      const a = mirrored.get(v)
      if (a) {
        mirrored.delete(v)
        clearTimeout(a.timer)
        gl.deleteTexture(a.pic.tex)
      }
      const p = painted.get(v)
      if (!p) return
      painted.delete(v)
      gl.deleteTexture(p.back.tex)
      gl.deleteTexture(p.front.tex)
    },
    wake,
    light: (v, how) => {
      // (Not asked whether it takes presses: a button that has just finished its action takes none, and is the one this is for.)
      if (v.button === true || how?.press) flash(v, undefined, undefined, undefined, how?.on, how?.press === true && v.button !== true, how?.brief)
      else flash(v, undefined, undefined, how?.on ?? hostOf(v) ?? undefined, undefined, false, how?.brief)
    },
    lit: (v) => (flashes.get(v)?.glow.x ?? 0) > 0.004 || (lights.get(v)?.glow.x ?? 0) > 0.004,
    drive: (step) => {
      drivers.add(step)
      if (dead) startCoast()
      else wake()
      return () => void drivers.delete(step)
    },
    resolveColor,
    maxTexSize,
  }
}

let engine                                

/** The shared engine (created on first use, client only). `null` = no WebGL2: use the CSS look. */
function getGlassEngine()                     {
  if (typeof window === 'undefined') return null
  if (engine === undefined) engine = createEngine()
  return engine
}

    return { getGlassEngine: getGlassEngine, SPRINGS: SPRINGS, DESIGN_HEIGHT: DESIGN_HEIGHT, stepSpring: stepSpring, lerp: lerp, clamp: clamp, surfaceColorOf: surfaceColorOf, HANDED_ON: HANDED_ON, LIGHT: LIGHT };
  })();
  var __snapshot = (function () {
// dom-snapshot — paints a DOM subtree into a Canvas2D context at its on-screen position.
//
// A WebGL lens cannot read the page's pixels, so glass that bends the page needs the
// page as a texture. This paints a good-enough picture of it: backgrounds (colours,
// gradients and images, with their size, position and repeat), rounded borders, text,
// inline SVG icons, canvases, images and video (with object-fit) and backdrop blur.
// Siblings are painted in CSS order: negative z-index, content, positioned, positive z-index.
// It is not a browser renderer: no shadows, conic gradients, masks, rotation or
// ::before/::after. An image from another origin is requested again with CORS; if its
// server does not allow that it is left out, because a canvas such an image has touched
// can never become a WebGL texture. Used by `material="clear"` glass, by GlassBadge and,
// through `drawAround`, for what every rim mirrors of the page around it.
//
// COPY THIS FILE VERBATIM. MIT — https://github.com/bilalgursen/liquid-glass

                                                         
                                                                       

const isVisibleColor = (color        ) =>
  !!color && color !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(color) && !/\/\s*0\)$/.test(color)

/** Splits on a separator that is not inside parentheses: "a(1, 2), b" → ["a(1, 2)", "b"]. */
function splitTop(text        , separator        ) {
  const parts           = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts.map((part) => part.trim()).filter(Boolean)
}

/** "40%" or "12px" of a span. */
const lengthOf = (token        , span        ) => (token.endsWith('%') ? (span * parseFloat(token)) / 100 : parseFloat(token) || 0)

/** One axis of a CSS position ("25%", "12px", "right", "calc(100% - 8px)") inside `free` px of room. */
function along(token                    , free        ) {
  if (!token) return free / 2
  const calc = /^calc\(([-\d.]+)% ([+-]) ([\d.]+)px\)$/.exec(token)
  if (calc) return (free * Number(calc[1])) / 100 + (calc[2] === '-' ? -1 : 1) * Number(calc[3])
  if (/^-?[\d.]/.test(token)) return lengthOf(token, free)
  return token === 'left' || token === 'top' ? 0 : token === 'right' || token === 'bottom' ? free : free / 2
}

/** `background-position`, `object-position` and a gradient's `at …` as an offset into the free room. */
function placeOf(position        , freeX        , freeY        )                   {
  let [a, b, c, d] = splitTop(position, ' ')
  // "right 10px bottom 20px": offsets measured from the named edges.
  if (d) return [a === 'right' ? freeX - along(b, freeX) : along(b, freeX), c === 'bottom' ? freeY - along(d, freeY) : along(d, freeY)]
  if (a === 'top' || a === 'bottom' || b === 'left' || b === 'right') [a, b] = [b, a]
  return [along(a, freeX), along(b, freeY)]
}

// ── Sources: loading, and keeping the canvas readable ────────────────────────

const verdicts = new WeakMap                                        ()

/**
 * Is this source safe to draw? One image without CORS (or an SVG, in some browsers)
 * taints the whole canvas and WebGL can then no longer read it, so each source is
 * tried once on a 1×1 canvas first. `key` is whatever makes it a different picture.
 */
function isClean(source          , key = '') {
  const known = verdicts.get(source)
  if (known && known.key === key) return known.ok
  let ok = false
  try {
    const probe = document.createElement('canvas')
    probe.width = probe.height = 1
    const ctx = probe.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.drawImage(source, 0, 0, 1, 1)
      ctx.getImageData(0, 0, 1, 1)
      ok = true
    }
  } catch {
    // SecurityError: another origin without CORS. InvalidStateError: a broken image.
  }
  verdicts.set(source, { key, ok })
  return ok
}

const waiting = new WeakMap                                   ()

/** True once the image can be drawn. Until then `onStale` is called when it arrives. */
function isLoaded(image                  , onStale             ) {
  if (image.complete) return image.naturalWidth > 0
  if (!onStale) return false
  let callbacks = waiting.get(image)
  if (!callbacks) {
    const pending = (callbacks = new Set())
    waiting.set(image, pending)
    image.addEventListener(
      'load',
      () => {
        waiting.delete(image)
        pending.forEach((notify) => notify())
      },
      { once: true },
    )
  }
  callbacks.add(onStale)
  return false
}

const isSameOrigin = (src        ) => {
  try {
    const url = new URL(src, location.href)
    return url.protocol === 'data:' || url.protocol === 'blob:' || url.origin === location.origin
  } catch {
    return false
  }
}

const copies = new Map                          ()

/** Our own copy of an image by URL: a CSS background, or an <img> the page loaded without CORS. */
function imageCopy(src        ) {
  let image = copies.get(src)
  if (!image) {
    if (copies.size > 200) copies.clear()
    image = new Image()
    if (!isSameOrigin(src)) image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.src = src
    copies.set(src, image)
  }
  return image
}

/** Draws an image or a video frame into its box the way `object-fit` and `object-position` place it. */
function drawFitted(ctx                          , source          , sw        , sh        , box     , radius        , style                     ) {
  const fit = style.objectFit
  let w = box.w
  let h = box.h
  if (fit !== 'fill') {
    const contain = Math.min(box.w / sw, box.h / sh)
    const k = fit === 'cover' ? Math.max(box.w / sw, box.h / sh) : fit === 'none' ? 1 : fit === 'scale-down' ? Math.min(1, contain) : contain
    w = sw * k
    h = sh * k
  }
  const [ox, oy] = placeOf(style.objectPosition, box.w - w, box.h - h)
  const clips = radius > 0 || w > box.w + 0.5 || h > box.h + 0.5
  if (clips) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(box.x, box.y, box.w, box.h, radius)
    ctx.clip()
  }
  ctx.drawImage(source, box.x + ox, box.y + oy, w, h)
  if (clips) ctx.restore()
}

const svgCache = new WeakMap                                                   ()
/** Set when this browser treats an SVG image as unreadable: icons are then left out. */
let svgTaints = false

/**
 * Draws an inline SVG as an image. Colours that come from classes are inlined first.
 * Built once per element and rebuilt when the colour, the cache key or the size
 * changes, so an animated SVG keeps its first frame instead of rebuilding every call.
 */
function drawSvg(ctx                          , svg               , color        , box     , onStale                          , cacheKey        ) {
  if (svgTaints) return
  const key = `${color}|${cacheKey}|${Math.round(box.w)}x${Math.round(box.h)}`
  let entry = svgCache.get(svg)
  if (!entry || entry.key !== key) {
    const clone = svg.cloneNode(true)                 
    const originals = [svg, ...svg.querySelectorAll('*')]
    const clones = [clone, ...clone.querySelectorAll('*')]
    originals.forEach((original, i) => {
      const style = getComputedStyle(original)
      const target = clones[i]              
      target.removeAttribute('class')
      target.style.fill = style.fill
      target.style.stroke = style.stroke
      target.style.animation = 'none'
    })
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.setAttribute('width', String(box.w))
    clone.setAttribute('height', String(box.h))
    clone.style.color = color
    const image = new Image()
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`
    entry = { key, image }
    svgCache.set(svg, entry)
  }
  if (!isLoaded(entry.image, onStale)) return
  if (isClean(entry.image)) ctx.drawImage(entry.image, box.x, box.y, box.w, box.h)
  else svgTaints = true
}

// ── Backgrounds: gradients and images ────────────────────────────────────────

                                                             
               
                                                                                        
                                                                                                                      
                                                              

function parseStops(args          , currentColor        )                {
  const stops         = []
  for (const arg of args) {
    const tokens = splitTop(arg, ' ')
    const positions           = []
    while (tokens.length && /^-?[\d.]+(%|px)$/.test(tokens[tokens.length - 1])) positions.unshift(tokens.pop()          )
    if (!tokens.length) continue // a colour hint (a position alone) is skipped
    const color = tokens.join(' ').replace(/currentcolor/gi, currentColor)
    if (!positions.length) stops.push({ color, at: null, px: false })
    for (const position of positions) stops.push({ color, at: parseFloat(position), px: position.endsWith('px') })
  }
  return stops.length > 1 ? stops : null
}

/** One layer of a computed `background-image`; null for what is not supported (conic gradients, image-set…). */
function parseImage(text        , currentColor        )                         {
  const url = /^url\((['"]?)(.*)\1\)$/.exec(text)
  if (url) return { kind: 'url', src: url[2] }
  const gradient = /^(repeating-)?(linear|radial)-gradient\(([\s\S]*)\)$/.exec(text)
  if (!gradient) return null
  const repeating = !!gradient[1]
  const args = splitTop(gradient[3], ',')
  // The first argument is the direction or the shape, unless it is already a colour.
  // "in oklab" (the interpolation space) is dropped: canvas always blends in sRGB.
  const first = args[0] ?? ''
  const head = first.replace(/\bin\s+[\w-]+(\s+\w+\s+hue)?/i, '').trim()
  const spaceOnly = head === '' && first !== ''
  if (gradient[2] === 'linear') {
    let angle = Math.PI
    let corner = ''
    let isDirection = spaceOnly
    if (/^to\s/.test(head)) {
      const v = /top/.test(head) ? 't' : /bottom/.test(head) ? 'b' : ''
      const hz = /left/.test(head) ? 'l' : /right/.test(head) ? 'r' : ''
      if (v && hz) corner = v + hz
      else angle = ({ t: 0, r: Math.PI / 2, b: Math.PI, l: Math.PI * 1.5 }                          )[v || hz] ?? Math.PI
      isDirection = true
    } else if (/^-?[\d.]+(deg|grad|rad|turn)$/.test(head)) {
      const n = parseFloat(head)
      angle = head.endsWith('turn') ? n * Math.PI * 2 : head.endsWith('grad') ? (n * Math.PI) / 200 : head.endsWith('rad') ? n : (n * Math.PI) / 180
      isDirection = true
    }
    const stops = parseStops(isDirection ? args.slice(1) : args, currentColor)
    return stops && { kind: 'linear', repeating, stops, angle, corner }
  }
  const isShape = spaceOnly || /^(circle|ellipse|closest-|farthest-|at\s|-?[\d.]+(px|%))/.test(head)
  const [shape = '', at = 'center'] = isShape ? head.split(/\s*\bat\s+/) : []
  const size = shape.match(/-?[\d.]+(px|%)/g) ?? []
  const stops = parseStops(isShape ? args.slice(1) : args, currentColor)
  return (
    stops && {
      kind: 'radial',
      repeating,
      stops,
      circle: /circle/.test(shape) || size.length === 1,
      extent: /(closest|farthest)-(side|corner)/.exec(shape)?.[0] ?? 'farthest-corner',
      size,
      at,
    }
  )
}

const parsed = new Map                                    ()

function imagesOf(style                     ) {
  const value = style.backgroundImage
  const key = /currentcolor/i.test(value) ? `${value}|${style.color}` : value
  let images = parsed.get(key)
  if (!images) {
    if (parsed.size > 300) parsed.clear()
    images = splitTop(value, ',').map((image) => parseImage(image, style.color))
    parsed.set(key, images)
  }
  return images
}

/** A stop's colour at zero alpha. CSS fades in premultiplied colour, canvas does not, so "transparent" has to keep the hue next to it. */
function clearOf(color        ) {
  const legacy = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(color)
  if (legacy) return `rgba(${legacy[1]}, ${legacy[2]}, ${legacy[3]}, 0)`
  const modern = /^([a-z-]+\([^/)]+?)\s*(\/[^)]*)?\)$/.exec(color)
  return modern ? `${modern[1]} / 0)` : color
}

/**
 * Resolves stop positions along a gradient line `length` px long. Returns the part of
 * the line the stops span (`from`..`to`, as fractions of it) and each stop inside that
 * part (0..1). `reach`: how far along the line the box extends (repeats cover it).
 */
function rampOf(stops        , length        , repeating         , reach = 1) {
  const at = stops.map((stop) => (stop.at === null ? null : stop.px ? stop.at / Math.max(length, 1e-6) : stop.at / 100))
  if (at[0] === null) at[0] = 0
  if (at[at.length - 1] === null) at[at.length - 1] = 1
  for (let i = 1; i < at.length; i++) {
    if (at[i] === null) {
      // Stops without a position are spread evenly between their neighbours.
      let j = i
      while (at[j] === null) j++
      const a = at[i - 1]          
      const b = Math.max(at[j]          , a)
      for (let k = i; k < j; k++) at[k] = a + ((b - a) * (k - i + 1)) / (j - i + 1)
    }
    at[i] = Math.max(at[i]          , at[i - 1]          )
  }
  let list                     = []
  stops.forEach((stop, i) => {
    const p = at[i]          
    const before = stops[i - 1]
    const after = stops[i + 1]
    // A transparent stop becomes its neighbours' colours at zero alpha (see clearOf).
    const fades = !isVisibleColor(stop.color)
    const fromBefore = fades && !!before && isVisibleColor(before.color)
    const toAfter = fades && !!after && isVisibleColor(after.color)
    if (fromBefore) list.push([p, clearOf(before.color)])
    if (toAfter) list.push([p, clearOf(after.color)])
    if (!fromBefore && !toAfter) list.push([p, stop.color])
  })
  let from = list[0][0]
  let to = list[list.length - 1][0]
  const period = to - from
  if (repeating && period > 1e-4) {
    const first = Math.floor(-from / period)
    const count = Math.ceil((reach - from) / period) - first
    if (count > 200) return null
    const one = list
    list = []
    for (let k = first; k < first + count; k++) for (const [p, color] of one) list.push([p + k * period, color])
    from += first * period
    to = from + count * period
  }
  // Stops that all share one position are a hard edge: keep the line a hair long, or canvas paints nothing.
  const span = Math.max(to - from, 0.02 / Math.max(length, 1e-6))
  return { from, to: from + span, stops: list.map(([p, color])                   => [Math.min(1, Math.max(0, (p - from) / span)), color]) }
}

/** Fills (0, 0, w, h) with a CSS gradient. */
function fillGradient(ctx                          , gradient          , w        , h        ) {
  if (gradient.kind === 'linear') {
    let angle = gradient.angle
    if (gradient.corner) {
      // "to top right": the line that puts the two neighbouring corners on the 50 % mark.
      const base = Math.atan2(h, w)
      angle = ({ tr: base, br: Math.PI - base, bl: Math.PI + base, tl: -base }                          )[gradient.corner] ?? base
    }
    const sin = Math.sin(angle)
    const cos = Math.cos(angle)
    const length = Math.abs(w * sin) + Math.abs(h * cos)
    const ramp = rampOf(gradient.stops, length, gradient.repeating)
    if (!ramp) return
    // The gradient line runs through the centre of the box.
    const x = (t        ) => w / 2 + sin * length * (t - 0.5)
    const y = (t        ) => h / 2 - cos * length * (t - 0.5)
    const fill = ctx.createLinearGradient(x(ramp.from), y(ramp.from), x(ramp.to), y(ramp.to))
    for (const [p, color] of ramp.stops) fill.addColorStop(p, color)
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, w, h)
    return
  }
  const [cx, cy] = placeOf(gradient.at, w, h)
  const dx = [Math.abs(cx), Math.abs(w - cx)]
  const dy = [Math.abs(cy), Math.abs(h - cy)]
  const pick = gradient.extent.startsWith('closest') ? Math.min : Math.max
  let rx = pick(...dx)
  let ry = pick(...dy)
  if (gradient.size.length) {
    rx = lengthOf(gradient.size[0], w)
    ry = gradient.size[1] ? lengthOf(gradient.size[1], h) : rx
  } else if (gradient.circle) rx = ry = gradient.extent.endsWith('corner') ? Math.hypot(rx, ry) : pick(rx, ry)
  else if (gradient.extent.endsWith('corner')) {
    rx *= Math.SQRT2
    ry *= Math.SQRT2
  }
  if (rx < 0.01 || ry < 0.01) return
  const ramp = rampOf(gradient.stops, rx, gradient.repeating, Math.hypot(Math.max(...dx) / rx, Math.max(...dy) / ry))
  if (!ramp) return
  const inner = Math.max(0, rx * ramp.from)
  const fill = ctx.createRadialGradient(0, 0, inner, 0, 0, Math.max(rx * ramp.to, inner + 1e-3))
  for (const [p, color] of ramp.stops) fill.addColorStop(p, color)
  // An ellipse is a circle squeezed along y.
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, ry / rx)
  ctx.fillStyle = fill
  ctx.fillRect(-cx, (-cy * rx) / ry, w, (h * rx) / ry)
  ctx.restore()
}

/**
 * Paints an element's `background-image` layers. `area` is the box they are sized and
 * positioned in, `bounds` the part of it worth painting. The caller has clipped to the box.
 */
function paintBackgrounds(ctx                          , style                     , area     , bounds     , onStale             ) {
  const images = imagesOf(style)
  const sizes = splitTop(style.backgroundSize, ',')
  const positions = splitTop(style.backgroundPosition, ',')
  const repeats = splitTop(style.backgroundRepeat, ',')
  // The first layer is the top one: paint from the last.
  for (let n = images.length - 1; n >= 0; n--) {
    const image = images[n]
    if (!image) continue
    let source                          = null
    let tw = area.w
    let th = area.h
    if (image.kind === 'url') {
      source = imageCopy(image.src)
      if (!isLoaded(source, onStale) || !isClean(source)) continue
      tw = source.naturalWidth
      th = source.naturalHeight
    }
    // Tile size: gradients have no size of their own and fill the area.
    const size = sizes[n % sizes.length] ?? 'auto'
    if (size === 'cover' || size === 'contain') {
      const k = (size === 'cover' ? Math.max : Math.min)(area.w / tw, area.h / th)
      tw *= k
      th *= k
    } else {
      const [sw = 'auto', sh = 'auto'] = splitTop(size, ' ')
      const ratio = tw / th
      if (sw !== 'auto') tw = lengthOf(sw, area.w)
      if (sh !== 'auto') th = lengthOf(sh, area.h)
      if (source && sw !== 'auto' && sh === 'auto') th = tw / ratio
      if (source && sw === 'auto' && sh !== 'auto') tw = th * ratio
    }
    if (!(tw >= 0.5 && th >= 0.5)) continue
    const [ox, oy] = placeOf(positions[n % positions.length] ?? '0% 0%', area.w - tw, area.h - th)
    const repeat = repeats[n % repeats.length] ?? 'repeat'
    const [repeatX, repeatY = repeatX] = repeat.split(' ')
    const tilesX = repeat !== 'repeat-y' && repeatX !== 'no-repeat'
    const tilesY = repeat !== 'repeat-x' && repeatY !== 'no-repeat'
    // Only the tiles that reach the visible part.
    const x0 = area.x + ox
    const y0 = area.y + oy
    const i0 = tilesX ? Math.floor((bounds.x - x0) / tw) : 0
    const i1 = tilesX ? Math.floor((bounds.x + bounds.w - x0 - 0.01) / tw) : 0
    const j0 = tilesY ? Math.floor((bounds.y - y0) / th) : 0
    const j1 = tilesY ? Math.floor((bounds.y + bounds.h - y0 - 0.01) / th) : 0
    // A very fine pattern blurs to nothing under glass: not worth hundreds of tiles.
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) continue
    try {
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          ctx.save()
          ctx.translate(x0 + i * tw, y0 + j * th)
          if (source) ctx.drawImage(source, 0, 0, tw, th)
          else fillGradient(ctx, image            , tw, th)
          ctx.restore()
        }
      }
    } catch {
      // A colour this browser's canvas cannot parse: the layer is left out
      // (the gradient is built before anything else is saved, so one restore is owed).
      ctx.restore()
    }
  }
}

// ── Text and backdrop blur ───────────────────────────────────────────────────

/** Draws one text node line by line, where the page laid it out and in its own font. */
function drawText(
  ctx                          ,
  node      ,
  style                     ,
  originX        ,
  originY        ,
  lang                    ,
  isVisible                            ,
  range       ,
) {
  const raw = node.textContent ?? ''
  let text = raw.replace(/\s+/g, ' ').trim()
  if (!text) return
  range.selectNodeContents(node)
  const lines = [...range.getClientRects()].filter((rect) => rect.width > 0.5)
  // No line of it shows: its font is not set up and nothing is measured.
  if (!lines.some(isVisible)) return
  // The page shows the transformed text. Upper and lower case follow the page's
  // language (Turkish i → İ); browsers capitalise without it.
  const transform = style.textTransform
  if (transform === 'uppercase') text = text.toLocaleUpperCase(lang)
  else if (transform === 'lowercase') text = text.toLocaleLowerCase(lang)
  else if (transform === 'capitalize') text = text.replace(/(^|\s)(\S)/g, (_, gap        , letter        ) => gap + letter.toUpperCase())
  const rtl = style.direction === 'rtl'
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  if ('letterSpacing' in ctx) ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textAlign = 'left'
  ctx.fillStyle = style.color
  ctx.textBaseline = 'alphabetic'
  const metrics = ctx.measureText('Hgİş')
  const ascent = metrics.fontBoundingBoxAscent
  const descent = metrics.fontBoundingBoxDescent
  const space = ctx.measureText(' ').width
  // Fill each line with as many words as fit (a single line takes them all).
  const words = text.split(' ')
  let next = 0
  let wordOff = 0
  lines.forEach((rect, i) => {
    let line = ''
    if (i === lines.length - 1) {
      if (next < words.length) {
        const firstPart = wordOff ? words[next].slice(wordOff) : words[next]
        line = next + 1 < words.length ? `${firstPart} ${words.slice(next + 1).join(' ')}` : firstPart
        next = words.length
        wordOff = 0
      }
    } else {
      while (next < words.length) {
        const token = wordOff ? words[next].slice(wordOff) : words[next]
        const candidate = line ? `${line} ${token}` : token
        if (ctx.measureText(candidate).width <= rect.width + 1) {
          line = candidate
          next++
          wordOff = 0
        } else if (line) {
          break
        } else {
          // Single token wider than the line box (e.g. CJK text without spaces or long URL):
          // split by code-point width so lines 2..N render properly in the glass snapshot.
          const chars = Array.from(token)
          let lo = 1
          let hi = chars.length
          while (lo < hi) {
            const mid = (lo + hi + 1) >> 1
            if (ctx.measureText(chars.slice(0, mid).join('')).width <= rect.width + 1) lo = mid
            else hi = mid - 1
          }
          line = chars.slice(0, lo).join('')
          wordOff += line.length
          if (wordOff >= words[next].length) { next++; wordOff = 0 }
          break
        }
      }
    }
    if (!line || !isVisible(rect)) return
    // A leading space takes room only after an inline neighbour (not at the start of a
    // block): then the line box is wider than its words, and the text starts further in.
    const lead = i === 0 && !rtl && /^\s/.test(raw) && rect.width - ctx.measureText(line).width > space * 0.5 ? space : 0
    const baseline = rect.top - originY + (rect.height - (ascent + descent)) / 2 + ascent
    ctx.fillText(line, rect.left - originX + lead, baseline)
  })
}

let scratch                               

/**
 * Blurs a box of the canvas in place (the counterpart of `backdrop-filter: blur()`).
 * Like CSS, only what is inside the box is blurred and its edge pixels repeat outwards,
 * so content next to a frosted bar does not bleed into it.
 */
function blurBackdrop(ctx                          , box     , radius        , blurPx        ) {
  const matrix = ctx.getTransform()
  const scale = matrix.a
  // (A context may be scaled a hair differently each way: the engine fits a small picture to its canvas.)
  const scaleY = matrix.d
  const left = Math.max(0, Math.floor(box.x * scale + matrix.e))
  const top = Math.max(0, Math.floor(box.y * scaleY + matrix.f))
  const w = Math.min(ctx.canvas.width, Math.ceil((box.x + box.w) * scale + matrix.e)) - left
  const h = Math.min(ctx.canvas.height, Math.ceil((box.y + box.h) * scaleY + matrix.f)) - top
  if (w < 1 || h < 1) return
  const pad = Math.ceil(blurPx * scale * 3)
  scratch ??= document.createElement('canvas')
  scratch.width = w + 2 * pad
  scratch.height = h + 2 * pad
  const copy = scratch.getContext('2d')
  if (!copy) return
  copy.imageSmoothingEnabled = false
  copy.drawImage(ctx.canvas, left, top, w, h, pad, pad, w, h)
  copy.drawImage(scratch, pad, pad, 1, h, 0, pad, pad, h)
  copy.drawImage(scratch, pad + w - 1, pad, 1, h, pad + w, pad, pad, h)
  copy.drawImage(scratch, 0, pad, w + 2 * pad, 1, 0, 0, w + 2 * pad, pad)
  copy.drawImage(scratch, 0, pad + h - 1, w + 2 * pad, 1, 0, pad + h, w + 2 * pad, pad)
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(box.x, box.y, box.w, box.h, radius)
  ctx.clip()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.clearRect(left, top, w, h)
  ctx.filter = `blur(${blurPx * scale}px)`
  ctx.drawImage(scratch, left - pad, top - pad)
  ctx.restore()
}

// ── The walk ─────────────────────────────────────────────────────────────────

/**
 * Where a child paints among its siblings (CSS 2.1 appendix E, per parent):
 * 0 negative z-index, 1 content in the flow, 2 positioned and stacking boxes, 3 positive z-index.
 */
function layerOf(style                     , inFlexOrGrid         )                             {
  const positioned = style.position !== 'static'
  const z = (positioned || inFlexOrGrid) && style.zIndex !== 'auto' ? parseInt(style.zIndex, 10) || 0 : 0
  if (z) return [z < 0 ? 0 : 3, z]
  const stacks =
    positioned ||
    style.opacity !== '1' ||
    style.transform !== 'none' ||
    style.filter !== 'none' ||
    style.isolation === 'isolate' ||
    (style.backdropFilter || 'none') !== 'none'
  return [stacks ? 2 : 1, 0]
}

                                  
     
                                                                      
                                                                             
     
                                       
                                                                          
                                                                       
     
                                                                                                  
                                                                                                   
                                                                                                   
     
                                                                         
                                                                      
                                      
                                                                                  
                      
                                                                                            
                   
     
                                                                                                  
                                                                                                    
                                                                                                                   
     
                                                                 
 

/**
 * Paints `root` and everything inside it into `ctx`. The context must already be
 * scaled so that one unit is one CSS px. Boxes that clip their overflow clip their
 * children; fixed and sticky elements are painted last, on top.
 */
/** A computed `clip-path` of the `inset()` or `path()` kind as a canvas path; anything else is not clipped. */
function clipShape(value        , box     )                {
  if (!value || value === 'none') return null
  const path = /^path\((?:[a-z-]+\s*,\s*)?["'](.*)["']\)$/s.exec(value)
  if (path) {
    const shape = new Path2D()
    shape.addPath(new Path2D(path[1]), new DOMMatrix().translate(box.x, box.y))
    return shape
  }
  const inset = /^inset\((.*)\)$/s.exec(value)
  if (!inset) return null
  const [sides, round = ''] = inset[1].split(/\s+round\s+/)
  const length = (token        , of        ) => (token.endsWith('%') ? (parseFloat(token) / 100) * of : parseFloat(token) || 0)
  const t = sides.trim().split(/\s+/)
  const top = length(t[0], box.h)
  const right = length(t[1] ?? t[0], box.w)
  const bottom = length(t[2] ?? t[0], box.h)
  const left = length(t[3] ?? t[1] ?? t[0], box.w)
  const w = Math.max(0, box.w - left - right)
  const h = Math.max(0, box.h - top - bottom)
  const shape = new Path2D()
  shape.roundRect(box.x + left, box.y + top, w, h, Math.min(round ? length(round.trim().split(/\s+/)[0], Math.min(w, h)) : 0, w / 2, h / 2))
  return shape
}

/** Screen-reader-only text (a 1 px square) and empty boxes: never painted. */
const isEmpty = (rect         ) => rect.width <= 0 || rect.height <= 0 || (rect.width <= 1 && rect.height <= 1)

let locale                                                    
/** The page's language as a locale, worked out once for each value of `lang`. */
function localeOf(lang        ) {
  if (locale?.of === lang) return locale.is
  let is                    
  try {
    is = Intl.getCanonicalLocales(lang)[0]
  } catch {
    // Not a language tag: the default locale's rules apply.
  }
  locale = { of: lang, is }
  return is
}

function drawDom(ctx                          , root         , options                    ) {
  const { origin, region, pinnedIn, skip, onStale, cacheKey = document.documentElement.className, found, noClip } = options
  const originX = origin.left
  const originY = origin.top
  const deferred                                          = []
  const intersects = (rect         ) =>
    !region || (rect.right > region.left && rect.left < region.right && rect.bottom > region.top && rect.top < region.bottom)
  const lang = localeOf(document.documentElement.lang)
  const range = document.createRange()

  const walk = (element         , parentOpacity        , isDeferred = false, style = getComputedStyle(element), measured          ) => {
    if (skip?.(element)) return
    if (style.display === 'none' || style.visibility === 'hidden') return
    const pendingRevealImg = element instanceof HTMLImageElement && element.getAttribute('data-xtj-reveal') === 'pending' && element.complete && element.naturalWidth > 0
    const opacity = pendingRevealImg ? parentOpacity : (parentOpacity * Number(style.opacity))
    if (opacity < 0.01) return
    if (!isDeferred && element !== root && (style.position === 'fixed' || style.position === 'sticky')) {
      deferred.push({ element, opacity: parentOpacity })
      found?.pinned.push(element)
      return
    }
    const drawChildren = () => {
      const inFlexOrGrid = /flex|grid/.test(style.display)
      const children                                                                                                          = []
      for (const node of element.childNodes) {
        if (!(node instanceof Element)) {
          children.push({ node, childStyle: null, layer: 1, z: 0 })
          continue
        }
        if (skip?.(node)) continue
        const childStyle = getComputedStyle(node)
        // Most siblings on the way down to the region lie outside it, and nothing of such a box is
        // painted (see `walk`): it is left out here, before its place among its siblings is worked
        // out, which takes most of what is read of an element. Kept whatever its box: an element
        // pinned to the viewport (it is met again at the end, and reported in `found`) and one
        // without a box of its own (`display: contents`).
        let rect                     
        if (childStyle.position !== 'fixed' && childStyle.position !== 'sticky' && childStyle.display !== 'contents') {
          rect = node.getBoundingClientRect()
          if (isEmpty(rect) || !intersects(rect)) continue
        }
        const [layer, z] = layerOf(childStyle, inFlexOrGrid)
        children.push({ node, childStyle, layer, z, rect })
      }
      // The sort is stable: within a layer, document order.
      children.sort((a, b) => a.layer - b.layer || a.z - b.z)
      for (const { node, childStyle, rect } of children) {
        if (childStyle) walk(node           , opacity, false, childStyle, rect)
        else if (node.nodeType === Node.TEXT_NODE) {
          ctx.globalAlpha = opacity
          drawText(ctx, node        , style, originX, originY, lang, intersects, range)
        }
      }
    }
    if (style.display === 'contents') {
      drawChildren()
      return
    }
    // (Nothing on the page moves during a walk: a box measured among its siblings is still right.)
    const rect = measured ?? element.getBoundingClientRect()
    // Screen-reader-only text (a 1 px square) and empty boxes are not painted, a hairline is;
    // nothing outside the region is visited.
    if (isEmpty(rect) || !intersects(rect)) return
    if (found) {
      if (isDeferred) found.touched = true
      else if (!found.loose) {
        // A transform from a stylesheet stays put (a centred box); one written inline is a script's, and may follow the scroll.
        const inline = (element               ).style                                   
        found.loose =
          style.animationName !== 'none' ||
          (style.backgroundImage !== 'none' && style.backgroundAttachment.includes('fixed')) ||
          (!!inline && !!(inline.transform || inline.translate || inline.rotate || inline.scale))
      }
    }
    const box      = { x: rect.left - originX, y: rect.top - originY, w: rect.width, h: rect.height }
    // A `clip-path` (inset or path) cuts the box and everything inside it, as on screen.
    const shape = clipShape(style.clipPath, box)
    if (shape) {
      ctx.save()
      ctx.clip(shape)
    }
    try {
      paintBox(element, style, rect, box, opacity, drawChildren)
    } finally {
      if (shape) ctx.restore()
    }
  }
  const paintBox = (element         , style                     , rect         , box     , opacity        , drawChildren            ) => {
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, rect.width / 2, rect.height / 2)
    // Frosted veil (backdrop-filter: blur): blur what is already painted beneath it first,
    // otherwise text behind a translucent veil shows up sharp in the glass.
    const backdropBlur = /blur\(([\d.]+)px\)/.exec(style.backdropFilter)
    if (backdropBlur) blurBackdrop(ctx, box, radius, Number(backdropBlur[1]))
    ctx.globalAlpha = opacity
    // `background-clip: text` paints the background inside the letters only: no box.
    const hasBox = style.backgroundClip !== 'text'
    if (hasBox && isVisibleColor(style.backgroundColor)) {
      ctx.beginPath()
      ctx.roundRect(box.x, box.y, box.w, box.h, radius)
      ctx.fillStyle = style.backgroundColor
      ctx.fill()
    }
    if (hasBox && style.backgroundImage !== 'none') {
      // The part of the box inside the region: only the tiles that reach it are painted.
      const bounds = { ...box }
      if (region) {
        bounds.x = Math.max(box.x, region.left - originX)
        bounds.y = Math.max(box.y, region.top - originY)
        bounds.w = Math.min(box.x + box.w, region.right - originX) - bounds.x
        bounds.h = Math.min(box.y + box.h, region.bottom - originY) - bounds.y
      }
      // A fixed background is laid out in the viewport, whatever the element's box.
      const area      = style.backgroundAttachment.includes('fixed') ? { x: -originX, y: -originY, w: innerWidth, h: innerHeight } : box
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(box.x, box.y, box.w, box.h, radius)
      ctx.clip()
      paintBackgrounds(ctx, style, area, bounds, onStale)
      ctx.restore()
    }
    const borderWidth = parseFloat(style.borderTopWidth) || 0
    if (borderWidth > 0 && style.borderTopStyle !== 'none' && isVisibleColor(style.borderTopColor)) {
      ctx.beginPath()
      ctx.roundRect(box.x + borderWidth / 2, box.y + borderWidth / 2, box.w - borderWidth, box.h - borderWidth, Math.max(0, radius - borderWidth / 2))
      ctx.lineWidth = borderWidth
      ctx.strokeStyle = style.borderTopColor
      ctx.setLineDash(style.borderTopStyle === 'dashed' ? [4, 3] : [])
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (element instanceof SVGSVGElement) {
      drawSvg(ctx, element, style.color, box, onStale, cacheKey)
      return
    }
    if (element instanceof HTMLCanvasElement) {
      if (element.width && element.height && isClean(element)) ctx.drawImage(element, box.x, box.y, box.w, box.h)
      return
    }
    if (element instanceof HTMLImageElement) {
      const src = element.currentSrc || element.src
      if (!src) return
      // The element itself when the canvas stays readable, otherwise our own CORS copy.
      const image = element.complete && element.naturalWidth && isClean(element, src) ? element : imageCopy(src)
      if (isLoaded(image, onStale) && isClean(image, src)) drawFitted(ctx, image, image.naturalWidth, image.naturalHeight, box, radius, style)
      return
    }
    if (element instanceof HTMLVideoElement) {
      // The current frame; `live` glass follows the playback.
      if (element.readyState >= 2 && element.videoWidth && isClean(element, element.currentSrc)) drawFitted(ctx, element, element.videoWidth, element.videoHeight, box, radius, style)
      return
    }
    const clips = element !== root && style.overflow !== 'visible' && element !== document.body && element !== document.documentElement && element !== noClip && !(noClip && element.contains(noClip))
    if (clips) {
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(box.x, box.y, box.w, box.h, radius)
      ctx.clip()
    }
    drawChildren()
    if (clips) ctx.restore()
  }
  walk(root, 1)
  for (let i = 0; i < deferred.length; i++) {
    if (pinnedIn) {
      const rect = deferred[i].element.getBoundingClientRect()
      if (!(rect.right > pinnedIn.left && rect.left < pinnedIn.right && rect.bottom > pinnedIn.top && rect.top < pinnedIn.bottom)) continue
    }
    walk(deferred[i].element, deferred[i].opacity, true)
  }
  ctx.globalAlpha = 1
}

/**
 * Paints what surrounds a box of the viewport, `reach` px past it on every side, with the box's
 * top-left on the context's origin: what a glass rim mirrors (`GlassLens.reflection`).
 */
function drawAround(
  ctx                          ,
  root         ,
  box                                                              ,
  reach        ,
  options                                              ,
) {
  drawDom(ctx, root, {
    ...options,
    origin: box,
    region: { left: box.left - reach, top: box.top - reach, right: box.left + box.width + reach, bottom: box.top + box.height + reach },
  })
}

function drawImagePatch(ctx, img, box, dpr) {
  if (!ctx || !img || !(img instanceof HTMLImageElement)) return false
  const src = img.currentSrc || img.src
  if (!src || !img.complete || !img.naturalWidth) return false
  const image = isClean(img, src) ? img : imageCopy(src)
  if (!image || !image.complete || !image.naturalWidth || !isClean(image, src)) return false
  const style = getComputedStyle(img)
  if (style.display === 'none' || style.visibility === 'hidden') return false
  let radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, box.w / 2, box.h / 2)
  if (!radius && img.parentElement) {
    const pStyle = getComputedStyle(img.parentElement)
    if (pStyle.overflow !== 'visible') radius = Math.min(parseFloat(pStyle.borderTopLeftRadius) || 0, box.w / 2, box.h / 2)
  }
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.globalAlpha = 1
  drawFitted(ctx, image, image.naturalWidth, image.naturalHeight, box, radius, style)
  ctx.restore()
  return true
}

    return { drawDom: drawDom, drawAround: drawAround, drawImagePatch: drawImagePatch };
  })();
  var __tokens = (function () {
// Theme colors shared by every canvas glass control; light/dark match the hero slider.
                                             

                           
                                                                         
                 
               
                
                    
                     
                   
              
                   
              
 

const glassTokens                                      = {
  light: {
    surface: '#dedfe2',
    track: '#c6c5c9',
    accent: '#3291FF',
    accentDeep: '#02458f',
    frostCenter: '#f9fafc',
    frostEdge: '#e2e4e9',
    text: '#1d1d1f',
    textMuted: '#6e6e75',
    well: 'rgba(0, 0, 0, 0.055)',
  },
  dark: {
    surface: '#17181c',
    track: '#34353b',
    accent: '#3291FF',
    accentDeep: '#02458f',
    frostCenter: '#2a2c31',
    frostEdge: '#1c1d21',
    text: '#f5f5f7',
    textMuted: '#8d8d95',
    well: 'rgba(255, 255, 255, 0.06)',
  },
}

function hexToRgb(hex        )                           {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

    return { glassTokens: glassTokens, hexToRgb: hexToRgb };
  })();
  var __physics = (function () {
// Springs and the rest → pressed lens morph, ported from the hero slider engine.

                                             

/** Damped spring toward `target` (omega = speed, zeta = damping ratio; 1 = critical). */
function stepSpring(s        , target        , omega        , zeta        , dt        ) {
  const d = s.x - target
  if (zeta > 0.9995) {
    const b = s.v + omega * d
    const e = Math.exp(-omega * dt)
    s.x = target + (d + b * dt) * e
    s.v = (s.v - omega * b * dt) * e
  } else {
    const wd = omega * Math.sqrt(1 - zeta * zeta)
    const b = (s.v + zeta * omega * d) / wd
    const e = Math.exp(-zeta * omega * dt)
    const cos = Math.cos(wd * dt)
    const sin = Math.sin(wd * dt)
    const x = (d * cos + b * sin) * e
    s.x = target + x
    s.v = e * wd * (b * cos - d * sin) - zeta * omega * x
  }
  const settled = Math.abs(s.x - target) < 5e-4 * Math.max(1, Math.abs(target)) && Math.abs(s.v) < 0.005
  if (settled) {
    s.x = target
    s.v = 0
  }
  return !settled
}

/** The slider's press spring: pressSpeed 16, pressBounce 0.4. */
const PRESS = { omega: 16, zeta: 0.6 }

/**
 * Hover swell springs. Width and height use different speeds and low damping, so they
 * overshoot out of phase and the glass wobbles like a drop of liquid as it grows.
 */
const HOVER_X = { omega: 17, zeta: 0.42 }
const HOVER_Y = { omega: 12, zeta: 0.34 }

const lerp = (a        , b        , t        ) => a + (b - a) * t
const saturate = (v        ) => Math.max(0, Math.min(1, v))

/** All lens values are in design units (the slider's 750 × 532 frame). */
                         
           
           
            
            
                
               
                 
             
              
                    
                  
               
             
                 
               
                 
                       
                        
                      
                  
                  
                
                      
                    
                   
 

                           
                    
                        
                    
                      
                       
                    
                    
                  
                   
                      
                       
                      
                         
                       
                        
                      
 

/** Defaults of the hero slider (params.ts). */
const sliderOptics              = {
  refraction: 37,
  restRefraction: 6,
  bevelWidth: 62,
  cornerRadius: 126,
  magnification: 0,
  dispersion: 0.12,
  blurCenter: 0.35,
  blurEdge: 2.2,
  frostBlur: 4,
  rimIntensity: 0.55,
  topReflection: 0.3,
  innerShading: 0.1,
  causticStrength: 0.08,
  shadowOpacity: 0.12,
  shadowSoftness: 34,
  shadowOffset: 22,
}

/**
 * Morph between a small resting pill and the big pressed lens (engine applyPress).
 * `press` may overshoot 0…1 with the spring; `frost` is the resting frost amount.
 */
function pressedLens(
  press        ,
  rest                          ,
  lens                          ,
  frostAtRest        ,
  o              = sliderOptics,
)                                                                  {
  const p = Math.max(-0.12, Math.min(1.15, press))
  const pc = saturate(press)
  const hx = lerp(rest.w / 2, lens.w / 2, p)
  const hy = lerp(rest.h / 2, lens.h / 2, p)
  const frost = frostAtRest * (1 - pc)
  const clear = 1 - frost
  return {
    hx,
    hy,
    radius: Math.min(lerp(rest.h / 2, o.cornerRadius, pc), Math.min(hx, hy) - 1),
    bevel: Math.max(lerp(rest.h * 0.42, o.bevelWidth, pc), 2),
    refract: lerp(o.restRefraction, o.refraction, pc) * lerp(0.06, 1, clear),
    mag: o.magnification * pc,
    disp: o.dispersion * clear,
    blurCenter: lerp(o.blurCenter, o.frostBlur, frost),
    blurEdge: lerp(o.blurEdge, o.frostBlur, frost),
    frost,
    rim: o.rimIntensity * lerp(0.04, 1, clear),
    caustic: o.causticStrength * clear,
    // A fully frosted (white) pill is flat: no inner shading bands or top dimming.
    inner: o.innerShading * clear,
    topRefl: o.topReflection * clear,
    // Only clear glass casts a shadow; a frosted pill sits flat.
    shadowOpacity: o.shadowOpacity * lerp(0.55, 1, pc) * clear,
    shadowSoftness: o.shadowSoftness * lerp(0.6, 1, pc),
    shadowOffset: o.shadowOffset * lerp(0.5, 1, pc),
  }
}


    return { stepSpring: stepSpring, PRESS: PRESS, lerp: lerp, saturate: saturate, sliderOptics: sliderOptics, pressedLens: pressedLens };
  })();
  var __draw = (function () {
// Canvas2D helpers for the layers beneath the glass. Coordinates are CSS px.

function roundRect(ctx                          , x        , y        , w        , h        , r        ) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.roundRect(x, y, Math.max(w, 0), Math.max(h, 0), rr)
}

let cachedFont = ''
/** The page's font stack, so canvas labels match the DOM. */
function fontFamily() {
  if (!cachedFont && typeof document !== 'undefined') cachedFont = getComputedStyle(document.body).fontFamily
  return cachedFont || 'system-ui, sans-serif'
}

/** Slider-style track: flat inactive pill plus a flat accent fill ending at `fillEnd`. */
function drawTrack(
  ctx                          ,
  o   
             
             
                  
                  
                   
                 
                  
                        
   ,
) {
  const { x, y, length, height, fillEnd } = o
  roundRect(ctx, x, y - height / 2, length, height, height / 2)
  ctx.fillStyle = o.track
  ctx.fill()

  const end = Math.max(x + height, fillEnd)
  if (fillEnd <= x || (o.fillOpacity ?? 1) <= 0) return
  ctx.save()
  ctx.globalAlpha = o.fillOpacity ?? 1
  roundRect(ctx, x, y - height / 2, end - x, height, height / 2)
  ctx.fillStyle = o.accent
  ctx.fill()
  ctx.restore()
}

function drawLabel(
  ctx                          ,
  text        ,
  cx        ,
  cy        ,
  size        ,
  color        ,
  weight = 600,
) {
  ctx.font = `${weight} ${size}px ${fontFamily()}`
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, cx, cy + size * 0.04)
}

const pathCache = new Map                ()

/** Strokes one of the Icon set's 24 × 24 glyphs centered at (cx, cy). */
function drawIcon(
  ctx                          ,
  shape                                                           ,
  cx        ,
  cy        ,
  size        ,
  color        ,
  strokeWidth = 2,
) {
  ctx.save()
  ctx.translate(cx - size / 2, cy - size / 2)
  ctx.scale(size / 24, size / 24)
  ctx.strokeStyle = color
  ctx.lineWidth = strokeWidth
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const [x, y, r] of shape.circles ?? []) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (const d of shape.paths) {
    let p = pathCache.get(d)
    if (!p) {
      p = new Path2D(d)
      pathCache.set(d, p)
    }
    ctx.stroke(p)
  }
  ctx.restore()
}

/** Scales the slider's spatial optics (designed for a 120-unit lens) to another lens height. */
function scaleOptics                                                                                                                            (
  o   ,
  k        ,
)    {
  return {
    ...o,
    refraction: o.refraction * k,
    restRefraction: o.restRefraction * k,
    bevelWidth: o.bevelWidth * k,
    shadowSoftness: o.shadowSoftness * k,
    shadowOffset: o.shadowOffset * k,
  }
}

    return { roundRect: roundRect, drawTrack: drawTrack, scaleOptics: scaleOptics };
  })();
  var __runtime = (function () {
    var HANDED_ON = __engine.HANDED_ON, LIGHT = __engine.LIGHT, stepSpring = __engine.stepSpring;
    var glassTokens = __tokens.glassTokens, hexToRgb = __tokens.hexToRgb;
// One shared WebGL2 context draws every glass control and copies the result into each control's
// own <canvas>, so a page full of controls never runs into the browser's GPU context limit.
//
// A view supplies its scene as two Canvas2D layers — `bg` (what sits beneath the
// glass: tracks, fills, labels) and `fg` (crisp content above it) — plus one lens in
// design units. The lens shader is a port of the hero slider's glass pass.
//
// Plain WebGL2, no dependencies. It was written on three.js (WebGPURenderer on its WebGL
// backend, the shader as a TSL node graph), and this draws the same pixels: FRAGMENT is the GLSL
// three made of that graph, statement for statement, with its variables given names.


/** Running totals for one view: GPU passes and main-thread time spent in them. */
                                                            

                               
                        
                     
                             
 

const SHADER_DPR_REF = 2.27 // device px per design unit of the hero slider on a typical laptop

             
                           
                               
                           
                             
                             
                            
                            
                                      
              
              
             
                
                  
                 
                                                                       
               
               
                                                                                   
             
                                                                              
                
                
                                                                                                      
                                                                             
                 
                  
 

                            
                                    
                                            

/** What a view last asked the shader for. Lengths are in design units unless they say otherwise. */
function createUniforms() {
  return {
    size: [1, 1]        ,
    unit: 1,
    devicePx: 1,
    blurShift: 0,
    center: [0, 0]        ,
    half: [1, 1]        ,
    radius: 1,
    bevel: 1,
    refract: 0,
    mag: 0,
    disp: 0,
    blurC: 0.35,
    blurE: 2.2,
    frost: 0,
    rim: 0.55,
    caustic: 0.08,
    inner: 0.1,
    topRefl: 0.3,
    shOp: 0.12,
    shSoft: 34,
    shOff: 22,
    stretch: [1, 1]        ,
    shift: [0, 0]        ,
    frostCenter: [0.98, 0.98, 0.99]        ,
    frostEdge: [0.89, 0.89, 0.91]        ,
    surface: [0.87, 0.87, 0.89]        ,
    lensOn: 1,
    // Cursor light: direction from the lens to the pointer and its fade-in amount.
    lightDir: [0, -1]        ,
    lightMix: 0,
    // Pointer light: its centre from the lens centre and its radius (design units), and how white.
    light: [0, 0, 1, 0]        ,
    fgHide: 0,
  }
}

// The quad three's PlaneGeometry drew: two triangles that meet on the same diagonal, each corner
// with its place in the layers (v = 1 at the top).
const QUAD = new Float32Array([-1, 1, 0, 1, -1, -1, 0, 0, 1, 1, 1, 1, -1, -1, 0, 0, 1, -1, 1, 0, 1, 1, 1, 1])

const VERTEX = `#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

// Hero slider constants (params.ts), as they stand in the shader: centre flatness 1.4 (its
// inverse, 0.7142857142857143), normal strength 42, edge distortion 1.6, fresnel power 6, rim
// width 1.1. The engine darkens linear colour; on sRGB values the same factor is k^(1 / 2.2),
// the 0.45454545454545453 below. q… is the rounded box's distance, written out where it is used:
// ( length( max( q, 0 ) ) + min( max( q.x, q.y ), 0 ) ) - radius.
//
// Do not tidy this source. A GPU's compiler rounds by the shape of an expression: the same maths
// in helper functions, or the values as plain uniforms and not a block, came out one level of
// colour off in a few pixels of every thousand controls. As it stands it matches three's output
// on every pixel. (No backtick may appear in it: it is a template string.)
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout( std140 ) uniform Lens {
  vec2 uSize;
  float uUnit;
  vec2 uCenter;
  vec2 uStretch;
  vec2 uHalf;
  float uRadius;
  float uBevel;
  float uRefract;
  vec2 uShift;
  float uMag;
  float uDisp;
  float uBlurC;
  float uBlurE;
  float uBlurShift;
  vec3 uSurface;
  float uTopRefl;
  vec3 uFrostCenter;
  vec3 uFrostEdge;
  float uFrost;
  float uInner;
  vec2 uLightDir;
  float uLightMix;
  float uDevicePx;
  float uRim;
  float uCaustic;
  vec4 uLight;
  float uLensOn;
  float uFgHide;
  float uShSoft;
  float uShOff;
  float uShOp;
};
uniform sampler2D uBack;
uniform sampler2D uFront;

in vec2 vUv;
out vec4 outColor;

vec2 px;
vec2 p;
vec2 st;
vec2 stBack;
vec4 baseTexel;
vec4 base;
vec2 local;
vec2 q;
float dist;
vec2 qH;
float h;
vec2 qHx;
vec2 qHy;
vec3 normal;
float depth;
float edge;
vec2 qDx;
vec2 qDy;
vec2 sdfDir;
vec2 refr;
vec2 origin;
vec2 magnified;
vec2 atG;
vec2 uvG;
float disp;
vec2 atR;
vec2 uvR;
vec2 stR;
float lod;
vec4 texelR;
vec2 uvGreen;
vec2 stG;
vec4 texelG;
vec2 atB;
vec2 uvB;
vec2 stB;
vec4 texelB;
vec3 glass;
float nx;
float up;
float left;
float right;
float down;
float lightCos;
float facing;
vec3 rimCol;
float away;
float lean;
float rimW;
float aa;
float mask;
vec2 stFg;
vec2 stFront;
vec4 fgTexel;
vec4 fg;
vec2 qNear;
vec2 qFar;
float keep;
vec4 col;

void main() {
  px = ( vec2( vUv.x, ( 1.0 - vUv.y ) ) * uSize );
  p = ( px / vec2( uUnit ) );
  st = vec2( vUv.x, vUv.y );
  stBack = st;
  baseTexel = texture( uBack, stBack );
  base = baseTexel;

  // The lens: this pixel from its centre, and how far outside its edge (negative inside)
  local = ( ( p - uCenter ) / uStretch );
  q = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  dist = ( ( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) ) - uRadius );

  // Surface normal from the bevel height field (0 at the rim, 1 across the flat middle)
  qH = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  h = sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qH, 0.0 ) ) + min( max( qH.x, qH.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) );
  qHx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qHy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  normal = normalize( vec3( ( - ( ( vec2( ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHx, 0.0 ) ) + min( max( qHx.x, qHx.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ), ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHy, 0.0 ) ) + min( max( qHy.x, qHy.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ) ) / vec2( 1.25 ) ) * vec2( 42.0 ) ) ), 1.0 ) );
  depth = clamp( ( 1.0 - h ), 0.0, 1.0 );
  edge = smoothstep( ( uBevel * 0.35 ), 0.0, ( - dist ) );
  qDx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qDy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  sdfDir = normalize( vec2( ( ( ( length( max( qDx, 0.0 ) ) + min( max( qDx.x, qDx.y ), 0.0 ) ) - uRadius ) - dist ), ( ( ( length( max( qDy, 0.0 ) ) + min( max( qDy.x, qDy.y ), 0.0 ) ) - uRadius ) - dist ) ) );

  // Refraction with chromatic dispersion; the layers are read where nothing was drawn as the
  // surface the control sits on
  refr = ( - ( ( sdfDir * vec2( uRefract ) ) * vec2( pow( edge, 1.6 ) ) ) );
  origin = ( uCenter + uShift );
  magnified = ( local * vec2( ( 1.0 / ( ( uMag * h ) + 1.0 ) ) ) );
  atG = ( ( ( origin + magnified ) + refr ) * vec2( uUnit ) );
  uvG = clamp( vec2( ( atG.x / uSize.x ), ( 1.0 - ( atG.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  disp = ( uDisp * 0.35 );
  atR = ( ( ( origin + magnified ) + ( refr * vec2( ( disp + 1.0 ) ) ) ) * vec2( uUnit ) );
  uvR = clamp( vec2( ( atR.x / uSize.x ), ( 1.0 - ( atR.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stR = uvR;
  lod = max( ( mix( uBlurC, uBlurE, pow( edge, 1.3 ) ) + uBlurShift ), 0.0 );
  texelR = textureLod( uBack, stR, lod );
  uvGreen = uvG;
  stG = uvGreen;
  texelG = textureLod( uBack, stG, lod );
  atB = ( ( ( origin + magnified ) + ( refr * vec2( ( 1.0 - disp ) ) ) ) * vec2( uUnit ) );
  uvB = clamp( vec2( ( atB.x / uSize.x ), ( 1.0 - ( atB.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stB = uvB;
  texelB = textureLod( uBack, stB, lod );
  glass = vec3( ( texelR.xyz + ( vec3( ( 1.0 - texelR.w ) ) * uSurface ) ).x, ( texelG.xyz + ( vec3( ( 1.0 - texelG.w ) ) * uSurface ) ).y, ( texelB.xyz + ( vec3( ( 1.0 - texelB.w ) ) * uSurface ) ).z );

  // Top reflection
  nx = ( local.x / uHalf.x );
  glass = ( glass * pow( clamp( ( vec3( 1.0 ) - ( vec3( 1.0, 1.0, 0.72 ) * vec3( ( ( ( ( smoothstep( 0.75, -0.05, ( local.y / uHalf.y ) ) * ( ( nx * -0.12 ) + 1.0 ) ) * uTopRefl ) * 0.6 ) + 0.02 ) ) ) ), vec3( 0.0 ), vec3( 1.0 ) ), vec3( 0.45454545454545453 ) ) );

  // Frosted resting state
  glass = mix( glass, mix( uFrostCenter, uFrostEdge, pow( depth, 1.6 ) ), uFrost );

  // Inner shading
  up = clamp( ( - sdfDir.y ), 0.0, 1.0 );
  left = clamp( ( - sdfDir.x ), 0.0, 1.0 );
  right = clamp( sdfDir.x, 0.0, 1.0 );
  down = clamp( sdfDir.y, 0.0, 1.0 );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.19 ), ( uBevel * -0.024 ), dist ) * ( ( ( up + ( left * 0.6 ) ) + ( right * 0.3 ) ) + ( down * 0.15 ) ) ) * uInner ) * 2.2 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.73 ), ( uBevel * -0.13 ), dist ) * left ) * uInner ) * 2.0 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( exp( ( - pow( ( ( dist + ( uBevel * 0.45 ) ) / ( uBevel * 0.26 ) ), 2.0 ) ) ) * ( ( ( ( right * 0.9 ) + ( up * 0.5 ) ) + ( left * 0.4 ) ) + ( down * 0.3 ) ) ) * uInner ) * 1.5 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );

  // Rim light + fresnel. With a pointer on the page the rim faces the cursor instead: a bright
  // lit side and a faint cool bounce on the far side, so the highlight drifts a little as the
  // cursor moves. Only lean the fixed studio lighting toward the cursor (0.4): a full swing
  // reads as fake.
  lightCos = dot( sdfDir, uLightDir );
  facing = clamp( lightCos, 0.0, 1.0 );
  rimCol = mix( vec3( 1.0, 1.0, 1.0 ), mix( vec3( 0.82, 0.9, 1.08 ), vec3( 1.2, 0.95, 0.78 ), smoothstep( 0.1, -0.5, nx ) ), ( down * 0.6 ) );
  away = clamp( ( - lightCos ), 0.0, 1.0 );
  lean = ( uLightMix * 0.4 );
  rimCol = mix( rimCol, vec3( 0.12, 0.6, 1.2 ), ( mix( left, away, lean ) * 0.85 ) );
  rimW = max( ( uDevicePx * 1.1 ), 1.0 );
  glass = ( glass + ( rimCol * vec3( ( ( ( smoothstep( ( rimW * 1.6 ), 0.0, abs( ( dist + ( rimW * 1.8 ) ) ) ) * mix( ( ( ( ( pow( right, 2.0 ) * exp( ( - pow( ( local.y / 30.0 ), 2.0 ) ) ) ) * 0.9 ) + ( pow( down, 2.0 ) * 0.2 ) ) + ( pow( left, 2.0 ) * 0.55 ) ), ( ( pow( facing, 2.0 ) * 0.9 ) + ( pow( away, 2.0 ) * 0.55 ) ), lean ) ) * uRim ) + ( ( pow( clamp( ( 1.0 - normal.z ), 0.0, 1.0 ), 6.0 ) * mix( right, facing, lean ) ) * 0.02 ) ) ) ) );

  // Caustic
  glass = ( glass + ( vec3( 1.0, 0.92, 0.86 ) * vec3( ( ( smoothstep( 0.72, 0.98, depth ) * down ) * uCaustic ) ) ) );

  // Pointer light (LIGHT in engine.ts): white laid over the glass, strongest under the
  // pointer and falling off evenly to nothing at its radius.
  glass = mix( glass, vec3( 1.0, 1.0, 1.0 ), ( uLight.w * max( ( 1.0 - ( length( ( ( p - uCenter ) - uLight.xy ) ) / max( uLight.z, 0.001 ) ) ), 0.0 ) ) );

  // The edge of the lens, one pixel soft
  aa = max( fwidth( dist ), 0.0001 );
  mask = ( smoothstep( aa, ( - aa ), dist ) * uLensOn );

  // Foreground layer on top (optionally hidden inside the clear lens)
  stFg = vec2( vUv.x, vUv.y );
  stFront = stFg;
  fgTexel = texture( uFront, stFront );
  fg = ( fgTexel * vec4( ( 1.0 - ( ( mask * ( 1.0 - uFrost ) ) * uFgHide ) ) ) );

  // Glass drop shadow (tight + ambient), kept close to the glass and faded at the canvas border
  qNear = ( ( abs( ( local - vec2( 0.0, uShOff ) ) ) - uHalf ) + vec2( uRadius ) );
  qFar = ( ( abs( ( local - vec2( 0.0, ( uShOff * 1.6 ) ) ) ) - uHalf ) + vec2( uRadius ) );
  keep = pow( clamp( ( 1.0 - ( ( clamp( ( ( ( ( ( 1.0 - smoothstep( -6.0, uShSoft, ( ( length( max( qNear, 0.0 ) ) + min( max( qNear.x, qNear.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) + ( ( 1.0 - smoothstep( -10.0, ( uShSoft * 1.5 ), ( ( length( max( qFar, 0.0 ) ) + min( max( qFar.x, qFar.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) ) * ( ( smoothstep( -0.1, 0.9, ( local.y / uHalf.y ) ) * 0.92 ) + 0.08 ) ) * smoothstep( -4.0, 14.0, dist ) ), 0.0, 0.85 ) * smoothstep( 0.0, 14.0, min( min( px.x, px.y ), min( ( uSize.x - px.x ), ( uSize.y - px.y ) ) ) ) ) * uLensOn ) ), 0.0, 1.0 ), 0.45454545454545453 );

  // Outside the lens the backdrop under its shadow, inside it the glass, and the foreground over both
  col = ( fg + ( mix( vec4( ( base.xyz * vec3( keep ) ), ( base.w + ( ( 1.0 - base.w ) * ( 1.0 - keep ) ) ) ), vec4( clamp( glass, vec3( 0.0 ), vec3( 1.0 ) ), 1.0 ), mask ) * vec4( ( 1.0 - fg.w ) ) ) );
  outColor = max( vec4( col.xyz, col.w ), 0.0 );
}
`

/** The members of the shader's Lens block, as createUniforms() names them. */
const UNIFORMS = ['uSize', 'uUnit', 'uCenter', 'uStretch', 'uHalf', 'uRadius', 'uBevel', 'uRefract', 'uShift', 'uMag', 'uDisp', 'uBlurC', 'uBlurE', 'uBlurShift', 'uSurface', 'uTopRefl', 'uFrostCenter', 'uFrostEdge', 'uFrost', 'uInner', 'uLightDir', 'uLightMix', 'uDevicePx', 'uRim', 'uCaustic', 'uLight', 'uLensOn', 'uFgHide', 'uShSoft', 'uShOff', 'uShOp']         

function makeLayer() {
  const canvas = document.createElement('canvas')
  canvas.width = 2
  canvas.height = 2
  return canvas
}

function themeOf(el             )                 {
  // The nearest data-theme wins; otherwise a Tailwind/shadcn-style class="dark" on <html>.
  const scoped = el.closest('[data-theme]')?.getAttribute('data-theme')
  if (scoped) return scoped === 'dark' ? 'dark' : 'light'
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

function setVec3(u      , hex        ) {
  const [r, g, b] = hexToRgb(hex)
  u[0] = r
  u[1] = g
  u[2] = b
}

async function createRuntime() {
  const glCanvas = document.createElement('canvas')
  const context = glCanvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })
  if (!context) throw new Error('WebGL2 is not available')
  const gl = context
  let glW = 0
  let glH = 0
  /** Where each member of the Lens block starts, in floats, and the block as it is sent. */
  let at                                           
  let block = new Float32Array(0)
  /** False between a lost context and its return: nothing is drawn. */
  let alive = false

  /** The program, the quad and the state every draw shares. Again after a lost context comes back. */
  function setUp() {
    const compile = (type        , src        ) => {
      const sh = gl.createShader(type) 
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      return sh
    }
    const vs = compile(gl.VERTEX_SHADER, VERTEX)
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl.createProgram() 
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.bindAttribLocation(program, 0, 'aPos')
    gl.bindAttribLocation(program, 1, 'aUv')
    gl.linkProgram(program)
    // A shader's own status is asked for only when linking fails (as in engine.ts).
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (gl.isContextLost()) return false
      for (const sh of [vs, fs]) if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.warn('[liquid-glass] control shader failed to compile', gl.getShaderInfoLog(sh))
      throw new Error('The glass shader did not link')
    }
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8)
    const lens = gl.getUniformBlockIndex(program, 'Lens')
    gl.uniformBlockBinding(program, lens, 0)
    const offsets           = gl.getActiveUniforms(program, gl.getUniformIndices(program, [...UNIFORMS]) , gl.UNIFORM_OFFSET)
    at = Object.fromEntries(UNIFORMS.map((name, i) => [name, offsets[i] / 4]))             
    block = new Float32Array(gl.getActiveUniformBlockParameter(program, lens, gl.UNIFORM_BLOCK_DATA_SIZE) / 4)
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, gl.createBuffer())
    gl.bufferData(gl.UNIFORM_BUFFER, block.byteLength, gl.DYNAMIC_DRAW)
    gl.uniform1i(gl.getUniformLocation(program, 'uBack'), 0)
    gl.uniform1i(gl.getUniformLocation(program, 'uFront'), 1)
    // The glass is opaque where it draws and the canvas is see-through elsewhere: nothing blends.
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    // The layers are 2D canvases: top row at v = 1, colour already multiplied by alpha, untouched.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    return true
  }
  alive = setUp()

  /** Uploads a layer into its texture (made on first use), the backdrop with its mipmaps for the blur. */
  function upload(tex                     , unit        , layer                   , mipmapped         ) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    if (!tex) {
      tex = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmapped ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    } else gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, layer)
    if (mipmapped) gl.generateMipmap(gl.TEXTURE_2D)
    return tex
  }

  const views = new Set      ()
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  // The loop runs only while a control moves, a view is dirty or the cursor light changes;
  // at rest it stops completely, and whatever can change a control wakes it.
  let raf = 0
  const wake = () => {
    if (!raf) raf = requestAnimationFrame(tick)
  }

  // A lost context takes the program and every texture with it. When it comes back they are
  // made again and every view is drawn again; until then the canvases keep their last picture.
  glCanvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    alive = false
  })
  glCanvas.addEventListener('webglcontextrestored', () => {
    for (const v of views) {
      v.bgTex = v.fgTex = null
      v.dirty = true
    }
    glW = glCanvas.width
    glH = glCanvas.height
    alive = setUp()
    wake()
  })

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      for (const v of views) {
        if (v.canvas === entry.target) {
          v.visible = entry.isIntersecting
          if (v.visible) v.dirty = true
        }
      }
    }
    wake()
  })
  // Theme switches anywhere re-render every view.
  const themeChanged = () => {
    views.forEach((v) => (v.dirty = true))
    wake()
  }
  new MutationObserver(themeChanged).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
    subtree: true,
  })
  // class="dark" is only watched on <html> (a subtree class watch would fire on every re-render).
  new MutationObserver(themeChanged).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

  function resizeLayers(v      , spec               ) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const devW = Math.max(2, Math.round(spec.width * dpr))
    const devH = Math.max(2, Math.round(spec.height * dpr))
    if (devW === v.devW && devH === v.devH && dpr === v.dpr) return
    v.devW = devW
    v.devH = devH
    v.dpr = dpr
    v.canvas.width = devW
    v.canvas.height = devH
    for (const c of [v.bgCanvas, v.fgCanvas]) {
      c.width = devW
      c.height = devH
    }
  }

  // Cursor light, shared by every view. `mix` fades in on the first move and out when the
  // pointer leaves the window, so touch-only or idle pages keep the original fixed lighting.
  const pointer = { x: 0, y: 0, active: false, moved: false, mix: 0 }
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.active = true
      pointer.moved = true
      wake()
    },
    { passive: true },
  )
  // Scrolling moves the controls under a still cursor.
  window.addEventListener(
    'scroll',
    () => {
      pointer.moved = true
      wake()
    },
    { passive: true, capture: true },
  )
  document.documentElement.addEventListener('pointerleave', () => {
    pointer.active = false
    pointer.moved = true
    wake()
  })
  // A control answers a press by writing to the refs its `step` reads, and tells no one:
  // any press or release on the page starts the loop, which stops again if nothing moved.
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointerout']         ) {
    window.addEventListener(type, wake, { passive: true, capture: true })
  }

  // Pointer light (LIGHT in engine.ts), as the kit's own engine does it: a held pointer (or
  // Space / Enter on the focused control) lights the glass where the press landed, and the light
  // stays at that point of the glass until it lets go. It follows nothing.
  const beam = { x: 0, y: 0, over: null                      , id: -1 }
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!LIGHT.on || e.pointerId !== beam.id) return
      beam.x = e.clientX
      beam.y = e.clientY
      beam.over = e.target
    },
    { passive: true, capture: true },
  )
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!LIGHT.on || e.button !== 0 || HANDED_ON.has(e)) return
      beam.x = e.clientX
      beam.y = e.clientY
      beam.over = e.target
      beam.id = e.pointerId
    },
    { passive: true, capture: true },
  )
  const lift = (e              ) => {
    if (e.pointerId !== beam.id) return
    beam.id = -1
    for (const v of views) v.light.press = false
  }
  window.addEventListener('pointerup', lift, { passive: true, capture: true })
  window.addEventListener('pointercancel', lift, { passive: true, capture: true })
  const key = (e               ) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    const down = e.type === 'keydown'
    if (down && (!LIGHT.on || e.repeat)) return
    const focused = document.activeElement
    for (const v of views) {
      const host = v.canvas.parentElement
      const held = down && !!focused && !!host && (host.contains(focused) || focused.contains(host))
      if (held && !v.light.key && !v.light.press) v.light.x = v.light.y = 0
      v.light.key = held
    }
    wake()
  }
  window.addEventListener('keydown', key, true)
  window.addEventListener('keyup', key, true)
  window.addEventListener(
    'focusout',
    () => {
      for (const v of views) v.light.key = false
      wake()
    },
    true,
  )

  /** Works out and advances a view's pointer light. `changed`: it must be drawn again; `moving`: it still changes. */
  function pointerLight(v      , spec               , dt        , still         ) {
    const l = v.light
    const u = v.u.light
    if (!LIGHT.on && l.glow.x === 0 && u[3] === 0) return { changed: false, moving: false }
    // (Only a held pointer that has not lit this glass yet can light it: no other frame measures it.)
    if (LIGHT.on && v.lensHx > 0 && beam.id !== -1 && !l.press) {
      const rect = v.canvas.getBoundingClientRect()
      const cx = rect.left + v.lensX * spec.unit
      const cy = rect.top + v.lensY * spec.unit
      const host = v.canvas.parentElement
      const over =
        Math.abs(beam.x - cx) <= v.lensHx * spec.unit &&
        Math.abs(beam.y - cy) <= v.lensHy * spec.unit &&
        !!host &&
        beam.over instanceof Node &&
        host.contains(beam.over) &&
        !host.matches(':disabled, [data-disabled], [aria-disabled="true"]')
      if (over) {
        l.press = true
        l.x = beam.x - cx
        l.y = beam.y - cy
      }
    }
    const held = l.press || l.key
    const target = LIGHT.on && held ? LIGHT.press : 0
    let moving = false
    if (still) {
      l.glow.x = target
      l.glow.v = 0
    } else {
      moving = stepSpring(l.glow, target, held ? { omega: (2 * Math.PI) / Math.max(LIGHT.rise, 0.01), zeta: Math.min(1, Math.max(0.05, 1 - LIGHT.riseBounce)) } : { omega: (2 * Math.PI) / Math.max(LIGHT.fade, 0.01), zeta: 1 }, dt)
    }
    const shine = Math.min(1, Math.max(0, l.glow.x))
    const strength = themeOf(v.canvas) === 'dark' ? LIGHT.strengthDark : LIGHT.strength
    const span = Math.min(Math.max(LIGHT.sizeMin, LIGHT.sizeMax), Math.max(LIGHT.sizeMin, LIGHT.size * 2 * Math.max(v.lensHx, v.lensHy) * spec.unit))
    const next = shine > 0 ? [l.x / spec.unit, l.y / spec.unit, span / spec.unit, shine * Math.min(1, Math.max(0, strength))] : [0, 0, 1, 0]
    const changed = next[0] !== u[0] || next[1] !== u[1] || next[2] !== u[2] || next[3] !== u[3]
    if (changed) for (let i = 0; i < 4; i++) u[i] = next[i]
    return { changed, moving }
  }

  /** Aims the cursor light. False when it lands where it already was: nothing to draw again. */
  function aimLight(v      , spec               ) {
    const rect = v.canvas.getBoundingClientRect()
    const dx = pointer.x - (rect.left + v.lensX * spec.unit)
    const dy = pointer.y - (rect.top + v.lensY * spec.unit)
    const d = Math.hypot(dx, dy)
    // The light turns in half-degree steps (one step is less than a level of rim light on an
    // 8-bit screen): a cursor moving far from a control leaves it as it is.
    const aim = d > 0.5 ? Math.round(Math.atan2(dy, dx) * (360 / Math.PI)) : v.aim
    const mix = spec.cursorLight ? pointer.mix : 0
    const same = mix === v.u.lightMix && (mix === 0 || aim === v.aim)
    if (aim !== v.aim) {
      v.aim = aim
      v.u.lightDir[0] = Math.cos((aim * Math.PI) / 360)
      v.u.lightDir[1] = Math.sin((aim * Math.PI) / 360)
    }
    v.u.lightMix = mix
    return !same
  }

  function present(v      ) {
    if (!alive || !v.bgTex || !v.fgTex) return
    // The shared GL canvas only grows, and each view is drawn into its top-left corner. Sizing
    // it to every view in turn gave it a new drawing buffer for each control on each frame: the
    // costliest call of a page with several controls.
    if (glW < v.devW || glH < v.devH) {
      glW = glCanvas.width = Math.max(glW, v.devW)
      glH = glCanvas.height = Math.max(glH, v.devH)
    }
    gl.viewport(0, glH - v.devH, v.devW, v.devH)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, v.bgTex)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, v.fgTex)
    const u = v.u
    block.set(u.size, at.uSize)
    block[at.uUnit] = u.unit
    block[at.uDevicePx] = u.devicePx
    block[at.uBlurShift] = u.blurShift
    block.set(u.center, at.uCenter)
    block.set(u.half, at.uHalf)
    block[at.uRadius] = u.radius
    block[at.uBevel] = u.bevel
    block[at.uRefract] = u.refract
    block[at.uMag] = u.mag
    block[at.uDisp] = u.disp
    block[at.uBlurC] = u.blurC
    block[at.uBlurE] = u.blurE
    block[at.uFrost] = u.frost
    block[at.uRim] = u.rim
    block[at.uCaustic] = u.caustic
    block[at.uInner] = u.inner
    block[at.uTopRefl] = u.topRefl
    block[at.uShOp] = u.shOp
    block[at.uShSoft] = u.shSoft
    block[at.uShOff] = u.shOff
    block.set(u.stretch, at.uStretch)
    block.set(u.shift, at.uShift)
    block.set(u.frostCenter, at.uFrostCenter)
    block.set(u.frostEdge, at.uFrostEdge)
    block.set(u.surface, at.uSurface)
    block[at.uLensOn] = u.lensOn
    block.set(u.lightDir, at.uLightDir)
    block[at.uLightMix] = u.lightMix
    block.set(u.light, at.uLight)
    block[at.uFgHide] = u.fgHide
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, block)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    v.ctx.clearRect(0, 0, v.devW, v.devH)
    v.ctx.drawImage(glCanvas, 0, 0, v.devW, v.devH, 0, 0, v.devW, v.devH)
  }

  function render(v      , refresh         ) {
    const t0 = performance.now()
    const spec = v.spec()
    resizeLayers(v, spec)
    const theme = themeOf(v.canvas)
    const tokens = glassTokens[theme]

    const bg = v.bgCanvas.getContext('2d') 
    const fg = v.fgCanvas.getContext('2d') 
    for (const ctx of [bg, fg]) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, v.devW, v.devH)
      ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0)
    }
    const lens = spec.draw(bg, fg, tokens, theme)
    if (alive) {
      v.bgTex = upload(v.bgTex, 0, v.bgCanvas, !v.bgFromCopy || !v.bgTex)
      v.fgTex = upload(v.fgTex, 1, v.fgCanvas, false)
    }

    const u = v.u
    u.size[0] = v.devW
    u.size[1] = v.devH
    u.unit = spec.unit * v.dpr
    u.devicePx = 1 / (spec.unit * v.dpr)
    u.blurShift = Math.log2(Math.max((spec.unit * v.dpr) / SHADER_DPR_REF, 1e-3))
    u.center[0] = lens.x
    u.center[1] = lens.y
    u.half[0] = Math.max(lens.hx, 0.5)
    u.half[1] = Math.max(lens.hy, 0.5)
    u.radius = Math.max(0, Math.min(lens.radius, Math.min(lens.hx, lens.hy) - 0.5))
    u.bevel = Math.max(lens.bevel, 1)
    u.refract = lens.refract
    u.mag = lens.mag
    u.disp = lens.disp
    u.blurC = lens.blurCenter
    u.blurE = lens.blurEdge
    u.frost = lens.frost
    u.rim = lens.rim
    u.caustic = lens.caustic
    u.inner = lens.inner
    u.topRefl = lens.topRefl
    u.shOp = lens.shadowOpacity
    u.shSoft = lens.shadowSoftness
    u.shOff = lens.shadowOffset
    u.stretch[0] = lens.stretchX
    u.stretch[1] = lens.stretchY
    u.shift[0] = lens.shiftX
    u.shift[1] = 0
    setVec3(u.frostCenter, lens.frostCenter ?? tokens.frostCenter)
    setVec3(u.frostEdge, lens.frostEdge ?? tokens.frostEdge)
    // What the glass sits on (a card, the page) comes from CSS so nested glass matches it.
    if (refresh || !v.surface) v.surface = getComputedStyle(v.canvas).getPropertyValue('--glass-surface').trim() || tokens.surface
    setVec3(u.surface, v.surface.startsWith('#') ? v.surface : tokens.surface)
    u.lensOn = lens.visible === false ? 0 : 1
    u.fgHide = spec.fgUnderLens ?? 0
    v.lensX = lens.x
    v.lensY = lens.y
    v.lensHx = lens.visible === false ? 0 : lens.hx * lens.stretchX
    v.lensHy = lens.visible === false ? 0 : lens.hy * lens.stretchY
    aimLight(v, spec)
    present(v)
    v.renders++
    v.renderMs += performance.now() - t0
  }

  let last = 0
  function tick(now        ) {
    raf = 0
    const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60
    last = now
    const mixTarget = pointer.active ? 1 : 0
    const mixBefore = pointer.mix
    pointer.mix = reducedMotion.matches ? mixTarget : pointer.mix + (mixTarget - pointer.mix) * Math.min(1, dt * 6)
    if (Math.abs(pointer.mix - mixTarget) < 0.002) pointer.mix = mixTarget
    const relight = pointer.moved || pointer.mix !== mixBefore
    pointer.moved = false
    let running = pointer.mix !== mixTarget
    for (const v of views) {
      const spec = v.spec()
      const moving = spec.step?.(dt, reducedMotion.matches) ?? false
      if (moving) running = true
      if (!v.visible) continue
      const lit = pointerLight(v, spec, dt, reducedMotion.matches)
      if (lit.moving) running = true
      if (moving || v.dirty || spec.alwaysRender) {
        const refresh = v.dirty
        v.dirty = false
        render(v, refresh)
        // A naive view asks for another frame always.
        if (spec.alwaysRender) running = true
      } else if (relight && v.devW > 0) {
        // Only the light moved: re-shade with the existing layers, no redraw or upload.
        const spec = v.spec()
        if ((spec.cursorLight && aimLight(v, spec)) || lit.changed) present(v)
      } else if (lit.changed && v.devW > 0) {
        present(v)
      }
    }
    if (running) raf = requestAnimationFrame(tick)
    else last = 0
  }
  wake()

  return {
    async createView(canvas                   , spec                     )                           {
      const view       = {
        canvas,
        ctx: canvas.getContext('2d', { willReadFrequently: false }) ,
        spec,
        bgCanvas: makeLayer(),
        fgCanvas: makeLayer(),
        bgTex: null,
        fgTex: null,
        u: createUniforms(),
        devW: 0,
        devH: 0,
        dpr: 0,
        dirty: true,
        visible: true,
        surface: '',
        lensX: 0,
        lensY: 0,
        aim: 9999,
        lensHx: 0,
        lensHy: 0,
        light: { glow: { x: 0, v: 0 }, x: 0, y: 0, press: false, key: false },
        renders: 0,
        renderMs: 0,
      }
      views.add(view)
      io.observe(canvas)
      resizeLayers(view, spec())
      wake()
      return {
        invalidate: () => {
          view.dirty = true
          wake()
        },
        stats: () => ({ renders: view.renders, ms: view.renderMs }),
        dispose: () => {
          views.delete(view)
          io.unobserve(canvas)
          gl.deleteTexture(view.bgTex)
          gl.deleteTexture(view.fgTex)
        },
      }
    },
  }
}

let runtime                                          = null

/** Lazily creates the shared renderer (client only). */
function getGlassRuntime() {
  runtime ??= createRuntime()
  return runtime
}

    return { getGlassRuntime: getGlassRuntime };
  })();

  // =========================================================================
  // XTJ Vanilla DOM Adapters (GlassLens, Switch, GlassSurface)
  // Built directly on bilalgursen/liquid-glass (MIT) WebGL2 engine.
  // =========================================================================

  var getGlassEngine = __engine.getGlassEngine;
  var SPRINGS = __engine.SPRINGS;
  var DESIGN_HEIGHT = __engine.DESIGN_HEIGHT;
  var stepSpring = __engine.stepSpring;
  var lerp = __engine.lerp;
  var clamp = __engine.clamp;
  var surfaceColorOf = __engine.surfaceColorOf;
  var drawDom = __snapshot.drawDom;
  var drawAround = __snapshot.drawAround;
  var drawImagePatch = __snapshot.drawImagePatch;
  var getGlassRuntime = __runtime.getGlassRuntime;
  var drawTrack = __draw.drawTrack;
  var scaleOptics = __draw.scaleOptics;
  var pressedLens = __physics.pressedLens;
  var sliderOptics = __physics.sliderOptics;
  var saturate = __physics.saturate;
  var ctrlStepSpring = __physics.stepSpring;
  var PRESS = __physics.PRESS;

  var hwWebgl2Verdict = null;
  function hasHardwareWebGL2() {
    if (window.__XTJ_FORCE_WEBGL_GLASS === true) return true;
    if (hwWebgl2Verdict !== null) return hwWebgl2Verdict;
    try {
      var probe = document.createElement('canvas');
      var gl = probe.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
      var ok = !!gl;
      if (gl) {
        var dbg = gl.getExtension('WEBGL_debug_renderer_info');
        var renderer = String((dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '');
        if (/SwiftShader|llvmpipe|Software Adapter|Microsoft Basic Render/i.test(renderer)) ok = false;
        var lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
      hwWebgl2Verdict = ok;
    } catch (_) {
      hwWebgl2Verdict = false;
    }
    return hwWebgl2Verdict;
  }

  function safeGetEngine() {
    if (!hasHardwareWebGL2()) return null;
    return getGlassEngine();
  }
  function safeGetRuntime() {
    if (!hasHardwareWebGL2()) return null;
    return getGlassRuntime();
  }

  var MOTION_OFF_CHECK = function() {
    var html = document.documentElement;
    if (html && (html.getAttribute('data-xtj-motion') === 'off' || html.classList.contains('xtj-reduce-motion'))) return true;
    try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
  };

  function isDarkTheme() {
    var html = document.documentElement;
    return !!(html && (html.getAttribute('data-theme') === 'dark' || html.classList.contains('dark')));
  }

  function shouldSkipForSnapshot(el, excludeHost) {
    if (!el || el.nodeType !== 1) return false;
    if (el === excludeHost || (excludeHost && excludeHost.contains(el))) return true;
    if (el.hasAttribute('data-glass-skip')) return true;
    if (el.id === 'dockPanels' && document.body && document.body.classList.contains('xtj-ai-page-open')) return true;
    var cl = el.classList;
    if (cl) {
      if (cl.contains('hidden')) return true;
      if (cl.contains('dock-panel') && !cl.contains('active')) return true;
      if (cl.contains('xtj-lg-surface-canvas') || cl.contains('xtj-lg-lens-canvas')) return true;
    }
    if (excludeHost && excludeHost.id === 'dockBar') {
      if (el.id === 'panelDeepThink' || el.id === 'aiSiteSearchPanel' || el.id === 'aiArtifactModal' || el.id === 'aiAutomationModal' || el.id === 'aiStudySheet' || el.id === 'photoFileInput') return true;
      if (el.id === 'aiChatMessagesArea' || el.id === 'aiChatDrawer') return true;
      if (cl && (cl.contains('ai-chat-header') || cl.contains('ai-drawer-scrim') || cl.contains('ai-dm-scrim'))) return true;
      if (el.id === 'aiPlusPanelShell' && !(cl && cl.contains('open'))) return true;
      if (el.id === 'imgViewer' && !(cl && cl.contains('active'))) return true;
      if (el.id === 'ppConfirmOverlay' && !(cl && cl.contains('open'))) return true;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') {
        if (el.id === 'postShareOverlay' || el.id === 'postVisibilityModal' || el.id === 'postComposerVisPickerModal' || el.id === 'postEditModal') return true;
      }
      if (cl && (
        cl.contains('modal-overlay') ||
        cl.contains('report-modal-overlay') ||
        cl.contains('announcement-modal-overlay') ||
        cl.contains('photo-preview-overlay') ||
        cl.contains('xtj-prompt-overlay') ||
        cl.contains('ai-artifact-modal') ||
        cl.contains('ai-auto-modal') ||
        cl.contains('ai-study-sheet') ||
        cl.contains('ai-process-scrim') ||
        cl.contains('ai-process-sheet') ||
        cl.contains('ai-conv-page-shell') ||
        (cl.contains('img-viewer') && !cl.contains('active')) ||
        (cl.contains('pp-confirm-overlay') && !cl.contains('open'))
      )) return true;
    }
    return false;
  }

  function isVisibleColorCss(c) {
    return !!c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c);
  }

  // ── 1. GlassLens Adapter (Dock capsule, Thinking rail, Network rail, Filter tabs, Sidebar) ──
  var LENS_OPTION_UNITS = 80;
  var LENS_OPTICS = (LENS_OPTION_UNITS * 1.35) / 120;
  var LENS_TRAVEL_W = 0.12;
  var LENS_TRAVEL_H = 0.35;
  var lensSvgCache = new WeakMap();

  function drawLensSvg(ctx, el, color, x, y, w, h, redraw) {
    var byColor = lensSvgCache.get(el);
    if (!byColor) { byColor = new Map(); lensSvgCache.set(el, byColor); }
    var img = byColor.get(color);
    if (!img) {
      try {
        var clone = el.cloneNode(true);
        clone.removeAttribute('class');
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('width', String(Math.max(1, Math.round(w))));
        clone.setAttribute('height', String(Math.max(1, Math.round(h))));
        clone.style.color = color;
        img = new Image();
        img.onload = redraw;
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
        byColor.set(color, img);
      } catch (_) { return; }
    }
    if (img.complete && img.naturalWidth) {
      try { ctx.drawImage(img, x, y, w, h); } catch (_) {}
    }
  }

  function paintLensOptions(back, front, root, selectedColor, through, redraw, opts) {
    var o = root.getBoundingClientRect();
    var skipEl = opts && opts.highlightEl;
    var lang;
    try { lang = Intl.getCanonicalLocales(document.documentElement.lang)[0]; } catch (_) {}
    function walk(el) {
      if (!el || el.nodeType !== 1) return;
      if (el.tagName === 'CANVAS' || el === skipEl || el.hasAttribute('data-glass-highlight') || el.classList.contains('dock-indicator') || el.classList.contains('ai-thinking-indicator') || el.classList.contains('ai-network-indicator') || el.classList.contains('desktop-nav-indicator') || el.classList.contains('pfp-seg-indicator')) return;
      if (el.classList.contains('anim-layer')) return;
      var st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.02) return;
      var r = el.getBoundingClientRect();
      var x = r.left - o.left;
      var y = r.top - o.top;
      if (el instanceof SVGSVGElement) {
        if (r.width < 1 || r.height < 1) return;
        drawLensSvg(back, el, through(st.color), x, y, r.width, r.height, redraw);
        drawLensSvg(front, el, selectedColor, x, y, r.width, r.height, redraw);
        return;
      }
      if (el !== root && st.display !== 'contents' && r.width > 1 && r.height > 1) {
        var radius = Math.min(parseFloat(st.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
        if (isVisibleColorCss(st.backgroundColor)) {
          back.beginPath();
          if (back.roundRect) back.roundRect(x, y, r.width, r.height, radius);
          else back.rect(x, y, r.width, r.height);
          back.fillStyle = st.backgroundColor;
          back.fill();
        }
      }
      var nodes = el.childNodes;
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (n.nodeType === 1) walk(n);
        else if (n.nodeType === 3 && n.textContent && n.textContent.trim()) {
          var range = document.createRange();
          range.selectNodeContents(n);
          var m = range.getBoundingClientRect();
          if (m.width < 1 || m.height < 1) continue;
          var raw = n.textContent.trim();
          var text = st.textTransform === 'uppercase' ? raw.toLocaleUpperCase(lang) : st.textTransform === 'lowercase' ? raw.toLocaleLowerCase(lang) : raw;
          var pairs = [[back, through(st.color)], [front, selectedColor]];
          for (var p = 0; p < pairs.length; p++) {
            var c = pairs[p][0];
            c.font = st.fontStyle + ' ' + st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily;
            if ('letterSpacing' in c) c.letterSpacing = st.letterSpacing === 'normal' ? '0px' : st.letterSpacing;
            c.textAlign = 'left';
            c.textBaseline = 'alphabetic';
            var mt = c.measureText(text);
            var asc = mt.fontBoundingBoxAscent || mt.actualBoundingBoxAscent || (m.height * 0.78);
            var desc = mt.fontBoundingBoxDescent || mt.actualBoundingBoxDescent || (m.height * 0.22);
            c.fillStyle = pairs[p][1];
            c.fillText(text, m.left - o.left, m.top - o.top + (m.height - asc - desc) / 2 + asc);
          }
        }
      }
    }
    var rootSt = getComputedStyle(root);
    if (isVisibleColorCss(rootSt.backgroundColor)) {
      var rr = Math.min(parseFloat(rootSt.borderTopLeftRadius) || 0, o.width / 2, o.height / 2);
      back.beginPath();
      if (back.roundRect) back.roundRect(0, 0, o.width, o.height, rr);
      else back.rect(0, 0, o.width, o.height);
      back.fillStyle = rootSt.backgroundColor;
      back.fill();
    }
    walk(root);
  }

  var attachedLenses = new WeakMap();

  function attachLens(root, opts) {
    if (!root || attachedLenses.has(root)) return attachedLenses.get(root) || null;
    var engine = safeGetEngine();
    if (!engine) return null;

    var optionsSelector = opts.optionsSelector;
    var selectedSelector = opts.selectedSelector;
    var highlightEl = opts.highlightEl || null;
    var isDock = !!opts.isDock;
    // The Dock's outer capsule is real optical glass at rest as well as while it travels:
    // the lens is held on screen instead of falling back to the flat CSS pill.
    var holdRestLens = isDock;
    var restRefreshTimer = 0;

    var canvas = document.createElement('canvas');
    canvas.className = 'xtj-lg-lens-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    // Strictly BEHIND tab buttons & icons (z-index: 0 for Dock behind nav buttons z-index:1;
    // z-index: 1 for inner rails behind buttons z-index:2) so icons, labels & button animations
    // are NEVER covered by the lens canvas!
    canvas.style.cssText = 'position:absolute;pointer-events:none;opacity:0;z-index:' + (isDock ? '0;will-change:transform;transform:translateZ(0)' : '1') + ';';
    root.insertBefore(canvas, root.firstChild);
    var ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return null; }
    root.setAttribute('data-glass-webgl', '1');

    var target = null;
    var active = false;
    var disposed = false;
    var pressed = false;
    var dragging = false;
    var wasTraveling = false;
    var color = [1, 1, 1];
    var surface = [1, 1, 1];
    var selectedColor = '#1c6478';
    var track = [0.95, 0.95, 0.95];
    var lastThemeDark = isDarkTheme();
    var lastThemeSwitching = !!(document.documentElement && document.documentElement.classList.contains('theme-switching'));
    var paintStamp = '';
    var gestureGen = 0;
    var dockRefreshRaf = 0;
    var dockTransitionTimer = 0;
    // 滚动窗口快照：滚动时不再重走 DOM，也不再每帧拷贝/上传纹理。
    // 拍好的 tallSnap 直接常驻 WebGL 纹理，滚动每帧仅更新 uBackUv 偏移（与手指左右拖拽同级零上传开销），
    // 只有滚出快照覆盖范围、或内容/页面变了，才重拍一次新的快照。
    var tallSnap = { canvas: null, ctx: null, cssW: 0, cssH: 0, left: 0, top: 0, dpr: 1, scrollEl: null, scrollAt: 0, key: '', win: null, ok: false, stale: true, narrow: false, captures: 0, copies: 0, captureMs: 0 };
    var dockBackUv = [1, 1, 0, 0];
    var lastScrollEl = null;
    var scrollSpeed = 0;
    var scrollDir = 0;
    var lastScrollAt = 0;
    var lastScrollPos = 0;
    var lastCaptureAt = 0;
    var cachedScrollEl = null;
    var cachedScrollAllowed = false;
    var cachedScrollCheckAt = 0;
    var lastViewportW = window.innerWidth || 0;
    var lastViewportH = window.innerHeight || 0;
    if (isDock) window.__XTJ_GLASS_TALL = tallSnap;
    var scrollTopOf = function(el) {
      if (!el || el === window) return window.scrollY || window.pageYOffset || 0;
      return el.scrollTop || 0;
    };
    var scrollerOf = function(e) {
      var t = e && e.target;
      if (!t || t === document || t === document.documentElement || t === document.body) return window;
      return t;
    };
    var isVerticalScroller = function(el) {
      if (!el || el === window) return true;
      if (el.nodeType !== 1 || !el.isConnected) return false;
      return (el.scrollHeight - el.clientHeight) > 2;
    };
    var activeDockScroller = function() {
      var aiPanel = document.getElementById('panelAiChat');
      if (aiPanel && !aiPanel.classList.contains('hidden')) {
        var aiMsgs = document.getElementById('aiChatMessagesArea') || aiPanel.querySelector('.ai-chat-messages');
        if (aiMsgs && aiMsgs.isConnected) return aiMsgs;
        return aiPanel;
      }
      var activePanel = document.querySelector('.dock-panel.active');
      if (lastScrollEl && lastScrollEl !== window && lastScrollEl.nodeType === 1 && lastScrollEl.isConnected && activePanel && activePanel.contains(lastScrollEl) && isVerticalScroller(lastScrollEl)) {
        return lastScrollEl;
      }
      if (activePanel && isVerticalScroller(activePanel)) return activePanel;
      return window;
    };
    // 快照上下留多少余量：按最近的滚动速度给，快甩多留，慢滚少留。
    var tallMargin = function() {
      var m = Number(window.__XTJ_GLASS_MARGIN);
      if (m >= 0) return m;
      return scrollSpeed > 2400 ? 900 : scrollSpeed > 1200 ? 640 : scrollSpeed > 500 ? 460 : 320;
    };
    var tallCovers = function(needL, dt, needW, dh, delta) {
      if (!tallSnap.ok || tallSnap.stale || !tallSnap.canvas || !tallSnap.cssH) return false;
      if (needL < tallSnap.left - 0.5 || needL + needW > tallSnap.left + tallSnap.cssW + 0.5) return false;
      var srcY = (dt - tallSnap.top) + delta;
      return srcY >= -0.5 && srcY + dh <= tallSnap.cssH + 0.5;
    };

    function activeDockSceneKey() {
      if (!isDock) return '';
      var aiPanel = document.getElementById('panelAiChat');
      var aiOpen = !!(aiPanel && !aiPanel.classList.contains('hidden'));
      var panel = document.querySelector('.dock-panel.active');
      var panelId = aiOpen ? 'panelAiChat' : (panel ? (panel.id || panel.className || '') : '');
      var activeTab = root.querySelector(selectedSelector);
      var tabKey = activeTab ? (activeTab.getAttribute('data-tab') || activeTab.id || '') : '';
      return panelId + ':' + tabKey;
    }
    function invalidateDockSnapshot() {
      paintStamp = '';
      if (active && !disposed) {
        view.dirty = true;
        engine.wake();
      }
    }

    var mx = { x: 0, v: 0 };
    var my = { x: 0, v: 0 };
    var mw = { x: 0, v: 0 };
    var mh = { x: 0, v: 0 };
    var press = { x: 0, v: 0 };

    function luminance(c) {
      var r = c[0] <= 0.04045 ? c[0] / 12.92 : Math.pow((c[0] + 0.055) / 1.055, 2.4);
      var g = c[1] <= 0.04045 ? c[1] / 12.92 : Math.pow((c[1] + 0.055) / 1.055, 2.4);
      var b = c[2] <= 0.04045 ? c[2] / 12.92 : Math.pow((c[2] + 0.055) / 1.055, 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    function reads(css) {
      var c = engine.resolveColor(css);
      var a = luminance([lerp(track[0], c[0], c[3]), lerp(track[1], c[1], c[3]), lerp(track[2], c[2], c[3])]);
      var b = luminance(track);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }
    function through(own) {
      return reads(selectedColor) >= reads(own) ? selectedColor : own;
    }
    function place(b) {
      mx.x = b.x; my.x = b.y; mw.x = b.w; mh.x = b.h;
      mx.v = my.v = mw.v = mh.v = 0;
    }
    function isFolded() {
      return isDock && root.classList.contains('is-scroll-collapsed');
    }
    function isCollapsed() {
      return isDock && (root.classList.contains('is-scroll-collapsed') || root.classList.contains('is-scroll-expanding'));
    }
    function refreshThemeColors() {
      var dark = isDarkTheme();
      lastThemeDark = dark;
      lastThemeSwitching = !!(document.documentElement && document.documentElement.classList.contains('theme-switching'));
      var hl = highlightEl || root.querySelector('[data-glass-highlight]');
      var hlBg = hl ? getComputedStyle(hl).backgroundColor : (dark ? 'rgb(62, 66, 69)' : 'rgb(255, 255, 255)');
      var c = engine.resolveColor(isVisibleColorCss(hlBg) ? hlBg : (dark ? 'rgb(62, 66, 69)' : 'rgb(255, 255, 255)'));
      color = [c[0], c[1], c[2]];
      var s = engine.resolveColor(surfaceColorOf(root.parentElement));
      surface = [s[0], s[1], s[2]];
      var t = engine.resolveColor(getComputedStyle(root).backgroundColor);
      track = [lerp(s[0], t[0], t[3]), lerp(s[1], t[1], t[3]), lerp(s[2], t[2], t[3])];
    }
    function stop() {
      active = false;
      press.x = press.v = 0;
      wasTraveling = false;
      if (restRefreshTimer) { clearTimeout(restRefreshTimer); restRefreshTimer = 0; }
      if (target) place(target);
      root.removeAttribute('data-glass-moving');
      root.removeAttribute('data-glass-traveling');
      canvas.style.opacity = '0';
      view.dirty = true;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    function start() {
      if (disposed || active || !target || MOTION_OFF_CHECK()) return;
      place(target);
      gestureGen++;
      paintStamp = '';
      canvas.style.opacity = '1';
      active = true;
      // Hide the flat CSS capsule from the very first frame: the WebGL lens is the capsule.
      if (holdRestLens) root.setAttribute('data-glass-moving', '1');
    }

    function measureEl(el) {
      if (!el) return null;
      var w = el.offsetWidth;
      var h = el.offsetHeight;
      if (w < 2 || h < 2) return null;
      var x, y;
      if (el.offsetParent === root) {
        x = el.offsetLeft + w / 2;
        y = el.offsetTop + h / 2;
      } else {
        var a = root.getBoundingClientRect();
        var b = el.getBoundingClientRect();
        if (b.width < 2 || b.height < 2) return null;
        x = b.left - a.left + b.width / 2;
        y = b.top - a.top + b.height / 2;
        w = b.width;
        h = b.height;
      }
      return { x: x, y: y, w: w, h: h };
    }

    function measure() {
      var el = root.querySelector(selectedSelector) || root.querySelector(optionsSelector);
      if (!el) return null;
      var box = measureEl(el);
      if (!box) return null;
      refreshThemeColors();
      if (!active) selectedColor = getComputedStyle(el).color;
      return box;
    }

    function readFoldGoal() {
      if (!isCollapsed() || !highlightEl) return null;
      var tf = highlightEl.style.transform || '';
      var m = /translate3d\(\s*([-\d.]+)px\s*,\s*([-\d.]+)px/.exec(tf);
      if (!m) return null;
      var w = parseFloat(highlightEl.style.width) || 0;
      var h = parseFloat(highlightEl.style.height) || 0;
      if (w < 2 || h < 2) return null;
      return { x: parseFloat(m[1]) + w / 2, y: parseFloat(m[2]) + h / 2, w: w, h: h };
    }

    function readDragGoal() {
      if (!highlightEl || !root.classList.contains('is-dragging')) return null;
      var tf = highlightEl.style.transform || '';
      var m = /translate3d\(\s*([-\d.]+)px\s*,\s*([-\d.]+)px/.exec(tf);
      if (!m) return null;
      var w = parseFloat(highlightEl.style.width) || (target ? target.w : 64);
      var h = parseFloat(highlightEl.style.height) || (target ? target.h : 44);
      return { x: parseFloat(m[1]) + w / 2, y: parseFloat(m[2]) + h / 2, w: w, h: h };
    }

    var view = {
      canvas: canvas,
      ctx: ctx,
      dirty: false,
      visible: true,
      step: function(dt, still) {
        if (disposed || !active || !target) {
          if (active) stop();
          return false;
        }
        if (still || MOTION_OFF_CHECK()) {
          stop();
          return false;
        }
        var dragGoal = readDragGoal();
        dragging = !!dragGoal;
        var foldGoal = (dragging || pressed) ? null : readFoldGoal();
        if (foldGoal) target = foldGoal;
        var goal = dragGoal || foldGoal || target;
        var spring = dragging ? SPRINGS.drag : SPRINGS.slide;
        var a = stepSpring(mx, goal.x, spring, dt);
        var b = stepSpring(my, goal.y, spring, dt);
        var c = stepSpring(mw, goal.w, spring, dt);
        var d = stepSpring(mh, goal.h, spring, dt);
        var traveling = !dragging && Math.hypot(mx.x - goal.x, my.x - goal.y) > Math.max(4, target.w * 0.06);
        if (wasTraveling && !traveling && !pressed && !dragging) {
          engine.light(view, { brief: true });
        }
        wasTraveling = traveling;
        var open = pressed || dragging || traveling;
        if (!open) root.removeAttribute('data-glass-traveling');
        else if (root.hasAttribute('data-glass-moving')) root.setAttribute('data-glass-traveling', '1');
        var e = stepSpring(press, open ? 1 : 0, SPRINGS.press, dt);
        var moving = a || b || c || d || e || dragging;
        if (!moving && !pressed && !dragging && !engine.lit(view)) {
          // Dock: keep this last frame as the resting lens (the engine sleeps, the canvas
          // stays). Other rails hand back to their flat CSS indicator as before.
          if (holdRestLens) return false;
          stop();
          return false;
        }
        return moving;
      },
      lens: function() {
        if (disposed || !active || !target) return null;
        var curDark = isDarkTheme();
        var curSwitching = !!(document.documentElement && document.documentElement.classList.contains('theme-switching'));
        if (curDark !== lastThemeDark || curSwitching !== lastThemeSwitching) {
          refreshThemeColors();
          paintStamp = '';
          tallSnap.stale = true;
        }
        var p = clamp(press.x, -0.12, 1.15);
        var pc = clamp(press.x);
        // The resting Dock capsule keeps the same optics as the pressed/travelling one:
        // only its size differs (it does not swell until pressed).
        var optics = isDock ? 1 : pc;
        // Dock capsule is crystal-clear transparent Liquid Glass at rest and during travel
        // (zero frost/blur in center); only its size swells while pressed/travelling.
        var frost = isDock ? 0 : (1 - pc);
        var padX = 18;
        var tall = Math.max(target.h, mh.x);
        var padTop = Math.round(tall * 0.34 + 8);
        var padBottom = Math.round(tall * 0.9 + 8);
        var box = root.getBoundingClientRect();
        var unit = mh.x / LENS_OPTION_UNITS;
        var swell = 1 + LENS_TRAVEL_H * p;
        var hx = (mw.x / 2) * (1 + LENS_TRAVEL_W * p);
        var hy = (mh.x / 2) * swell;
        var bevel = lerp(LENS_OPTION_UNITS * 0.42, 62 * LENS_OPTICS, isDock ? 1 : pc);
        return {
          left: -padX,
          top: -padTop,
          width: root.offsetWidth + 2 * padX,
          height: root.offsetHeight + padTop + padBottom,
          unit: unit,
          cx: padX + mx.x,
          cy: padTop + my.x,
          hx: hx,
          hy: hy,
          radius: 999,
          bodyX: 0,
          bevel: bevel,
          shadow: 0.12 * lerp(0.45, 1, isDock ? 0.85 : pc),
          shadowSoftness: 34 * LENS_OPTICS * lerp(0.6, 1, isDock ? 0.85 : pc),
          shadowOffset: 22 * LENS_OPTICS * lerp(0.5, 1, isDock ? 0.85 : pc),
          strength: isDock ? lerp(0.7, 1, optics) : pc,
          color: color,
          surface: surface,
          edgeClear: isDock ? 0.65 : 0,
          refraction: {
            direct: isDock,
            backUv: isDock ? dockBackUv : null,
            paint: function(back) {
              var backSizeKey = (back && back.canvas) ? (back.canvas.width + 'x' + back.canvas.height) : '';
              var hasBackTex = !!backSizeKey;
              var themeKey = (isDarkTheme() ? 'd' : 'l') + (document.documentElement && document.documentElement.classList.contains('theme-switching') ? '1' : '0');
              var posKey = isDock ? ('|' + Math.round(box.left) + ',' + Math.round(box.top)) : '';
              var sceneKey = isDock ? activeDockSceneKey() : '';
              var stamp = gestureGen + '|' + root.offsetWidth + 'x' + root.offsetHeight + '|' + backSizeKey + '|' + themeKey + posKey + (isDock ? '|' + sceneKey : '');
              if (isDock) {
                var dl = box.left - padX, dt = box.top - padTop;
                var dw = root.offsetWidth + 2 * padX, dh = root.offsetHeight + padTop + padBottom;
                var settledFolded = isFolded() && !root.classList.contains('is-scroll-expanding') && !dragging && !pressed && Math.abs(mx.x - target.x) < 2;
                var needL = dl, needW = dw;
                if (settledFolded) {
                  var capReach = Math.ceil(hx + 64);
                  var cLeft = Math.max(dl, Math.floor(box.left + mx.x - capReach));
                  var cRight = Math.min(dl + dw, Math.ceil(box.left + mx.x + capReach));
                  if (cRight - cLeft >= 80 && cRight - cLeft < dw - 40) {
                    needL = cLeft;
                    needW = cRight - cLeft;
                  }
                }
                if (tallSnap.narrow && !settledFolded) paintStamp = '';
                var scroller = activeDockScroller();
                var curScrollTop = scrollTopOf(scroller);
                var delta = (tallSnap.scrollEl && tallSnap.scrollEl === scroller) ? (curScrollTop - tallSnap.scrollAt) : 0;
                if (paintStamp === stamp && hasBackTex && !tallSnap.dirtyUpload && tallSnap.canvas && tallSnap.scrollEl === scroller && Math.abs(delta - (tallSnap.lastDelta || 0)) < 0.25) {
                  return false;
                }
                paintStamp = stamp;
                var t0 = performance.now();
                var dprNow = Math.min(window.devicePixelRatio || 1, 2);
                // tallSnap.key excludes posKey so iOS Safari address bar shifts pan within the existing snapshot without re-walking DOM.
                var snapKey = gestureGen + '|' + root.offsetWidth + 'x' + root.offsetHeight + '|' + themeKey + '|' + sceneKey;
                var captured = false;
                var staticHit = !!(tallSnap.staticOk && !tallSnap.stale && tallSnap.canvas && tallSnap.key === snapKey && tallSnap.scrollEl === scroller &&
                  needL >= tallSnap.left - 0.5 && needL + needW <= tallSnap.left + tallSnap.cssW + 0.5 &&
                  dt >= tallSnap.top - 0.5 && dt + dh <= tallSnap.top + tallSnap.cssH + 0.5);
                if (!staticHit && (tallSnap.key !== snapKey || tallSnap.scrollEl !== scroller || !tallCovers(needL, dt, needW, dh, delta))) {
                  // 滚动容器底边停在 Dock 上方（如小猫 AI #aiChatMessagesArea / 私聊 #dockChatMessages 下方有固定输入栏）：
                  // 必须保留该容器的 overflow 裁切（noClip: null），否则滑出消息区底部的聊天图片与文字会穿过输入栏直接画进底部液态玻璃胶囊！
                  // 注意：用 Dock 实际可见底边（不含屏幕外 padBottom 阴影余量）比较，避免全屏面板（如 #panelPosts）被误判！
                  var scrollerStopsAboveDock = false;
                  if (scroller && scroller !== window && scroller.nodeType === 1) {
                    var srPre = scroller.getBoundingClientRect();
                    var dockVisibleBottom = Math.min(box.bottom, window.innerHeight || box.bottom);
                    if (srPre.height > 0 && srPre.bottom < dockVisibleBottom - 8) scrollerStopsAboveDock = true;
                  }
                  var margin = scrollerStopsAboveDock ? 0 : tallMargin();
                  var maxCssH = Math.max(dh, Math.floor((engine.maxTexSize || 4096) / dprNow) - 64);
                  var above = margin, below = margin;
                  if (margin > 0) {
                    if (scrollDir > 0 || (scrollDir === 0 && curScrollTop < 40)) {
                      above = Math.min(180, Math.round(margin * 0.28));
                      below = Math.min(1400, Math.round(margin * 1.72));
                    } else if (scrollDir < 0) {
                      above = Math.min(1400, Math.round(margin * 1.72));
                      below = Math.min(180, Math.round(margin * 0.28));
                    }
                    if (dh + above + below > maxCssH) {
                      var avail = Math.max(0, maxCssH - dh);
                      var ratio = avail / Math.max(1, above + below);
                      above = Math.floor(above * ratio);
                      below = Math.floor(below * ratio);
                    }
                  }
                  var tl = settledFolded ? needL : dl;
                  var tw = settledFolded ? needW : dw;
                  var rawTh = dh + above + below;
                  var th = margin > 0 ? Math.min(maxCssH, Math.ceil(rawTh / 64) * 64) : rawTh;
                  var tt = dt - above;
                  if (!tallSnap.canvas) {
                    tallSnap.canvas = document.createElement('canvas');
                    tallSnap.ctx = tallSnap.canvas.getContext('2d');
                  }
                  var pw = Math.max(2, Math.round(tw * dprNow)), ph = Math.max(2, Math.round(th * dprNow));
                  if (tallSnap.canvas.width !== pw || tallSnap.canvas.height !== ph) { tallSnap.canvas.width = pw; tallSnap.canvas.height = ph; }
                  tallSnap.ctx.setTransform(1, 0, 0, 1, 0, 0);
                  // 先铺一层不透明页面底色，避免视口底边以下（noClip 超出 body 高度区域）出现 alpha < 255 透明像素导致折射偏色。
                  tallSnap.ctx.fillStyle = 'rgb(' + Math.round(surface[0] * 255) + ',' + Math.round(surface[1] * 255) + ',' + Math.round(surface[2] * 255) + ')';
                  tallSnap.ctx.fillRect(0, 0, pw, ph);
                  tallSnap.ctx.setTransform(dprNow, 0, 0, dprNow, 0, 0);
                  var found = { pinned: [], loose: false, touched: false };
                  drawDom(tallSnap.ctx, document.body, {
                    origin: { left: tl, top: tt },
                    region: { left: tl, top: tt, right: tl + tw, bottom: tt + th },
                    skip: function(el) { return shouldSkipForSnapshot(el, root); },
                    onStale: function() {
                      if (disposed || !active) return;
                      if (performance.now() - lastScrollAt < 180) {
                        queueDeferredDockRefresh();
                        return;
                      }
                      paintStamp = '';
                      tallSnap.stale = true;
                      view.dirty = true;
                      engine.wake();
                    },
                    found: found,
                    noClip: (!scrollerStopsAboveDock && scroller && scroller.nodeType === 1) ? scroller : null
                  });
                  tallSnap.left = tl; tallSnap.top = tt; tallSnap.cssW = tw; tallSnap.cssH = th; tallSnap.dpr = dprNow;
                  tallSnap.narrow = tw < dw - 20;
                  tallSnap.scrollEl = scroller;
                  tallSnap.scrollAt = curScrollTop;
                  tallSnap.key = snapKey;
                  // 区域内真的被画进去的固定/吸顶元素，会让"窗口平移"画错：这类页面退回逐次重拍。
                  // 例外：包着当前滚动容器的固定壳（iOS 下 .app-container 是整屏 fixed，里面内容跟着滚动走，不会画错），以及 toast / 通知这类非内容浮层，都不算。
                  var pinnedIn = scrollerStopsAboveDock;
                  if (!pinnedIn) {
                    for (var pi = 0; pi < found.pinned.length; pi++) {
                      var pel = found.pinned[pi];
                      if (scroller && scroller !== window && scroller.nodeType === 1 && pel.contains(scroller)) continue;
                      if (pel.id === 'toastContainer' || pel.id === 'notificationContainer' || (pel.classList && (pel.classList.contains('toast-container') || pel.classList.contains('notification-container')))) continue;
                      var pr = pel.getBoundingClientRect();
                      if (pr.width > 0 && pr.height > 0 && pr.right > tl && pr.left < tl + tw && pr.bottom > tt && pr.top < tt + th) { pinnedIn = true; break; }
                    }
                  }
                  tallSnap.ok = !pinnedIn;
                  tallSnap.staticOk = scrollerStopsAboveDock;
                  tallSnap.stale = false;
                  tallSnap.dirtyUpload = false;
                  tallSnap.captures++;
                  lastRepaintCost = performance.now() - t0;
                  lastCaptureAt = performance.now();
                  tallSnap.captureMs = lastRepaintCost;
                  view.bgFromCopy = false;
                  delta = 0;
                  captured = true;
                } else {
                  tallSnap.copies++;
                  view.bgFromCopy = true;
                }
                tallSnap.lastDelta = delta;
                tallSnap.win = { dl: dl, dt: dt, dw: dw, dh: dh, needL: needL, needW: needW };
                var srcY = staticHit ? (dt - tallSnap.top) : ((dt - tallSnap.top) + delta);
                var clampedSrcY = Math.max(0, Math.min(Math.max(0, tallSnap.cssH - dh), srcY));
                var cW = tallSnap.canvas.width || 1;
                var cH = tallSnap.canvas.height || 1;
                dockBackUv[0] = (dw * tallSnap.dpr) / cW;
                dockBackUv[1] = (dh * tallSnap.dpr) / cH;
                dockBackUv[2] = ((dl - tallSnap.left) * tallSnap.dpr) / cW;
                dockBackUv[3] = 1 - ((clampedSrcY + dh) * tallSnap.dpr) / cH;
                if (captured || tallSnap.dirtyUpload || !hasBackTex) {
                  tallSnap.dirtyUpload = false;
                  return tallSnap.canvas;
                }
                return false;
              } else {
                if (paintStamp === stamp) return false;
                paintStamp = stamp;
                back.translate(padX, padTop);
                var rootSt = getComputedStyle(root);
                if (isVisibleColorCss(rootSt.backgroundColor)) {
                  var rr = Math.min(parseFloat(rootSt.borderTopLeftRadius) || 0, root.offsetWidth / 2, root.offsetHeight / 2);
                  back.beginPath();
                  if (back.roundRect) back.roundRect(0, 0, root.offsetWidth, root.offsetHeight, rr);
                  else back.rect(0, 0, root.offsetWidth, root.offsetHeight);
                  back.fillStyle = rootSt.backgroundColor;
                  back.fill();
                }
              }
            },
            refract: lerp(12, 37, isDock ? optics : pc) * LENS_OPTICS * lerp(0.25, 1, isDock ? optics : pc),
            magnify: 0.12 * (isDock ? optics : pc),
            dispersion: 0.12 * (isDock ? optics : pc),
            blurCenter: isDock ? 0 : lerp(0.35, 2.5, frost),
            blurEdge: isDock ? 0.8 : lerp(2.2, 3.2, frost),
            frost: frost
          },
          cursorLight: isDock,
          pointerLight: true,
          reflection: undefined,
          screenX: box.left + mx.x,
          screenY: box.top + my.x
        };
      },
      drawn: function() {
        if (disposed || !active || root.hasAttribute('data-glass-moving')) return;
        root.setAttribute('data-glass-moving', '1');
        root.setAttribute('data-glass-traveling', '1');
      },
      lost: function() {
        pressed = false;
        dragging = false;
        stop();
        if (!disposed) {
          if (api) api.dispose();
          else {
            disposed = true;
            root.removeAttribute('data-glass-webgl');
            root.removeAttribute('data-glass-moving');
            root.removeAttribute('data-glass-traveling');
            canvas.remove();
            attachedLenses.delete(root);
          }
        }
      }
    };

    engine.add(view);
    var unregister = function() { engine.remove(view); };
    // Watch overlays (plus panel, filters, dialogs) opening or closing over the page:
    // the resting snapshot must not keep showing glass over a dismissed overlay.
    var restRefresher = holdRestLens ? function() {
      if (disposed || !active) return;
      tallSnap.stale = true;
      paintStamp = '';
      view.dirty = true;
      engine.wake();
    } : null;
    if (restRefresher) dockRestRefreshers.add(restRefresher);

    function sync(slide) {
      if (disposed) return;
      var fold = readFoldGoal();
      if (fold) {
        // 折叠/展开中：胶囊就是折叠后的那颗，位置以 rail 写在指示器上的为准。
        if (!target) measure();
        target = fold;
        if (tallSnap.narrow && !isFolded()) paintStamp = '';
        if (!active) start();
        view.dirty = true;
        engine.wake();
        return;
      }
      var next = measure();
      if (!next) {
        // The Dock is hidden (keyboard open, an immersive panel): release the lens until it returns.
        if (active) stop();
        return;
      }
      var old = target;
      var same = !!old && Math.abs(next.x - old.x) < 0.5 && Math.abs(next.y - old.y) < 0.5 && Math.abs(next.w - old.w) < 0.5 && Math.abs(next.h - old.h) < 0.5;
      if (highlightEl && !root.classList.contains('is-dragging') && opts.syncHighlight) {
        highlightEl.style.width = next.w + 'px';
        highlightEl.style.height = next.h + 'px';
        highlightEl.style.transform = 'translate3d(' + (next.x - next.w / 2) + 'px,' + (next.y - next.h / 2) + 'px,0)';
        highlightEl.style.opacity = '1';
      }
      if (same) {
        // After a collapse/expand round trip the target is unchanged: bring the resting
        // Dock lens back instead of waiting for the next tab change or press.
        if (holdRestLens && !active && view.visible && !MOTION_OFF_CHECK()) {
          target = next;
          start();
          view.dirty = true;
          engine.wake();
        }
        return;
      }
      if (!slide || !old || !view.visible || MOTION_OFF_CHECK()) {
        target = next;
        if (active && !pressed && !dragging) stop();
        if (holdRestLens && view.visible && !MOTION_OFF_CHECK()) {
          start();
          view.dirty = true;
          engine.wake();
        }
        return;
      }
      start();
      target = next;
      paintStamp = '';
      view.dirty = true;
      engine.wake();
      if (isDock) {
        if (dockRefreshRaf) cancelAnimationFrame(dockRefreshRaf);
        dockRefreshRaf = requestAnimationFrame(function() {
          dockRefreshRaf = 0;
          invalidateDockSnapshot();
        });
      }
    }

    sync(false);

    var ac = new AbortController();
    var sig = ac.signal;
    var releaseTimer = 0;

    root.addEventListener('pointerdown', function(ev) {
      if (disposed || isFolded() || MOTION_OFF_CHECK()) return;
      if (ev.isPrimary === false || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
      var btn = ev.target && ev.target.closest && ev.target.closest(optionsSelector);
      if (!btn || !root.contains(btn) || btn.disabled) return;
      if (releaseTimer) { clearTimeout(releaseTimer); releaseTimer = 0; }
      if (!target) target = measure();
      if (!target) return;
      pressed = true;
      start();
      view.dirty = true;
      engine.wake();
    }, { signal: sig, passive: true });

    function onRelease() {
      if (!pressed) return;
      pressed = false;
      if (releaseTimer) clearTimeout(releaseTimer);
      releaseTimer = setTimeout(function() {
        releaseTimer = 0;
        sync(true);
        if (active && !disposed) engine.wake();
      }, 24);
    }
    window.addEventListener('pointerup', onRelease, { signal: sig, passive: true });
    window.addEventListener('pointercancel', onRelease, { signal: sig, passive: true });
    window.addEventListener('blur', onRelease, { signal: sig, passive: true });

    var mo = new MutationObserver(function() {
      if (disposed) return;
      if (root.classList.contains('is-dragging')) {
        if (!target) target = measure();
        start();
        engine.wake();
        return;
      }
      sync(true);
    });
    mo.observe(root, { attributes: true, subtree: true, attributeFilter: ['class', 'aria-selected', 'aria-checked'] });
    // rail 把折叠胶囊写进指示器是在它自己的帧上做的：写完落地就跟上。
    var foldMo = null;
    if (isDock && highlightEl && typeof MutationObserver === 'function') {
      foldMo = new MutationObserver(function() {
        if (!disposed && isCollapsed()) sync(true);
      });
      foldMo.observe(highlightEl, { attributes: true, attributeFilter: ['style'] });
    }

    var ro = typeof ResizeObserver === 'function' ? new ResizeObserver(function() { sync(false); }) : null;
    if (ro) ro.observe(root);

    var dockPanelMo = null;
    var dockContentMo = null;
    var dockPendingRefresh = false;
    var dockPendingTimer = 0;
    function queueDeferredDockRefresh() {
      dockPendingRefresh = true;
      if (dockPendingTimer) return;
      var flushPending = function() {
        var elapsed = performance.now() - lastScrollAt;
        if (elapsed < 180) {
          dockPendingTimer = setTimeout(flushPending, Math.max(24, Math.ceil(180 - elapsed)));
          return;
        }
        dockPendingTimer = 0;
        if (disposed || !dockPendingRefresh || !active) return;
        dockPendingRefresh = false;
        tallSnap.stale = true;
        if (pressed || dragging) { invalidateDockSnapshot(); return; }
        scheduleRestRefresh(120);
      };
      dockPendingTimer = setTimeout(flushPending, 180);
    }
    var lastRepaintCost = 0;
    function scheduleRestRefresh(delay) {
      if (restRefreshTimer) return;
      restRefreshTimer = setTimeout(function() {
        restRefreshTimer = 0;
        if (!disposed && active && !pressed && !dragging) invalidateDockSnapshot();
      }, delay);
    }
    if (isDock) {
      // The resting lens shows the page behind the Dock. Scrolling and late content (feed,
      // photos, lazy images) must refresh its snapshot; repainting it on every mutation or
      // scroll frame would walk the DOM needlessly, so refreshes are coalesced.
      // With direct GPU UV panning, in-range scroll frames cost zero DOM walks and zero
      // texture uploads; only boundary crossings trigger a recapture with short adaptive cooldown.
      function restRefreshDelay() {
        var d = Math.round(lastRepaintCost * 6);
        return d < 48 ? 48 : d > 140 ? 140 : d;
      }
      function watchDockContent() {
        if (dockContentMo) { dockContentMo.disconnect(); dockContentMo = null; }
        var aiPanel = document.getElementById('panelAiChat');
        if (aiPanel && !aiPanel.classList.contains('hidden')) {
          // 小猫 AI 消息滚动区位于输入条上方且在 shouldSkipForSnapshot 中已跳过，
          // 不再对 #aiChatMessagesArea 挂 subtree/characterData 监听，避免切页及流式输出反复重拍 Dock 快照。
          return;
        }
        var panel = document.querySelector('.dock-panel.active');
        if (!panel) return;
        dockContentMo = new MutationObserver(function() {
          if (disposed || !active) return;
          // 滚动活跃期内（180ms 内有滚动）先攒着不作废快照，等滚停再一次重拍；滚动中帖子进屏、懒加载这类高频变更不再每次都触发全量重拍。
          if (performance.now() - lastScrollAt < 180) {
            queueDeferredDockRefresh();
            return;
          }
          tallSnap.stale = true;
          if (pressed || dragging) { invalidateDockSnapshot(); return; }
          scheduleRestRefresh(200);
        });
        dockContentMo.observe(panel, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['class', 'src', 'srcset', 'poster', 'hidden'],
          attributeOldValue: true
        });
      }
      dockPanelMo = new MutationObserver(function() {
        if (disposed) return;
        lastScrollEl = null;
        cachedScrollEl = null;
        cachedScrollCheckAt = 0;
        tallSnap.scrollEl = null;
        scrollSpeed = 0;
        scrollDir = 0;
        tallSnap.stale = true;
        invalidateDockSnapshot();
        watchDockContent();
        if (dockTransitionTimer) clearTimeout(dockTransitionTimer);
        var aiPanelEl = document.getElementById('panelAiChat');
        var aiOpen = !!(aiPanelEl && !aiPanelEl.classList.contains('hidden'));
        dockTransitionTimer = setTimeout(function() {
          dockTransitionTimer = 0;
          if (disposed || !active) return;
          tallSnap.stale = true;
          invalidateDockSnapshot();
          watchDockContent();
        }, aiOpen ? 260 : 210);
      });
      document.querySelectorAll('.dock-panel, #panelAiChat').forEach(function(p) {
        dockPanelMo.observe(p, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      });
      var aiPanelAnimTarget = document.getElementById('panelAiChat');
      if (aiPanelAnimTarget) {
        aiPanelAnimTarget.addEventListener('animationend', function(ev) {
          if (disposed || !active) return;
          if (ev && ev.target !== aiPanelAnimTarget) return;
          if (dockTransitionTimer) { clearTimeout(dockTransitionTimer); dockTransitionTimer = 0; }
          tallSnap.stale = true;
          invalidateDockSnapshot();
          watchDockContent();
        }, { signal: sig, passive: true });
      }
      var onViewportShift = function() {
        if (disposed || !active) return;
        cachedScrollCheckAt = 0;
        var vw = window.innerWidth || 0;
        var vh = window.innerHeight || 0;
        var majorResize = Math.abs(vw - lastViewportW) > 2 || Math.abs(vh - lastViewportH) > 140;
        lastViewportW = vw;
        lastViewportH = vh;
        // iOS Safari address bar smoothly shifts visualViewport height by ~50-90px while scrolling:
        // keep tallSnap alive so GPU UV panning simply tracks the new Dock top without full DOM re-capture.
        if (majorResize || !tallSnap.ok) tallSnap.stale = true;
        invalidateDockSnapshot();
      };
      window.addEventListener('xtj:visual-viewport-change', onViewportShift, { signal: sig, passive: true });
      if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
        window.visualViewport.addEventListener('resize', onViewportShift, { signal: sig, passive: true });
      }
      var lastWinScrollAt = 0;
      var onDockScroll = function(e) {
        if (disposed || !active) return;
        var el = scrollerOf(e);
        var now = performance.now();
        if (el === window) {
          if (now - lastWinScrollAt < 2) return;
          lastWinScrollAt = now;
        } else if (el && el.nodeType === 1) {
          if (el === cachedScrollEl && (now - cachedScrollCheckAt) < 400) {
            if (!cachedScrollAllowed) return;
          } else {
            cachedScrollEl = el;
            cachedScrollCheckAt = now;
            cachedScrollAllowed = false;
            if (el.scrollHeight <= el.clientHeight + 2) return;
            if (shouldSkipForSnapshot(el, root)) return;
            var inActive = false;
            var aiPanel = document.getElementById('panelAiChat');
            if (aiPanel && !aiPanel.classList.contains('hidden')) {
              inActive = aiPanel.contains(el);
            } else {
              var activePanel = document.querySelector('.dock-panel.active');
              inActive = !!(activePanel && activePanel.contains(el));
            }
            if (!inActive) return;
            // 聊天/小猫 AI 消息滚动区底边停在输入栏上方，未延伸到 Dock 背后：
            // 滚动消息列表不会改变 Dock 后方像素，无需每帧重拍 DOM（既省电又杜绝聊天滚动卡顿）。
            var elRect = el.getBoundingClientRect();
            var dockRect = root.getBoundingClientRect();
            if (elRect.height > 0 && dockRect.height > 0 && elRect.bottom < dockRect.top - 8) return;
            cachedScrollAllowed = true;
          }
        }
        lastScrollEl = el;
        var pos = scrollTopOf(el);
        if (lastScrollAt && el === tallSnap.scrollEl) {
          var span = now - lastScrollAt;
          var dy = pos - lastScrollPos;
          if (Math.abs(dy) >= 1) scrollDir = dy > 0 ? 1 : -1;
          if (span > 0) scrollSpeed = Math.abs(dy) / span * 1000;
        }
        lastScrollAt = now;
        lastScrollPos = pos;
        if (tallSnap.scrollEl && el !== tallSnap.scrollEl) tallSnap.stale = true;
        if (pressed || dragging) { invalidateDockSnapshot(); return; }
        // 快照还盖得住这次滚动：立刻通知 GPU 更新 uBackUv 偏移（零 DOM、零 2D 拷贝、零纹理上传），折射与左右拖拽同级顺滑。
        var win = tallSnap.win;
        if (win && tallSnap.scrollEl === el && tallCovers(win.needL, win.dt, win.needW, win.dh, pos - tallSnap.scrollAt)) {
          invalidateDockSnapshot();
          return;
        }
        // 滑出当前快照余量：若距上次捕拍已过短冷却，下一帧立刻无缝续拍（零 140~360ms 冻结延迟）。
        var cooldown = restRefreshDelay();
        var sinceCap = now - lastCaptureAt;
        if (sinceCap >= cooldown) {
          invalidateDockSnapshot();
          return;
        }
        scheduleRestRefresh(Math.max(16, Math.ceil(cooldown - sinceCap)));
      };
      var onDockImgLoad = function(e) {
        if (disposed || !active) return;
        var img = e && e.target;
        if (!img || !(img instanceof HTMLImageElement) || !img.complete || !img.naturalWidth) return;
        if (!tallSnap.ok || tallSnap.stale || !tallSnap.canvas || !tallSnap.ctx || !tallSnap.scrollEl) return;
        if (shouldSkipForSnapshot(img, root)) return;
        if (tallSnap.scrollEl !== window && (tallSnap.scrollEl.nodeType !== 1 || !tallSnap.scrollEl.contains(img))) return;
        var r = img.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return;
        var delta = scrollTopOf(tallSnap.scrollEl) - tallSnap.scrollAt;
        var bx = r.left - tallSnap.left;
        var by = (r.top - tallSnap.top) + delta;
        if (bx + r.width <= 0 || bx >= tallSnap.cssW || by + r.height <= 0 || by >= tallSnap.cssH) return;
        if (drawImagePatch(tallSnap.ctx, img, { x: bx, y: by, w: r.width, h: r.height }, tallSnap.dpr)) {
          tallSnap.dirtyUpload = true;
          invalidateDockSnapshot();
        }
      };
      document.addEventListener('load', onDockImgLoad, { capture: true, passive: true, signal: sig });
      document.addEventListener('scroll', onDockScroll, { capture: true, passive: true, signal: sig });
      window.addEventListener('scroll', onDockScroll, { signal: sig, passive: true });
      watchDockContent();
    }

    var api = {
      sync: sync,
      dispose: function() {
        if (disposed) return;
        disposed = true;
        if (releaseTimer) clearTimeout(releaseTimer);
        if (dockRefreshRaf) cancelAnimationFrame(dockRefreshRaf);
        if (restRefreshTimer) { clearTimeout(restRefreshTimer); restRefreshTimer = 0; }
        if (dockPendingTimer) { clearTimeout(dockPendingTimer); dockPendingTimer = 0; }
        if (dockTransitionTimer) { clearTimeout(dockTransitionTimer); dockTransitionTimer = 0; }
        ac.abort();
        mo.disconnect();
        if (foldMo) foldMo.disconnect();
        if (dockPanelMo) dockPanelMo.disconnect();
        if (dockContentMo) dockContentMo.disconnect();
        if (restRefresher) dockRestRefreshers.delete(restRefresher);
        if (ro) ro.disconnect();
        unregister();
        canvas.remove();
        root.removeAttribute('data-glass-webgl');
        root.removeAttribute('data-glass-moving');
        root.removeAttribute('data-glass-traveling');
        attachedLenses.delete(root);
      }
    };
    attachedLenses.set(root, api);
    return api;
  }

  // ── 2. Switch Adapter (Verbatim bilalgursen/liquid-glass Switch WebGL2 optical glass knob) ──
  var SW_TRACK = { w: 137, h: 60 };
  var SW_KNOB = { w: 81, h: 51 };
  var SW_PAD = (SW_TRACK.h - SW_KNOB.h) / 2;
  var SW_MARGIN = { x: 60, top: 50, bottom: 130 };
  var attachedSwitches = new WeakMap();

  function attachSwitch(trackEl, opts) {
    if (!trackEl) return null;
    // ★ 2026-12-09：带 data-glass-skip 的元素（自身或祖先）跳过 WebGL 玻璃开关特效，
    //   回退到原生 CSS 开关。部分 iOS/WebGL2 设备会把方块 canvas 渲染成整块纯黑，
    //   盖住设置项文字。集中在此守卫，覆盖所有挂载点（面板/设置页/筛选/群设置）。
    var skipHost = (trackEl.hasAttribute && trackEl.hasAttribute('data-glass-skip'))
      ? trackEl
      : (trackEl.closest ? trackEl.closest('[data-glass-skip]') : null);
    if (skipHost) return null;
    if (attachedSwitches.has(trackEl)) return attachedSwitches.get(trackEl) || null;
    var rt = safeGetRuntime();
    if (!rt) return null;

    var heightPx = (opts && opts.height) || 26;
    var unit = heightPx / SW_TRACK.h;
    var w = SW_TRACK.w * unit;
    var h = SW_TRACK.h * unit;
    var travel = SW_TRACK.w - SW_KNOB.w - SW_PAD * 2;
    var lensScale = 1.55;
    var refraction = 26;
    var knobBounce = 0.3;

    var readChecked = opts.readChecked;
    var readDisabled = opts.readDisabled || function() { return false; };
    var eventHost = opts.eventHost || trackEl;

    var sim = {
      on: !!readChecked(),
      pos: { x: readChecked() ? 1 : 0, v: 0 },
      press: { x: 0, v: 0 },
      pressed: false,
      dragPos: null
    };

    var canvas = document.createElement('canvas');
    canvas.className = 'xtj-lg-switch-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;pointer-events:none;z-index:3;left:' + (-SW_MARGIN.x * unit).toFixed(2) + 'px;top:' + (-SW_MARGIN.top * unit).toFixed(2) + 'px;width:' + ((SW_TRACK.w + SW_MARGIN.x * 2) * unit).toFixed(2) + 'px;height:' + ((SW_TRACK.h + SW_MARGIN.top + SW_MARGIN.bottom) * unit).toFixed(2) + 'px;';
    trackEl.appendChild(canvas);

    var mounted = false;
    var handle = null;
    var disposed = false;
    var pendingInvalidate = false;
    function invalidateSwitch() {
      if (handle) handle.invalidate();
      else pendingInvalidate = true;
    }
    var specFn = function() {
      var accent = isDarkTheme() ? '#4cc08f' : '#2f9d73';
      return {
        width: (SW_TRACK.w + SW_MARGIN.x * 2) * unit,
        height: (SW_TRACK.h + SW_MARGIN.top + SW_MARGIN.bottom) * unit,
        unit: unit,
        cursorLight: false,
        step: function(dt, reduced) {
          var target = sim.dragPos !== null ? sim.dragPos : (sim.on ? 1 : 0);
          if (reduced || MOTION_OFF_CHECK()) {
            sim.pos.x = target; sim.pos.v = 0;
            sim.press.x = sim.pressed ? 1 : 0; sim.press.v = 0;
            return false;
          }
          var travelling = sim.dragPos === null && Math.abs(sim.pos.x - target) > 0.08;
          var a = sim.dragPos !== null
            ? ctrlStepSpring(sim.pos, target, 40, 1, dt)
            : ctrlStepSpring(sim.pos, target, 15, 1 - knobBounce, dt);
          var b = ctrlStepSpring(sim.press, (sim.pressed || travelling) ? 1 : 0, PRESS.omega, PRESS.zeta, dt);
          return a || b;
        },
        draw: function(bg, _fg, tokens) {
          if (!mounted) {
            mounted = true;
            trackEl.setAttribute('data-lg-switch-ready', '1');
          }
          var dis = !!readDisabled();
          canvas.style.opacity = dis ? '0.45' : '1';
          drawTrack(bg, {
            x: SW_MARGIN.x * unit,
            y: (SW_MARGIN.top + SW_TRACK.h / 2) * unit,
            length: w,
            height: h,
            fillEnd: (SW_MARGIN.x + SW_TRACK.w) * unit,
            track: tokens.track,
            accent: accent,
            fillOpacity: saturate(sim.pos.x)
          });
          var k = (SW_KNOB.h * lensScale) / 120;
          var o = Object.assign({}, scaleOptics(sliderOptics, k), { refraction: refraction, cornerRadius: 999 });
          var lens = pressedLens(sim.press.x, SW_KNOB, { w: SW_KNOB.w * lensScale, h: SW_KNOB.h * lensScale }, 1, o);
          return Object.assign({}, lens, {
            x: SW_MARGIN.x + SW_PAD + SW_KNOB.w / 2 + sim.pos.x * travel,
            y: SW_MARGIN.top + SW_TRACK.h / 2,
            stretchX: 1,
            stretchY: 1,
            shiftX: 0,
            frostCenter: '#ffffff',
            frostEdge: '#e9ebef'
          });
        }
      };
    };
    Promise.resolve(rt).then(function(resolvedRt) {
      if (disposed || !resolvedRt || typeof resolvedRt.createView !== 'function') return null;
      return resolvedRt.createView(canvas, specFn);
    }).then(function(h) {
      if (disposed) { if (h && h.dispose) h.dispose(); return; }
      handle = h;
      if (pendingInvalidate && handle) { pendingInvalidate = false; handle.invalidate(); }
    }).catch(function() {});

    function syncState() {
      var next = !!readChecked();
      sim.on = next;
      invalidateSwitch();
    }

    var ac = new AbortController();
    var sig = ac.signal;
    eventHost.addEventListener('pointerdown', function(ev) {
      if (readDisabled() || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
      sim.pressed = true;
      invalidateSwitch();
    }, { signal: sig, passive: true });
    function clearPress() {
      if (!sim.pressed) return;
      sim.pressed = false;
      sim.dragPos = null;
      setTimeout(syncState, 16);
      invalidateSwitch();
    }
    window.addEventListener('pointerup', clearPress, { signal: sig, passive: true });
    window.addEventListener('pointercancel', clearPress, { signal: sig, passive: true });
    if (opts.inputEl) {
      opts.inputEl.addEventListener('change', syncState, { signal: sig });
    }
    var mo = new MutationObserver(syncState);
    mo.observe(eventHost, { attributes: true, subtree: true, attributeFilter: ['class', 'aria-pressed', 'aria-checked', 'disabled'] });

    var api = {
      sync: syncState,
      dispose: function() {
        disposed = true;
        ac.abort();
        mo.disconnect();
        if (handle && handle.dispose) handle.dispose();
        canvas.remove();
        trackEl.removeAttribute('data-lg-switch-ready');
        attachedSwitches.delete(trackEl);
      }
    };
    attachedSwitches.set(trackEl, api);
    return api;
  }

  // ── 3. GlassSurface Adapter (Card, Popup/Dropdown/Select/Dialog, Pill/Button) ──
  var SURFACE_PRESETS = {
    card: {
      tintLight: 0.90,
      tintDark: 0.76,
      colorLight: [1, 1, 1],
      colorDark: [32 / 255, 36 / 255, 35 / 255],
      blur: 6,
      frostMix: 1,
      frostEdge: 1,
      saturation: 1.5,
      bendMode: 'radial',
      bendDepth: 0.7,
      bendCurve: 12,
      borderLight: null,
      borderDark: { color: [1, 1, 1], alpha: 0.45, width: 0.95 },
      outlineDark: { color: [0, 0, 0], alpha: 0.17, width: 0.1 },
      light: 0
    },
    popup: {
      tintLight: 0.52,
      tintDark: 0.64,
      colorLight: [1, 1, 1],
      colorDark: [20 / 255, 24 / 255, 23 / 255],
      blur: 6.5,
      frostMix: 0.85,
      frostEdge: 1.15,
      saturation: 1.65,
      bendMode: 'radial',
      bendDepth: 0.85,
      bendCurve: 9,
      borderLight: { color: [0, 0, 0], alpha: 0.06, width: 0.4 },
      borderDark: { color: [1, 1, 1], alpha: 0.36, width: 0.5 },
      outlineDark: null,
      light: 0
    },
    pill: {
      tintLight: 0.74,
      tintDark: 0.60,
      colorLight: [1, 1, 1],
      colorDark: [32 / 255, 36 / 255, 35 / 255],
      blur: 5,
      frostMix: 0.92,
      frostEdge: 1.1,
      saturation: 1.45,
      bendMode: 'radial',
      bendDepth: 0.75,
      bendCurve: 10,
      borderLight: { color: [0, 0, 0], alpha: 0.06, width: 0.5 },
      borderDark: { color: [1, 1, 1], alpha: 0.28, width: 0.6 },
      outlineDark: null,
      light: 0
    }
  };

  var attachedSurfaces = new WeakMap();

  function attachSurface(host, presetName) {
    if (!host || attachedSurfaces.has(host)) return attachedSurfaces.get(host) || null;
    var engine = safeGetEngine();
    if (!engine) return null;
    var preset = SURFACE_PRESETS[presetName] || SURFACE_PRESETS.card;

    var canvas = document.createElement('canvas');
    canvas.className = 'xtj-lg-surface-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;pointer-events:none;z-index:0;';
    host.insertBefore(canvas, host.firstChild);
    var ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return null; }

    var ready = false;
    var snapKey = '';
    var lastSnapAt = 0;
    function clearReady() {
      if (ready || host.hasAttribute('data-glass-ready')) {
        ready = false;
        snapKey = '';
        host.removeAttribute('data-glass-ready');
      }
    }
    var view = {
      canvas: canvas,
      ctx: ctx,
      dirty: true,
      visible: true,
      choices: false,
      step: function() { return false; },
      lens: function() {
        if (host.classList.contains('is-closing') || host.hidden) { clearReady(); return null; }
        if (host.id === 'aiPlusPanelShell' && !host.classList.contains('open')) { clearReady(); return null; }
        var st = getComputedStyle(host);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.15) { clearReady(); return null; }
        var isAiComposerPill = !!(presetName === 'pill' && host.classList && host.classList.contains('ai-dm-composer-pill'));
        if (isAiComposerPill) {
          var dockEl = document.getElementById('dockBar');
          var aiPanelEl = document.getElementById('panelAiChat');
          if ((dockEl && dockEl.hasAttribute('data-glass-traveling')) || (aiPanelEl && aiPanelEl.classList.contains('is-entering'))) {
            clearReady();
            markDirty(220);
            return null;
          }
        }
        var w = host.clientWidth || host.offsetWidth;
        var h = host.clientHeight || host.offsetHeight;
        if (w < 8 || h < 8) { clearReady(); return null; }
        var box = host.getBoundingClientRect();
        if (box.width < 8 || box.height < 8) { clearReady(); return null; }
        // Wait while CSS transform scale morph is still shrinking/growing sharply, then retry;
        // keep CSS glass fallback active until WebGL repaints so reopening never flashes transparent.
        if (Math.abs(box.width - w) > 12 || Math.abs(box.height - h) > 12) {
          clearReady();
          markDirty(90);
          return null;
        }
        var dark = isDarkTheme();
        var radius = Math.min(parseFloat(st.borderTopLeftRadius) || 24, w / 2, h / 2);
        var unit = Math.max(h / DESIGN_HEIGHT, 0.25);
        var s = engine.resolveColor(surfaceColorOf(host.parentElement));
        var bd = dark ? preset.borderDark : preset.borderLight;
        var snapshotRoot = (presetName === 'pill' && host.classList && host.classList.contains('ai-dm-composer-pill') && host.parentElement)
          ? host.parentElement
          : document.body;
        return {
          left: 0,
          top: host.scrollTop || 0,
          width: w,
          height: h,
          unit: unit,
          cx: w / 2,
          cy: h / 2,
          hx: w / 2,
          hy: h / 2,
          radius: radius,
          bodyX: 0,
          bevel: 42,
          shadow: 0,
          shadowSoftness: 0,
          shadowOffset: 0,
          strength: preset.light,
          color: dark ? preset.colorDark : preset.colorLight,
          surface: [s[0], s[1], s[2]],
          edgeClear: 0,
          border: bd ? bd.color : undefined,
          borderAlpha: bd ? bd.alpha : 0,
          borderWidth: bd ? bd.width : 0,
          outline: dark && preset.outlineDark ? preset.outlineDark : undefined,
          refraction: {
            paint: function(back) {
              var key = Math.round(box.left) + ',' + Math.round(box.top) + ',' + w + 'x' + h + ',' + (dark ? 'd' : 'l');
              var now = performance.now();
              if (key === snapKey && now - lastSnapAt < 400) return false;
              snapKey = key;
              lastSnapAt = now;
              drawDom(back, snapshotRoot, {
                origin: { left: box.left, top: box.top },
                region: { left: box.left, top: box.top, right: box.left + w, bottom: box.top + h },
                skip: function(el) { return shouldSkipForSnapshot(el, host); },
                onStale: function() { snapKey = ''; view.dirty = true; engine.wake(); }
              });
            },
            refract: 1,
            magnify: 0,
            dispersion: 0,
            blurCenter: 0,
            blurEdge: 0,
            frost: dark ? preset.tintDark : preset.tintLight,
            blur: preset.blur,
            blurMix: preset.frostMix,
            radial: 0.065
          },
          tune: {
            bendCurve: preset.bendCurve,
            bendDepth: preset.bendDepth,
            saturation: preset.saturation,
            frostEdge: preset.frostEdge
          },
          cursorLight: false,
          pointerLight: false,
          screenX: box.left + w / 2,
          screenY: box.top + h / 2
        };
      },
      drawn: function() {
        if (!ready) {
          ready = true;
          host.setAttribute('data-glass-ready', '1');
        }
      },
      lost: function() {
        ready = false;
        snapKey = '';
        host.removeAttribute('data-glass-ready');
        if (!surfaceDisposed) {
          if (api) api.dispose();
          else {
            surfaceDisposed = true;
            canvas.remove();
            attachedSurfaces.delete(host);
          }
        }
      }
    };

    var surfaceDisposed = false;
    engine.add(view);
    var unregister = function() { engine.remove(view); };
    var dirtyTimer = 0;
    var dirtyRaf = 0;
    function markDirtyNow() {
      if (surfaceDisposed || dirtyRaf) return;
      dirtyRaf = requestAnimationFrame(function() {
        dirtyRaf = 0;
        if (surfaceDisposed) return;
        view.dirty = true;
        engine.wake();
      });
    }
    function markDirty(delay) {
      if (surfaceDisposed) return;
      if (delay) {
        if (dirtyTimer) clearTimeout(dirtyTimer);
        dirtyTimer = setTimeout(function() { dirtyTimer = 0; markDirtyNow(); }, delay);
      } else {
        markDirtyNow();
      }
    }

    var ac = new AbortController();
    host.addEventListener('scroll', function() {
      canvas.style.top = host.scrollTop + 'px';
      markDirty(60);
    }, { signal: ac.signal, passive: true });
    host.addEventListener('transitionend', function(ev) { if (ev.target === host) markDirty(20); }, { signal: ac.signal, passive: true });
    host.addEventListener('animationend', function(ev) { if (ev.target === host) markDirty(20); }, { signal: ac.signal, passive: true });

    var lastW = 0, lastH = 0;
    var ro = typeof ResizeObserver === 'function' ? new ResizeObserver(function() {
      var nw = host.clientWidth || host.offsetWidth;
      var nh = host.clientHeight || host.offsetHeight;
      if (nw !== lastW || nh !== lastH) {
        lastW = nw; lastH = nh;
        snapKey = '';
        markDirty(40);
      }
    }) : null;
    if (ro) ro.observe(host);
    var mo = new MutationObserver(function(records) {
      for (var i = 0; i < records.length; i++) {
        var t = records[i].target;
        if (t && t.tagName === 'CANVAS') continue;
        if (t === host && records[i].attributeName === 'data-glass-ready') continue;
        snapKey = '';
        markDirty(220);
        break;
      }
    });
    mo.observe(host, { attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden'] });

    markDirty(240);

    var api = {
      refresh: function() { snapKey = ''; markDirtyNow(); },
      dispose: function() {
        if (surfaceDisposed) return;
        surfaceDisposed = true;
        if (dirtyTimer) clearTimeout(dirtyTimer);
        if (dirtyRaf) cancelAnimationFrame(dirtyRaf);
        ac.abort();
        if (ro) ro.disconnect();
        mo.disconnect();
        unregister();
        canvas.remove();
        host.removeAttribute('data-glass-ready');
        attachedSurfaces.delete(host);
      }
    };
    attachedSurfaces.set(host, api);
    return api;
  }

  // ── 4. Auto-Discovery & Lifecycle Mounting across XTJ ──
  var scanScheduled = false;

  function isElementShown(el) {
    if (!el || !el.isConnected) return false;
    return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  }

  var observedPanels = new WeakSet();
  var panelObserver = null;
  var dockRestRefreshers = new Set();
  function watchPanel(el) {
    if (!el || !panelObserver || observedPanels.has(el)) return;
    observedPanels.add(el);
    panelObserver.observe(el, { attributes: true, attributeFilter: ['class', 'hidden', 'style', 'aria-hidden'] });
  }

  function scanAndAttach() {
    scanScheduled = false;
    if (!document.body) return;
    watchPanel(document.getElementById('aiPlusPanelShell'));
    watchPanel(document.getElementById('postFilterPanel'));
    watchPanel(document.getElementById('aiToolsMenu'));
    watchPanel(document.getElementById('ppConfirmOverlay'));
    watchPanel(document.getElementById('photoPreviewOverlay'));
    watchPanel(document.getElementById('ppInfoModal'));
    watchPanel(document.getElementById('ppCommentsPanel'));

    // A. Dock outer capsule (GlassLens)
    var dockBar = document.getElementById('dockBar');
    var dockInd = document.getElementById('dockIndicator');
    if (dockBar && dockInd) {
      attachLens(dockBar, {
        optionsSelector: '.dock-tab',
        selectedSelector: '.dock-tab.active',
        highlightEl: dockInd,
        isDock: true
      });
    }

    // B. Desktop workbench left sidebar (GlassLens)
    var desktopNav = document.querySelector('.desktop-workbench-nav');
    if (desktopNav && isElementShown(desktopNav)) {
      var deskInd = desktopNav.querySelector('.desktop-nav-indicator');
      if (deskInd) {
        attachLens(desktopNav, {
          optionsSelector: '.desktop-nav-item',
          selectedSelector: '.desktop-nav-item.is-active',
          highlightEl: deskInd
        });
      }
    }

    // C. Cat AI Thinking Effort & Network Rails (GlassLens)
    document.querySelectorAll('.ai-thinking-rail').forEach(function(rail) {
      if (!isElementShown(rail)) return;
      var ind = rail.querySelector('.ai-thinking-indicator');
      if (ind) attachLens(rail, { optionsSelector: '[role="option"]', selectedSelector: '[aria-selected="true"]', highlightEl: ind });
    });
    document.querySelectorAll('.ai-network-rail').forEach(function(rail) {
      if (!isElementShown(rail)) return;
      var ind = rail.querySelector('.ai-network-indicator');
      if (ind) attachLens(rail, { optionsSelector: '[data-network-mode]', selectedSelector: '[aria-checked="true"]', highlightEl: ind });
    });

    // D. Post Filter Visibility Segmented Control (GlassLens)
    var pfpSeg = document.getElementById('postVisibilitySeg');
    if (pfpSeg && isElementShown(pfpSeg)) {
      var segInd = pfpSeg.querySelector('.pfp-seg-indicator');
      if (!segInd) {
        segInd = document.createElement('span');
        segInd.className = 'pfp-seg-indicator';
        segInd.setAttribute('data-glass-highlight', '');
        segInd.setAttribute('aria-hidden', 'true');
        pfpSeg.insertBefore(segInd, pfpSeg.firstChild);
      }
      attachLens(pfpSeg, {
        optionsSelector: 'button[data-visibility]',
        selectedSelector: 'button.on',
        highlightEl: segInd,
        syncHighlight: true
      });
    }

    // E. All visible sitewide Switches (WebGL2 optical glass knob)
    document.querySelectorAll('#panelAiChat .ai-dm-sw').forEach(function(sw) {
      // ★ 2026-12-09：部分 iOS/WebGL2 设备在这几个面板开关上渲染出整块纯黑 canvas
      //   （canvas 尺寸约 103×96px 远大于 55×24 的开关本体，溢出盖住相邻行）。
      //   标记 data-glass-skip 的开关跳过玻璃特效，回退到原生 CSS 开关（动画完整、无黑块）。
      if (sw.hasAttribute && sw.hasAttribute('data-glass-skip')) return;
      if (!isElementShown(sw)) return;
      var row = sw.closest('button, [role="switch"]') || sw.parentElement;
      attachSwitch(sw, {
        height: 24,
        eventHost: row || sw,
        readChecked: function() {
          if (sw.classList.contains('on')) return true;
          if (row && (row.classList.contains('on') || row.getAttribute('aria-pressed') === 'true' || row.getAttribute('aria-checked') === 'true')) return true;
          return false;
        },
        readDisabled: function() { return !!(row && (row.disabled || row.getAttribute('aria-disabled') === 'true')); }
      });
    });

    document.querySelectorAll('#postFilterPanel .pfp-switch').forEach(function(label) {
      if (!isElementShown(label)) return;
      var inp = label.querySelector('input[type="checkbox"]');
      var track = label.querySelector('.pfp-switch-track');
      if (inp && track) {
        attachSwitch(track, {
          height: 25,
          eventHost: label,
          inputEl: inp,
          readChecked: function() { return !!inp.checked; },
          readDisabled: function() { return !!inp.disabled; }
        });
      }
    });

    document.querySelectorAll('#panelProfile .profile-switch').forEach(function(label) {
      if (!isElementShown(label)) return;
      var inp = label.querySelector('input[type="checkbox"]');
      var track = label.querySelector('.profile-slider');
      if (inp && track) {
        attachSwitch(track, {
          height: 25,
          eventHost: label,
          inputEl: inp,
          readChecked: function() { return !!inp.checked; },
          readDisabled: function() { return !!inp.disabled; }
        });
      }
    });

    document.querySelectorAll('.grp-info-row.is-switch').forEach(function(label) {
      if (!isElementShown(label)) return;
      var inp = label.querySelector('input[type="checkbox"]');
      var track = label.querySelector('.grp-switch');
      if (inp && track) {
        attachSwitch(track, {
          height: 24,
          eventHost: label,
          inputEl: inp,
          readChecked: function() { return !!inp.checked; },
          readDisabled: function() { return !!inp.disabled; }
        });
      }
    });

    // F. Glass Cards & Surfaces (only when shown!)
    var plusShell = document.getElementById('aiPlusPanelShell');
    if (plusShell && plusShell.classList.contains('open')) attachSurface(plusShell, 'card');

    var filterPanel = document.getElementById('postFilterPanel');
    if (filterPanel && isElementShown(filterPanel)) attachSurface(filterPanel, 'card');

    // G. Glass Popups (Select, Dropdowns, Dialogs)
    var selectPop = document.getElementById('aiSelectPopup');
    if (selectPop && isElementShown(selectPop)) attachSurface(selectPop, 'popup');

    document.querySelectorAll('.post-tools-menu[data-glass-popup="1"], .ai-chat-more-menu[data-glass-popup="1"], .ai-reply-menu-panel[data-glass-popup="1"], #aiToolsMenu, .ai-context-popup, #ppConfirmOverlay .pp-confirm-dialog, .xtj-prompt-dialog').forEach(function(el) {
      if (isElementShown(el)) attachSurface(el, 'popup');
    });

    // H. Glass Pills (Cat AI Input Pill — attach to the actual pill, not the full-width #aiChatInputBar wrapper)
    var aiInputBar = document.getElementById('aiChatInputBar');
    var aiInputPill = aiInputBar ? (aiInputBar.querySelector('.ai-dm-composer-pill') || aiInputBar) : null;
    if (aiInputPill && isElementShown(aiInputPill)) attachSurface(aiInputPill, 'pill');
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(scanAndAttach);
  }

  function boot() {
    scanAndAttach();
    var bodyObserver = new MutationObserver(function(records) {
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (r.addedNodes && r.addedNodes.length) { scheduleScan(); break; }
        if (r.removedNodes && r.removedNodes.length) {
          for (var j = 0; j < r.removedNodes.length; j++) {
            var n = r.removedNodes[j];
            if (n && n.nodeType === 1) {
              var s = attachedSurfaces.get(n); if (s) s.dispose();
              var l = attachedLenses.get(n); if (l) l.dispose();
              var w = attachedSwitches.get(n); if (w) w.dispose();
              if (n.querySelectorAll) {
                n.querySelectorAll('.ai-thinking-rail, .ai-network-rail, .ai-dm-sw, .ai-dm-composer-pill, .post-tools-menu, .ai-reply-menu-panel, .xtj-prompt-dialog, #aiSelectPopup').forEach(function(sub) {
                  var ss = attachedSurfaces.get(sub); if (ss) ss.dispose();
                  var ll = attachedLenses.get(sub); if (ll) ll.dispose();
                  var ww = attachedSwitches.get(sub); if (ww) ww.dispose();
                });
              }
            }
          }
        }
      }
    });
    if (document.body) {
      bodyObserver.observe(document.body, { childList: true, subtree: true });
      var dockRefreshRafId = 0;
      function scheduleDockRestRefresh() {
        if (dockRefreshRafId) return;
        dockRefreshRafId = requestAnimationFrame(function() {
          dockRefreshRafId = 0;
          dockRestRefreshers.forEach(function(refresh) { refresh(); });
        });
      }
      panelObserver = new MutationObserver(function(records) {
        scheduleScan();
        // dockPanelMo already refreshes #dockBar on primary panel (.dock-panel / #panelAiChat) switches;
        // only overlays (plus panel, filters, dialogs) need an extra resting snapshot refresh here.
        var hasOverlayMutation = false;
        if (records && records.length) {
          for (var ri = 0; ri < records.length; ri++) {
            var target = records[ri] && records[ri].target;
            if (!target || target.nodeType !== 1) continue;
            if (target.id === 'panelAiChat' || (target.classList && target.classList.contains('dock-panel'))) continue;
            hasOverlayMutation = true;
            break;
          }
        }
        if (hasOverlayMutation) scheduleDockRestRefresh();
      });
      ['panelPosts', 'panelProfile', 'panelAiChat', 'aiPlusPanelShell', 'postFilterPanel', 'aiToolsMenu', 'ppConfirmOverlay', 'photoPreviewOverlay', 'ppInfoModal', 'ppCommentsPanel'].forEach(function(id) {
        watchPanel(document.getElementById(id));
      });
    }
    window.addEventListener('resize', scheduleScan, { passive: true });
    var contextRecoverTimer = 0;
    function scheduleContextRecover(delayMs) {
      hwWebgl2Verdict = null;
      if (contextRecoverTimer) clearTimeout(contextRecoverTimer);
      contextRecoverTimer = setTimeout(function() {
        contextRecoverTimer = 0;
        if (!document.hidden) scheduleScan();
      }, delayMs || 0);
    }
    window.addEventListener('xtj:glass-context-lost', function() {
      scheduleContextRecover(400);
    });
    window.addEventListener('xtj:glass-context-restored', function() {
      scheduleContextRecover(0);
    });
    window.addEventListener('pageshow', function(ev) {
      if (ev && ev.persisted) scheduleContextRecover(60);
    });
    document.addEventListener('visibilitychange', function() {
      if (!document.hidden) {
        var dockBar = document.getElementById('dockBar');
        if (dockBar && !attachedLenses.has(dockBar)) scheduleContextRecover(60);
      }
    });
  }

  window.XTJLiquidGlass = {
    getEngine: getGlassEngine,
    getSwitchRuntime: getGlassRuntime,
    attachLens: attachLens,
    attachSwitch: attachSwitch,
    attachSurface: attachSurface,
    scan: scanAndAttach
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

})();
