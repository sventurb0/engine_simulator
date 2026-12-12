# Exhaust manifold packaging

Each conventional cylinder bank owns its head pads and its manifold. The turbine and front pipe both read the manifold's terminal coordinates. Distances are relative to the configured bore and the row of ports. Mirroring happens in the same frame as the cylinder head. The hot side terminates at a downward-facing flange on a turbo engine, or at an aft-facing collar on a naturally aspirated or mechanically blown engine. The two-stroke port line follows the barrel rather than the head.

- The cast manifold uses a shared gallery. Short branches merge into the central throat on a single turbo or run aft for a front pipe. A standard inline cast turbo joint sits 1.38 bores from the cylinder axis and 0.35 bores below deck. A larger compressor gets additional clearance. Inline sequential and parallel pairs have two outlets serving the front and rear cylinder groups.
- A divided turbine takes alternating cylinders in bank firing order through separate branches. It takes precedence over the optional paired secondaries. The 4-2-1 layout pairs primaries half a bank firing sequence apart on an even-cylinder bank. Rounded merge sockets lead to two secondaries on the inline four. Single-collector, short and equal or unequal options use different lengths and return bends. The W centre bank uses a compact rear-exit gallery to clear its neighbours.
- Aircraft configured with stubs retain individual aft-facing outlets. The radial and rotating engines use their existing installation-specific routing.

The dimensions, exact primary lengths, flange shape, pad fasteners and cast blend radii are approximations. Equal-length mode extends return bends for packaging and does not solve matching acoustic lengths. The shells illustrate external surfaces. Gas-tight internal bores and exact manufactured castings are outside this model. No external meshes were used.

## Visual references

- [Saab 9000 model-year 1991 service news, Engine section](https://drop.ceux.org/saab/9000_Manuals/0_Technical_Data/9000_0_News_M1991_342691US.pdf#page=11) shows the early B234 turbo family and its T25 installation.
- [Saab 9000 Aero TD04 removal photographs](https://www.saab9000.com/procedures/exhaust/turbo.php) show the later manual Aero installation. The shared model uses the head, manifold and turbine relationship without assuming common T25 and TD04 dimensions.

Run `node scripts/check-headers.mjs` from the application directory. It checks outlet registration, divided flange routing and sampled centreline clearance between separate tubular primaries across the catalogue and all six inline-four header settings. This is not a collision guarantee for arbitrary user combinations or converging cast branches.
