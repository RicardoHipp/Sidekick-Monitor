const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { needsOwnReader, createAdapterSampler } = require("../src/network-stats");

const NAME = "Ethernet 2,5GBit";

function fakeProcess() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.kill = () => child.emit("exit");
  return child;
}

function setup() {
  const clock = { time: 0 };
  const children = [];
  const sampler = createAdapterSampler(() => {
    children.push(fakeProcess());
    return children.at(-1);
  }, () => clock.time);
  const emit = async (time, ReceivedBytes, SentBytes) => {
    clock.time = time;
    children.at(-1).stdout.write(`${JSON.stringify([{ Name: NAME, ReceivedBytes, SentBytes }])}\n`);
    await new Promise(setImmediate);
  };
  return { clock, children, sampler, emit };
}

test("uses the own reader only for Windows adapter names systeminformation would split", () => {
  assert.equal(needsOwnReader(NAME, "win32"), true);
  assert.equal(needsOwnReader("Ethernet", "win32"), false);
  assert.equal(needsOwnReader(NAME, "linux"), false);
});

test("reports the rate of the last two samples, however rarely it is asked", async () => {
  const { sampler, emit } = setup();
  assert.deepEqual(sampler.readStats(NAME), []);
  await emit(2000, 1000, 500);
  assert.deepEqual(sampler.readStats(NAME), [{ iface: NAME, rx_sec: null, tx_sec: null }]);
  await emit(4000, 5000, 1500);
  await emit(6000, 25000, 2500);
  assert.deepEqual(sampler.readStats(NAME), [{ iface: NAME, rx_sec: 10000, tx_sec: 500 }]);
});

test("returns no rate after a counter reset, a gap or stale samples", async () => {
  const { clock, sampler, emit } = setup();
  sampler.readStats(NAME);
  await emit(2000, 5000, 5000);
  await emit(4000, 10, 10);
  assert.deepEqual(sampler.readStats(NAME), [{ iface: NAME, rx_sec: null, tx_sec: null }]);
  await emit(60000, 9000, 9000);
  assert.deepEqual(sampler.readStats(NAME), [{ iface: NAME, rx_sec: null, tx_sec: null }]);
  clock.time = 90000;
  assert.deepEqual(sampler.readStats(NAME), []);
});

test("restarts the counter process after it ended", () => {
  const { children, sampler } = setup();
  sampler.readStats(NAME);
  children[0].emit("exit");
  sampler.readStats(NAME);
  assert.equal(children.length, 2);
});
