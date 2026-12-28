const test = require("node:test");
const assert = require("node:assert/strict");
const { needsOwnReader, createAdapterStatsReader } = require("../src/network-stats");

test("uses the own reader only for Windows adapter names systeminformation would split", () => {
  assert.equal(needsOwnReader("Ethernet 2,5GBit", "win32"), true);
  assert.equal(needsOwnReader("Ethernet", "win32"), false);
  assert.equal(needsOwnReader("Ethernet 2,5GBit", "linux"), false);
});

test("calculates rates for an adapter with a comma in its name", async () => {
  const samples = [
    [{ Name: "Ethernet 2,5GBit", ReceivedBytes: 1000, SentBytes: 500 }],
    [{ Name: "Ethernet 2,5GBit", ReceivedBytes: 5000, SentBytes: 1500 }],
    [{ Name: "Ethernet 2,5GBit", ReceivedBytes: 10, SentBytes: 10 }],
  ];
  let time = 0;
  const readStats = createAdapterStatsReader(async () => samples.shift(), () => (time += 2000));

  assert.deepEqual(await readStats("Ethernet 2,5GBit"), [{ iface: "Ethernet 2,5GBit", rx_sec: null, tx_sec: null }]);
  assert.deepEqual(await readStats("Ethernet 2,5GBit"), [{ iface: "Ethernet 2,5GBit", rx_sec: 2000, tx_sec: 500 }]);
  // counter reset
  assert.deepEqual(await readStats("Ethernet 2,5GBit"), [{ iface: "Ethernet 2,5GBit", rx_sec: null, tx_sec: null }]);
});
