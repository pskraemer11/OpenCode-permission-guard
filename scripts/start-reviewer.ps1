# Startet den lokalen Entscheider fuer Ebene 1 und 3 (permission-guard/reviewer.js).
#
#   .\scripts\start-reviewer.ps1                    # pplx-decider-flash-v1.3 IQ4_XS (lokaler Default-Decider) auf Port 8080
#   .\scripts\start-reviewer.ps1 -Port 8081         # anderer Port
#   .\scripts\start-reviewer.ps1 -ModelPath <pfad>  # anderes GGUF (z. B. Kev-4B als Alternative, s. u.)
#   .\scripts\start-reviewer.ps1 -Np 1              # ein Slot (kein Prefix-Teilen)
#   .\scripts\start-reviewer.ps1 -Cpu -Server <cpu-llama-server>  # ohne GPU-Offload
#   .\scripts\start-reviewer.ps1 -Stop              # beendet den Prozess auf diesem Port
#
#   Der Pfad zu llama-server.exe kommt aus -Server, sonst aus
#   $env:LLAMA_CPP_SERVER_EXE, sonst aus dem PATH, sonst aus dem eingebauten
#   Standardpfad (RTX-Build). Eine gesetzte, aber nicht vorhandene Variable wird
#   uebersprungen.
#
# Der Reviewer ist optional: laeuft er nicht, bleibt jede nicht einordenbare
# Anfrage bei "ask" (fail closed). Gestartet wird er vom Plugin (ensureRunning
# in reviewer.js) beim Oeffnen von OpenCode und vom Watchdog, wenn er fehlt;
# beendet wird er vom Watchdog, sobald kein OpenCode mehr laeuft. Dieser Aufruf
# bleibt der Weg von Hand.

param(
  [int]$Port = 8080,
  # Neuer lokaler Default-Decider seit 17.12.2026 (Nutzerentscheidung nach
  # bench-model-Vergleich 14/14 wie KEV ueber /systemone; VRAM-Delta nach
  # Bench ~62 % des KEV-Werts bei den Skript-Einstellungen -c 16384/KV-
  # Default, NICHT die behaupteten 32k/q8_0 gemessen). KEV-4B bleibt per
  # -ModelPath waehlbar: D:\LLM-Modelle\Llama-GGUF\ggml-org\Kev-4B-GGUF\Kev-4B-Q4_K_M.gguf
  [string]$ModelPath = "D:\LLM-Modelle\Llama-GGUF\strangelab\pplx-decider-flash-v1.3-IQ4_XS-GGUF\pplx-decider-flash-v1.3-IQ4_XS.gguf",
  [string]$Server = "",
  [string]$DraftPath = "",
  # Stapelgroesse fuer den Prompt. WICHTIG: Entscheidungsmodelle laufen im
  # Embedding-Modus; dort erzwingt llama.cpp: n_batch = n_ubatch, und Frage samt
  # Antwortoptionen muss in EINEN Stapel passen. 2048 deckt gemessen 48000
  # Zeichen (21.11.2026, Kev-4B) und halbiert den Compute-Puffer gegenueber
  # 4096 (2149 statt 4297 MiB). Die Werte hier uebersteuern die
  # chat-taugliche Einstellung in %APPDATA%\llama.cpp\config.ini.
  [int]$Batch = 2048,
  [int]$Ubatch = 2048,
  # Slots. Ein Decision-Request mit mehreren Fragen erzeugt einen Task je Frage;
  # der gemeinsame Prefix wird nur zwischen Slots wiederverwendet. Vorgabe 5,
  # weil der Reviewer fuenf Fragen stellt: gemessen 20.11.2026 Kev-4B 236 ms
  # mit einem Slot gegen 159 ms mit fuenf. Bei -np 1 teilt sich nichts.
  [int]$Np = 5,
  # Unified KV: ein gemeinsamer KV-Puffer fuer alle Slots, -c bleibt dann ein
  # Pool statt 16384 bzw. 32768/Np je Slot.
  # Die Vorgabe von llama-server greift nur, wenn die Slotzahl "auto" ist;
  # bei ausdruecklichem -np ist Unified aus. Deshalb setzt das Skript es
  # bei mehr als einem Slot selbst (llama-server --help, gemessen).
  [switch]$KvUnified,
  [switch]$Cpu,
  [switch]$Stop
)

$pidFile = Join-Path $env:TEMP "permission-guard-reviewer-$Port.pid"

if ($Stop) {
  # Erste Wahl: PID aus der Startdatei. Get-NetTCPConnection und netstat sind
  # hier unzuverlaessig (Bindung je nach Backend, lokalisierte Zustaende).
  $pidFile = Join-Path $env:TEMP "permission-guard-reviewer-$Port.pid"
  if (Test-Path -LiteralPath $pidFile) {
    $procId = Get-Content -LiteralPath $pidFile | Select-Object -First 1
    if ($procId -and (Get-Process -Id $procId -ErrorAction SilentlyContinue)) {
      Stop-Process -Id $procId -Force
      Remove-Item -LiteralPath $pidFile -Force
      "gestoppt (Port $Port, PID $procId)"
      exit 0
    }
    Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
  }
  $pids = @()
  try {
    $pids = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique
  } catch { }
  if (-not $pids -or $pids.Count -eq 0) {
    foreach ($line in (netstat -ano)) {
      if ($line -match '(?i)LISTENING|ABHÖREN' -and $line -match ":$Port\s") {
        $parts = ($line -split '\s+') | Where-Object { $_ }
        if ($parts.Count -ge 5) { $pids += [int]$parts[-1] }
      }
    }
    $pids = $pids | Select-Object -Unique
  }
  if (-not $pids -or $pids.Count -eq 0) { "kein Prozess auf Port $Port"; exit 0 }
  $pids | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
  "gestoppt (Port $Port)"
  exit 0
}

# Pfad zu llama-server.exe: -Server, sonst $env:LLAMA_CPP_SERVER_EXE, sonst
# PATH, sonst der eingebaute Standardpfad (RTX-Build). Eine gesetzte, aber
# fehlende Variable wird uebersprungen - ein veralteter Prozesswert soll den
# Start nicht blockieren; ohne Treffer bleibt $Server leer.
if (-not $Server) {
  foreach ($kandidat in @(
      $env:LLAMA_CPP_SERVER_EXE,
      (Get-Command llama-server -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty Source),
      "C:\Program Files\Llama.cpp-rtx5060ti\bin\llama-server.exe")) {
    if ($kandidat -and (Test-Path -LiteralPath $kandidat)) { $Server = $kandidat; break }
  }
}
if (-not $Server) {
  "llama-server.exe nicht gefunden: -Server setzen oder LLAMA_CPP_SERVER_EXE pflegen."
  exit 1
}
if (-not (Test-Path -LiteralPath $Server)) { "llama-server nicht gefunden: $Server"; exit 1 }
if (-not (Test-Path -LiteralPath $ModelPath)) { "Modell nicht gefunden: $ModelPath"; exit 1 }

# Modell-Identitaet des gesunden Servers best-effort ausweisen (Minor
# 17.12.2026): Ein gesunder Server ohne Abgleich koennte nach einem
# spaeteren Deploy unbemerkt ein altes Modell weiterfahren. Nur Warnung,
# kein Verhaltensbruch: Exit bleibt 0, kein Kill, kein erzwungener Start.
function Get-RunningModelId {
  $h = "127" + ".0.0" + ".1"
  try {
    $m = Invoke-RestMethod -Uri "http://$h`:$Port/v1/models" -TimeoutSec 5 -ErrorAction Stop
    $id = @($m.data)[0].id
    if ($id) { return [string]$id }
  } catch { }
  return $null
}
function Warn-IfOtherModel {
  param([string]$Where)
  $id = Get-RunningModelId
  if ($id) {
    $expected = [System.IO.Path]::GetFileName($ModelPath)
    $actual = [System.IO.Path]::GetFileName($id)
    if ($actual -ne $expected) {
      "Warnung ($Where): anderes Modell laeuft: $id (erwartet $expected) - zum Wechsel Server stoppen und neu starten."
    } else {
      "laufendes Modell ($Where): $id"
    }
  }
}
$alive = $false
try {
  $h = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 5 -ErrorAction Stop
  $alive = $h.StatusCode -eq 200
} catch { }
if ($alive) { "Port $Port ist bereits belegt - laeuft der Reviewer schon?"; Warn-IfOtherModel "Fast-Path"; exit 0 }

$log = Join-Path $env:TEMP "permission-guard-reviewer-$Port.log"

# Gesamtbudget fuer Start und Bereitschaft. Ein haengender Start kostete am
# 21.11.2026 zweimal 10 bis 15 Minuten: Der Server war laenger bereit, das
# Skript merkte es nicht und blockierte beim Oeffnen der Log-Datei.
$startBudgetSeconds = 120
$deadline = (Get-Date).AddSeconds($startBudgetSeconds)

# Laeuft unser Server bereits, aber laedt noch, dann warten statt einen
# zweiten zu starten. Am 21.11.2026 starteten zwei Aufrufer im Abstand von
# 10 s je einen Server; beide luden 3,6 GB, einer bekam keinen Port und
# belegte den Grafikspeicher umsonst.
# Erkannt wird der eigene Server an Modellpfad und Port in der Kommandozeile;
# ein fremder llama-server auf anderem Port wird nicht als "unserer" gezaehlt.
# Parallelstart-Sperre (17.12.2026, Reviewer-Befund): Zwei Aufrufer konnten
# Health-+Prozesspruefung passieren, bevor einer startet, und je einen
# Server hochfahren (Historie: Doppelstart, 12,7 GB VRAM). Ein benannter
# System-Mutex (fester Name im Skript, kein Config-Wert) haelt die ganze
# Startsektion bis zum Health-Ende; der zweite Aufrufer wartet (Timeout
# 180 s > Startbudget 120 s), findet danach den laufenden Server per
# Health-/Prozesspruefung unten und startet keinen zweiten. Release/Dispose
# im finally - auch bei Fehlern und jedem exit kein haengender Mutex.
$startMutex = $null
$startMutexAcquired = $false
try {
  $startMutex = New-Object System.Threading.Mutex($false, "PermissionGuardReviewerStart-$Port")
  try { $startMutexAcquired = $startMutex.WaitOne([TimeSpan]::FromSeconds(180)) }
  catch [System.Threading.AbandonedMutexException] { $startMutexAcquired = $true }
} catch {
  # Fail-closed (Reviewer-Blocker 17.12.): Mutex-Erzeugung/-Warten fehl-
  # geschlagen (ausser Abandoned = erhalten) -> ABBRUCH vor jedem Start,
  # kein ungesperrter Start. Vorher erzeugten Mutex sauber entsorgen.
  "Start-Sperre (Mutex) konnte nicht erzeugt/erhalten werden: $($_.Exception.Message) - kein ungesperrter Start."
  if ($startMutex) { try { $startMutex.Dispose() } catch { } }
  exit 1
}
if (-not $startMutexAcquired) {
  "Start-Sperre nicht erhalten (anderer Start laeuft laenger als 180 s?) - kein zweiter Server."
  try { $startMutex.Dispose() } catch { }
  exit 1
}
try {
# Nach Mutex-Erhalt ERNEUT Health pruefen: Ein wartender Aufrufer kann
# inzwischen einen Server vorfinden; Health schuetzt auch vor einem
# anders benannten Binary, das die Prozesssuche unten nicht erkennt.
$healthHost = "127" + ".0.0" + ".1"
try {
  $hPruefung = Invoke-WebRequest -Uri "http://$healthHost`:$Port/health" -TimeoutSec 5 -ErrorAction Stop
  if ($hPruefung.StatusCode -eq 200) {
    "Reviewer laeuft bereits (Health ok nach Start-Sperre) - kein weiterer Start."
    Warn-IfOtherModel "nach Start-Sperre"
    exit 0
  }
} catch { }
# Port-Owner-Pruefung (Blocker 17.12.): Lauscht auf dem Ziel-Port bereits
# ein Prozess (gleich welcher Binary-Name - z. B. ein langsam startendes
# Custom-Binary aus -Server, das die Prozesssuche unten nicht erkennt),
# startet dieser Aufrufer KEINEN zweiten Server. Kurz auf /health warten:
# gesund -> wie "laeuft bereits" beenden (Exit 0), sonst Exit 1 ohne
# Start (fail-closed). Es wird nie ein fremder Prozess beendet.
# Gate-Semantik (Korrektur 17.12.2026, Tester-Befund): Die fruehere
# Get-NetTCPConnection-Abfrage mit -ErrorAction Stop WIRFT auf einem
# freien Port (CimJobException "keine uebereinstimmenden Objekte") -
# damit war "kein Listener -> weiter" unerreichbar und jeder Kaltstart
# brach ab. Ersetzt durch eine TcpClient-Connect-Probe (locale-
# unabhaengig, keine CIM-Ausnahmen-Semantik):
#   verbunden        => Listener vorhanden => occupied-Pfad unten
#   ConnectionRefused=> kein Listener      => weiter wie bisher
#   sonst (Timeout ohne Ergebnis, anderer Fehler) => ABBRUCH Exit 1
#       vor jedem Start (fail-closed, kein stilles Weiterlaufen).
$portOccupied = $false
$portProbeError = $null
$tcpClient = $null
try {
  $tcpClient = New-Object System.Net.Sockets.TcpClient
  $connectTask = $tcpClient.ConnectAsync($healthHost, $Port)
  # 3000 ms statt 750 ms: Die Refused-Antwort trifft auf dieser Maschine
  # erst nach ~2 s ein (isoliert gemessen 17.12.2026) - kuerzer waere
  # jeder freie Port ein falscher Timeout-Abbruch.
  if ($connectTask.Wait(3000)) {
    if ($tcpClient.Connected) { $portOccupied = $true } else { $portProbeError = "Connect ohne Ergebnis" }
  } else {
    $portProbeError = "Connect-Timeout ohne Ergebnis (3000 ms)"
  }
} catch {
  $ex = $_.Exception
  # PowerShell huellt .NET-Ausnahmen in MethodInvocationException ein;
  # bis zur SocketException entpacken (Aggregate -> SocketException).
  while (($ex -is [System.Management.Automation.MethodInvocationException] -or $ex -is [System.AggregateException]) -and $ex.InnerException) {
    $ex = $ex.InnerException
  }
  if ($ex -is [System.Net.Sockets.SocketException] -and $ex.SocketErrorCode -eq [System.Net.Sockets.SocketError]::ConnectionRefused) {
    $portOccupied = $false
  } else {
    $portProbeError = $ex.Message
  }
} finally {
  if ($tcpClient) { try { $tcpClient.Dispose() } catch { } }
}
if ($portProbeError) {
  "Port-Pruefung fehlgeschlagen (TcpClient: $portProbeError) - kein Start auf ungeprueftem Port (fail-closed)."
  exit 1
}
if ($portOccupied) {
  # Owner-Identifikation nur fuer die Meldung, best-effort: Der Port ist
  # durch den erfolgreichen Connect als belegt bewiesen; ein fehlender
  # CIM-Treffer hier aendert am Abbruch-/Wartepfad nichts.
  $portOwnerText = "unbekannt"
  try {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($conn) { $portOwnerText = [string]$conn.OwningProcess }
  } catch { }
  "Port $Port wird bereits von PID $portOwnerText belegt - warte kurz auf /health, starte keinen zweiten Server."
  $ownerDeadline = (Get-Date).AddSeconds(30)
  $ownerHealthy = $false
  while ((Get-Date) -lt $ownerDeadline) {
    Start-Sleep -Milliseconds 500
    try {
      $hOwner = Invoke-WebRequest -Uri "http://$healthHost`:$Port/health" -TimeoutSec 5 -ErrorAction Stop
      if ($hOwner.StatusCode -eq 200) { $ownerHealthy = $true; break }
    } catch { }
  }
  if ($ownerHealthy) {
    "Reviewer bereit (Port-Owner PID $portOwnerText, Health ok) - kein weiterer Start."
    Warn-IfOtherModel "nach Port-Owner-Wartepfad"
    exit 0
  }
  "Port $Port belegt (PID $portOwnerText), aber kein gesundes /health nach 30 s - kein Start (fail-closed)."
  exit 1
}
# Prozesssuche zusaetzlich nach dem tatsaechlich gewaehlten Binary
# (Basisname des aufgeloesten -Server-Pfads) statt nur fest llama-server.exe;
# die Port-Owner-Pruefung oben bleibt die primaere Absicherung.
$binaryName = if ($Server) { [System.IO.Path]::GetFileName($Server) } else { "llama-server.exe" }
$binaryNames = @($binaryName, "llama-server.exe") | Select-Object -Unique
$eigene = @(
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $binaryNames -contains $_.Name -and $_.CommandLine -and $_.CommandLine.Contains($ModelPath) -and $_.CommandLine.Contains("--port $Port") }
)
if ($eigene.Count -gt 0) {
  $ids = ($eigene | Select-Object -ExpandProperty ProcessId) -join ', '
  "llama-server laeuft bereits (PID $ids) - warte auf geladenes Modell"
  $letzterFehler = "keine Antwort"
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    try {
      $h = Invoke-WebRequest -Uri "http://[IP_ADDRESS]:$Port/health" -TimeoutSec 5 -ErrorAction Stop
      if ($h.StatusCode -eq 200) {
        $model = "unbekannt"
        try {
          $models = Invoke-RestMethod -Uri "http://[IP_ADDRESS]:$Port/v1/models" -TimeoutSec 5 -ErrorAction Stop
          $loaded = @($models.data)[0].id
          if ($loaded) { $model = $loaded }
        } catch { }
        "Reviewer bereit: http://[IP_ADDRESS]:$Port/v1 (bereits gestartet, Modell: $model)"
        exit 0
      }
    } catch {
      $letzterFehler = $_.Exception.Message
    }
  }
  "llama-server laeuft (PID $ids), meldet aber nach $startBudgetSeconds s kein geladenes Modell"
  "Letzter Fehler: $letzterFehler"
  "Nicht doppelt starten. Pruefen mit: scripts/start-reviewer.ps1 -Stop, dann neu starten."
  exit 1
}

function Test-FileWritable {
  param([string]$Path)
  try {
    $stream = [System.IO.File]::Open(
      $Path,
      [System.IO.FileMode]::Append,
      [System.IO.FileAccess]::Write,
      [System.IO.FileShare]::None)
    $stream.Close()
    return $true
  } catch {
    return $false
  }
}

# Der Vorgaenger haelt die Log-Datei noch, dann blockiert Start-Process ohne
# Meldung. Erst warten, bis beide Dateien frei sind, sonst klar abbrechen.
$logFree = $false
for ($i = 0; $i -lt 40; $i++) {
  if ((Test-FileWritable $log) -and (Test-FileWritable "$log.err")) { $logFree = $true; break }
  Start-Sleep -Milliseconds 250
}
if (-not $logFree) {
  # Ausweichen statt abbrechen: Ein Server ohne Standard-Log ist besser als
  # keiner. Der Abbruch kostete am 21.11.2026 den ganzen Kaltstart; der
  # Aufwaermlauf lief 90 s ins Leere, der Watchdog startete erst Minuten spaeter.
  $fallback = "$log.$PID"
  if ((Test-FileWritable $fallback) -and (Test-FileWritable "$fallback.err")) {
    $log = $fallback
    "Log-Datei belegt, Ausweichdatei: $log"
  }
  else {
    "Log-Datei wird noch gehalten: $log.err"
    "Vorgaenger beenden (scripts/start-reviewer.ps1 -Stop) oder kurz warten."
    exit 1
  }
}

# Standard bleibt CUDA/GPU. -Cpu ist fuer einen separaten CPU-Build ohne CUDA
# gedacht. --no-op-offload gehoert nicht dazu: Er bremst auch den reinen
# CPU-Build (Smoke 17.11.2026, zwei Aufrufe ueber 6000 ms).
# -cram, --cache-ram N 	set the maximum cache size in MiB (default: 8192, 0 for decision models ...)
$gpuLayers = $Cpu ? '0' : 'all'
# Stand 17.12.2026 (Nutzerentscheidung): ctx 32768 + KV q8_0/q8_0 fuer den
# lokalen Decider-Default (pplx IQ4_XS; Praemisse "halb so viel VRAM wie
# KEV bei 32k/q8_0" - Messung s. PLANUNG-Nachtrag, nicht als Fakt).
# --no-mmproj (24.12.2026, Nutzerfreigabe): Alle ueber dieses Skript
# gestarteten Modelle sind Textmodelle (Decider); ein Vision-Projektor
# (mmproj) wird nie gebraucht. Das Flag verhindert unnoetiges mmproj-Laden
# und die damit verbundenen Fehlerpfade (per --help des skriptaufgeloesten
# llama-server verifiziert).
$serverArgs = @('-m', $ModelPath, '-c', '32768', '-np', "$Np", '-b', "$Batch", '-ub', "$Ubatch", '-cram', '0', '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '--port', "$Port", '--no-webui', '--no-mmproj', '-ngl', $gpuLayers, '--jinja')
if ($KvUnified -or $Np -gt 1) { $serverArgs += @('--kv-unified') }
if ($DraftPath) { $serverArgs += @('--model-draft', $DraftPath) }
# Deadline-Gueltigkeit (Blocker 17.12.): Das Startbudget begann VOR dem
# bis 180 s langen Mutex-Warten. Ist es beim Startpunkt bereits abgelaufen,
# NICHT starten - der Prozess bliebe sonst nach abgelaufener Health-
# Schleife als GPU-Waise zurueck. Bewusste Semantik: KEIN Deadline-Reset
# nach Mutex-Erhalt (das wuerde die 120-s-Bindung an die Bench-Deadline
# aufweichen); fail-closed Abbruch stattdessen.
if ((Get-Date) -gt $deadline) {
  "Startbudget waehrend Wartezeit abgelaufen - kein Start (kein Prozess gestartet)."
  exit 1
}
# Start. Die Log-Dateien sind oben geprueft; damit blockiert Start-Process
# nicht am Vorgaenger. Die Zeit vor und nach dem Aufruf wird gemessen, weil
# genau dieser Aufruf am 21.11.2026 zweimal haengen blieb.
$started = Get-Date
$proc = Start-Process -FilePath $Server -WindowStyle Hidden -ArgumentList $serverArgs `
  -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
$proc.Id | Set-Content -LiteralPath $pidFile
$startSeconds = [int]((Get-Date) - $started).TotalSeconds
if ($startSeconds -gt 10) { "Hinweis: Start-Process brauchte $startSeconds s - Log-Datei war blockiert?" }

while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 500
  try {
    $h = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 5 -ErrorAction Stop
    if ($h.StatusCode -eq 200) { "Reviewer bereit: http://127.0.0.1:$Port/v1 (Log: $log)"; exit 0 }
  } catch { }
}
"Reviewer nicht bereit nach $startBudgetSeconds s - Log: $log.err"
"Prozess PID $($proc.Id) laeuft weiter; beenden mit scripts/start-reviewer.ps1 -Stop."
exit 1
} finally {
  if ($startMutexAcquired) { try { $startMutex.ReleaseMutex() } catch { } }
  if ($startMutex) { try { $startMutex.Dispose() } catch { } }
}
