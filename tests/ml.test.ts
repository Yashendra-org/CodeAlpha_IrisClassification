import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILTIN_IRIS_ENGINE, MODEL_IDS, parseCsvMatrix } from '../server/ml.ts';

test('BUILTIN_IRIS_ENGINE loads 150 samples with 80/20 stratified split', () => {
  assert.equal(BUILTIN_IRIS_ENGINE.allSamples.length, 150);
  assert.equal(BUILTIN_IRIS_ENGINE.trainSamples.length, 120);
  assert.equal(BUILTIN_IRIS_ENGINE.testSamples.length, 30);
  assert.deepEqual(BUILTIN_IRIS_ENGINE.classLabels, [
    'Iris-setosa',
    'Iris-versicolor',
    'Iris-virginica',
  ]);
});

test('BUILTIN_IRIS_ENGINE predicts canonical Iris specimens accurately', () => {
  const setosa = BUILTIN_IRIS_ENGINE.predict([5.1, 3.5, 1.4, 0.2], 'svm_rbf');
  assert.equal(setosa.predictedLabel, 'Iris-setosa');

  const virginica = BUILTIN_IRIS_ENGINE.predict([6.7, 3.0, 5.2, 2.3], 'svm_rbf');
  assert.equal(virginica.predictedLabel, 'Iris-virginica');

  for (const modelId of MODEL_IDS) {
    const res = BUILTIN_IRIS_ENGINE.predict([5.1, 3.5, 1.4, 0.2], modelId);
    assert.equal(res.predictedLabel, 'Iris-setosa');
  }
});

test('parseCsvMatrix parses header and rows cleanly', () => {
  const csv = 'sepal_length,sepal_width,petal_length,petal_width,species\n5.1,3.5,1.4,0.2,Iris-setosa';
  const parsed = parseCsvMatrix(csv);
  assert.equal(parsed.headers.length, 5);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0][4], 'Iris-setosa');
});