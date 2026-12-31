import fs from 'node:fs';
import path from 'node:path';
import type { FeatureSpec, ModelId, TabularSample } from './ml.ts';

export interface UserRecord {
  id: string;
  email: string;
  fullName: string;
  organization: string;
  role: 'researcher' | 'member';
  passwordHash: string;
  createdAt: string;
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
  // Backwards-compatible iris columns for existing exports/history
  sepalLength?: number;
  sepalWidth?: number;
  petalLength?: number;
  petalWidth?: number;
  predictedLabel: string;
  predictedSpecies: string;
  confidence: number;
  probabilities: Record<string, number>;
  consensusAgreement: string;
  note: string;
  deletedAt: string | null;
  createdAt: string;
}

export interface CustomDatasetRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  featureSpecs: FeatureSpec[];
  classLabels: string[];
  samples: TabularSample[];
  skippedCount: number;
  createdAt: string;
}

interface StoreShape {
  users: UserRecord[];
  predictions: PredictionRecord[];
  customDatasets: CustomDatasetRecord[];
}

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', '.petalid-data')
  : path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'petalid_store.json');

function ensureStoreFile(): StoreShape {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreShape = { users: [], predictions: [], customDatasets: [] };
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), { mode: 0o600 });
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreShape>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      predictions: Array.isArray(parsed.predictions)
        ? parsed.predictions.map((p) => ({
            ...p,
            datasetId: p.datasetId || 'builtin-iris',
            datasetName: p.datasetName || 'Fisher Iris Dataset',
            predictedLabel: p.predictedLabel || p.predictedSpecies || 'unknown',
            deletedAt: p.deletedAt ?? null,
            featureLabels:
              p.featureLabels || ['Sepal length', 'Sepal width', 'Petal length', 'Petal width'],
            values:
              p.values || [
                p.sepalLength ?? 0,
                p.sepalWidth ?? 0,
                p.petalLength ?? 0,
                p.petalWidth ?? 0,
              ],
          }))
        : [],
      customDatasets: Array.isArray(parsed.customDatasets) ? parsed.customDatasets : [],
    };
  } catch {
    return { users: [], predictions: [], customDatasets: [] };
  }
}

function writeStoreAtomic(data: StoreShape): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, STORE_PATH);
}

const state: StoreShape = ensureStoreFile();

export function findUserByEmail(email: string): UserRecord | undefined {
  const normalized = email.trim().toLowerCase();
  return state.users.find((u) => u.email === normalized);
}

export function findUserById(id: string): UserRecord | undefined {
  return state.users.find((u) => u.id === id);
}

export function createUser(user: UserRecord): UserRecord {
  state.users.push(user);
  writeStoreAtomic(state);
  return user;
}

export function deleteUserAndData(userId: string): boolean {
  const idx = state.users.findIndex((u) => u.id === userId);
  if (idx === -1) return false;
  state.users.splice(idx, 1);
  state.predictions = state.predictions.filter((p) => p.userId !== userId);
  state.customDatasets = state.customDatasets.filter((d) => d.userId !== userId);
  writeStoreAtomic(state);
  return true;
}

export function countUserPredictions(userId: string): number {
  let count = 0;
  for (const p of state.predictions) {
    if (p.userId === userId && !p.deletedAt) count += 1;
  }
  return count;
}

export function countUserDatasets(userId: string): number {
  let count = 0;
  for (const d of state.customDatasets) {
    if (d.userId === userId) count += 1;
  }
  return count;
}

export function listPredictionsByUser(
  userId: string,
  filters?: {
    species?: string;
    model?: string;
    dataset?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  },
): { total: number; unfilteredTotal: number; page: number; pageSize: number; results: PredictionRecord[] } {
  const speciesFilter = filters?.species?.trim().toLowerCase();
  const modelFilter = filters?.model?.trim().toLowerCase();
  const datasetFilter = filters?.dataset?.trim();
  const searchFilter = filters?.search?.trim().toLowerCase();

  const activeUserRecords = state.predictions.filter((p) => p.userId === userId && !p.deletedAt);
  const filtered = activeUserRecords
    .filter((p) => {
      if (speciesFilter && speciesFilter !== 'all' && p.predictedLabel.toLowerCase() !== speciesFilter) {
        return false;
      }
      if (modelFilter && modelFilter !== 'all' && p.modelId !== modelFilter) return false;
      if (datasetFilter && datasetFilter !== 'all' && p.datasetId !== datasetFilter) return false;
      if (searchFilter) {
        const hay = `${p.predictedLabel} ${p.modelName} ${p.datasetName} ${p.note} ${p.values.join(' ')}`.toLowerCase();
        if (!hay.includes(searchFilter)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const pageSize = Math.max(1, Math.min(50, filters?.pageSize ?? 15));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.max(1, Math.min(totalPages, filters?.page ?? 1));
  const start = (page - 1) * pageSize;

  return {
    total: filtered.length,
    unfilteredTotal: activeUserRecords.length,
    page,
    pageSize,
    results: filtered.slice(start, start + pageSize),
  };
}

export function createPrediction(record: PredictionRecord): PredictionRecord {
  state.predictions.push(record);
  writeStoreAtomic(state);
  return record;
}

export function softDeletePredictionById(id: string, userId: string): PredictionRecord | null {
  const record = state.predictions.find((p) => p.id === id && p.userId === userId && !p.deletedAt);
  if (!record) return null;
  record.deletedAt = new Date().toISOString();
  writeStoreAtomic(state);
  return record;
}

export function restorePredictionById(id: string, userId: string): PredictionRecord | null {
  const record = state.predictions.find((p) => p.id === id && p.userId === userId && p.deletedAt);
  if (!record) return null;
  record.deletedAt = null;
  writeStoreAtomic(state);
  return record;
}

export function listCustomDatasetsByUser(userId: string): CustomDatasetRecord[] {
  return state.customDatasets
    .filter((d) => d.userId === userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function findCustomDatasetById(id: string, userId: string): CustomDatasetRecord | undefined {
  return state.customDatasets.find((d) => d.id === id && d.userId === userId);
}

export function createCustomDataset(record: CustomDatasetRecord): CustomDatasetRecord {
  state.customDatasets.push(record);
  writeStoreAtomic(state);
  return record;
}

export function deleteCustomDatasetById(id: string, userId: string): boolean {
  const idx = state.customDatasets.findIndex((d) => d.id === id && d.userId === userId);
  if (idx === -1) return false;
  state.customDatasets.splice(idx, 1);
  writeStoreAtomic(state);
  return true;
}

export function exportUserDataBundle(userId: string) {
  const user = findUserById(userId);
  if (!user) return null;
  return {
    exportedAt: new Date().toISOString(),
    account: toPublicUser(user),
    predictions: state.predictions.filter((p) => p.userId === userId && !p.deletedAt),
    customDatasets: state.customDatasets
      .filter((d) => d.userId === userId)
      .map((d) => ({
        id: d.id,
        name: d.name,
        description: d.description,
        classLabels: d.classLabels,
        featureSpecs: d.featureSpecs,
        rowCount: d.samples.length,
        createdAt: d.createdAt,
      })),
  };
}

export function toPublicUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    organization: user.organization,
    role: user.role,
    createdAt: user.createdAt,
    predictionCount: countUserPredictions(user.id),
    customDatasetCount: countUserDatasets(user.id),
  };
}
