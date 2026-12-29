# Build a new GitHub release archive without credentials, dependencies or local runs.
param([string]$Name = "multigrid-solids")
$ErrorActionPreference = "Stop"
if ($Name -notmatch '^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$') { throw "Use a simple release name." }
Push-Location $PSScriptRoot
try {
    $destination = Join-Path $PSScriptRoot "$Name.zip"
    if ((Test-Path -LiteralPath $destination) -or (Test-Path -LiteralPath "$destination.sha256")) {
        throw "Choose a new -Name to preserve existing release files."
    }
    & npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw "Verification failed." }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $files = @(
        ".gitignore", ".gitattributes", "package.json", "package-lock.json", "release.ps1",
        "README.md", "IMPORT.md", "NONLINEAR.md", "SOLID.md", "FRAME.md",
        "index.html", "frame.html", "solid.html", "benchmark3d.html",
        "benchmark.mjs", "benchmark3d.mjs", "build.mjs", "compare3d.mjs", "domain.mjs",
        "hex8.mjs", "import3d.mjs", "model.mjs", "report3d.mjs", "solid.mjs", "study.mjs",
        "test.mjs", "adaptive3d.test.mjs", "benchmark3d.test.mjs", "domain.test.mjs",
        "import3d.test.mjs", "nonlinear.test.mjs", "sampling3d.test.mjs", "solid.test.mjs"
    )
    foreach ($folder in @("src","vendor","examples","results3d")) {
        foreach ($file in Get-ChildItem -LiteralPath $folder -File -Recurse) {
            if ($file.Extension -in ".js",".css",".html",".json",".md",".csv",".stl",".3dm" -or $file.Name -in "LICENSE","NOTICE") {
                $files += $file.FullName.Substring($PSScriptRoot.Length+1).Replace("\","/")
            }
        }
    }
    $zip = [System.IO.Compression.ZipFile]::Open($destination,[System.IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in $files) {
            $path = Join-Path $PSScriptRoot $file
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$path,"$Name/$file")
        }
    } finally { $zip.Dispose() }
    $hash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$destination.sha256" -Encoding ascii -Value "$hash  $Name.zip"
    Write-Output "Created $destination with $($files.Count) files."
    Write-Output $hash
} finally { Pop-Location }
