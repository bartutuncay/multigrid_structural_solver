# Multigrid · 2D and 3D structural analysis

Open [3D solids](solid.html) for nonlinear reinforced concrete, 3D elasticity, multiaxial loading, section cuts and torsion. The [nonlinear RC guide](NONLINEAR.md) covers cracking, crushing, bar yielding and displacement control. See the [3D guide](SOLID.md) for examples, material assumptions, the standalone API and numerical checks. Open [2D plane stress](index.html) for the nonlinear reinforced-concrete panel models. The header links switch between apps in separate tabs. Keep both HTML files together for these links to work.

## Start from geometry

Extract the ZIP first. Open **solid.html** for the offline 3D app. **Open** reads saved JSON projects and closed STL meshes. The [geometry importer](IMPORT.md) supports Rhino files and STL.

~~~sh
npm ci --ignore-scripts
node import3d.mjs part.3dm project.json --pitch 25 --material rc
~~~

Use Node.js 22 or newer for the scripts. The installation step provides the Rhino reader. STL conversion and browser analysis have no package dependencies. Imported solids need material review, supports and loads before analysis. These research tools have no experimental validation for structural design.

## Nonlinear 3D benchmark

Nonlinear solids default to **Adaptive per cell**. Choose **Material samples** and move the step slider to see which cells need more points. **Auto** keeps a fixed rule. **Full** checks sensitivity with eight, and **Original** restores the earlier solver.

Open the [interactive comparison](benchmark3d.html) to compare runtime, response curves, onset and spatial overlap of cracking, crushing and reinforcement yielding with fully integrated brick finite elements. See the [method and limitations](NONLINEAR.md#comparison-with-brick-finite-elements), [summary CSV](results3d/summary.csv) and [accepted steps CSV](results3d/paths.csv).

In [3D solids](solid.html), select **New model → Wall with window** for an [unreinforced masonry wall](examples/solid-wall.json) or **Cantilever · bending** for the [combined RC damage example](examples/solid-bend.json). Press **Solve**.

## 2D plane stress

Open [index.html](index.html) directly in your browser. This offline plane-stress solver takes a material map, restraints and forces. It requires no member definitions, frame topology, server, installed packages or external solver. For a specific frame study the separate [frame example](frame.html) and [frame documentation](FRAME.md) retain the original workflow.

## Build a model

1. Select **New model → Blank grid** or pick an example. Enter columns, rows and tile size in mm, then **Apply size**. The origin is the lower left. Resizing preserves the overlapping part and crops the rest. Coordinates in the conditions list are tile indices. **Undo** restores previous edits.
2. Click a material, open **Material properties** and set thickness and constitutive properties. Use **+ Add** to copy a material. Drag a rectangle with **Draw** and cut out voids with **Erase**. Different regions share displacements along interfaces. Use one connected body with edge contact.
3. Choose **Support**. Click an intersection for a point or drag along a grid line for an edge. Lock X, Y or both. To prevent rigid motion, use a fixed edge or a pin plus an appropriately placed roller. A pin alone permits rotation.
4. Choose **Load**, set total Fx and Fy in kN and click or drag. Positive X points right and positive Y points up. Line loads use equal force per unit length with half weights at endpoints. Overlapping loads add. All loads ramp proportionally from zero. No automatic gravity is included. Remove any condition with its × button.
5. Set cells per tile and load increments. Click **Solve**. Compare at least two refinements. The coarse drawing sets the geometry. Refinement increases resolution inside each tile and preserves any steps around curved boundaries.
6. Click a cell to inspect it or follow the peak magnitude. Stress, strain and displacement contours show cell-centre values. The response plot tracks the maximum displacement magnitude over all nodes. Colour limits adapt to each step. Arrows mark the input pattern on the original geometry. The deformation view is exaggerated. **Save** stores an editable JSON model. **Export CSV** writes a load history followed by separate cell and nodal tables for the current step, including applied forces and individual support reactions.

| Model | Features |
|---|---|
| [RC wall](examples/wall.json) | Opening, two reinforcement zones, fixed base, combined shear and compression |
| [Steel plate](examples/plate.json) | Stepped hole, tensile loading, directional restraints |
| [Steel bracket](examples/bracket.json) | Stepped haunch, fixed vertical edge, partial line load |
| [Deep beam](examples/beam.json) | Steel bearing pad bonded to reinforced concrete, two support types |

## Is it faster than finite elements?

A finite-element discretization can also use multigrid. See [MFEM example 26](https://docs.mfem.org/html/ex26_8cpp_source.html). The relevant comparison here is between specific algorithms, including their setup costs.

[benchmark.mjs](benchmark.mjs) compares the perforated steel plate under a single 480 kN load. All methods use identical geometry, nodes, boundary conditions and materials. The FE reference uses fully integrated four-node bilinear plane-stress rectangles with 2 × 2 Gauss quadrature. The two direct solves use banded Cholesky with the narrower of two coordinate orderings. The third column of timings isolates the effect of using a direct solve on the same finite-difference equations.

| Cells | Grid + multigrid | FE + direct | Grid + direct | MG iterations | Grid / FE mean edge movement, mm |
|---:|---:|---:|---:|---:|---:|
| 1,056 | 19.5 ms | 17.7 ms | 16.8 ms | 11 | 0.27126 / 0.27060 |
| 4,224 | 77.8 ms | 136.5 ms | 138.7 ms | 13 | 0.27246 / 0.27219 |
| 16,896 | 366.7 ms | 1,510.4 ms | 1,496.0 ms | 13 | 0.27299 / 0.27287 |

These are local medians of five timed runs per method and size after one warm-up, with rotated execution order, on Node 24.24.0 and an Intel Xeon E3-1240 v5. Timings include stiffness assembly, multigrid setup or factorization, and one solve. They exclude shared geometry, residual verification, rendering and postprocessing. The script checks relative residuals below 2 × 10⁻⁹ and agreement of direct and iterative grid displacements within 10⁻⁷ mm. The direct FE reference won the smallest case. At 16,896 cells the grid multigrid method was about 4.1 times faster and the mean loaded-edge displacement differed by 0.042%. The result applies to these JavaScript solvers. Optimized sparse solvers, reuse of a factorization for many loads, different geometries and material nonlinearities can change the comparison.

A separate three-run comparison of the earlier frame build against the supplied ConcreteFrame whole-frame implementation gave 2.29 s versus 6.96 s at eight cells per depth. Both used MCFT 1987 and eight steps, with 6,528 and 4,152 cells respectively. Different sampling and nonlinear algorithms confound that comparison. See [frame checks](FRAME.md) for displacements and sensitivity.

## Equations and assumptions

The grid balances in-plane tractions over vertex control volumes using centred displacement differences. Each rectangular cell supplies a single stress state from opposing edge slopes. Its thickness scales both the face forces and the mixed-difference stabilization. The alternating displacement penalty removes checkerboard modes and vanishes for affine displacement fields. Its coefficient affects bending and local response. The force stencil is algebraically related to stabilized one-point bilinear quadrilaterals. The implementation uses a finite-difference workflow with no element quadrature in the production solver.

The initial elastic operator supplies a geometric hierarchy. Each refinement halves the grid spacing. The V-cycle uses forward and reverse Gauss–Seidel smoothing, bilinear interpolation, transpose restriction, Galerkin coarse operators and banded Cholesky on the bottom grid. Constrained components are omitted on every grid. Preconditioned conjugate gradients solve the linear or updated secant corrections. The nonlinear solver checks actual free-force imbalance against max(1 N, norm of free applied forces) with tolerance 2 × 10⁻⁷. Failed steps can be halved four times. Only accepted steps update bar history. An incomplete path reports the last converged state.

- **RC** uses the supplied [MembCheck models](vendor/membcheck/METHODS.md), MCFT 1987 or 2014. Orthogonal reinforcement ratios are percentages. Steel modulus for bars is 200 GPa. Peak compression strain is 2 f′c / E with matching units. A zero tensile input selects the preset estimate. The 2014 curve determines its own initial slope. Width estimates depend on assumed spacings. White strokes in the crack map indicate schematic directions.
- **Steel** uses isotropic linear plane stress. The von Mises to yield ratio is an indicator. Stresses remain elastic at and beyond yield. Thickness changes assume coplanar membrane action and perfect bonding.
- **Limits** include small displacements, static proportional loads and grid-aligned geometry. There are no shells, 3D effects, out-of-plane bending, instability analysis, explicit bars, contact or cyclic damage. Point loads and sharp corners can produce grid-sensitive peaks. Numerical equilibrium and agreement with another model do not establish design safety or capacity.

## Standalone API and checks

Use Node.js 22+ for scripting.

~~~js
import {example, solveDomain} from "./domain.mjs";

const p = example("plate");
p.loads[0].fx = 300;
p.depth = 4;
const r = solveDomain(p);
const s = r.steps.at(-1);
console.log(r.reason, s.factor, s.maxU, s.baseX, s.baseY, s.error);
~~~

The flat tile array uses index x + nx × y from the lower left. Zero is void. Positive integers are one-based material IDs. Segment endpoints a and b are pairs of integer grid coordinates. Equal endpoints specify a point. Use 1–64 tiles per axis, up to nine material definitions, refinement factors 2, 4, 8 or 16 and 1–60 load steps. Memory guards limit the model to 50,000 fine cells and 600,000 stored cell states.

~~~sh
npm test
node report3d.mjs --check
node benchmark.mjs
node build.mjs
node build.mjs --check
~~~

The tests include uniform traction and Poisson contraction, thickness changes, force and moment balance, direct loads on restraints, rejected boundary conditions, all four examples, both PV20 material checks and the separate frame regression suite.

[Domain inputs](src/domain.js), [grid generation](src/mesh.js), [multigrid](src/multigrid.js), [equilibrium](src/solver.js), [editor](src/studio.js) and [plotting](src/plot.js) are editable. Build all standalone pages after changes. The [MembCheck notice](vendor/membcheck/NOTICE) and [MPL 2.0 license](vendor/membcheck/LICENSE) accompany the supplied material routines.
