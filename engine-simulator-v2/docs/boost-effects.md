# Inspecting boost

Run a turbo preset, enable **Airflow** and raise the throttle above the boost threshold. Use a side or rear view for the turbine and its external wastegate. The brass stem rises away from the valve seat as the gate opens, and the branch to the downpipe gains exhaust arrows. VGT units pivot nine guide vanes instead. A Z cutaway exposes the vanes and shared shaft. Release the throttle sharply after building boost to see the bypass to the compressor inlet or a short atmospheric discharge, according to the selected relief hardware. The **None** option omits both.

The overlay projects chevrons through the pipe walls. Blue marks fresh air, amber indicates rising charge temperature, and red marks exhaust. The change through the cooler uses the compressor temperature estimated from pressure ratio, ambient temperature and efficiency with the simulator's ideal-gas relation, then the live downstream charge temperature. Arrow speed remains readable in slow motion and represents direction and relative load only. Internal paths through the wheels, blower cavities and cooler are illustrative. The overlay hides when exploded or stopped. Roots and twin-screw installations also show an inlet bypass opening under light throttle.

## Display assumptions

- The turbo target is 4 + 80 × normalised spool × √throttle revolutions per visual second while firing, zero otherwise. A first-order display filter uses a 0.16 s rise and 0.66 s fall time constant. Both wheels share one shaft. Twin units use the same signal. The solver supplies no physical shaft RPM.
- The gate opens progressively from 68% to 97% of the configured spring and controller limit. Relief follows recent boost and a throttle drop. Exhaust casting glow follows sustained RPM and throttle, and fades on shutdown. These are visual cues. The simulator supplies no measured gate travel, transient duct pressure or exhaust metal temperature. None of these mappings alter boost, engine RPM or audio.
- Arrow buffers are created on first use, reused between frames and disposed with the assembly. The gate, relief poppet, bypass and vane parts use original procedural geometry.

[Garrett's wastegate and blow-off valve comparison](https://www.garrettmotion.com/knowledge-center-category/racing-and-performance/what-is-the-difference-between-a-wastegate-and-a-blow-off-valve/) distinguishes exhaust bypass from compressor relief. [Garrett's turbo system guidance](https://www.garrettmotion.com/racing-and-performance/choosing-a-turbocharger/turbo-system-optimization/) discusses fitting relief near the compressor discharge and routing the return to the inlet.

Run `node scripts/check-boost-effects.mjs` for the transient, geometry, overlay and disposal checks.
