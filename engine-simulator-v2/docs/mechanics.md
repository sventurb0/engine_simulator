# Mechanical inspection

The starting point was `sventurb0/engine_simulator`, branch `main`, commit `8d84df7be2cb4f31a4ebb1a5d2ddbf56f9c94ead`. This pass covers 21 layouts from a single cylinder to a staggered 18-cylinder radial. No external meshes or recordings were added.

## Audit checklist

| Area | Starting behaviour | Implemented check or correction |
| --- | --- | --- |
| Inline, V, flat and three-bank W | Continuous shaft through the rod sweep, duplicated cheeks, inconsistent flat-six and V10 phases | Split main journals and machined crankpins, individual or shared journals, opposing boxer throws, staggered banks, ringed hollow pistons and tapered rods |
| Fixed radial | Each rod met the same point, second row assumed seven cylinders, fin roots overlapped | One master flange per row, independent knuckles and fixed-length links, row-specific stagger, barrel root clearance |
| Rotary aircraft | Case already rotated, but had a generic centre and unconnected rear mount | Hollow fixed rear feed, bearing flange with mounting arms, revolving hub with blade roots, distinct gas paths and master joints |
| Cylinder heads | Existing five seats hidden behind solid head, rigid springs, static linkages | Pierced head, individual angled seats, spring compression, matched half-speed cam motion, radial tracks and dedicated inspection view |
| Induction | Static turbo wheel, generic rotor twists and broken drive and flow paths | Common turbo shaft, matched counter-rotating profiles, pulleys, distinct housings, registered endpoints and separate induction checks |
| Presentation | Camera partially persisted but inspection selection reset on changes, offset cut, unsupported finish controls | Retained view, reversible chamber inspection, crank-centred cut, visible-part framing, cached floor shading and finish edits in place |
| Resource use | Repeated meshes and retained source arrays after merging | Rigid batching and instanced moving parts, one material per finish and part, reuse of motion state, release of replaced GPU buffers and suspension of unchanged frozen frames |

## Mechanism and scope

For an ordinary rod the piston pin is at `y = pinY + sqrt(rodLength² - pinX²)` in the cylinder frame. The piston crown adds half the piston height. Bank transforms carry both endpoints into world space. An articulated link instead uses the knuckle position on the moving master rod. Radial firing positions follow the simulator's interleaved sequence. The two rows use separate throws, 180° apart. Standard rotary viewing fixes the crank and turns the cylinder assembly. The Le Rhône family uses three illustrative concentric slipper tracks. Gnome and Clerget use pinned links. Rotary exhaust discharges at the revolving heads.

Bore, stroke, cycle, cylinder count, crank options, configured timing and hardware selections drive the view. Generic firing orders, rod lengths, casting dimensions, bank offsets, rocker geometry and routing are inferred where drawings are absent. The order of sound samples does not rearrange a physical crank. Three-bank W12 is the simulator's arrangement. The V10 uses a representative 72° included angle. The chamber is illustrative and does not calculate trapped volume from the compression ratio. Fixed valve events and enabled intake advance are used where supplied. Automatic acoustic advance uses base timing.

Aircraft show the output flange and short blade roots for visibility. The rotary hub is bolted to the case. Other aircraft use the configured reduction ratio. Full blades, remote accessories, cooling circuits, full port passages, side-valve castings, exact sleeve registration and marine outboard legs are outside the model. Two-strokes have no poppet train. Historical rotary presets are naturally aspirated. Hypothetical boosted versions retain simulator settings, with incompatible external hardware omitted and labelled in the viewer. Old custom rotaries with no variant metadata default to the front-inlet pattern when equipped with two valves. A manual combination can still produce pipe or accessory interference.

## Workshop and inspection

The second pass starts at `5c2012c` on `codex/mechanical-inspection`. The renderer samples the selected live or dyno operating point. Controls for viewing, stepping and seeking affect the displayed motion only. The original presets, saved engine schema, worklets and solvers are untouched. The simulator provides no pressure trace or exhaust metal temperature. See [combustion](combustion.md) and [boost](boost-effects.md) for the visual assumptions.

- The inspector measures local crank angle and crown displacement from the cylinder motion solver. Piston speed is the magnitude of a numerical derivative at the displayed engine RPM. The stroke strip marks nominal intervals of 180°. Configured valve events can overlap those boundaries. Firing order follows the assembly plan, including inferred orders and paired events. Picking the outer casting selects the nearest bore. The numbered controls select it directly.
- The workshop finish samples neighbouring occupied cells around static surface normals once per assembly. This approximates short-range contact shading in the assembled pose. It does not recompute occlusion as parts separate. Moving meshes use neutral vertex colours where they share a material. Engineering and X-ray reuse the same geometry and restore the workshop paint when switched back. The X-ray shell is a transparent surface with depth writes disabled. Layer sorting and very dense installations can obscure details. Use component isolation for a clear path.
- Label anchors project a sample of vertices on a visible component, respecting the cut plane. Labels can point through nearer parts. Dragging, panning, zooming, framing or recalling a saved view stops automatic orbit. A camera bookmark is independent of engine tuning, appearance and playback. It falls back to the current session when browser storage is unavailable. Presentation uses native full screen where available and a viewport-sized stage elsewhere.
- The sleeve model leaves a small radial display clearance between the ring pack and oscillating sleeve. Sleeve walls participate in the cut. A single-valve rotary without explicit closing data keeps its head valve open for about the first 90° of induction, as described in the Gnome reference in [combustion](combustion.md).
- [Catalogue hardware](profiles.md) and [accessory drives](accessories.md) are illustrative. The two Merlin entries share one family envelope and preserve the simulator's naturally aspirated configuration. Their historical superchargers are absent.

## Reproducing the checks

From the application directory after `npm ci`, run the following.

```sh
npm run build
ALL_ASSEMBLIES=1 npm run test:assembly
npm run test:kinematics
npm run test:heads
npm run test:induction
npm run test:plumbing
npm run test:headers
npm run test:intakes
npm run test:exhaust
npm run test:charge
npm run test:accessories
npm run test:profiles
npm run test:inspection
npm run test:boost-effects
npm run test:combustion
npm run test:library
npm run test:physics
npm run test:calibration
npm run test:boats
npm run test:planes
npm run test:audio
npm run test:acoustics
npm run test:plane-audio
```

The full assembly run includes all 293 presets and 56 additional cases. It checks actual crankpin faces, joint and instanced transforms, rotary mount and propeller relationships, valve count, clearances, cut/explode visibility and release of geometry, materials and instance buffers. The matrix includes a manual five-valve, twin-turbo 18-cylinder stress case. The default run uses one rendered representative per layout plus the extra cases and still samples every preset mathematically. Mesh counts measure geometry submitted by the assembly. They exclude the floor, grid and other page content. Browser tests with software WebGL check behaviour, not frame rates on a particular device.

## Mechanical references

- [FAA Aviation Maintenance Technician Handbook, Powerplant](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/amt_powerplant_handbook.pdf#page=32), figures 1-11 and 1-12, illustrates the radial master rod, knuckles and articulated links.
- [Aircraft Engine Historical Society, museum piston engine tour](https://enginehistory.org/Piston/NMUSAF_PistonEngineTour.pdf#page=13) describes the Le Rhône slipper arrangement.
- [National Museum of the United States Air Force, Gnome N-9](https://www.nationalmuseum.af.mil/Visit/Museum-Exhibits/Fact-Sheets/Display/Article/197466/gnome-n-9/) confirms the engine and propeller rotate together around a fixed shaft.
- The separate notes on [heads](heads.md), [induction](induction.md) and [plumbing](plumbing.md) identify the other manufacturer and museum references.
