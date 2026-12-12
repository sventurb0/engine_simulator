# Catalogue engine profiles

These are procedural visual interpretations of five existing catalogue entries. They use the active bore, deck height, bank angle and stagger, runner positions and cam centres. They supply no simulation parameters, audio overrides, new saved fields or external assets.

| Engine | Identifying hardware | Reference |
| --- | --- | --- |
| Saab 9000 Aero B234R | Red Trionic direct ignition cassette bridging the four plug wells, fasteners, loom and connector | [9000 Aero](https://www.autobild.de/klassik/artikel/saab-9000-aero-1300516.html) and [Saab Trionic T5 discharge module](https://saabwisonline.com/9-3-9400/1999/2-engine/trionic-t5/technical-description/ignition-discharge-module). The workshop description covers the same ignition family in the later 9-3. |
| Toyota 4A-GE 20V | Rear cam distributor, four high-tension leads and a common mechanical linkage on the four individual throttles | [Toyota vehicle archive](https://www.toyota-global.com/company/history_of_toyota/75years/vehicle_lineage/car/id60003908/index.html) and [Club4AG distributor location and clearance](https://club4ag.com/tech-data/ae86-and-installing-20v-4a-ge/amp/). The dark cover is a representative choice for this 20-valve family. |
| Chevrolet LS3 6.2 | Four individual bracket-mounted coils on each rocker cover, external leads, shared composite inlet manifold, forward throttle and airbox | [Chevrolet Performance LS3](https://www.chevrolet.com/performance-parts/crate-engines/ls-lsx-engines/ls3-engine) and [GM Performance Parts catalogue](https://media.chevrolet.com/dld/content/Pages/presskits/us/en/Chevrolet/presskits/10pri/_jcr_content/rightpar/sectioncontainer_1/par/download/file.res/GMPP_2011_Catalog.pdf#page=72). |
| Rolls-Royce Merlin III and Packard V-1650-7 Merlin | Twin ignition conduits and two plug branches per cylinder, rear-fed intake, dark cam covers, front reduction casing and elevated propeller shaft | [Science Museum Group Merlin III](https://collection.sciencemuseumgroup.org.uk/objects/co30080/rolls-royce-merlin-iii-aero-engine) and [Imperial War Museums collection](https://www.iwm.org.uk/collections/item/object/70000065). The Packard entry shares the Merlin family envelope and uses its own configured propeller settings. |

## Scope and checks

The profile requires the exact catalogue identity or matching calibration ID plus a compatible application, layout, cycle and cylinder head. Other engines retain the shared hardware. A compatible profile keeps its ignition when the inlet changes. Switching to boost, different metering, an alternative intake or an incompatible air cleaner restores the standard plumbing where necessary. The existing finish controls override the default cover finish. Fuel and ignition visibility controls the ignition assemblies.

Both Merlin catalogue entries currently specify naturally aspirated carburetion. Their rear mixers follow those inputs. Real Merlin superchargers, their stage differences, bevel drives, distributor timing and the internal propeller reduction gears are outside these profiles. The exposed cam drive follows the existing configured drive type. The shaft offset, accessory dimensions, cable paths, cast lettering and manifold sections are illustrative. All shapes and stencil strokes are original, with no imported meshes, fonts or textures.

Run `node scripts/check-profiles.mjs` from the simulator directory. It checks catalogue matching, save round trips, hardware fallbacks, scene construction and visibility, and the Merlin hub offset and speed ratio.
