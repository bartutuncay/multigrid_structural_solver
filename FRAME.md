# Multigrid for reinforced concrete and steel frames

The standalone [domain editor](index.html) is the primary application. For the separate frame example, open [frame.html](frame.html) directly in a modern browser. The page is self-contained and runs the structural solve in a local worker. No server, packages or network connection are required.

This is a research alternative to a conventional 2D finite-element workflow for orthogonal frames. A conservative finite-difference scheme computes the internal forces on a connected grid of beams, columns and joints. Geometric multigrid accelerates the equilibrium corrections. The two choices are independent. The solver has no beam element library, element integration rules or quadrature loop.

## Try a frame

The default case has two 5.5 m bays, three 3.2 m storeys, 600 mm columns, 550 mm beams and 600 mm thickness. It uses 600 kN per floor and a total lateral load of 210 kN. Run the following through **Open project**.

- [Cracking example](examples/cracking.json) doubles the base shear to 420 kN. Choose **Crack width**, select **Deform** and step back through the load path. At four cells per depth the final roof shift is 8.711 mm and the maximum predicted opening is 0.0758 mm.
- [Steel portal](examples/steel-portal.json) uses one 6 m bay and a solid 30 mm thick steel plate profile. It gives 4.182 mm roof shift and 70.65 MPa peak von Mises stress. It has no out-of-plane stability model.

Choose a field, then click a cell to track it while moving the load slider. **Peak |value|** follows the largest magnitude of the current field at each step. The legend rescales at each step. Crack strokes show a direction perpendicular to the major principal strain. They are schematic. **Export CSV** writes a path summary followed by a separate table of cell-centre values at the selected step. **Save** stores inputs in JSON. Loading solves again.

**ConcreteFrame import.** Open a v5 project JSON from the supplied ConcreteFrame app. Supported inputs are single frames with manual base shear and explicit bar layouts. The importer takes spans, storeys, section geometry, weights, raw base shear, reinforcement, concrete and panel parameters. It recognizes the two coupled MCFT presets and otherwise selects MCFT 1987. It uses a height-weighted force pattern, full entered shear, four cells per depth and eight steps. Check load direction and magnitude after import. Sway scaling, mode shapes, seismic calculations, local actions, capacity rules, hinges, saved paths and other material families are outside the conversion. The ZIP itself is not a project JSON.

## Formulation

- **Geometry and units.** Enter spans and storey heights in m, section dimensions in mm, forces in kN, moduli in GPa and strengths in MPa. Internally the solver uses mm, N, MPa and unit strain. Positive X is right and positive Y is up. Tension is positive. The section thickness is uniform out of plane. All bases have zero horizontal and vertical displacement across the entire column width. The other outside faces carry zero prescribed traction.
- **Loads.** Gravity is solved first and then held fixed. Floor weights are applied at joints in proportion to adjacent half-spans. Lateral shear is signed and split by floor height, then by the same tributary fractions. Each joint load is shared uniformly across its grid cells and divided equally among the four corners. Weight includes whatever permanent loads the user supplies. No additional self-weight is generated. Roof shift is the mean top-edge horizontal movement relative to gravity. The map shows total displacements.
- **Differences.** Grid lines follow the exact boundaries of each rectangular block. Adjacent blocks share displacement unknowns. At each cell centre, average the two opposing edge slopes for each derivative. Use εx = ∂u/∂x, εy = ∂v/∂y and engineering shear γxy = ∂u/∂y + ∂v/∂x. The two stress columns times the corresponding half-face length and thickness supply signed internal forces on the four vertex control volumes. Exposed boundaries need no ghost material. The fine-grid correction applies this stencil directly.
- **Stabilization.** Centre differences alone miss an alternating displacement pattern. For each displacement component take q = uSW − uSE + uNE − uNW and apply alternating forces (+,−,+,−) times q E₀ t (Δx/Δy + Δy/Δx)/24. E₀ is the initial matrix modulus and t is thickness. This vanishes for affine motion and contributes no net force or moment. The coefficient is a numerical choice. It can bias bending stiffness and remain significant after cracking. The centre flux has the same algebra as a one-point rectangular bilinear element with hourglass control. The implementation uses control-volume differences and makes no claim of mathematical uniqueness.
- **Concrete.** The [MembCheck material evaluator](vendor/membcheck/materials.js) from the supplied ZIP gives rotating principal concrete stresses, orthogonal smeared bars, tension stiffening, compression softening and crack equilibrium. Both MCFT presets use εpeak = 2 f′c / Einput with consistent units. The 2014 initial slope comes from its curve and can differ from Einput. A zero tensile input selects the preset estimate. Longitudinal steel area is distributed by overlap with face bands of twice the bar-centre cover. Two-legged links are spread at their entered pitch. Joints combine both longitudinal directions with joint hoops. Rebar modulus is 200 GPa. Crack spacings are independent inputs. [MembCheck methods](vendor/membcheck/METHODS.md) document the exact laws and the distinction between presets and published theory. For the theoretical background see [Vecchio and Collins, 1986](https://www.concrete.org/publications/internationalconcreteabstractsportal.aspx?ID=10416&m=details).
- **Steel.** Isotropic linear plane stress uses E, ν and G = E / (2(1+ν)). The von Mises ratio is an elastic indicator. A warning appears at yield and the model remains elastic. Sections are solid rectangles. An I-section needs a separate geometry and stability treatment.
- **Equilibrium.** Each RC iteration evaluates the full material residual at the current trial state and solves a rotated secant correction with preconditioned conjugate gradients. A small diagonal floor of 10⁻⁵ E₀ affects the correction only. Steel uses its linear stiffness. A stage passes when the free force residual norm divided by max(1 N, applied force norm) is below 2 × 10⁻⁷. Inner relative tolerances are 0.002 for RC and 10⁻⁹ for steel. Only accepted stages commit plastic bar strains. Each lateral increment can be bisected four times on failure. The last accepted state and stop reason are retained. The gravity stage must converge.
- **Multigrid.** The preconditioner uses the initial elastic stencil on the finest grid and repeatedly halves both subdivision counts down to one cell across the member. A V-cycle uses forward Gauss–Seidel, transpose restriction, coarse correction, bilinear prolongation and reverse Gauss–Seidel. Fixed components are excluded. Coarse operators use Pᵀ A P and the bottom grid uses banded Cholesky. The hierarchy is reused throughout the path. The general coarse-operator construction is described in [PETSc's Galerkin documentation](https://petsc.org/release/manualpages/PC/PCMGSetGalerkin/). This implementation is standalone JavaScript.

## Numerical checks

The local Python Membrane-2000 reconstruction solves a single uniformly reinforced panel. Its PV20 evaluation at strains (0.0003, 0.0005, 0.001) provided the two stress and opening checks in [test.mjs](test.mjs). The supplied ConcreteFrame project provided the whole-frame comparison below. Both frame runs use its default sections and bars, MCFT 1987, 150 mm crack spacings, 19 mm aggregate, 100 mm bond parameter, height pattern, positive 210 kN base shear, eight nominal increments and a final factor of 1. ConcreteFrame's reference values were measured by running its continuum routine. The along-member subdivisions and material sampling differ.

| Cells through depth | Fine cells | Grid roof shift, mm | ConcreteFrame FE, mm | Relative difference | Grid peak opening, mm |
|---:|---:|---:|---:|---:|---:|
| 2 | 408 | 3.3939 | 2.6532 | +27.9% | 0 |
| 4 | 1,632 | 3.3847 | 3.1456 | +7.6% | 0 |
| 8 | 6,528 | 3.4497 | 3.3793 | +2.1% | 0.01179 |
| 16 | 26,112 | 3.4690 | — | — | 0.02578 |

The roof shift changes by about 0.6% between the last two grids while the maximum opening more than doubles. The four-cell default is for quick exploration. Check refinement before using local stresses or crack estimates. A small algebraic residual cannot measure discretization error.

The steel iteration benchmark solves one combined gravity and lateral right-hand side on the same default geometry. Both algorithms use the same finite-difference operator and a relative residual target of 10⁻⁸.

| Cells through depth | Diagonal-preconditioned CG | V-cycle-preconditioned CG |
|---:|---:|---:|
| 2 | 724 | 13 |
| 4 | 1,487 | 14 |
| 8 | 3,030 | 14 |

Iteration counts exclude setup. Each V-cycle costs more than a diagonal scaling. These results measure iteration count only. Maximum displacement differences were below 10⁻⁹ mm on these three runs.

## Reproduce or extend

Use Node.js 22+ without package installation.

~~~sh
node --test test.mjs
node study.mjs
node study.mjs --fine
node build.mjs
node build.mjs --check
~~~

The study reruns the grid calculations and compares them with recorded ConcreteFrame values. The optional fine run includes depth 16 and can take substantially longer. The test suite also checks uniform axial traction against the closed-form solution, affine strains, rotation, force and moment balance, symmetry of the V-cycle, reinforcement area, elastic reversal and failure handling.

~~~js
import {solve} from "./model.mjs";
const result = solve({spans:[5.5,5.5], levels:3, law:"mcft1987", shear:420, depth:4});
const last = result.steps.at(-1);
console.log(result.reason, last.factor, last.roof, last.baseX, last.baseY, last.error);
~~~

Edit [grid.js](src/grid.js) for frame geometry and [mesh.js](src/mesh.js) for transfer maps, [multigrid.js](src/multigrid.js) for the V-cycle and PCG, and [solver.js](src/solver.js) for force balance and load stepping. Rebuild the offline page after edits. To limit browser memory, a model allows 1–4 bays, 1–8 storeys, 1–60 nominal steps, up to 1,000 coarse cells, 50,000 fine cells and 600,000 stored cell states. Each block has an aspect ratio check.

**Scope.** Numerical checks and agreement between related models do not establish experimental accuracy, collapse capacity or code compliance. This is a small-displacement monotonic study. It omits cyclic degradation, independent bond slip, local anchorage failure, geometric nonlinearity, buckling, out-of-plane behaviour and 3D connections. Corners and load application regions can be particularly grid-sensitive.

MembCheck files in [vendor/membcheck](vendor/membcheck/) are supplied under the [MPL 2.0 license](vendor/membcheck/LICENSE) with their [original notice](vendor/membcheck/NOTICE). The offline page includes readable material source and the notice. The original Membrane-2000 application is not bundled.
