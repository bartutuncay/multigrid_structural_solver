# Multigrid · 3D solids

Open [solid.html](solid.html) directly. This self-contained page solves static 3D elasticity and nonlinear reinforced concrete in a browser worker. The [plane-stress app](index.html) remains available for nonlinear in-plane concrete studies.

See [geometry import](IMPORT.md) to convert closed STL and Rhino solids.

## Nonlinear reinforced concrete

The app opens with a [laterally loaded pier](examples/solid-crackedPier.json). Use the step slider to see cracks develop. Choose [Tie](examples/solid-tie.json) for tensile cracking and bar yield, or [Prism](examples/solid-crush.json) for crushing and the falling reaction after the peak.

Select **Nonlinear** to activate damage in concrete and masonry and yielding in embedded bars. Standalone steel regions stay elastic. Choose **Prescribe displacement** in the model editor to impose motion on one patch. Its displacement and all applied forces ramp together. CSV export includes a path table and the selected step's fields and reactions. See the [nonlinear formulation, controls and checks](NONLINEAR.md). Older projects and 2D extrusions open in elastic mode.

Choose [Cantilever](examples/solid-bend.json) for combined cracking, crushing and yielding, or [Wall with window](examples/solid-wall.json) for an unreinforced masonry panel under gravity and lateral displacement. Both are included in the [nonlinear FE comparison](benchmark3d.html).

## Elastic examples

- [Steel bracket](examples/solid-bracket.json) has a back plate, two gussets and an 85 kN vertical load on the top plate. Switch between displacement and steel von Mises stress, then change cells per voxel from 2³ to 4³ and solve again.
- [RC pier](examples/solid-pier.json) has a steel cap, three orthogonal bar families and combined lateral and vertical loading. Choose the concrete tension field and cut along Z to inspect the core.
- [Torsion bar](examples/solid-torsion.json) uses opposing 12 kN edge forces, 100 mm apart. The resultant force is zero. The support carries a torque of 1.2 kN·m. Inspect the Y and Z displacements and shear components.

## Model a volume

1. Choose **New model → Blank volume**. Set X, Y and Z voxel counts and the side length of one voxel in mm. **Apply** resizes the grid, retaining overlapping voxels. Coordinates count whole voxel intervals from the lower corner (0,0,0). A box from (0,0,0) to (6,2,3) contains 36 voxels.
2. Choose a material or duplicate one with **+ Add**. Set the elastic properties. Fill or cut boxes using their opposite corners. Preview outlines are magenta. All active regions must form one face-connected body. Interfaces are perfectly bonded.
3. Choose **Add support** and lock the required translations. Set one coordinate equal at both ends for a rectangular patch, two for a line and all three for a point. A fully fixed planar face usually provides all six independent restraints. A single point or a single fixed straight line leaves free rotations. The solver checks the constraint rank.
4. Use **Add load** with the same coordinate conventions. Enter total signed forces in kN. The solver distributes line or rectangular forces with trapezoidal weights. For a prescribed uniform pressure, enter the equivalent normal force in kN, calculated as pressure in MPa times loaded area in mm² divided by 1,000. Loads sum in one static load case. No automatic gravity is applied.
5. Choose the subdivision and **Solve**. Drag to orbit, shift-drag to pan or use the wheel to zoom. Select **Cut X**, **Cut Y** or **Cut Z** to show the part below a position. Cutting changes the view only. The colour range and peak cell refer to the retained cells, including interior cells. The response summary and reactions cover the whole solid. Markers stay on the original load and restraint locations.
6. Click a visible face to inspect its cell. The displacement contour averages the eight corner vectors before calculating magnitude. The maximum in the summary uses nodal magnitudes. **Deform** exaggerates the displacement by the displayed factor. The CSV gives cell centres, stresses, engineering strains, indicators, nodal displacement, force, restraint and reaction data in two tables.

**Import from 2D.** Save a JSON from the 2D domain app, then open it in the 3D app. Choose a uniform number of Z layers of the original tile size. This replaces individual region thicknesses. XY loads are spread across the depth with their total force preserved. Supports extend through the thickness with an additional Z restraint. Adjust these restraints if lateral contraction should be free. The conversion uses ν = 0.2 for concrete, zero Z reinforcement and a fallback tensile indicator threshold of 0.3321819 √f′c MPa if the 2D model uses an automatic tensile strength. The extrusion starts at two subdivisions per axis. Review material, geometry and restraint choices before interpreting results.

## Formulation and limitations

The solid uses three displacement components per node. Each cube averages the four parallel edge slopes for each displacement derivative. Centre strains are ordered xx, yy, zz, xy, yz, zx with engineering shear. Stress has the same component order. Tension is positive. Each stress column acts on a quarter-face of area h²/4 in the vertex control-volume balance.

The elastic solver and Original nonlinear mode use a stabilizer. Adaptive, Auto and Full nonlinear modes use [integrated gradient modes and independent sample histories](NONLINEAR.md#equilibrium-and-history). The stabilizer suppresses alternating modes that the centre gradients miss. For each displacement component and each corner sign product XY, YZ, ZX and XYZ, the added stiffness is E h / 48 times the outer product of the eight signs. The coefficient is a numerical choice. It leaves affine motion unchanged and can affect bending and local stresses.

- **Steel** uses σ = λ tr(ε) I + 2 μ ε with isotropic Lamé constants. The von Mises to yield ratio is an indicator. Steel stays elastic.
- **Uncracked RC** uses the same isotropic elastic law for the concrete matrix. Let ρ be the sum of the three bar volume fractions. Total stress is (1 − ρ) times matrix stress plus axial contributions ρᵢ Eₛ εᵢᵢ in each reinforced direction, with Eₛ = 200 GPa. Enter ratios as percentages. Matrix principal stresses are compared with the input strengths and bar stresses with yield. These checks never change the stiffness. Choose Nonlinear for stiffness loss and plastic bar response.
- **Masonry** uses a homogeneous isotropic matrix with no reinforcement. The [wall example](NONLINEAR.md#wall-with-window) uses illustrative material inputs and omits joint sliding.

The fine operator is applied through cached material stencils. The elastic solve and initial predictor use conjugate gradients with a geometric multigrid V-cycle with trilinear interpolation, transpose restriction, paired Gauss–Seidel sweeps and a banded coarse Cholesky solve. Local Galerkin products over eight children preserve the coarse-grid energy. Free force residuals are recomputed after solving. A relative norm above 10⁻⁷ fails the solve. The balance report sums all forces and all three moments about the origin. For background on elastic rigid modes see the [DOLFINx 3D elasticity example](https://docs.fenicsproject.org/dolfinx/main/python/demos/demo_elasticity.html).

The browser accepts up to 32 voxels per axis, 900 occupied voxels and 20,000 fine cubes. Each voxel subdivides into 2³, 4³ or 8³ cells. Refinement preserves the stepped boundary. Change the voxel drawing itself to improve a curved boundary. Both small-strain modes omit geometric instability, contact, dynamics, cyclic effects, explicit bar anchorage and design checks.

## Checks

| Example | Cells per voxel | Active cells | Max displacement (mm) | V-cycles |
|---|---:|---:|---:|---:|
| Bracket | 2³ | 1,872 | 0.27072 | 14 |
| Bracket | 4³ | 14,976 | 0.27976 | 14 |
| Pier | 2³ | 2,304 | 0.36853 | 13 |
| Pier | 4³ | 18,432 | 0.37235 | 14 |
| Torsion | 2³ | 1,792 | 0.02860 | 12 |
| Torsion | 4³ | 14,336 | 0.03099 | 12 |

The bracket's peak von Mises stress increases from 76.07 to 104.64 MPa across the two grids. Local peak stresses near sharp corners and constraints require special care. The tests check numerical consistency and equilibrium. They do not establish experimental accuracy or design safety.

## Standalone Node API

~~~js
import {example3D, solve3D} from "./solid.mjs";

const p = example3D("bracket");
p.depth = 4;
p.loads[0].f = [0, 0, -85];
const r = solve3D(p);
console.log(r.maxU, r.total, r.moment, r.error);
~~~

The voxel index is x + nx (y + ny z). Zero is void. Positive entries are one-based material IDs. The result uses zero-based vertex indices and interleaved XYZ vectors. The API returns node positions and displacements in mm, nodal forces and reactions in N, total reaction in kN, moment imbalance in kN·m and stresses in MPa. CSV force columns use kN.

Edit [nonlinear material laws](src/concrete3d.js), [load stepping](src/path3d.js), [geometry and restraints](src/solid.js), [3D elasticity](src/elastic3d.js), [shared multigrid](src/multigrid.js), [editor](src/solid-app.js) or [viewer](src/volume.js). Run the following from the project folder using Node.js 22+.

~~~sh
node --test sampling3d.test.mjs benchmark3d.test.mjs solid.test.mjs nonlinear.test.mjs domain.test.mjs test.mjs
node build.mjs
node build.mjs --check
~~~
