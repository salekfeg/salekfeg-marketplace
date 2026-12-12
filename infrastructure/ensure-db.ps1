# Makes sure the local database container is running AND publishing its port to Windows.
# Safe to run any time. It keeps all data, which lives in the named volume.
$ErrorActionPreference = "Stop"

$ports = docker port salekfeg-postgres 2>$null
if ($ports) {
  Write-Host "The database port is already published: $ports"
  exit 0
}

Write-Host "The database port is not published. Recreating the container (your data is kept)..."
Push-Location $PSScriptRoot
try {
  docker compose up -d --force-recreate postgres
} finally {
  Pop-Location
}

# Wait up to 30 seconds for the container to report healthy.
for ($i = 0; $i -lt 30; $i++) {
  $health = docker inspect salekfeg-postgres --format "{{.State.Health.Status}}" 2>$null
  if ($health -eq "healthy") {
    Write-Host "The database is healthy. Port: $(docker port salekfeg-postgres)"
    exit 0
  }
  Start-Sleep -Seconds 1
}
Write-Host "The container did not become healthy within 30 seconds. Check: docker logs salekfeg-postgres"
exit 1