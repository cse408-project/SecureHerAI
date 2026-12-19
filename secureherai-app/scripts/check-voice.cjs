// Run without microphone, network, or a real SOS session.
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
let Processor;
vm.runInNewContext(readFileSync(require.resolve("../public/secureher-voice.js"), "utf8"), {
  sampleRate: 48000,
  AudioWorkletProcessor: class { port = {}; },
  registerProcessor(name, type) {
    assert.equal(name, "secureher-voice");
    Processor = type;
  },
});
function listener(samples, live = false) {
  const node = new Processor({ processorOptions: { samples, live } });
  node.messages = [];
  node.port.postMessage = message => node.messages.push(message);
  return node;
}
function feed(node, sequence, volume = 0.04) {
  const input = new Float32Array(960 * (sequence.length * 10 + 24));
  sequence.forEach((hz, index) => {
    for (let i = 0; i < 9600; i++) input[index*9600+i] = volume * Math.sin(2*Math.PI*hz*i/48000);
  });
  for (let i = 0; i < input.length; i += 128) {
    if (!node.process([[input.subarray(i,i+128)]])) break;
  }
}
const target = [250, 800, 350, 1500, 620];
const setup = listener(null);
for (let i = 0; i < 4; i++) feed(setup,target);
assert.deepEqual(setup.messages.filter(m => m.state).map(m => m.state), ["training","training","practice","ready"]);
const watch = listener(setup.messages.at(-1).samples);
feed(watch,[],0);
feed(watch,[440,440,440,440,440]);
feed(watch,target.slice().reverse());
let seed = 33;
for (let n = 0; n < 450; n++) {
  const noise = Float32Array.from({ length: 128 }, () => {
    seed = seed * 16807 % 2147483647;
    return 0.04 * (seed / 2147483647 - 0.5);
  });
  watch.process([[noise]]);
}
feed(watch,[]);
assert.equal(watch.messages.length,0);
feed(watch,target,0.02);
assert.equal(watch.messages.length,1);
assert.equal(watch.messages[0].state,"match");
assert.equal(watch.messages[0].pcm,undefined);
assert.ok(setup.messages.every(message => !message.pcm));
const live = listener(setup.messages.at(-1).samples,true);
for (let i = 0; i < 13; i++) feed(live,[]);
feed(live,target,0.02);
assert.equal(live.messages.length,1);
const clip = live.messages[0].pcm;
assert.ok(clip.length > 17000 && clip.length <= 20 * 16000);
assert.ok(clip.slice(-16000).some(value => value > 50));
assert.ok(live.audio.every(value => value === 0));
const wrapped = listener(setup.messages.at(-1).samples,true);
wrapped.audio.fill(42);
wrapped.audio[0] = 9;
wrapped.offset = 1;
wrapped.filled = wrapped.audio.length;
wrapped.port.onmessage({data:"snapshot"});
const snapshot = wrapped.messages[0].pcm;
assert.equal(snapshot.length,20*16000);
assert.equal(snapshot[0],42);
assert.equal(snapshot.at(-1),9);
assert.equal(wrapped.filled,0);
console.log("Worklet setup, practice, negative inputs and live-only matched audio passed.");
