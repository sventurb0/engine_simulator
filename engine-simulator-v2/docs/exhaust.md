# Downpipes and exhaust outlets

The discharge line starts at the header collector on a naturally aspirated or mechanically blown bank. On a turbo it starts at the turbine exit. Both use the same aft-facing socket. Release valves and wastegate branches belong to the induction assembly. The transverse offsets for the two banks account for the crankcase width, bank angles and bore. The discharge path clears the flywheel before turning towards the vehicle centreline. The marine hot-bulb installation needs extra room for its large rim.

The bend planner joins two tangent arcs with a straight leg for a deep drop. A shallow offset uses two arcs that meet at their midpoint. The tube mesh and turbo exhaust arrows follow an interpolated curve through those stations. The downstream end has a rolled lip with a recessed inner skin. The catalyst has tapered transitions into its casing. The silencer option adds one or two rolled shells at successive stations. A submerged marine outlet turns down, and a wet system adds a water connection. Aircraft stubs stay independent.

Two exhaust paths on a two-bank engine can share an H bridge or an X junction. The connection sits aft of the flywheel, including when each bank drives its own turbine. A single turbo only has one discharge path. Historical rotary engines vent at the heads.

## Scope

There is no vehicle chassis or transmission envelope. The underfloor run is shortened to keep the engine readable. Pipe diameter, chamber dimensions, brackets, flange profiles, and the casing interfaces are representative. Tailpipe length and silencer volume affect the display within that envelope. The geometry does not feed acoustic lengths or calibration back into the solver.

Run `node scripts/check-exhaust.mjs` to exercise the downstream paths. The script samples 97 centreline positions on each tube to check direction, local bend radius, flywheel clearance and separation of independent runs. It also checks that X junctions meet. This is a sampled tube test. It does not establish clearance of every fitting or manually combined installation.
