const { spawn } = require("child_process");
const readline = require("readline");

const SAMPLE_SECONDS = 2;
const STALE_MILLISECONDS = 10000;

// systeminformation behandelt Kommas in networkStats() als Trennzeichen zwischen
// mehreren Adaptern. Ein Adapter wie "Ethernet 2,5GBit" wird dadurch zerlegt und
// liefert nie Messwerte. Solche Namen werden hier selbst ausgelesen.
function needsOwnReader(iface, platform = process.platform) {
  return platform === "win32" && /[,|]/.test(String(iface || ""));
}

// Ein dauerhaft laufender PowerShell-Prozess liefert alle paar Sekunden die
// Zählerstände. Ein Neustart pro Abfrage würde jedes Mal fast eine Sekunde kosten.
// Der Prozess beendet sich selbst, wenn die App nicht mehr läuft.
function startCounterProcess(powerShellExecutable, parentPid = process.pid) {
  const script = [
    "$ErrorActionPreference='Stop'",
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
    `while (Get-Process -Id ${Number(parentPid)} -ErrorAction SilentlyContinue) {`
      + " $counters = foreach ($adapter in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {"
      + " $statistics = $adapter.GetIPStatistics();"
      + " @{ Name = $adapter.Name; ReceivedBytes = $statistics.BytesReceived; SentBytes = $statistics.BytesSent } };"
      + " [Console]::Out.WriteLine((ConvertTo-Json -Compress @($counters)));"
      + ` Start-Sleep -Seconds ${SAMPLE_SECONDS} }`,
  ].join("; ");
  return spawn(powerShellExecutable, ["-NoProfile", "-NonInteractive", "-Command", script], {
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  });
}

// readStats() liefert dieselbe Form wie si.networkStats(): [{ iface, rx_sec, tx_sec }].
// Die Rate stammt immer aus den letzten beiden Messungen, unabhängig davon, wie
// selten die Oberfläche nachfragt. Ohne zwei frische Messungen ist sie null.
function createAdapterSampler(startProcess, now = Date.now) {
  let child = null;
  let previous = null;
  let latest = null;

  function addSample(line) {
    let counters;
    try {
      counters = JSON.parse(line);
    } catch {
      return;
    }
    if (!Array.isArray(counters)) return;
    previous = latest;
    latest = { at: now(), counters };
  }

  function start() {
    const started = startProcess();
    child = started;
    const forget = () => { if (child === started) child = null; };
    started.on("error", forget);
    started.on("exit", forget);
    readline.createInterface({ input: started.stdout }).on("line", addSample);
  }

  function readStats(iface) {
    if (!child) start();
    const find = (sample) => sample?.counters.find((item) => String(item.Name).toLowerCase() === iface.toLowerCase());
    const current = find(latest);
    if (!current || now() - latest.at > STALE_MILLISECONDS) return [];

    const last = find(previous);
    const seconds = last ? (latest.at - previous.at) / 1000 : 0;
    const usable = seconds > 0 && latest.at - previous.at <= STALE_MILLISECONDS;
    // Zählerstände springen nach einem Adapter-Neustart zurück.
    const rate = (key) => (usable && current[key] >= last[key] ? (current[key] - last[key]) / seconds : null);
    return [{ iface, rx_sec: rate("ReceivedBytes"), tx_sec: rate("SentBytes") }];
  }

  function stop() {
    child?.kill();
    child = null;
  }

  return { readStats, stop };
}

module.exports = { needsOwnReader, startCounterProcess, createAdapterSampler };
