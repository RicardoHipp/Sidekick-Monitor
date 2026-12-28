const { execFile } = require("child_process");

// systeminformation behandelt Kommas in networkStats() als Trennzeichen zwischen
// mehreren Adaptern. Ein Adapter wie "Ethernet 2,5GBit" wird dadurch zerlegt und
// liefert nie Messwerte. Solche Namen werden hier selbst ausgelesen.
function needsOwnReader(iface, platform = process.platform) {
  return platform === "win32" && /[,|]/.test(String(iface || ""));
}

function readAdapterCounters(powerShellExecutable) {
  const script = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; "
    + "ConvertTo-Json -Compress @(Get-NetAdapterStatistics | Select-Object Name,ReceivedBytes,SentBytes)";
  return new Promise((resolve, reject) => {
    execFile(powerShellExecutable, ["-NoProfile", "-NonInteractive", "-Command", script], {
      timeout: 10000,
      windowsHide: true,
    }, (error, stdout) => {
      if (error) return reject(error);
      try {
        resolve(JSON.parse(stdout));
      } catch (parseError) {
        reject(parseError);
      }
    });
  });
}

// Liefert dieselbe Form wie si.networkStats(): [{ iface, rx_sec, tx_sec }].
// Beim ersten Aufruf gibt es noch keine Rate, deshalb null.
function createAdapterStatsReader(readCounters, now = Date.now) {
  const previous = new Map();
  return async function readStats(iface) {
    const counters = await readCounters();
    const adapter = counters.find((item) => String(item.Name).toLowerCase() === iface.toLowerCase());
    if (!adapter) return [];

    const current = { rx: Number(adapter.ReceivedBytes), tx: Number(adapter.SentBytes), at: now() };
    const last = previous.get(iface);
    previous.set(iface, current);

    const seconds = last ? (current.at - last.at) / 1000 : 0;
    // Zählerstände springen nach einem Adapter-Neustart zurück.
    const rate = (value, lastValue) => (seconds > 0 && value >= lastValue ? (value - lastValue) / seconds : null);
    return [{
      iface,
      rx_sec: last ? rate(current.rx, last.rx) : null,
      tx_sec: last ? rate(current.tx, last.tx) : null,
    }];
  };
}

module.exports = { needsOwnReader, readAdapterCounters, createAdapterStatsReader };
