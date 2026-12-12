# Intake installation

The intake and charge-air builders share a flange in engine coordinates. The plan uses the actual pitch, bore, deck, bank angle and stagger. A front-facing duct attaches to the face of a beaded throttle neck. Most V and horizontally opposed engines use one central plenum and one throttle. The feed is above the chest when a Roots or twin-screw unit is fitted. Open individual throttles instead have one bellmouth per head port. Individual throttles under boost sit on the runner side of the sealed chest.

Side manifolds use a horizontal head flange, paired tangent bends and a vertical plenum entry. The length setting changes the drop, within the space available. In the valley each bank projects its runners into the near wall of the central plenum. This lets opposed heads share a single feed without overlapping throttle bodies. The W12 retains a separate intake on each bank. The LS3 and Merlin keep their [dedicated manifold assemblies](profiles.md).

The B234R has an elongated two-piece casting, a bolted joint, longer return bends, a port fuel rail and an end throttle. The [Saab 9000 B234 workshop manual, page 47](https://drop.ceux.org/saab/9000_Manuals/9000_2_1_Basic_Engine_B234_M1990-_341057ENG.pdf#page=47) describes the longer B234 runners. [Cylinder head removal, page 121](https://drop.ceux.org/saab/9000_Manuals/9000_2_1_Basic_Engine_B234_M1990-_341057ENG.pdf#page=121) shows the detachable upper casting and throttle. These references describe the B234 family. Later variants can differ in detail.

Casting sections, throttle diameters, service clearance and mixer locations are visual estimates. The throttle spindle and secondary passages are static. The runner path lengths are for inspection and do not calibrate airflow, exhaust sound or engine power.

Run `node scripts/check-intakes.mjs` to check common inlet counts, blower entry positions, selected bend lengths and distances to the batched manifold surfaces. These checks supplement the assembly and plumbing suites. They do not establish collision-free packaging for arbitrary combinations of components.
