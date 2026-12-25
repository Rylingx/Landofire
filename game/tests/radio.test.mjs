import test from 'node:test';
import assert from 'node:assert/strict';
import { CarRadio } from '../src/ui/CarRadio.js';

const element = () => ({ classList: { toggle() {} }, setAttribute() {}, addEventListener() {}, appendChild() {}, blur() {} });
globalThis.document = { createElement: element };
const player = () => ({ src: '', playing: false, addEventListener() {}, play() { this.playing = true; return Promise.resolve(); }, pause() { this.playing = false; } });
const radio = () => { const audio = player(); return [new CarRadio({ root: element(), tracks: ['a.mp3', 'b.mp3'], audio }), audio]; };

test('the radio plays only in a car and resumes on getting back in', () => {
  const [r, a] = radio();
  r.setInCar(true); assert.equal(a.playing, false);
  r.toggle(); assert.equal(a.playing, true); assert.equal(a.src, 'a.mp3');
  r.setInCar(false); assert.equal(a.playing, false);
  r.setInCar(true); assert.equal(a.playing, true);
});

test('pause, next song (wrapping round) and a hidden screen', () => {
  const [r, a] = radio();
  r.setInCar(true); r.toggle();
  r.togglePause(); assert.equal(a.playing, false);
  r.next(); assert.equal(a.src, 'b.mp3'); assert.equal(a.playing, true);
  r.next(); assert.equal(a.src, 'a.mp3');
  r.setSuspended(true); assert.equal(a.playing, false);
  r.setSuspended(false); assert.equal(a.playing, true);
});
