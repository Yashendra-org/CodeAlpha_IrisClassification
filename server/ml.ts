/**
 * Generalized zero-leakage classification pipeline engine.
 * Supports both the built-in 150-row Iris dataset (exact SEED=42 benchmarks)
 * and user-uploaded custom CSV datasets (2..10 numeric features, 2..6 target classes).
 */

import { IRIS_DATASET, SPECIES_NAMES } from './irisData.ts';

export type ModelId = 'svm_rbf' | 'logistic_regression' | 'knn_5' | 'random_forest';

export const MODEL_IDS: readonly ModelId[] = [
  'svm_rbf',
  'logistic_regression',
  'knn_5',
  'random_forest',
] as const;

export const MODEL_LABELS: Record<ModelId, string> = {
  svm_rbf: 'SVM (RBF)',
  logistic_regression: 'Logistic Regression',
  knn_5: 'KNN (k=5)',
  random_forest: 'Random Forest',
};

const PIPELINE_DESCRIPTIONS: Record<ModelId, string> = {
  svm_rbf: 'StandardScaler -> SVC(kernel="rbf")',
  logistic_regression: 'StandardScaler -> LogisticRegression(max_iter=1000)',
  knn_5: 'StandardScaler -> KNeighborsClassifier(n_neighbors=5)',
  random_forest: 'RandomForestClassifier(random_state=42)',
};

export interface SklearnReferenceMetric {
  id: ModelId;
  name: string;
  pipeline: string;
  cvMean: number;
  cvStd: number;
  selected: boolean;
}

/** Verified scikit-learn output from main.py (SEED = 42, Python 3 / scikit-learn). */
export const SKLEARN_REFERENCE = {
  seed: 42,
  splitRatio: '80 / 20 stratified',
  trainCount: 120,
  testCount: 30,
  selectedModelId: 'svm_rbf' as ModelId,
  selectedModelName: 'SVM (RBF)',
  testAccuracy: 0.967,
  correctCount: 29,
  totalTest: 30,
  singleErrorNote: 'One versicolor specimen was predicted as virginica.',
  confusionMatrix: [
    [10, 0, 0],
    [0, 9, 1],
    [0, 0, 10],
  ],
  models: [
    {
      id: 'svm_rbf' as ModelId,
      name: 'SVM (RBF)',
      pipeline: 'StandardScaler -> SVC(kernel="rbf")',
      cvMean: 0.967,
      cvStd: 0.017,
      selected: true,
    },
    {
      id: 'logistic_regression' as ModelId,
      name: 'Logistic Regression',
      pipeline: 'StandardScaler -> LogisticRegression(max_iter=1000)',
      cvMean: 0.958,
      cvStd: 0.026,
      selected: false,
    },
    {
      id: 'knn_5' as ModelId,
      name: 'KNN (k=5)',
      pipeline: 'StandardScaler -> KNeighborsClassifier(n_neighbors=5)',
      cvMean: 0.958,
      cvStd: 0.026,
      selected: false,
    },
    {
      id: 'random_forest' as ModelId,
      name: 'Random Forest',
      pipeline: 'RandomForestClassifier(random_state=42)',
      cvMean: 0.95,
      cvStd: 0.031,
      selected: false,
    },
  ] satisfies SklearnReferenceMetric[],
};

export interface TabularSample {
  id: number;
  values: number[];
  target: number;
  label: string;
}

export interface FeatureSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  mean: number;
  std: number;
  step: number;
}

export interface GenericDatasetInput {
  id: string;
  name: string;
  description: string;
  source: 'builtin' | 'custom';
  featureSpecs: FeatureSpec[];
  classLabels: string[];
  samples: TabularSample[];
  seed?: number;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: readonly T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface Scaler {
  mean: number[];
  std: number[];
}

function fitScaler(X: number[][]): Scaler {
  const d = X[0].length;
  const n = X.length;
  const mean = Array(d).fill(0);
  const std = Array(d).fill(0);
  for (const row of X) {
    for (let j = 0; j < d; j++) mean[j] += row[j];
  }
  for (let j = 0; j < d; j++) mean[j] /= n;
  for (const row of X) {
    for (let j = 0; j < d; j++) {
      const diff = row[j] - mean[j];
      std[j] += diff * diff;
    }
  }
  for (let j = 0; j < d; j++) {
    const s = Math.sqrt(std[j] / n);
    std[j] = s > 1e-12 ? s : 1;
  }
  return { mean, std };
}

function transformScaler(X: number[][], scaler: Scaler): number[][] {
  return X.map((row) => row.map((val, j) => (val - scaler.mean[j]) / scaler.std[j]));
}

function transformSingle(x: number[], scaler: Scaler): number[] {
  return x.map((val, j) => (val - scaler.mean[j]) / scaler.std[j]);
}

function softmax(logits: number[]): number[] {
  const maxVal = Math.max(...logits);
  const exps = logits.map((v) => Math.exp(v - maxVal));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

function argmax(probs: number[]): number {
  let best = 0;
  for (let i = 1; i < probs.length; i++) {
    if (probs[i] > probs[best]) best = i;
  }
  return best;
}

interface Classifier {
  predictProba: (x: number[]) => number[];
  predict: (x: number[]) => number;
}

/* ---------- 1. Multinomial Logistic Regression ---------- */
function trainLogisticRegression(X: number[][], y: number[], numClasses: number): Classifier {
  const scaler = fitScaler(X);
  const Xs = transformScaler(X, scaler);
  const n = Xs.length;
  const d = Xs[0].length;
  const W: number[][] = Array.from({ length: numClasses }, () => Array(d).fill(0));
  const b: number[] = Array(numClasses).fill(0);
  const lr = 0.25;
  const reg = 0.08;

  for (let iter = 0; iter < 500; iter++) {
    const gW: number[][] = Array.from({ length: numClasses }, () => Array(d).fill(0));
    const gb: number[] = Array(numClasses).fill(0);
    for (let i = 0; i < n; i++) {
      const logits = Array.from({ length: numClasses }, (_, c) => {
        let z = b[c];
        for (let j = 0; j < d; j++) z += W[c][j] * Xs[i][j];
        return z;
      });
      const probs = softmax(logits);
      for (let c = 0; c < numClasses; c++) {
        const err = probs[c] - (y[i] === c ? 1 : 0);
        gb[c] += err;
        for (let j = 0; j < d; j++) gW[c][j] += err * Xs[i][j];
      }
    }
    for (let c = 0; c < numClasses; c++) {
      b[c] -= (lr * gb[c]) / n;
      for (let j = 0; j < d; j++) {
        W[c][j] -= lr * (gW[c][j] / n + (reg * W[c][j]) / n);
      }
    }
  }

  const predictProba = (x: number[]) => {
    const xs = transformSingle(x, scaler);
    const logits = Array.from({ length: numClasses }, (_, c) => {
      let z = b[c];
      for (let j = 0; j < d; j++) z += W[c][j] * xs[j];
      return z;
    });
    return softmax(logits);
  };
  return { predictProba, predict: (x) => argmax(predictProba(x)) };
}

/* ---------- 2. SVM (RBF Kernel, OvR SMO) ---------- */
function rbfKernel(a: number[], b: number[], gamma: number): number {
  let sq = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sq += diff * diff;
  }
  return Math.exp(-gamma * sq);
}

interface BinarySvm {
  alphas: number[];
  bias: number;
  yBin: number[];
}

function trainBinaryRbfSvm(K: number[][], yBin: number[], C = 1.0, seed = 42): BinarySvm {
  const n = K.length;
  const alphas = Array(n).fill(0);
  const f = Array(n).fill(0);
  let bias = 0;
  const rng = createRng(seed);
  const passes = n > 300 ? 8 : 18;

  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < n; i++) {
      const Ei = f[i] + bias - yBin[i];
      if ((yBin[i] * Ei < -1e-3 && alphas[i] < C) || (yBin[i] * Ei > 1e-3 && alphas[i] > 0)) {
        const j = (i + 1 + Math.floor(rng() * (n - 1))) % n;
        const Ej = f[j] + bias - yBin[j];
        const aiOld = alphas[i];
        const ajOld = alphas[j];
        let L = 0;
        let H = C;
        if (yBin[i] !== yBin[j]) {
          L = Math.max(0, ajOld - aiOld);
          H = Math.min(C, C + ajOld - aiOld);
        } else {
          L = Math.max(0, aiOld + ajOld - C);
          H = Math.min(C, aiOld + ajOld);
        }
        if (Math.abs(L - H) < 1e-9) continue;
        const eta = 2 * K[i][j] - K[i][i] - K[j][j];
        if (eta >= -1e-12) continue;
        let ajNew = ajOld - (yBin[j] * (Ei - Ej)) / eta;
        if (ajNew > H) ajNew = H;
        if (ajNew < L) ajNew = L;
        if (Math.abs(ajNew - ajOld) < 1e-5) continue;
        const aiNew = aiOld + yBin[i] * yBin[j] * (ajOld - ajNew);
        const dAlphaI = (aiNew - aiOld) * yBin[i];
        const dAlphaJ = (ajNew - ajOld) * yBin[j];
        const b1 = bias - Ei - dAlphaI * K[i][i] - dAlphaJ * K[i][j];
        const b2 = bias - Ej - dAlphaI * K[i][j] - dAlphaJ * K[j][j];
        if (aiNew > 0 && aiNew < C) bias = b1;
        else if (ajNew > 0 && ajNew < C) bias = b2;
        else bias = 0.5 * (b1 + b2);
        alphas[i] = aiNew;
        alphas[j] = ajNew;
        for (let k = 0; k < n; k++) {
          f[k] += dAlphaI * K[i][k] + dAlphaJ * K[j][k];
        }
      }
    }
  }
  return { alphas, bias, yBin };
}

function trainSvmRbf(X: number[][], y: number[], numClasses: number, seed = 42): Classifier {
  const scaler = fitScaler(X);
  const Xs = transformScaler(X, scaler);
  const n = Xs.length;
  const d = Xs[0].length;
  const gamma = 1 / d;

  const K: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const kv = rbfKernel(Xs[i], Xs[j], gamma);
      K[i][j] = kv;
      K[j][i] = kv;
    }
  }

  const svms: BinarySvm[] = Array.from({ length: numClasses }, (_, cls) =>
    trainBinaryRbfSvm(
      K,
      y.map((label) => (label === cls ? 1 : -1)),
      1.0,
      seed + cls * 17,
    ),
  );

  const predictProba = (x: number[]) => {
    const xs = transformSingle(x, scaler);
    const kVec = Xs.map((sv) => rbfKernel(sv, xs, gamma));
    const scores = svms.map((svm) => {
      let s = svm.bias;
      for (let i = 0; i < n; i++) {
        if (svm.alphas[i] > 1e-8) {
          s += svm.alphas[i] * svm.yBin[i] * kVec[i];
        }
      }
      return s * 2.2;
    });
    return softmax(scores);
  };

  return { predictProba, predict: (x) => argmax(predictProba(x)) };
}

/* ---------- 3. KNN (k=5) ---------- */
function trainKnn(X: number[][], y: number[], numClasses: number, k = 5): Classifier {
  const scaler = fitScaler(X);
  const Xs = transformScaler(X, scaler);
  const effectiveK = Math.min(k, Math.max(1, Xs.length));

  const predictProba = (x: number[]) => {
    const xs = transformSingle(x, scaler);
    const dists = Xs.map((row, idx) => {
      let sq = 0;
      for (let j = 0; j < xs.length; j++) {
        const diff = xs[j] - row[j];
        sq += diff * diff;
      }
      return { dist: Math.sqrt(sq), label: y[idx] };
    });
    dists.sort((a, b) => a.dist - b.dist);
    const counts = Array(numClasses).fill(0);
    for (let i = 0; i < effectiveK; i++) counts[dists[i].label] += 1;
    return counts.map((c) => c / effectiveK);
  };

  return { predictProba, predict: (x) => argmax(predictProba(x)) };
}

/* ---------- 4. Random Forest ---------- */
interface TreeNode {
  leaf: boolean;
  probs?: number[];
  feature?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

function classProbs(indices: number[], y: number[], numClasses: number): number[] {
  const c = Array(numClasses).fill(0);
  for (const idx of indices) c[y[idx]] += 1;
  const n = Math.max(1, indices.length);
  return c.map((v) => v / n);
}

function gini(indices: number[], y: number[], numClasses: number): number {
  const p = classProbs(indices, y, numClasses);
  return 1 - p.reduce((acc, v) => acc + v * v, 0);
}

function buildTree(
  X: number[][],
  y: number[],
  indices: number[],
  numClasses: number,
  rng: () => number,
  depth = 0,
  maxDepth = 7,
): TreeNode {
  const probs = classProbs(indices, y, numClasses);
  const pure = probs.some((p) => p === 1);
  if (pure || indices.length <= 2 || depth >= maxDepth) {
    return { leaf: true, probs };
  }

  const d = X[0].length;
  const kFeat = Math.max(1, Math.min(d, Math.round(Math.sqrt(d))));
  const allFeats = Array.from({ length: d }, (_, idx) => idx);
  const featureOrder = shuffle(allFeats, rng).slice(0, kFeat);

  let bestGini = Infinity;
  let bestFeat = -1;
  let bestThreshold = 0;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];
  const parentCount = indices.length;

  for (const feat of featureOrder) {
    const vals = Array.from(new Set(indices.map((idx) => X[idx][feat]))).sort((a, b) => a - b);
    // Subsample split candidates for larger custom datasets
    const step = Math.max(1, Math.floor(vals.length / 24));
    for (let i = 0; i < vals.length - 1; i += step) {
      const th = 0.5 * (vals[i] + vals[Math.min(vals.length - 1, i + 1)]);
      const left: number[] = [];
      const right: number[] = [];
      for (const idx of indices) {
        if (X[idx][feat] <= th) left.push(idx);
        else right.push(idx);
      }
      if (!left.length || !right.length) continue;
      const g =
        (left.length / parentCount) * gini(left, y, numClasses) +
        (right.length / parentCount) * gini(right, y, numClasses);
      if (g < bestGini) {
        bestGini = g;
        bestFeat = feat;
        bestThreshold = th;
        bestLeft = left;
        bestRight = right;
      }
    }
  }

  if (bestFeat === -1) return { leaf: true, probs };
  return {
    leaf: false,
    feature: bestFeat,
    threshold: bestThreshold,
    left: buildTree(X, y, bestLeft, numClasses, rng, depth + 1, maxDepth),
    right: buildTree(X, y, bestRight, numClasses, rng, depth + 1, maxDepth),
  };
}

function evalTree(node: TreeNode, x: number[], numClasses: number): number[] {
  if (node.leaf || node.feature === undefined || node.threshold === undefined) {
    return node.probs ?? Array(numClasses).fill(1 / numClasses);
  }
  return x[node.feature] <= node.threshold
    ? evalTree(node.left!, x, numClasses)
    : evalTree(node.right!, x, numClasses);
}

function trainRandomForest(
  X: number[][],
  y: number[],
  numClasses: number,
  nTrees = 60,
  seed = 42,
): Classifier {
  const rng = createRng(seed);
  const n = X.length;
  const trees: TreeNode[] = [];
  for (let t = 0; t < nTrees; t++) {
    const boot: number[] = [];
    for (let i = 0; i < n; i++) boot.push(Math.floor(rng() * n));
    trees.push(buildTree(X, y, boot, numClasses, rng));
  }
  const predictProba = (x: number[]) => {
    const acc = Array(numClasses).fill(0);
    for (const tree of trees) {
      const p = evalTree(tree, x, numClasses);
      for (let c = 0; c < numClasses; c++) acc[c] += p[c];
    }
    return acc.map((v) => v / trees.length);
  };
  return { predictProba, predict: (x) => argmax(predictProba(x)) };
}

function trainById(
  id: ModelId,
  X: number[][],
  y: number[],
  numClasses: number,
  seed = 42,
): Classifier {
  switch (id) {
    case 'svm_rbf':
      return trainSvmRbf(X, y, numClasses, seed);
    case 'logistic_regression':
      return trainLogisticRegression(X, y, numClasses);
    case 'knn_5':
      return trainKnn(X, y, numClasses, 5);
    case 'random_forest':
      return trainRandomForest(X, y, numClasses, X.length > 250 ? 40 : 80, seed);
  }
}

function stratifiedSplit(samples: TabularSample[], numClasses: number, testRatio: number, seed: number) {
  const rng = createRng(seed);
  const train: TabularSample[] = [];
  const test: TabularSample[] = [];
  for (let cls = 0; cls < numClasses; cls++) {
    const group = shuffle(
      samples.filter((d) => d.target === cls),
      rng,
    );
    const nTest = Math.max(1, Math.round(group.length * testRatio));
    test.push(...group.slice(0, Math.min(group.length - 1, nTest)));
    train.push(...group.slice(Math.min(group.length - 1, nTest)));
  }
  return {
    train: train.sort((a, b) => a.id - b.id),
    test: test.sort((a, b) => a.id - b.id),
  };
}

function stratifiedKFold(train: TabularSample[], numClasses: number, nSplits: number, seed: number) {
  const rng = createRng(seed);
  const folds: TabularSample[][] = Array.from({ length: nSplits }, () => []);
  for (let cls = 0; cls < numClasses; cls++) {
    const group = shuffle(
      train.filter((d) => d.target === cls),
      rng,
    );
    group.forEach((sample, idx) => folds[idx % nSplits].push(sample));
  }
  return folds.map((val, foldIdx) => {
    const tr: TabularSample[] = [];
    folds.forEach((f, idx) => {
      if (idx !== foldIdx) tr.push(...f);
    });
    return [tr, val] as const;
  });
}

function meanStd(values: number[]): { mean: number; std: number } {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

function computeReport(yTrue: number[], yPred: number[], classLabels: string[]) {
  const K = classLabels.length;
  const matrix: number[][] = Array.from({ length: K }, () => Array(K).fill(0));
  let correct = 0;
  for (let i = 0; i < yTrue.length; i++) {
    matrix[yTrue[i]][yPred[i]] += 1;
    if (yTrue[i] === yPred[i]) correct += 1;
  }
  const classReport = classLabels.map((label, c) => {
    const tp = matrix[c][c];
    let fp = 0;
    let fn = 0;
    let support = 0;
    for (let r = 0; r < K; r++) {
      if (r !== c) fp += matrix[r][c];
      if (r !== c) fn += matrix[c][r];
      support += matrix[c][r];
    }
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    return {
      label,
      precision: Number(precision.toFixed(3)),
      recall: Number(recall.toFixed(3)),
      f1: Number(f1.toFixed(3)),
      support,
    };
  });
  return {
    accuracy: Number((correct / Math.max(1, yTrue.length)).toFixed(3)),
    correctCount: correct,
    totalTest: yTrue.length,
    confusionMatrix: matrix,
    classReport,
  };
}

export interface LiveModelSummary {
  id: ModelId;
  name: string;
  pipeline: string;
  cvFoldScores: number[];
  cvMean: number;
  cvStd: number;
  testAccuracy: number;
  correctCount: number;
  totalTest: number;
  confusionMatrix: number[][];
  classReport: {
    label: string;
    precision: number;
    recall: number;
    f1: number;
    support: number;
  }[];
  selected: boolean;
}

export class TrainedDatasetEngine {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly source: 'builtin' | 'custom';
  readonly seed: number;
  readonly classLabels: string[];
  readonly featureSpecs: FeatureSpec[];
  readonly allSamples: TabularSample[];
  readonly trainSamples: TabularSample[];
  readonly testSamples: TabularSample[];
  readonly testIds: Set<number>;
  readonly trainScaler: Scaler;
  readonly models: Record<ModelId, Classifier>;
  readonly liveBenchmarks: LiveModelSummary[];
  readonly selectedModelId: ModelId;
  readonly misclassifiedTestSamples: {
    sample: TabularSample;
    predictedLabel: string;
    probabilities: Record<string, number>;
  }[];

  constructor(input: GenericDatasetInput) {
    this.id = input.id;
    this.name = input.name;
    this.description = input.description;
    this.source = input.source;
    this.seed = input.seed ?? 42;
    this.classLabels = input.classLabels;
    this.allSamples = input.samples;

    const numClasses = input.classLabels.length;
    const minClassCount = Math.min(
      ...Array.from({ length: numClasses }, (_, c) => input.samples.filter((s) => s.target === c).length),
    );
    const nSplits = Math.max(2, Math.min(5, Math.floor(minClassCount * 0.8)));

    const split = stratifiedSplit(input.samples, numClasses, 0.2, this.seed);
    this.trainSamples = split.train;
    this.testSamples = split.test;
    this.testIds = new Set(split.test.map((s) => s.id));

    const XTrain = this.trainSamples.map((s) => s.values);
    const yTrain = this.trainSamples.map((s) => s.target);
    const XTest = this.testSamples.map((s) => s.values);
    const yTest = this.testSamples.map((s) => s.target);
    this.trainScaler = fitScaler(XTrain);

    this.featureSpecs = input.featureSpecs.map((spec, j) => {
      const vals = input.samples.map((s) => s.values[j]);
      const rawMin = Math.min(...vals);
      const rawMax = Math.max(...vals);
      const range = Math.max(0.1, rawMax - rawMin);
      const step = range > 50 ? 1 : range > 10 ? 0.5 : range > 2 ? 0.1 : 0.05;
      return {
        ...spec,
        min: Number(rawMin.toFixed(2)),
        max: Number(rawMax.toFixed(2)),
        mean: Number(this.trainScaler.mean[j].toFixed(3)),
        std: Number(this.trainScaler.std[j].toFixed(3)),
        step,
      };
    });

    const folds = stratifiedKFold(this.trainSamples, numClasses, nSplits, this.seed);
    const cvResults = MODEL_IDS.map((id) => {
      const foldScores = folds.map(([fTrain, fVal]) => {
        const clf = trainById(
          id,
          fTrain.map((s) => s.values),
          fTrain.map((s) => s.target),
          numClasses,
          this.seed,
        );
        const correct = fVal.reduce(
          (acc, row) => acc + (clf.predict(row.values) === row.target ? 1 : 0),
          0,
        );
        return Number((correct / Math.max(1, fVal.length)).toFixed(3));
      });
      const stats = meanStd(foldScores);
      return {
        id,
        foldScores,
        cvMean: Number(stats.mean.toFixed(3)),
        cvStd: Number(stats.std.toFixed(3)),
      };
    });

    const best = [...cvResults].sort((a, b) => {
      if (b.cvMean !== a.cvMean) return b.cvMean - a.cvMean;
      if (a.id === 'svm_rbf') return -1;
      if (b.id === 'svm_rbf') return 1;
      return a.cvStd - b.cvStd;
    })[0];
    this.selectedModelId = best.id;

    this.models = {
      svm_rbf: trainById('svm_rbf', XTrain, yTrain, numClasses, this.seed),
      logistic_regression: trainById('logistic_regression', XTrain, yTrain, numClasses, this.seed),
      knn_5: trainById('knn_5', XTrain, yTrain, numClasses, this.seed),
      random_forest: trainById('random_forest', XTrain, yTrain, numClasses, this.seed),
    };

    this.liveBenchmarks = cvResults.map((res) => {
      const preds = XTest.map((x) => this.models[res.id].predict(x));
      const report = computeReport(yTest, preds, this.classLabels);
      return {
        id: res.id,
        name: MODEL_LABELS[res.id],
        pipeline: PIPELINE_DESCRIPTIONS[res.id],
        cvFoldScores: res.foldScores,
        cvMean: res.cvMean,
        cvStd: res.cvStd,
        testAccuracy: report.accuracy,
        correctCount: report.correctCount,
        totalTest: report.totalTest,
        confusionMatrix: report.confusionMatrix,
        classReport: report.classReport,
        selected: res.id === this.selectedModelId,
      };
    });

    const selectedModel = this.models[this.selectedModelId];
    this.misclassifiedTestSamples = this.testSamples
      .map((sample) => {
        const probs = selectedModel.predictProba(sample.values);
        const pred = argmax(probs);
        const probMap: Record<string, number> = {};
        this.classLabels.forEach((lbl, idx) => {
          probMap[lbl] = Number(probs[idx].toFixed(4));
        });
        return {
          sample,
          predictedLabel: this.classLabels[pred],
          correct: pred === sample.target,
          probabilities: probMap,
        };
      })
      .filter((row) => !row.correct)
      .map(({ sample, predictedLabel, probabilities }) => ({
        sample,
        predictedLabel,
        probabilities,
      }));
  }

  predict(values: number[], modelId: ModelId = this.selectedModelId) {
    const clf = this.models[modelId];
    const probsRaw = clf.predictProba(values);
    const predIdx = argmax(probsRaw);
    const probabilities: Record<string, number> = {};
    this.classLabels.forEach((lbl, idx) => {
      probabilities[lbl] = Number(probsRaw[idx].toFixed(4));
    });

    const scaled = transformSingle(values, this.trainScaler);
    const zScores: Record<string, number> = {};
    const featureMap: Record<string, number> = {};
    this.featureSpecs.forEach((spec, idx) => {
      zScores[spec.key] = Number(scaled[idx].toFixed(2));
      featureMap[spec.key] = Number(values[idx].toFixed(3));
    });

    const nearestNeighbors = this.trainSamples
      .map((sample) => {
        const sScaled = transformSingle(sample.values, this.trainScaler);
        let sq = 0;
        for (let j = 0; j < scaled.length; j++) sq += (scaled[j] - sScaled[j]) ** 2;
        return {
          id: sample.id,
          label: sample.label,
          values: sample.values,
          distance: Number(Math.sqrt(sq).toFixed(3)),
        };
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 5);

    const consensus = MODEL_IDS.map((id) => {
      const p = this.models[id].predictProba(values);
      const idx = argmax(p);
      return {
        modelId: id,
        modelName: MODEL_LABELS[id],
        predictedLabel: this.classLabels[idx],
        confidence: Number(p[idx].toFixed(4)),
      };
    });

    return {
      datasetId: this.id,
      datasetName: this.name,
      modelId,
      modelName: MODEL_LABELS[modelId],
      predictedLabel: this.classLabels[predIdx],
      confidence: Number(probsRaw[predIdx].toFixed(4)),
      probabilities,
      zScores,
      nearestNeighbors,
      consensus,
      features: featureMap,
      values,
    };
  }

  getModelsPayload() {
    return {
      datasetId: this.id,
      datasetName: this.name,
      description: this.description,
      source: this.source,
      seed: this.seed,
      classLabels: this.classLabels,
      featureSpecs: this.featureSpecs,
      totalCount: this.allSamples.length,
      trainCount: this.trainSamples.length,
      testCount: this.testSamples.length,
      selectedModelId: this.selectedModelId,
      selectedModelName: MODEL_LABELS[this.selectedModelId],
      sklearnReference: this.source === 'builtin' ? SKLEARN_REFERENCE : null,
      liveBenchmarks: this.liveBenchmarks,
      misclassifiedTestSamples: this.misclassifiedTestSamples,
    };
  }

  getDatasetPayload() {
    return {
      id: this.id,
      name: this.name,
      description: this.description,
      source: this.source,
      totalCount: this.allSamples.length,
      trainCount: this.trainSamples.length,
      testCount: this.testSamples.length,
      classLabels: this.classLabels,
      featureSpecs: this.featureSpecs,
      samples: this.allSamples.map((s) => ({
        id: s.id,
        values: s.values,
        target: s.target,
        label: s.label,
        split: this.testIds.has(s.id) ? ('test' as const) : ('train' as const),
      })),
    };
  }
}

/* ---------- Safe RFC-4180 CSV parser with row-level partial-success diagnostics ---------- */
export function parseCsvMatrix(csvText: string): {
  headers: string[];
  rows: string[][];
  truncated: boolean;
} {
  const MAX_ROWS = 2000;
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const allRows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
      if (ch === '\r') i += 1;
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) allRows.push(row);
      row = [];
      cell = '';
      if (allRows.length > MAX_ROWS + 1) {
        return {
          headers: allRows[0] ?? [],
          rows: allRows.slice(1, MAX_ROWS + 1),
          truncated: true,
        };
      }
    } else if (ch === '\r') {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) allRows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) allRows.push(row);

  if (allRows.length === 0) {
    return { headers: [], rows: [], truncated: false };
  }
  return {
    headers: allRows[0].map((h, i) => h || `column_${i + 1}`),
    rows: allRows.slice(1),
    truncated: false,
  };
}

export function sanitizeFeatureKey(raw: string, idx: number): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return clean || `feature_${idx + 1}`;
}

export function validateCustomDatasetRows(params: {
  headers: string[];
  rows: string[][];
  featureIndices: number[];
  targetIndex: number;
}): {
  ok: boolean;
  error?: string;
  validSamples: TabularSample[];
  skippedRows: { rowNumber: number; reason: string }[];
  classLabels: string[];
  classCounts: Record<string, number>;
  featureSpecs: FeatureSpec[];
} {
  const { headers, rows, featureIndices, targetIndex } = params;

  if (featureIndices.length < 2 || featureIndices.length > 10) {
    return {
      ok: false,
      error: 'Select between 2 and 10 numeric feature columns.',
      validSamples: [],
      skippedRows: [],
      classLabels: [],
      classCounts: {},
      featureSpecs: [],
    };
  }
  if (targetIndex < 0 || targetIndex >= headers.length || featureIndices.includes(targetIndex)) {
    return {
      ok: false,
      error: 'Choose a separate target class column that is not listed as a feature.',
      validSamples: [],
      skippedRows: [],
      classLabels: [],
      classCounts: {},
      featureSpecs: [],
    };
  }

  const skippedRows: { rowNumber: number; reason: string }[] = [];
  const rawValid: { id: number; values: number[]; rawLabel: string }[] = [];
  const classCounts: Record<string, number> = Object.create(null);

  rows.forEach((cols, rIdx) => {
    const rowNumber = rIdx + 2; // 1-indexed including header
    const rawLabel = (cols[targetIndex] ?? '').trim();
    if (!rawLabel) {
      skippedRows.push({ rowNumber, reason: 'Missing target class label.' });
      return;
    }
    if (rawLabel.length > 48) {
      skippedRows.push({ rowNumber, reason: 'Target class label exceeds 48 characters.' });
      return;
    }

    const values: number[] = [];
    for (const fi of featureIndices) {
      const cell = (cols[fi] ?? '').trim();
      const num = Number(cell);
      if (!cell || !Number.isFinite(num)) {
        skippedRows.push({
          rowNumber,
          reason: `Non-numeric or empty value "${cell.slice(0, 16)}" in "${headers[fi]}".`,
        });
        return;
      }
      values.push(num);
    }

    rawValid.push({ id: rawValid.length + 1, values, rawLabel });
    classCounts[rawLabel] = (classCounts[rawLabel] || 0) + 1;
  });

  const classLabels = Object.keys(classCounts).sort();
  if (classLabels.length < 2 || classLabels.length > 6) {
    return {
      ok: false,
      error: `Found ${classLabels.length} unique target classes. Custom datasets must have between 2 and 6 classes.`,
      validSamples: [],
      skippedRows,
      classLabels,
      classCounts,
      featureSpecs: [],
    };
  }

  const labelToIdx = new Map<string, number>();
  classLabels.forEach((lbl, idx) => labelToIdx.set(lbl, idx));

  const tooSmallClass = classLabels.find((lbl) => classCounts[lbl] < 6);
  if (tooSmallClass) {
    return {
      ok: false,
      error: `Class "${tooSmallClass}" has only ${classCounts[tooSmallClass]} valid rows. Provide at least 6 rows per class for stratified cross-validation.`,
      validSamples: [],
      skippedRows,
      classLabels,
      classCounts,
      featureSpecs: [],
    };
  }

  const validSamples: TabularSample[] = rawValid.map((item) => ({
    id: item.id,
    values: item.values,
    target: labelToIdx.get(item.rawLabel)!,
    label: item.rawLabel,
  }));

  const featureSpecs: FeatureSpec[] = featureIndices.map((fi, idx) => {
    const vals = validSamples.map((s) => s.values[idx]);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance) || 1;
    const range = Math.max(0.1, max - min);
    return {
      key: sanitizeFeatureKey(headers[fi], idx),
      label: headers[fi].slice(0, 48),
      min: Number(min.toFixed(2)),
      max: Number(max.toFixed(2)),
      mean: Number(mean.toFixed(3)),
      std: Number(std.toFixed(3)),
      step: range > 50 ? 1 : range > 10 ? 0.5 : range > 2 ? 0.1 : 0.05,
    };
  });

  return {
    ok: true,
    validSamples,
    skippedRows,
    classLabels,
    classCounts,
    featureSpecs,
  };
}

export const BUILTIN_IRIS_ENGINE = new TrainedDatasetEngine({
  id: 'builtin-iris',
  name: 'Fisher Iris Dataset',
  description: 'Classic 150-specimen botanical dataset with sepal and petal measurements in cm.',
  source: 'builtin',
  seed: 42,
  classLabels: [...SPECIES_NAMES],
  featureSpecs: [
    { key: 'sepalLength', label: 'Sepal length (cm)', min: 4.3, max: 7.9, mean: 5.84, std: 0.83, step: 0.1 },
    { key: 'sepalWidth', label: 'Sepal width (cm)', min: 2.0, max: 4.4, mean: 3.05, std: 0.43, step: 0.1 },
    { key: 'petalLength', label: 'Petal length (cm)', min: 1.0, max: 6.9, mean: 3.76, std: 1.76, step: 0.1 },
    { key: 'petalWidth', label: 'Petal width (cm)', min: 0.1, max: 2.5, mean: 1.2, std: 0.76, step: 0.1 },
  ],
  samples: IRIS_DATASET.map((s) => ({
    id: s.id,
    values: [s.sepalLength, s.sepalWidth, s.petalLength, s.petalWidth],
    target: s.target,
    label: s.species,
  })),
});

export const irisEngine = BUILTIN_IRIS_ENGINE;
