# Import a solid from STL or Rhino

In [3D solids](solid.html) choose **Open**, select a closed STL, enter millimetres per source unit, select a material and press **Import STL**. Leave pitch blank for automatic sizing. The offline browser reads STL directly. Use the command-line script for Rhino files or batch workflows.

## Convert a file

Use Node.js 22 or newer. Run these commands in the extracted project folder. The STL path uses only Node. The one-time npm installation for Rhino downloads the pinned [rhino3dm](https://github.com/mcneel/rhino3dm) library. Rhino itself is unnecessary.

~~~sh
node import3d.mjs examples/block.stl from-stl.json --pitch 10 --material rc
npm ci --ignore-scripts
node import3d.mjs examples/block.3dm from-rhino.json --pitch 10 --material rc
~~~

Open either output in **solid.html**. The two sample files describe the same 60 × 30 × 20 mm block in millimetres and centimetres respectively. Both examples should produce 6 × 3 × 2 occupied voxels at a pitch of 10 mm. Output files must be new to prevent accidental overwrites.

| Option | Meaning |
|---|---|
| `--scale` | Millimetres per source unit. Defaults to 1 for STL and uses the stored Rhino units for 3DM. Use 25.4 for inches or 1000 for metres. |
| `--pitch` | Voxel edge in mm. Omit to start at 24 divisions on the longest axis and reduce resolution to fit the size limits. |
| `--depth` | 2, 4 or 8 fine cells per voxel edge. Default 2. |
| `--material` | steel (default, elastic), rc or masonry. Both matrix options start in Adaptive nonlinear mode. |

## What is imported

- Binary or ASCII STL with matching closed edges, or Rhino .3dm mesh objects, closed Breps and extrusions. Breps can use saved render meshes or planar faces with polygonal trims. Curved objects without usable render meshes require a saved closed mesh. Explode blocks and convert unsupported object types before importing. Drawing curves, points and annotations are ignored.
- Each source mesh must be watertight. Exact matching vertices are welded for the closure check. Repair gaps, duplicate faces, non-manifold edges and self-intersections before import. Edge checks do not prove that the interior is valid.
- The converter tests voxel centres with a ray crossing rule. Nested shells within one mesh form cavities. Separate Rhino solids are combined by union. Use one connected assembly and remove unrelated objects, including those on hidden layers. Layer colours, material assignments, boundary conditions and reinforcement are not transferred.
- The voxel grid is centred on the source bounding box. Axes are preserved. The solver's local origin is the minimum corner of this grid. The JSON geometry record stores its original millimetre coordinates, the source extents and the scale factor.
- Inspect voids, wall thicknesses, slopes and thin features. These can change or vanish with pitch. The solver allows 32 voxels per direction, 900 occupied voxels and 20,000 fine cells. Subdivision refines the analysis inside the stepped shape. Reduce pitch to improve the boundary itself.

Choose material properties, restraints and actual applied loads after import. All imported regions initially use the selected preset. These illustrative values are not inferred from the file. Check units and repeat the analysis at more than one resolution before interpreting results.
