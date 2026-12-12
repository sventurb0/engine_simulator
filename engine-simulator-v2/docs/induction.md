# Forced induction inspection

Choose a supercharger, isolate it in the component list, switch to a Z cutaway and move the cut to its minimum. Freeze and advance 15° to inspect the driven rotor, follower and timing gears. For the turbo shaft use slow continuous motion and the same cutaway. The air cleaner and compressor shroud cut away with the case.

## What changed

- The previous rotor profiles could enter one another because both helices twisted by the same magnitude, independent of tooth count. Matched cycloidal addenda and dedenda now use a common generating circle at each interface. Both pairs rotate in opposite directions. The low-twist Roots pair uses three lobes per shaft and equal speeds. The high-twist screw pair uses three male lobes and five female flutes. The female shaft turns at 3/5 of driver speed with 3/5 of its axial twist in the opposite direction. The profiles and clearances illustrate the principle, without reproducing proprietary rotor profiles or sealing tolerances.
- The belt now wraps the contact arcs and common tangents of both pulleys. Its powered shaft lines up with the drive rotor. Shaft rotation follows the selected drive ratio. The belt is visually uniform. Aircraft centrifugal installations have an aft coaxial drive, while the automotive centrifugal unit has a front belt and rear intake. The configured ratio determines impeller rotation directly. Internal gearbox details and any unconfigured additional step-up are omitted.
- The former stationary turbo impeller had no corresponding turbine wheel. Both wheels now share a single transform and shaft between the scrolls. A divided inlet, parallel units, sequential bypass and variable turbine guide vanes distinguish the installed architectures. Bearing details, filters, bypass plumbing and oil lines are explanatory geometry. Gate, relief and guide-vane positions respond to live inputs. Secondary switching and individual turbo speeds are not solved.
- The simulator supplies a normalised spool signal, without physical turbo shaft speed. The viewer filters a throttle-weighted display rate and applies the selected visual time scale. See [boost effects](boost-effects.md) for the mapping and coast-down behaviour. Both turbos use the same signal. This is a presentation mapping only. It never changes audio, engine speed, compressor flow or boost.
- Intake and exhaust endpoints are shared with the manifold builder. Cooler position, piping, pipe lengths, accessories, crossover routing and castings remain representative. Arbitrary mixed installations can have clearance conflicts. A manually boosted rotary aircraft configuration omits the unsupported boost hardware because its open exhaust and hollow crank feed have no matching collector or drive in the simulator. No external meshes are used.

## Checks

Run `node scripts/check-induction.mjs` in the application directory. It checks both directions of radial clearance for each rotor and timing gear at 120 angular samples over a tooth period. Since the twist ratio matches the speed ratio, each axial slice differs only in phase. This checks the generating profiles, not every triangle of the finished castings. Additional fixtures check pulley alignment, fractional drive ratios, both rotation directions, and turbo phase independent of crank angle.

## Mechanism references

- [Whipple's twin-screw FAQ](https://whipplesuperchargers.com/pages/faqs) and [operating principles](https://whipplesuperchargers.com/pages/operating-principles) describe the three/five combination, compression and timing.
- [Eaton's Roots-type rotor families](https://www.eaton.com/ie/en-gb/products/engine-solutions/superchargers/tvs-overview.html) distinguish rotor counts and twist. The generic model uses a three-lobe low-twist layout.
- [Garrett's component diagrams](https://www.garrettmotion.com/turbo-replacement/turbo-diagnosis/knowledge-base/) and [turbo architecture overview](https://www.garrettmotion.com/knowledge-center-category/turbo-replacement/types-of-turbo-say-hello-to-turbocharging/) cover the common shaft, bypass and variable guide vanes.
- [ProCharger's centrifugal compressor overview](https://www.procharger.com/what-is-a-centrifugal-supercharger/) describes the volute, impeller and crank drive.
