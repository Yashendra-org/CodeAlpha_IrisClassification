export type SpeciesName = 'setosa' | 'versicolor' | 'virginica';
export type ModelId = 'svm_rbf' | 'logistic_regression' | 'knn_5' | 'random_forest';

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  organization: string;
  role: 'researcher' | 'member';
  createdAt: string;
  predictionCount: number;
  customDatasetCount: number;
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

export interface DatasetCatalogItem {
  id: string;
  name: string;
  description: string;
  source: 'builtin' | 'custom';
  rowCount: number;
  featureCount: number;
  classCount: number;
  classLabels: string[];
  featureSpecs: FeatureSpec[];
  selectedModelName: string;
  cvMean: number;
  skippedCount: number;
  createdAt: string | null;
}

export interface GenericDatasetSample {
  id: number;
  values: number[];
  target: number;
  label: string;
  split: 'train' | 'test';
}

export interface DatasetPayload {
  id: string;
  name: string;
  description: string;
  source: 'builtin' | 'custom';
  totalCount: number;
  trainCount: number;
  testCount: number;
  classLabels: string[];
  featureSpecs: FeatureSpec[];
  samples: GenericDatasetSample[];
  fetchedAt?: string;
}

export interface SklearnReferenceModel {
  id: ModelId;
  name: string;
  pipeline: string;
  cvMean: number;
  cvStd: number;
  selected: boolean;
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

export interface ModelsPayload {
  datasetId: string;
  datasetName: string;
  description: string;
  source: 'builtin' | 'custom';
  seed: number;
  classLabels: string[];
  featureSpecs: FeatureSpec[];
  totalCount: number;
  trainCount: number;
  testCount: number;
  selectedModelId: ModelId;
  selectedModelName: string;
  sklearnReference: {
    seed: number;
    splitRatio: string;
    trainCount: number;
    testCount: number;
    selectedModelId: ModelId;
    selectedModelName: string;
    testAccuracy: number;
    correctCount: number;
    totalTest: number;
    singleErrorNote: string;
    confusionMatrix: number[][];
    models: SklearnReferenceModel[];
  } | null;
  liveBenchmarks: LiveModelSummary[];
  misclassifiedTestSamples: {
    sample: {
      id: number;
      values: number[];
      target: number;
      label: string;
    };
    predictedLabel: string;
    probabilities: Record<string, number>;
  }[];
  fetchedAt?: string;
}

export interface NearestNeighbor {
  id: number;
  label: string;
  values: number[];
  distance: number;
}

export interface ModelConsensusItem {
  modelId: ModelId;
  modelName: string;
  predictedLabel: string;
  confidence: number;
}

export interface PredictionResult {
  datasetId: string;
  datasetName: string;
  modelId: ModelId;
  modelName: string;
  predictedLabel: string;
  confidence: number;
  probabilities: Record<string, number>;
  zScores: Record<string, number>;
  nearestNeighbors: NearestNeighbor[];
  consensus: ModelConsensusItem[];
  features: Record<string, number>;
  values: number[];
}

export interface PredictionRecord {
  id: string;
  userId: string;
  datasetId: string;
  datasetName: string;
  modelId: ModelId;
  modelName: string;
  featureLabels: string[];
  values: number[];
  predictedLabel: string;
  predictedSpecies: string;
  confidence: number;
  probabilities: Record<string, number>;
  consensusAgreement: string;
  note: string;
  deletedAt: string | null;
  createdAt: string;
}

export interface PaginatedPredictions {
  count: number;
  unfilteredTotal: number;
  page: number;
  pageSize: number;
  totalPages: number;
  results: PredictionRecord[];
  fetchedAt?: string;
}

export interface CsvPreviewResponse {
  fileName: string;
  headers: string[];
  rowCount: number;
  truncated: boolean;
  previewRows: string[][];
  numericScores: number[];
  suggestedFeatureIndices: number[];
  suggestedTargetIndex: number;
}

export interface CsvValidationResponse {
  ok: boolean;
  error: string | null;
  totalRows: number;
  validCount: number;
  skippedCount: number;
  skippedRows: { rowNumber: number; reason: string }[];
  classLabels: string[];
  classCounts: Record<string, number>;
  featureSpecs: FeatureSpec[];
}

export interface DjangoBlueprintPayload {
  framework: string;
  files: { path: string; content: string }[];
}

export interface ToastItem {
  id: string;
  kind: 'success' | 'error' | 'info' | 'undo';
  message: string;
  detail?: string;
  undoLabel?: string;
  durationMs?: number;
  onUndo?: () => void;
}

export type AppTab = 'overview' | 'classifier' | 'datasets' | 'history' | 'django';

const PALETTE = ['#0F766E', '#2563EB', '#6D28D9', '#B45309', '#BE123C', '#0369A1'];

export function getClassColor(label: string, allLabels?: string[]): string {
  const lower = label.toLowerCase();
  if (lower === 'setosa') return '#0F766E';
  if (lower === 'versicolor') return '#2563EB';
  if (lower === 'virginica') return '#6D28D9';
  const idx = allLabels ? allLabels.indexOf(label) : -1;
  if (idx >= 0) return PALETTE[idx % PALETTE.length];
  let hash = 0;
  for (let i = 0; i < label.length; i++) hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}
