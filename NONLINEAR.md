# Nonlinear 3D reinforced concrete and masonry

Open [solid.html](solid.html) in a browser. Choose **Nonlinear** to activate damage in all RC and masonry regions and plasticity in embedded bars. Standalone steel regions such as a bearing plate stay elastic. Models without an analysis setting retain their previous elastic behaviour.

## Try the examples

| Project | Control | What to inspect |
|---|---|---|
| [RC pier with steel cap](examples/solid-crackedPier.json) | Forces of 185, 40 and −600 kN in X, Y and Z | Change steps and cut along Y. Look for opening at the column base and redistribution of normal stress. |
| [RC tie](examples/solid-tie.json) | Extend the right face by 0.8 mm | Switch between tensile damage and accumulated bar plastic strain. The bar stress passes 500 MPa as the reinforcement hardens. |
| [Compression prism](examples/solid-crush.json) | Shorten the specimen by 1.2 mm | Inspect compression damage, crushed cells and the drop in reaction after the peak. |
| [RC cantilever](examples/solid-bend.json) | Move the end face down by 2.5 mm | Inspect cracking, post-peak crushing and bar yield at the fixed end. Try 2 and 4 subdivisions per axis. |
| [Masonry wall](examples/solid-wall.json) | Ramp the top to +0.35 mm in X and −80 kN in Z together | Choose Front to inspect diagonal damage around the window. |

Each example is also available in **New model**. Press **Solve** after selecting a preset. Use the accepted-step slider or select a point on the graph. The global response refers to the entire volume at the chosen stage, even when using a section cut. Opening contours rescale with the visible range. Damage contours always use 0–100%. On the opening map the white strokes show the intersection of the recorded peak tensile plane with the exposed cell face. They are schematic.

### Wall with window

The 2400 mm wide, 2000 mm high and 200 mm thick wall has a fixed base. The 800 × 1000 mm opening has a 400 mm sill and 800 mm piers. The window is cut through the full thickness. There are two cells across the thickness at the default 100 mm resolution.

The masonry material uses the isotropic matrix law below without bars. Its illustrative inputs are E = 4 GPa, ν = 0.18, ft = 0.2 MPa, fc = 6 MPa, Gf = 0.025 N/mm and Gc = 2 N/mm. Edit these under **Material properties**. The model omits discrete units, mortar joints, sliding and directional strength. It has no calibration to a specific masonry assembly.

### Loading

Enter forces using **Add load**, as in the [elastic guide](SOLID.md). Choose **Prescribe displacement** for one additional point, line or face condition. Set the axis and signed target travel in mm. The target component must be free of any existing support. Remove the motion before switching to elastic mode. For a pure displacement test, remove applied forces. Otherwise all force and motion inputs scale together from zero.

In displacement control the graph plots absolute drive reaction versus absolute travel. Signed values appear in the response, stage label and CSV. The support readout excludes the drive reaction. The CSV's total reactions include it. In force control the graph shows load percentage versus the largest nodal displacement. The location of that maximum can change. Displacement control can capture a descending response when the imposed coordinate continues to advance. Neither control can guarantee continuation past every limit point.

## Model and inputs

This is a simplified research model of distributed damage in a small-strain solid. It uses a spectral split of effective matrix stress, independent tensile and compressive damage histories and bonded axial reinforcement. It is separate from the 2D MCFT models. The envelope constants and defaults below are modelling choices. The examples are numerical checks, without calibration to material or structural tests.

| Input | Default | Meaning |
|---|---:|---|
| E, ν | 32 GPa, 0.2 | Undamaged matrix modulus and Poisson ratio |
| ft, fc | 2.6 MPa, 32 MPa | Matrix tensile strength and compressive peak strength |
| Gf | 0.12 N/mm | Tensile fracture energy per unit area |
| Gc | 10 N/mm | Area under the post-peak compressive stress versus shortening curve |
| ρX, ρY, ρZ | Region dependent | Smeared bar volume fractions entered in percent |
| Bar yield | 500 MPa | Yield stress in tension and compression |
| Hardening | 1% | Post-yield tangent as a percentage of the 200 GPa reinforcement modulus |

All internal stresses use MPa and all lengths use mm. The following equations use unit strains and decimal bar fractions. Cell width h equals voxel pitch divided by the subdivisions per axis.

### Cracking and compression damage

Compute the virgin matrix stress from isotropic elasticity and diagonalize it. Write S⁺ and S⁻ for the parts reconstructed from positive and negative principal values. The history variables kt and kc are the running largest positive principal value and the running magnitude of the most negative principal value, respectively. Both start at zero. Concrete stress equals (1 − dt) S⁺ + (1 − dc) S⁻. Each damage variable d is zero until the corresponding envelope departs from linear elasticity. Thereafter d = 1 − envelope(k)/k.

**Tension.** The uniaxial envelope equals kt up to ft. Above ft it equals ft exp[−(kt − ft)/(E L)], with L = Gf/(h ft) − ft/(2E). The subtraction accounts for elastic work before the peak. A nonpositive L is rejected. Under monotonic uniaxial extension, integrating the matrix stress over strain and multiplying by h gives Gf. The estimated current opening is h dt times the positive part of the current maximum effective principal stress divided by E. It goes to zero when closed. The recorded normal follows the largest historical tensile demand. This scalar model cannot resolve multiple individual cracks within a cell.

**Compression.** Use kc up to 0.4 fc. Continue with kc − (kc − 0.4 fc)²/(2.4 fc) through kc = 1.6 fc. The envelope reaches fc with zero slope at that point. After the peak, use fc exp[−(kc − 1.6 fc) h fc / (E Gc)]. Gc controls the falling branch only. The post-peak cell flag persists after unloading. Compression damage can be nonzero before the cell reaches the peak.

### Reinforcement

Each bar family uses its axial total strain. The trial stress is Es (ε − εp), and the backstress is H εp with H = Es b/(1 − b), where b is the hardening fraction. When the absolute difference between trial stress and backstress exceeds fy, divide the excess by Es + H and add the signed increment to εp. Accumulate the absolute increments independently per family. Unloading is elastic until another plastic correction. A zero ratio contributes no stress or yield history.

The composite stress equals the concrete fraction times concrete stress plus each axial bar stress times its fraction in its own normal component. A bar stress above the initial yield strength is possible with hardening. The plastic-strain field is the largest accumulated value among the three families. Cell event flags count ever cracked, past compressive peak and ever plastically strained reinforcement, with a 10⁻¹⁰ strain tolerance for solver roundoff. One cell can have several flags. This tolerance does not change the stress update.

For background on the tensile and compressive effective-stress split see [Modeling Material Failure in Concrete Structures](https://cervera.rmee.upc.edu/papers/2004-ASCE-StructEng-Cyclic.pdf). For fracture energy and crack bandwidth see [DIANA total strain crack models](https://manuals.dianafea.com/d1010/en/1353862-1354227-total-strain-crack-models.html). For the bilinear hardening convention see [OpenSees Steel01](https://opensees.github.io/OpenSeesDocumentation/user/manual/material/uniaxialMaterials/Steel01.html). These references provide background. The implementation and benchmark values here are specific to this project.

## Equilibrium and history

**Adaptive per cell** is the default, including older projects without a sampling selection. Choose **Material samples** and move the step slider to inspect the local rule. Explicit **Auto** reproduces the previous fixed sampling strategy.

Every Newton and line-search trial checks elastic cells independently. The [adaptive solver](src/adaptive3d.js) bounds each displacement derivative by the four parallel edge slopes. It bounds principal stress by the diagonal stress plus or minus the absolute off-diagonal row sum. When the entire range lies within the matrix and bar elastic limits, only a centre sample is needed. All elastic gradient modes remain in the stiffness operator.

A cell that has only been elastic can return to one point. Subthreshold extrema at unsampled locations are discarded. They have no influence on these irreversible laws. Once an accepted point develops damage or plasticity, its cell retains all point histories even after unloading. Failed trials commit neither promotion nor history. Adaptive uses the same upper rule and axes as Auto. A direction omitted by Auto stays omitted, so use Full to check changing deformation directions.

The adaptive V-cycle uses triangular sweeps. It recovers the elastic action for GMRES from the backward sweep as b + Ld, where L is the strict lower triangle and d is the displacement change during that sweep. The benchmark includes this optimization. All variants reuse Krylov buffers.

### Fixed Auto rule

 The [sampling code](src/sampling3d.js) uses only geometry and the elastic displacement predictor. Each gradient component is resolved into a constant, two linear variations and their product. The elastic stencil integrates work from all these orthogonal modes. On a uniform cube this matches the fully integrated trilinear brick elastic operator. Only the nonlinear stress correction uses the selected samples.

- The solver sums squared strain variation by axis over the entire model. Shear terms use tensor weights. Product modes contribute half to each axis. If total variation is at most 10⁻¹⁶ of the constant mode energy, it takes one central sample.
- If a unique weakest axis contributes less than one eighth of total variation, the solver samples the other two directions at ±h/√12 about the centre, giving four histories per cell. Otherwise it uses eight. These cutoffs are numerical heuristics. The choice stays fixed through the load path. It can miss gradients that develop later or vary in direction across a structure.
- **Full** uses eight samples for nonlinear corrections. On these regular cubes its spatial operator is algebraically equivalent to the brick rule. Use it to check sensitivity to sampling. **Original** restores the earlier one-point solver with elastic stabilization. Set the optional JSON field `sampling` to `"adaptive"`, `"auto"`, `"full"` or `"center"`.

Each sample carries independent material history. The sampling procedure requires no crack spacing or material-specific length. The existing material law still uses cell width h to regularize softening. Opening remains an optional output of that law. The solver does not infer or prescribe the distance between discrete cracks.

The multigrid hierarchy is built once using the elastic operator. Preconditioned conjugate gradients supply the initial elastic predictor. Adaptive, Auto and Full extrapolate subsequent displacement estimates from the last two accepted states. The [material derivative](src/tangent3d.js) differentiates the stress split, envelope and axial plastic return with the committed state held fixed. Repeated active principal extrema use numerical derivatives. A V-cycle preconditions GMRES. Adaptive, Auto and Full use up to 64 vectors with a linear tolerance between 0.005 and 0.1 based on the square root of the current residual ratio. Original and the reference use the previous elastic predictor, finite differences and up to 32 vectors at a fixed 0.005 linear tolerance.

Each Newton step uses a residual-reducing line search. At most 24 corrections are attempted per stage. The free-force residual norm must be below 10⁻⁷ times the larger of 1 N and the combined norm of the applied free loads and internal forces at prescribed-motion components. Failed stages are bisected up to five times. Only converged stages commit damage and bar strain. A partial result retains the last equilibrated stage and identifies the attempted factor. Loss of numerical convergence does not establish collapse.

The app accepts 1–100 nominal increments. History storage allows 24 million floating-point values for sample memories and nodal displacement and reaction vectors combined. Each sample uses 11 values. The limit includes the initial state and any subdivisions.

CSV export includes the path and selected state. Cell stresses are sample means. Damage, opening and accumulated bar strains show local maxima. Signed bar stress and signed plastic strain use the largest magnitude per direction. A cell flag means at least one affected sample. Cell fractions and the path's sample counts distinguish partially affected cells. Cracking and crushing percentages use the volume of concrete and masonry regions. Yield percentages use the volume of regions containing bars. Nodal forces and reactions are in kN in the CSV and N in the API. CSV damage and plastic strains are fractions.

## Numerical checks

For the default nonlinear pier, Adaptive gives 1.65127 mm maximum movement and a maximum opening estimate of 0.09196 mm. At full load 11.00% of the concrete volume has cracked. This example does not reach bar yield or crushing.

The tie and prism have a 100 × 100 mm section, 200 mm length and 2% longitudinal steel. With 32 nominal increments the tie reaches a sampled maximum reaction of 106.67 kN and ends at 103.51 kN. The compression prism reaches a sampled magnitude of 390.78 kN and ends at 321.95 kN. Both reproduce their uniform-strain analytical reactions at each accepted step. The peak of the composite reaction can occur after the concrete peak because reinforcement continues to carry additional load.

~~~js
import {example3D, solve3D, stage3D} from "./solid.mjs";

const p = example3D("crush");
p.steps = 32;
const r = solve3D(p);
console.log(r.reason, r.factor, r.driveForce, r.crushed, r.yielded);
const early = stage3D(r, p, 2);
console.log(early.factor, early.driveForce, early.values[0].dc);
~~~

For custom projects use the existing 3D JSON format with analysis set to "nonlinear", optional steps, and optional drive with a, b, axis and mm. RC regions accept gf, gc and hardening. See [the prism JSON](examples/solid-crush.json) for the coordinates. The result exposes the final accepted state and a stages array. Replay with the original project and an accepted stage index.

Run `node --test benchmark3d.test.mjs sampling3d.test.mjs adaptive3d.test.mjs sampling3d.test.mjs nonlinear.test.mjs solid.test.mjs domain.test.mjs test.mjs` and `node build.mjs --check`. The [nonlinear tests](nonlinear.test.mjs) include arbitrary crack orientation, closure and reopening, fracture energy on two grids, bar unloading, the two analytical reaction paths, mixed-material equilibrium and rejected-state isolation.

**Limits.** This simplified model omits confinement enhancement, multidirectional damage memory, explicit crack slip, bond failure, reinforcement buckling, geometric nonlinearity and cyclic degradation. The scalar damage split, cube-edge crack bandwidth and elastic stabilization can influence localization and post-peak response. Repeat analyses with different cell sizes and increments. Numerical agreement with the assumed laws does not establish structural capacity or compliance with a design standard.

## Comparison with brick finite elements

The [offline report](benchmark3d.html) includes curves for each event, response, opening and accumulated plastic strain. Select a case row, then change the chart quantity. [Individual records](results3d/) include the exact project, machine, raw timings, accepted stages and metrics. The numbers come from the local JavaScript implementations.

The [reference implementation](hex8.mjs) evaluates trilinear shape gradients at all eight combinations of ±1/√3 in the parent cube. Each point contributes Bᵀσ h³/8 to internal force and has its own material history. The reference uses neither the centre gradient nor the stabilizing stiffness. All four methods use the same material laws, cell width, multigrid framework, equilibrium criteria and nominal load steps. The reported times include differences in predictors, tangent evaluation, Krylov convergence and cutbacks as well as sampling. See the [brick element catalog](https://docs.software.vt.edu/abaqusv2026/English/SIMACAEELMRefMap/simaelm-r-3delem.htm) and [solid patch test background](https://docs.software.vt.edu/abaqusv2025/English/SIMACAEVERRefMap/simaver-c-3dpatch.htm). No external FE software was used to produce the results.

For each accepted increment, the benchmark checks a relative residual below 10⁻⁷, resultant imbalance below 0.001 kN and moment imbalance below 0.001 kN·m. The curve comparison uses only matching nonzero nominal targets. Intermediate steps introduced by cutbacks count towards elapsed time and inform event onset. The same historical damage and plastic strain thresholds apply at each sample. Fractions refer to the volume of affected material regions, including the entire reinforced region wherever any bar family yields. Overlap compares positions on the common eight-point sampling grid. A grid sample is extended over the two reference positions on each unsampled axis. Path RMS measures absolute volume-fraction error across matching steps. The report expresses this in percentage points.

### Interpreting the recorded run

The axial tie and prism give matching onset intervals and virtually identical curves. In the 10 mm cantilever, the reaction curve difference decreased from 6.97% to 0.012%. Adaptive and HEX8 recorded all three onsets in the same nominal intervals. The table gives final affected volume and spatial overlap with HEX8.

| Event | Original | Adaptive | HEX8 | Original overlap | Adaptive overlap |
|---|---:|---:|---:|---:|---:|
| Cracking | 67.45% | 66.60% | 66.76% | 95.03% | 99.46% |
| Crushing | 2.08% | 1.43% | 1.43% | 58.82% | 100% |
| Bar yield | 13.02% | 4.17% | 3.91% | 25.00% | 82.35% |

In that single timed run Original took 3.87 s, fixed Auto 6.87 s, Adaptive 5.50 s and HEX8 73.93 s. Adaptive needed 3 failed attempts and 1,946 V-cycles compared with 16 and 11,312 for HEX8. The timing ratio is sensitive to those retries. The other cases use medians of three runs. The six original tests used either one or four automatic samples. The additional [cube symmetry check](examples/solid-corner.json) loads a single corner along the body diagonal, with equal bar fractions and three symmetry planes. Auto selects eight points. This checks consistency with full spatial integration. A point load gives mesh-dependent local peaks, so use this case only for numerical comparisons. This benchmark compares implementations on equal grids. It cannot establish cost at a prescribed accuracy or physical validity.

Across the seven cases Adaptive preserved the Auto event fractions at every accepted step. The [summary CSV](results3d/summary.csv) uses grid for Adaptive, center for Original and auto for fixed Auto. Mean sampling counts exclude the initial state and elastic steel regions. They describe stored states, excluding rejected trials. On the pier, Adaptive averaged 1.40 samples per nonlinear cell, against 4 for Auto. On the fine cantilever widespread damage raised the mean to 3.53. The uniform tie and prism already used one point under Auto.

### Reproduce

Run the following commands in this directory using Node.js. The timing script overwrites completed case records. Pass case keys such as `node benchmark3d.mjs wall bend` for a subset. Rerun the report generator after changing records.

~~~sh
node benchmark3d.mjs
node report3d.mjs
node report3d.mjs --check
node --test benchmark3d.test.mjs
~~~
