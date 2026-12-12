# Inspect combustion

Choose **Internals** or **Cutaway** with **Combustion** enabled. Slow the engine or pause and scrub a cylinder through its firing point. The overlay also works in X-ray and when the block is hidden. It switches off for exploded parts, a hidden piston group or the valve-only close-up.

For a four-stroke engine at 24° advance, look near 696° in the selected cylinder's cycle. A white ignition flash starts there. An amber front spreads from the plug across the compressed charge and fades as the piston descends. Copper tracers leave through open exhaust valves. Blue tracers enter through each open intake valve, and the charge lightens under compression. Valve overlap can produce both streams at once. With ignition cut, an engine still turning pumps unburned gas.

## How it works

- Each chamber spans the distance from the solved piston crown to the representative head face. Its local axes follow its bank, including the rotating case of a rotary aircraft engine. The volume shader integrates the length of the camera ray inside the cylinder and shades the expanding spherical flame front.
- Crank angle, per-cylinder firing offset and the live ignition advance determine flash timing. Poppet streams use the same valve events, lift law and seat layout as the valve gear. At zero RPM there is no spark, flame or flow. Tracer positions depend on crank angle so paused frames, forward play and reverse scrubbing agree.
- Two-stroke transfer ports use a representative 125–235° window and exhaust uses 110–250°. A covered side port suppresses flow. Sleeve streams follow the translating and oscillating windows, with representative gas exchange timing. The marine hot bulb starts the visual burn at the bulb side at compression TDC without a spark.
- On a single-valve Monosoupape rotary, the head valve admits air during the first part of the intake downstroke. The default closing angle is 90° after exhaust TDC. Rich mixture enters separately through the lower cylinder ports as the piston uncovers them near intake bottom dead centre.
- Two reusable batches draw all chambers and tracers. The 18-cylinder case adds 216 box triangles and one points buffer. No geometry or textures are fetched from external sources. Disposal removes both objects and their GPU buffers and materials.

The overlay illustrates gas exchange. Colour, opacity, the 73° front growth curve, plug depth, port windows and stream paths are visual approximations. The simulator does not solve spatial temperature, cylinder pressure fields, flame chemistry or port velocities. No values feed back into the engine or audio calculations. Use slow playback to see brief ignition events between frames.

## Verification and references

Run `node scripts/check-combustion.mjs` for the layout sweep, piston bounds, spark timing, valve timing, ignition cut, visibility and resource cleanup checks.

- [FAA Aviation Maintenance Technician Handbook – Powerplant, operating cycles](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/amt_powerplant_handbook.pdf#page=48) explains ignition ahead of compression TDC.
- [Yamaha Motor, two-stroke and four-stroke operation](https://global.yamaha-motor.com/business/mc/mc-tech/standard-technology/2st4st.html) explains piston-controlled ports and scavenging.
- [Aircraft Engine Historical Society, Gnome Monosoupape, figure 4 and pages 2–3](https://www.enginehistory.org/Piston/Before1925/Rotaries/GnomeMonosoupape.pdf#page=2) describes induction through the head valve and transfer through the cylinder ports.
