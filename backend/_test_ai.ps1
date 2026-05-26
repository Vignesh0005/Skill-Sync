$response = Invoke-WebRequest -Uri 'http://localhost:8000/api/assessment/questions/Algorithms' -UseBasicParsing -TimeoutSec 90
Write-Host "STATUS: $($response.StatusCode)"
$response.Content
