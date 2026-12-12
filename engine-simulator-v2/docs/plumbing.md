# Intake and exhaust installation notes

## Working from the cylinder head

Use the cylinder pitch, deck, bore, head port line and bank orientation as the datums. The model generates head flanges first. Each bank is reflected and rotated once before the installation is inverted for aircraft that require it. The housing, duct and exhaust builders consume the same connection coordinates as the removable castings.

1. [Headers](headers.md) join the cylinder ports to a collector. A cast gallery puts the turbine against the bank. A longer tubular header moves it outboard. A flat engine needs a rising feed behind the head, and a second inline unit needs lateral clearance for the first downpipe. Separate scrolls preserve their two passages.
2. [Intake runners and plenums](intakes.md) locate the throttle or blower pad. A central plenum serves both banks on most V and flat engines. Uncooled aircraft centrifugal installations can feed an aft throttle. The selected individual throttles can open to atmosphere or sit inside a boosted chest.
3. [Downpipes](exhaust.md) run aft from the turbine exit or collector. The first bend clears the flywheel, then the outlet follows the selected catalyst, silencer and crossover arrangement.
4. The charge circuit in `engineCharge.ts` starts at the clocked compressor outlet. Front coolers use rear-facing sockets, side coolers have vertically separated tanks, and water-cooled installations have a separate low-temperature circuit. A paired inline installation merges before a common tank. A twin-bank front cooler takes one pipe on either side. Positive-displacement blowers discharge through a short adapter, an integrated cooling brick or a divided feed and return plate. The last arrangement illustrates how the simulator's optional external cooler connects.
5. Straight runs and tangent elbows use a nominal bend radius of 1.5 tube diameters, trimmed for short legs. The charge ducts and flow indicators use the same centreline samples. See [Garrett Motion on charge-air tubing](https://www.garrettmotion.com/knowledge-center-category/racing-and-performance/how-to-size-charge-air-tubing/) and [intercooler construction](https://www.garrettmotion.com/racing-and-performance/performance-catalog/intercoolers/).

## Limits

These are representative engine assemblies. The catalogue has no chassis rails, bulkhead, gearbox envelope or scanned castings. Cooler position follows the selected configuration, including the side core in the B234R preset. No chassis-specific routing, gas-tight passages or tuned acoustic lengths are inferred. Oil and coolant lines, throttle plates and secondary intake passages illustrate placement. The simulator, saved settings and sound model use their original data.

The radial has a common rear metering body. Its front-row pipes pass between staggered rear heads. Aircraft stubs discharge independently unless a turbocharger requires a collector.

The historical rotary with one valve shows a band of transfer ports. The 9C-inspired rotary has square-ended copper pipes ahead of the cylinders. The 9J and its Oberursel counterpart have round pipes behind them. The Clerget has a representative separate aft installation. The rear fuel supply and support stay on the fixed shaft. No external meshes are used.

## Reference material

- [Australian War Memorial, Le Rhône 9C](https://www.awm.gov.au/collection/C111373) describes the front induction pipes.
- [The Vintage Aviator, Le Rhône 9J](https://www.thevintageaviator.co.nz/projects/engines/le-rh%C3%B4ne-9j-engine/history) compares the 9C and 9J pipe placement, end sections and valve actuation.
- [National Museum of the United States Air Force, Oberursel Ur.II](https://www.nationalmuseum.af.mil/Visit/Museum-Exhibits/Fact-Sheets/Display/Article/197463/oberursel-ur-2-rotary/) identifies the relationship to the 110 horsepower Le Rhône.
- [Smithsonian, Clerget-Blin 9B](https://www.si.edu/object/engine-clerget-blin-9b-rotary-9%3Anasm_A19490062000) describes the independent valve mechanism.

## Verification

Run `npm run test:headers`, `npm run test:intakes`, `npm run test:exhaust` and `npm run test:charge` for sampled tube clearance, registered endpoints, junctions and bend checks. Run `npm run test:plumbing` to exercise the five rotary presets, their saved visual identifiers, the other twenty cylinder layouts with three intake arrangements, and the port transforms. These checks verify registered endpoints and finite geometry. They do not establish clearance along every selectable combination of bespoke pipe routes.
