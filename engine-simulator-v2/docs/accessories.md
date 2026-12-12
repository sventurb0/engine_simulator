# Accessory and ignition inspection

The added hardware is procedural Three.js geometry. The crankshaft toggle includes main bearings. The block toggle includes filters, pumps and belt drives. Fuel and ignition includes the plug wiring. Hide the block to see the bearing shells, or use the front view to inspect pulley rotation while stepping the crank.

- Main shells surround the 0.165-bore-radius main journals at each end and between throws. Inline, V, W and opposed assemblies have lower caps and paired fasteners. Circular cases use annular supports. The outer support on a rotary aircraft engine turns with its case.
- Car accessory belts use external tangents and circular wrap on the existing crank groove. The alternator fan and pulley rotate together. The water pump pulley shares this drive where water cooling is represented. Each driven wheel turns through the displayed crank angle times the crank radius divided by its own radius, with no additional speed cap. The uniform belt surface has no moving texture. A spin-on filter attaches to the lower case. Opposed engines use lower brackets to clear their cylinder banks.
- Water-cooled marine and aircraft installations use an enclosed-drive side pump and delivery line in place of the car accessory train. Air-cooled installations omit the water pump. Hot-bulb engines have no spark hardware.
- Generic ignition uses plug-top modules or side leads along a common wiring loom. The loom routes to a connector or a period distributor housing. Dedicated catalogue profiles supply their own ignition hardware. Radial leads follow the projected plug axes to harness rings. The rotary harness stays on the revolving assembly, without a cable stretched to the stationary frame.

The simulator does not specify accessory dimensions, alternator load, mounting drawings or full coolant, lubricant and ignition circuits. Radii, bracket shapes, cable routes, pump drive internals and bearing clearances are illustrative. The rendering shows one spark circuit per cylinder. Aircraft redundancy, rotary commutator contacts, individual conductors inside the loom and water circuits beyond the engine are omitted. The case and head castings remain schematic solids. No external meshes were imported.

## References

- [FAA, Airframe and Powerplant Mechanics Powerplant Handbook](https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_65-12A.pdf#page=189) covers ignition leads and harness distribution.
- [FAA, Pilot’s Handbook of Aeronautical Knowledge, Aircraft Systems](https://www.faa.gov/sites/faa.gov/files/09_phak_ch7.pdf#page=15) describes magneto ignition and redundant spark circuits.
- [GB2409498A, crankshaft bearing drawings](https://patentimages.storage.googleapis.com/fb/01/21/abec1b9e348f59/GB2409498A.pdf#page=4) illustrates the split bearing and cap arrangement.

Run `node scripts/check-accessories.mjs` to build the real scene for all layouts with two- and five-valve variants, application-specific presets and profile hardware. The checks cover station and lead counts, component selection, wheel angles at several crank positions, rotary parenting, finite mesh data, triangle and draw budgets and disposal. The tests do not establish interference-free CAD clearances.
