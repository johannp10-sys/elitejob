import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatCv, formatPhoto, jetonDepuisAdresse, nettete, resolutionSuffisante, versGris } from './capture-outils.js';

test('résolution minimale 1280 × 720, quel que soit le sens', () => {
  assert.equal(resolutionSuffisante(1920, 1080), true);
  assert.equal(resolutionSuffisante(720, 1280), true);
  assert.equal(resolutionSuffisante(1280, 719), false);
  assert.equal(resolutionSuffisante(640, 480), false);
});

test('netteté : une image à contours nets dépasse une image uniforme', () => {
  const l = 40;
  const h = 40;
  const damier = new Uint8ClampedArray(l * h * 4);
  const uni = new Uint8ClampedArray(l * h * 4).fill(128);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < l; x += 1) {
      const v = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? 255 : 0;
      damier.set([v, v, v, 255], (y * l + x) * 4);
    }
  }
  assert.ok(nettete(versGris(damier, l, h), l, h) > 1000);
  assert.equal(nettete(versGris(uni, l, h), l, h), 0);
});

test('formats acceptés', () => {
  assert.equal(formatCv('Mon CV.PDF'), 'pdf');
  assert.equal(formatCv('cv.docx'), 'docx');
  assert.equal(formatCv('cv.doc'), null);
  assert.equal(formatPhoto('image/jpeg'), 'jpeg');
  assert.equal(formatPhoto('image/heic'), null);
});

test('jeton lu après « # »', () => {
  assert.equal(jetonDepuisAdresse('#jeton=abc_-1.sig-_2'), 'abc_-1.sig-_2');
  assert.equal(jetonDepuisAdresse('#autre=1&jeton=a.b'), 'a.b');
  assert.equal(jetonDepuisAdresse('#jeton=sanspoint'), null);
  assert.equal(jetonDepuisAdresse(''), null);
});
