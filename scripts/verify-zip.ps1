Add-Type -AssemblyName System.IO.Compression.FileSystem

$zipPath = "c:\Users\NEURON\Desktop\careloop-backup.zip"
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)

Write-Host "Total entries in zip:" $zip.Entries.Count
$hasGit = ($zip.Entries | Where-Object { $_.FullName -like ".git/*" }).Count -gt 0
$hasSrc = ($zip.Entries | Where-Object { $_.FullName -like "src/*" }).Count -gt 0
$hasDocs = ($zip.Entries | Where-Object { $_.FullName -like "docs/*" }).Count -gt 0
$hasTests = ($zip.Entries | Where-Object { $_.FullName -like "tests/*" }).Count -gt 0
$hasClaude = ($zip.Entries | Where-Object { $_.FullName -eq "CLAUDE.md" }).Count -gt 0

Write-Host "Has .git:" $hasGit
Write-Host "Has src:" $hasSrc
Write-Host "Has docs:" $hasDocs
Write-Host "Has tests:" $hasTests
Write-Host "Has CLAUDE.md:" $hasClaude

$envMatches = $zip.Entries | Where-Object { 
    $_.Name -match "^\.env" -or 
    $_.Name -match "\.key$" -or 
    $_.Name -match "\.pem$" -or 
    $_.Name -match "service-account" -or
    $_.Name -match "serviceAccount" -or
    $_.Name -match "firebase-adminsdk"
}

Write-Host "Sensitive file matches count:" $envMatches.Count

if ($envMatches.Count -gt 0) {
    Write-Host "WARNING: Found sensitive matches:"
    $envMatches | ForEach-Object { Write-Host " - " $_.FullName }
} else {
    Write-Host "VERIFICATION PASSED: Zero .env files, zero private keys, zero service-account credentials."
}

$zip.Dispose()

$item = Get-Item $zipPath
$sizeMB = [math]::Round($item.Length / 1MB, 2)
Write-Host "Backup zip exact size: $sizeMB MB ($($item.Length) bytes)"
