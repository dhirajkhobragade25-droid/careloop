Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$sourceDir = "c:\Users\NEURON\Desktop\careloop"
$zipPath = "c:\Users\NEURON\Desktop\careloop-backup.zip"

if (Test-Path $zipPath) {
    Remove-Item $zipPath -Force
}

$excludedDirs = @(
    "node_modules",
    ".next",
    "test-results",
    "playwright-report",
    ".vercel"
)

$excludedFilePatterns = @(
    "^\.env.*",
    "^env\.yaml$",
    ".*\.pem$",
    ".*\.key$",
    ".*service-account.*\.json$",
    ".*serviceAccount.*\.json$",
    ".*firebase-adminsdk.*\.json$"
)

Write-Host "Creating backup zip at: $zipPath"

$zipFile = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)

$allFiles = Get-ChildItem -Path $sourceDir -Recurse -File -Force

$includedCount = 0
$excludedCount = 0

foreach ($file in $allFiles) {
    $relPath = $file.FullName.Substring($sourceDir.Length + 1)
    $pathParts = $relPath.Split([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
    $fileName = $file.Name

    # Check directory exclusion
    $isDirExcluded = $false
    foreach ($exDir in $excludedDirs) {
        if ($pathParts -contains $exDir) {
            $isDirExcluded = $true
            break
        }
    }

    if ($isDirExcluded) {
        $excludedCount++
        continue
    }

    # Check file pattern exclusion
    $isFileExcluded = $false
    foreach ($pat in $excludedFilePatterns) {
        if ($fileName -match $pat) {
            $isFileExcluded = $true
            break
        }
    }

    if ($isFileExcluded) {
        Write-Host "Excluded sensitive file: $relPath"
        $excludedCount++
        continue
    }

    # Add to zip
    $entryName = $relPath.Replace("\", "/")
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zipFile, $file.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    $includedCount++
}

$zipFile.Dispose()

Write-Host "Zip created successfully."
Write-Host "Included files: $includedCount"
Write-Host "Excluded files: $excludedCount"

$zipItem = Get-Item $zipPath
$sizeMB = [math]::Round($zipItem.Length / 1MB, 2)
Write-Host "Zip file size: $sizeMB MB ($($zipItem.Length) bytes)"

# Verify zip file contents
Write-Host "`n--- Verifying Zip File Contents ---"
$verifyZip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$violations = @()

foreach ($entry in $verifyZip.Entries) {
    $name = $entry.Name
    $full = $entry.FullName

    if ($name -match "^\.env" -or $name -match "\.key$" -or $name -match "\.pem$" -or $name -match "service-account" -or $name -match "serviceAccount" -or $name -match "firebase-adminsdk" -or $full -match "node_modules" -or $full -match "\.next") {
        $violations += $full
    }
}

$totalEntries = $verifyZip.Entries.Count
$verifyZip.Dispose()

Write-Host "Total entries in zip: $totalEntries"
if ($violations.Count -eq 0) {
    Write-Host "CONFIRMED: ZERO .env files, ZERO keys, ZERO service-account files, and ZERO build/dependency artifacts found in the backup zip."
} else {
    Write-Host "VIOLATIONS DETECTED: $($violations -join ', ')"
}
