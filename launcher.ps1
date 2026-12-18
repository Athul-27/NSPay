param(
    [switch]$AutoRun,
    [switch]$AutoStop,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$RepoRoot = $PSScriptRoot
$ServerDir = Join-Path $RepoRoot "server"
$ClientDir = Join-Path $RepoRoot "client"
$ApiUrl = "http://localhost:4000/health"
$WebUrl = "http://localhost:5173"
$PgService = "postgresql-x64-18"
$ApiTitle = "ProcureFlow API"
$WebTitle = "ProcureFlow Web"

$script:chDot = [char]0x25CF
$script:chPlay = [char]0x25B6
$script:chSep = [char]0x00B7

function Test-PortListening {
    param([int]$Port)
    return $null -ne (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1)
}

function Get-PgState {
    $svc = Get-Service -Name $PgService -ErrorAction SilentlyContinue
    if (-not $svc) { return "Missing" }
    return $svc.Status.ToString()
}

function Test-ApiHealthy {
    try {
        $r = Invoke-RestMethod -Uri $ApiUrl -TimeoutSec 2
        return [bool]$r.ok
    } catch {
        return $false
    }
}

function Start-PgIfNeeded {
    $state = Get-PgState
    if ($state -eq "Running") { return "already running" }
    if ($state -eq "Missing") { return "service not found" }
    try {
        Start-Service -Name $PgService
        return "started"
    } catch {
        return "failed to start (admin rights may be required)"
    }
}

function Start-ServerProcess {
    param([string]$Dir, [string]$Title)
    Start-Process -FilePath "cmd.exe" -ArgumentList @("/k", "title $Title && npm run dev") -WorkingDirectory $Dir -WindowStyle Minimized
}

function Start-Everything {
    $results = [ordered]@{}
    $results.PG = Start-PgIfNeeded
    if (Test-PortListening 4000) {
        $results.API = "already running"
    } else {
        Start-ServerProcess -Dir $ServerDir -Title $ApiTitle
        $results.API = "started"
    }
    if (Test-PortListening 5173) {
        $results.Web = "already running"
    } else {
        Start-ServerProcess -Dir $ClientDir -Title $WebTitle
        $results.Web = "started"
    }
    return $results
}

function Wait-Ready {
    param([int]$TimeoutSeconds = 120)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        if ((Test-PortListening 4000) -and (Test-PortListening 5173) -and (Test-ApiHealthy)) {
            return $true
        }
    }
    return $false
}

function Stop-Everything {
    foreach ($title in @($ApiTitle, $WebTitle)) {
        $procs = Get-Process cmd.exe -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq $title }
        foreach ($p in $procs) {
            taskkill /PID $p.Id /T /F 2>$null | Out-Null
        }
    }
    Start-Sleep -Milliseconds 500
    foreach ($port in 4000, 5173) {
        Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
            Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
        }
    }
}

if ($AutoStop) {
    Stop-Everything
    Write-Host "Stopped ProcureFlow API and Web (PostgreSQL service left running)."
    exit 0
}

if ($AutoRun) {
    $r = Start-Everything
    Write-Host "PostgreSQL: $($r.PG)"
    Write-Host "API:        $($r.API)"
    Write-Host "Web:        $($r.Web)"
    Write-Host "Waiting for health check..."
    if (Wait-Ready) {
        Write-Host "OK: API healthy and Web listening."
        if (-not $NoBrowser) { Start-Process $WebUrl }
        exit 0
    } else {
        Write-Host "FAIL: servers did not become ready in time."
        exit 1
    }
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$colCanvas = [System.Drawing.Color]::FromArgb(246, 246, 251)
$colSurface = [System.Drawing.Color]::White
$colSunken = [System.Drawing.Color]::FromArgb(251, 251, 254)
$colInk = [System.Drawing.Color]::FromArgb(21, 22, 31)
$colMuted = [System.Drawing.Color]::FromArgb(102, 106, 125)
$colFaint = [System.Drawing.Color]::FromArgb(155, 158, 174)
$colAccent = [System.Drawing.Color]::FromArgb(91, 95, 227)
$colAccentHover = [System.Drawing.Color]::FromArgb(74, 77, 207)
$colSuccess = [System.Drawing.Color]::FromArgb(15, 157, 88)
$colWarning = [System.Drawing.Color]::FromArgb(185, 121, 10)
$colDanger = [System.Drawing.Color]::FromArgb(215, 55, 63)
$colBorder = [System.Drawing.Color]::FromArgb(231, 232, 241)

$script:last = @{ pg = "Unknown"; api = $false; web = $false }
$script:ticks = 0

$form = New-Object System.Windows.Forms.Form
$form.Text = "ProcureFlow Launcher"
$form.BackColor = $colCanvas
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$form.MaximizeBox = $false
$form.ClientSize = New-Object System.Drawing.Size(480, 384)

$fontBase = New-Object System.Drawing.Font("Segoe UI", 9.5)
$fontSmall = New-Object System.Drawing.Font("Segoe UI", 8.5)

function New-Label {
    param([string]$Text, [int]$X, [int]$Y, [System.Drawing.Font]$Font, [System.Drawing.Color]$Color, [int]$Width = 0)
    $l = New-Object System.Windows.Forms.Label
    $l.Text = $Text
    $l.Location = New-Object System.Drawing.Point($X, $Y)
    $l.Font = $Font
    $l.ForeColor = $Color
    $l.AutoSize = ($Width -eq 0)
    if ($Width -gt 0) {
        $l.AutoSize = $false
        $l.Size = New-Object System.Drawing.Size($Width, 40)
    }
    return $l
}

$lblTitle = New-Label "ProcureFlow" 24 18 (New-Object System.Drawing.Font("Segoe UI Semibold", 15, [System.Drawing.FontStyle]::Bold)) $colInk
$lblSubtitle = New-Label "AI Procurement & Travel - one-click launcher" 25 50 $fontSmall $colMuted
$form.Controls.Add($lblTitle)
$form.Controls.Add($lblSubtitle)

function New-StatusRow {
    param([int]$Y, [string]$Name)
    $dot = New-Object System.Windows.Forms.Label
    $dot.Text = [string]$script:chDot
    $dot.Location = New-Object System.Drawing.Point(26, ($Y - 2))
    $dot.Font = New-Object System.Drawing.Font("Segoe UI", 11)
    $dot.ForeColor = $colFaint
    $name = New-Label $Name 48 ($Y + 2) $fontBase $colInk 170
    $state = New-Label "" 224 ($Y + 2) $fontBase $colMuted 220
    $form.Controls.Add($dot)
    $form.Controls.Add($name)
    $form.Controls.Add($state)
    return @{ dot = $dot; state = $state }
}

$rowPg = New-StatusRow 92 "PostgreSQL 18"
$rowApi = New-StatusRow 120 "API server (:4000)"
$rowWeb = New-StatusRow 148 "Web UI (:5173)"

function New-FlatButton {
    param([string]$Text, [int]$X, [int]$Y, [int]$W, [int]$H, [System.Drawing.Color]$Back, [System.Drawing.Color]$Fore, [string]$FontName = "Segoe UI", [float]$FontSize = 9.5, [System.Drawing.FontStyle]$Style = [System.Drawing.FontStyle]::Regular)
    $b = New-Object System.Windows.Forms.Button
    $b.Text = $Text
    $b.Location = New-Object System.Drawing.Point($X, $Y)
    $b.Size = New-Object System.Drawing.Size($W, $H)
    $b.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
    $b.FlatAppearance.BorderColor = $colBorder
    $b.FlatAppearance.BorderSize = 1
    $b.BackColor = $Back
    $b.ForeColor = $Fore
    $b.Font = New-Object System.Drawing.Font($FontName, $FontSize, $Style)
    $b.Cursor = [System.Windows.Forms.Cursors]::Hand
    $b.UseVisualStyleBackColor = $false
    return $b
}

$btnRefresh = New-FlatButton "Refresh" 372 88 84 28 $colSurface $colMuted
$btnRun = New-FlatButton "$($script:chPlay)  Run ProcureFlow" 24 196 432 46 $colAccent ([System.Drawing.Color]::White) "Segoe UI Semibold" 11
$btnRun.FlatAppearance.BorderSize = 0
$btnOpen = New-FlatButton "Open UI" 24 254 210 38 $colSurface $colInk
$btnStop = New-FlatButton "Stop All" 246 254 210 38 $colSurface $colDanger

$lblLog = New-Label "Ready." 24 310 $fontSmall $colMuted 432
$lblLog.Anchor = [System.Windows.Forms.AnchorStyles]::Bottom -bor [System.Windows.Forms.AnchorStyles]::Left

$form.Controls.Add($btnRefresh)
$form.Controls.Add($btnRun)
$form.Controls.Add($btnOpen)
$form.Controls.Add($btnStop)
$form.Controls.Add($lblLog)

function Set-Log {
    param([string]$Message)
    $lblLog.Text = $Message
}

function Update-Status {
    $pg = Get-PgState
    $apiPort = Test-PortListening 4000
    $webPort = Test-PortListening 5173
    $apiHealthy = $false
    if ($apiPort) { $apiHealthy = Test-ApiHealthy }
    $script:last.pg = $pg
    $script:last.api = $apiHealthy
    $script:last.web = $webPort

    if ($pg -eq "Running") {
        $rowPg.dot.ForeColor = $colSuccess
        $rowPg.state.Text = "running"
    } elseif ($pg -eq "Missing") {
        $rowPg.dot.ForeColor = $colFaint
        $rowPg.state.Text = "service not found"
    } else {
        $rowPg.dot.ForeColor = $colDanger
        $rowPg.state.Text = "stopped"
    }

    if ($apiHealthy) {
        $rowApi.dot.ForeColor = $colSuccess
        $rowApi.state.Text = "running"
    } elseif ($apiPort) {
        $rowApi.dot.ForeColor = $colWarning
        $rowApi.state.Text = "starting..."
    } else {
        $rowApi.dot.ForeColor = $colDanger
        $rowApi.state.Text = "stopped"
    }

    if ($webPort) {
        $rowWeb.dot.ForeColor = $colSuccess
        $rowWeb.state.Text = "running"
    } else {
        $rowWeb.dot.ForeColor = $colDanger
        $rowWeb.state.Text = "stopped"
    }

    $btnOpen.Enabled = $webPort
}

$startTimer = New-Object System.Windows.Forms.Timer
$startTimer.Interval = 2000

$startTimer.Add_Tick({
    $script:ticks++
    Update-Status
    if ($script:last.api -and $script:last.web) {
        $startTimer.Stop()
        Set-Log "All systems running."
        $btnRun.Enabled = $true
        if (-not $NoBrowser) { Start-Process $WebUrl }
    } elseif ($script:ticks -ge 60) {
        $startTimer.Stop()
        Set-Log "Timed out. Open the minimized 'ProcureFlow API' / 'ProcureFlow Web' console windows to see errors."
        $btnRun.Enabled = $true
    } else {
        $apiWord = "starting"
        if ($script:last.api) { $apiWord = "ready" }
        $webWord = "starting"
        if ($script:last.web) { $webWord = "ready" }
        Set-Log "Waiting... API $apiWord $([char]0x00B7) Web $webWord ($($script:ticks * 2)s)"
    }
})

$btnRun.Add_Click({
    $btnRun.Enabled = $false
    $script:ticks = 0
    Set-Log "Starting servers..."
    $r = Start-Everything
    Set-Log "PostgreSQL: $($r.PG) $([char]0x00B7) API: $($r.API) $([char]0x00B7) Web: $($r.Web). Waiting for health check..."
    $startTimer.Start()
})

$btnOpen.Add_Click({
    Start-Process $WebUrl
})

$btnStop.Add_Click({
    $startTimer.Stop()
    Set-Log "Stopping..."
    Stop-Everything
    Start-Sleep -Milliseconds 800
    Update-Status
    Set-Log "Stopped API and Web (PostgreSQL service left running)."
    $btnRun.Enabled = $true
})

$btnRefresh.Add_Click({
    Update-Status
    Set-Log "Status refreshed."
})

$btnRun.Add_MouseEnter({ $btnRun.BackColor = $colAccentHover })
$btnRun.Add_MouseLeave({ $btnRun.BackColor = $colAccent })
foreach ($b in @($btnOpen, $btnStop, $btnRefresh)) {
    $b.Add_MouseEnter({ $b.BackColor = $colSunken })
    $b.Add_MouseLeave({ $b.BackColor = $colSurface })
}

$form.Add_Load({
    Update-Status
    Set-Log "Ready. Click Run ProcureFlow to start everything."
})

$null = $form.ShowDialog()
$form.Dispose()