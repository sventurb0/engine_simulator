# Intake and exhaust installation notes

The removable manifolds and the induction installation share an interface in `src/lib/enginePlumbing.ts`. The ports are in engine coordinates before any inverted-engine mounting transform. Each bank is reflected and rotated as a unit. The middle bank on the representative three-bank W exits behind the block. On paired headers, the primary pipes are grouped half a firing sequence apart. Twin-scroll separation takes precedence over a secondary collector.

- A selected individual throttle feeds each cylinder. Under boost, the throttle mouths feed from a sealed plenum. Open, unfiltered trumpets are available with natural aspiration. The longitudinal runners change their bend with the length setting. The shorter bypasses for variable and dual runners illustrate the paths only.
- Water-cooled head and port injection use separate delivery rails. Direct injection uses an illustrative side entry. The radial has a common rear metering body. Its front-row pipes pass through the spaces between staggered rear heads. Aircraft stubs discharge independently unless a turbocharger requires a collector.
- A naturally aspirated or mechanically blown two-bank installation can route its exhaust through a connecting pipe or crossing sections. The marine jacket, submerged bend, catalyst and silencer sections illustrate their packaging. Each pipe centreline is a drawing aid. The sound model's lengths, chamber volumes and equal-runner tuning are not solved packaging dimensions. Port seams, wall thickness, butterfly rotation, secondary valves and internal flow are outside this model.
- The historical rotary with one valve shows a band of transfer ports. The 9C-inspired rotary has square-ended copper pipes ahead of the cylinders. The 9J and its Oberursel counterpart have round pipes behind them. The Clerget has a representative separate aft installation. The rear fuel supply and support stay on the fixed shaft. No external meshes are used.

## Reference material

- [Australian War Memorial, Le Rhône 9C](https://www.awm.gov.au/collection/C111373) describes the front induction pipes.
- [The Vintage Aviator, Le Rhône 9J](https://www.thevintageaviator.co.nz/projects/engines/le-rh%C3%B4ne-9j-engine/history) compares the 9C and 9J pipe placement, end sections and valve actuation.
- [National Museum of the United States Air Force, Oberursel Ur.II](https://www.nationalmuseum.af.mil/Visit/Museum-Exhibits/Fact-Sheets/Display/Article/197463/oberursel-ur-2-rotary/) identifies the relationship to the 110 horsepower Le Rhône.
- [Smithsonian, Clerget-Blin 9B](https://www.si.edu/object/engine-clerget-blin-9b-rotary-9%3Anasm_A19490062000) describes the independent valve mechanism.

Run `npm run test:plumbing` to exercise the five rotary presets, their saved visual identifiers, the other twenty cylinder layouts with three intake arrangements, and the port transforms. These checks verify registered endpoints and finite geometry. They do not establish clearance along every selectable combination of bespoke pipe routes.
