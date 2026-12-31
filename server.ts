import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  extractBearerToken,
  hashPassword,
  issueAccessToken,
  requireAuth,
  revokeAccessToken,
  verifyAccessToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  BUILTIN_IRIS_ENGINE,
  MODEL_IDS,
  parseCsvMatrix,
  TrainedDatasetEngine,
  validateCustomDatasetRows,
  type ModelId,
} from './server/ml.ts';
import {
  applySecurityHeaders,
  blockPrototypePollution,
  blockSuspiciousProbes,
  createRateLimiter,
  getIdempotentResponse,
  logStructured,
  requestLogger,
  sanitizeCsvCell,
  storeIdempotentResponse,
} from './server/security.ts';
import {
  createCustomDataset,
  createPrediction,
  createUser,
  deleteCustomDatasetById,
  deleteUserAndData,
  exportUserDataBundle,
  findCustomDatasetById,
  findUserByEmail,
  findUserById,
  listCustomDatasetsByUser,
  listPredictionsByUser,
  restorePredictionById,
  softDeletePredictionById,
  toPublicUser,
} from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const IS_VERCEL = Boolean(process.env.VERCEL);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_CSV_BYTES = 2 * 1024 * 1024; // 2 MB strict upload limit
const MAX_CUSTOM_DATASETS_PER_USER = 10;

const DJANGO_BLUEPRINT_FILES = [
  'requirements.txt',
  'manage.py',
  'petalid_project/__init__.py',
  'petalid_project/settings.py',
  'petalid_project/urls.py',
  'petalid_project/wsgi.py',
  'classifier/__init__.py',
  'classifier/models.py',
  'classifier/serializers.py',
  'classifier/ml_service.py',
  'classifier/views.py',
  'classifier/urls.py',
  'README.md',
] as const;

// In-memory cache of trained custom engines (invalidated immediately on delete/create)
const trainedEngineCache = new Map<string, TrainedDatasetEngine>();

function getEngineForDataset(datasetId: string, userId?: string): TrainedDatasetEngine | null {
  if (!datasetId || datasetId === 'builtin-iris') return BUILTIN_IRIS_ENGINE;
  if (!userId) return null;

  const record = findCustomDatasetById(datasetId, userId);
  if (!record) return null;

  const cached = trainedEngineCache.get(record.id);
  if (cached) return cached;

  const engine = new TrainedDatasetEngine({
    id: record.id,
    name: record.name,
    description: record.description,
    source: 'custom',
    seed: 42,
    featureSpecs: record.featureSpecs,
    classLabels: record.classLabels,
    samples: record.samples,
  });
  trainedEngineCache.set(record.id, engine);
  return engine;
}

function getOptionalUser(req: Request) {
  const token = extractBearerToken(req);
  if (!token) return undefined;
  const payload = verifyAccessToken(token);
  if (!payload) return undefined;
  return findUserById(payload.sub);
}

function parsePredictionVector(
  body: Record<string, unknown>,
  engine: TrainedDatasetEngine,
): { ok: true; values: number[]; modelId: ModelId; note: string } | { ok: false; error: string } {
  const rawModel = typeof body.modelId === 'string' ? body.modelId : engine.selectedModelId;
  if (!MODEL_IDS.includes(rawModel as ModelId)) {
    return { ok: false, error: 'Unsupported model identifier.' };
  }

  let values: number[] = [];
  if (Array.isArray(body.values) && body.values.length === engine.featureSpecs.length) {
    values = body.values.map((v) => Number(v));
  } else if (engine.id === 'builtin-iris') {
    values = [
      Number(body.sepalLength),
      Number(body.sepalWidth),
      Number(body.petalLength),
      Number(body.petalWidth),
    ];
  } else {
    return {
      ok: false,
      error: `Expected ${engine.featureSpecs.length} numeric feature values.`,
    };
  }

  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    const spec = engine.featureSpecs[i];
    if (!Number.isFinite(val) || Math.abs(val) > 1e6) {
      return { ok: false, error: `${spec.label} must be a valid finite number.` };
    }
  }

  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 240) : '';
  return {
    ok: true,
    values: values.map((v) => Number(v.toFixed(3))),
    modelId: rawModel as ModelId,
    note,
  };
}

function getIdempotencyKey(req: Request, scope: string): string | null {
  const raw = req.headers['x-idempotency-key'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 8 || trimmed.length > 128) return null;
  return `${scope}:${trimmed}`;
}

export async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(applySecurityHeaders);
  app.use(blockSuspiciousProbes);
  app.use(requestLogger);

  // Larger JSON body limit strictly for dataset CSV preview/training routes
  app.use('/api/datasets', express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '64kb' }));
  app.use(blockPrototypePollution);

  const authRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 8,
    keyPrefix: 'auth',
  });
  const uploadRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 12,
    keyPrefix: 'dataset-upload',
  });

  /* ---------- Health Check ---------- */
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'petalid-api',
      timestamp: new Date().toISOString(),
    });
  });

  /* ---------- Datasets Catalog & Custom CSV Upload ---------- */
  app.get('/api/datasets', (req: Request, res: Response) => {
    const user = getOptionalUser(req);
    const items: {
      id: string;
      name: string;
      description: string;
      source: 'builtin' | 'custom';
      rowCount: number;
      featureCount: number;
      classCount: number;
      classLabels: string[];
      featureSpecs: typeof BUILTIN_IRIS_ENGINE.featureSpecs;
      selectedModelName: string;
      cvMean: number;
      skippedCount: number;
      createdAt: string | null;
    }[] = [
      {
        id: BUILTIN_IRIS_ENGINE.id,
        name: BUILTIN_IRIS_ENGINE.name,
        description: BUILTIN_IRIS_ENGINE.description,
        source: 'builtin',
        rowCount: BUILTIN_IRIS_ENGINE.allSamples.length,
        featureCount: BUILTIN_IRIS_ENGINE.featureSpecs.length,
        classCount: BUILTIN_IRIS_ENGINE.classLabels.length,
        classLabels: BUILTIN_IRIS_ENGINE.classLabels,
        featureSpecs: BUILTIN_IRIS_ENGINE.featureSpecs,
        selectedModelName: 'SVM (RBF)',
        cvMean: BUILTIN_IRIS_ENGINE.liveBenchmarks.find((m) => m.selected)?.cvMean ?? 0.958,
        skippedCount: 0,
        createdAt: null,
      },
    ];

    if (user) {
      const customRecords = listCustomDatasetsByUser(user.id);
      for (const rec of customRecords) {
        const eng = getEngineForDataset(rec.id, user.id);
        const best = eng?.liveBenchmarks.find((m) => m.selected);
        items.push({
          id: rec.id,
          name: rec.name,
          description: rec.description,
          source: 'custom' as const,
          rowCount: rec.samples.length,
          featureCount: rec.featureSpecs.length,
          classCount: rec.classLabels.length,
          classLabels: rec.classLabels,
          featureSpecs: rec.featureSpecs,
          selectedModelName: best?.name ?? 'SVM (RBF)',
          cvMean: best?.cvMean ?? 0,
          skippedCount: rec.skippedCount,
          createdAt: rec.createdAt,
        });
      }
    }

    res.json({ datasets: items });
  });

  app.get('/api/datasets/sample-csv', (_req: Request, res: Response) => {
    const header = 'sepal_length,sepal_width,petal_length,petal_width,species';
    const rows = BUILTIN_IRIS_ENGINE.allSamples.map(
      (s) => `${s.values.join(',')},${s.label}`,
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="iris_sample_template.csv"');
    res.send([header, ...rows].join('\n'));
  });

  app.post('/api/datasets/preview', uploadRateLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const csvText = typeof body.csvText === 'string' ? body.csvText : '';
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 120) : 'dataset.csv';

    if (!fileName.toLowerCase().endsWith('.csv')) {
      res.status(400).json({ error: 'Only .csv dataset files are supported.' });
      return;
    }
    if (!csvText.trim()) {
      res.status(400).json({ error: 'The CSV content is empty. Upload a file or paste CSV rows.' });
      return;
    }
    if (Buffer.byteLength(csvText, 'utf8') > MAX_CSV_BYTES) {
      res.status(413).json({ error: 'CSV file exceeds the 2 MB size limit.' });
      return;
    }

    const parsed = parseCsvMatrix(csvText);
    if (parsed.headers.length < 3) {
      res.status(400).json({
        error: 'Dataset must contain at least 3 columns (at least 2 numeric features plus 1 target class).',
      });
      return;
    }
    if (parsed.rows.length < 12) {
      res.status(400).json({
        error: `Found only ${parsed.rows.length} data rows. Provide at least 12 rows (minimum 6 per class).`,
      });
      return;
    }

    // Detect likely numeric feature columns vs target label column
    const numericScores = parsed.headers.map((_, colIdx) => {
      const sampleRows = parsed.rows.slice(0, 50);
      let valid = 0;
      for (const r of sampleRows) {
        const val = (r[colIdx] ?? '').trim();
        if (val && Number.isFinite(Number(val))) valid += 1;
      }
      return sampleRows.length > 0 ? valid / sampleRows.length : 0;
    });

    const suggestedTargetIndex = parsed.headers.length - 1;
    const suggestedFeatureIndices = parsed.headers
      .map((_, i) => i)
      .filter((i) => i !== suggestedTargetIndex && numericScores[i] >= 0.7)
      .slice(0, 10);

    res.json({
      fileName,
      headers: parsed.headers,
      rowCount: parsed.rows.length,
      truncated: parsed.truncated,
      previewRows: parsed.rows.slice(0, 8),
      numericScores,
      suggestedFeatureIndices:
        suggestedFeatureIndices.length >= 2
          ? suggestedFeatureIndices
          : parsed.headers.map((_, i) => i).filter((i) => i !== suggestedTargetIndex).slice(0, 4),
      suggestedTargetIndex,
    });
  });

  app.post('/api/datasets/validate', uploadRateLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const csvText = typeof body.csvText === 'string' ? body.csvText : '';
    const featureIndices = Array.isArray(body.featureIndices)
      ? body.featureIndices.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v >= 0)
      : [];
    const targetIndex = Number(body.targetIndex);

    if (!csvText.trim() || Buffer.byteLength(csvText, 'utf8') > MAX_CSV_BYTES) {
      res.status(400).json({ error: 'Provide a valid CSV payload under 2 MB.' });
      return;
    }

    const parsed = parseCsvMatrix(csvText);
    const check = validateCustomDatasetRows({
      headers: parsed.headers,
      rows: parsed.rows,
      featureIndices,
      targetIndex,
    });

    res.json({
      ok: check.ok,
      error: check.error ?? null,
      totalRows: parsed.rows.length,
      validCount: check.validSamples.length,
      skippedCount: check.skippedRows.length,
      skippedRows: check.skippedRows.slice(0, 20),
      classLabels: check.classLabels,
      classCounts: check.classCounts,
      featureSpecs: check.featureSpecs,
    });
  });

  app.post('/api/datasets', uploadRateLimiter, requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const idemKey = getIdempotencyKey(req, `dataset:${user.id}`);
    if (idemKey) {
      const hit = getIdempotentResponse(idemKey);
      if (hit) {
        res.status(hit.status).json(hit.body);
        return;
      }
    }

    if (listCustomDatasetsByUser(user.id).length >= MAX_CUSTOM_DATASETS_PER_USER) {
      res.status(400).json({
        error: `Maximum of ${MAX_CUSTOM_DATASETS_PER_USER} custom datasets reached. Delete an older dataset first.`,
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '';
    const csvText = typeof body.csvText === 'string' ? body.csvText : '';
    const featureIndices = Array.isArray(body.featureIndices)
      ? Array.from(new Set(body.featureIndices.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v >= 0)))
      : [];
    const targetIndex = Number(body.targetIndex);

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Dataset name must be between 2 and 80 characters.' });
      return;
    }
    if (!csvText.trim() || Buffer.byteLength(csvText, 'utf8') > MAX_CSV_BYTES) {
      res.status(400).json({ error: 'CSV payload must be non-empty and under 2 MB.' });
      return;
    }

    const parsed = parseCsvMatrix(csvText);
    const check = validateCustomDatasetRows({
      headers: parsed.headers,
      rows: parsed.rows,
      featureIndices,
      targetIndex,
    });

    if (!check.ok) {
      res.status(400).json({
        error: check.error || 'Dataset validation failed.',
        skippedRows: check.skippedRows.slice(0, 20),
      });
      return;
    }

    const datasetId = `ds-${crypto.randomUUID()}`;
    const record = createCustomDataset({
      id: datasetId,
      userId: user.id,
      name,
      description: description || `Custom CSV dataset (${check.validSamples.length} valid rows)`,
      featureSpecs: check.featureSpecs,
      classLabels: check.classLabels,
      samples: check.validSamples,
      skippedCount: check.skippedRows.length,
      createdAt: new Date().toISOString(),
    });

    const engine = new TrainedDatasetEngine({
      id: record.id,
      name: record.name,
      description: record.description,
      source: 'custom',
      seed: 42,
      featureSpecs: record.featureSpecs,
      classLabels: record.classLabels,
      samples: record.samples,
    });
    trainedEngineCache.set(record.id, engine);

    const best = engine.liveBenchmarks.find((m) => m.selected);
    const payload = {
      dataset: {
        id: record.id,
        name: record.name,
        description: record.description,
        source: 'custom' as const,
        rowCount: record.samples.length,
        featureCount: record.featureSpecs.length,
        classCount: record.classLabels.length,
        classLabels: record.classLabels,
        featureSpecs: record.featureSpecs,
        selectedModelName: best?.name ?? 'SVM (RBF)',
        cvMean: best?.cvMean ?? 0,
        skippedCount: record.skippedCount,
        createdAt: record.createdAt,
      },
      models: engine.getModelsPayload(),
      validationSummary: {
        totalRows: parsed.rows.length,
        validCount: check.validSamples.length,
        skippedCount: check.skippedRows.length,
        skippedRows: check.skippedRows.slice(0, 20),
      },
    };

    if (idemKey) storeIdempotentResponse(idemKey, 201, payload);
    res.status(201).json(payload);
  });

  app.delete('/api/datasets/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    if (id === 'builtin-iris') {
      res.status(400).json({ error: 'The built-in Fisher Iris dataset cannot be deleted.' });
      return;
    }
    const deleted = deleteCustomDatasetById(id, req.authUser!.id);
    if (!deleted) {
      res.status(404).json({ error: 'Custom dataset not found.' });
      return;
    }
    trainedEngineCache.delete(id);
    res.json({ ok: true, deletedId: id });
  });

  /* ---------- Models & Dataset Inspection ---------- */
  app.get('/api/models', (req: Request, res: Response) => {
    const datasetId = typeof req.query.datasetId === 'string' ? req.query.datasetId : 'builtin-iris';
    const user = getOptionalUser(req);
    const engine = getEngineForDataset(datasetId, user?.id);
    if (!engine) {
      res.status(datasetId === 'builtin-iris' ? 500 : 404).json({
        error: 'Dataset not found or requires sign-in.',
      });
      return;
    }
    res.json({
      ...engine.getModelsPayload(),
      fetchedAt: new Date().toISOString(),
    });
  });

  app.get('/api/dataset', (req: Request, res: Response) => {
    const datasetId = typeof req.query.datasetId === 'string' ? req.query.datasetId : 'builtin-iris';
    const user = getOptionalUser(req);
    const engine = getEngineForDataset(datasetId, user?.id);
    if (!engine) {
      res.status(404).json({ error: 'Dataset not found or requires sign-in.' });
      return;
    }
    res.json({
      ...engine.getDatasetPayload(),
      fetchedAt: new Date().toISOString(),
    });
  });

  /* ---------- Authentication & Account Management ---------- */
  app.post('/api/auth/register', authRateLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const organization = typeof body.organization === 'string' ? body.organization.trim().slice(0, 120) : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      return;
    }
    if (!EMAIL_RE.test(email) || email.length > 160) {
      res.status(400).json({ error: 'Please enter a valid email address (e.g., name@domain.com).' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (findUserByEmail(email)) {
      res.status(409).json({ error: 'An account with that email address already exists.' });
      return;
    }

    // Explicit allowlist prevents mass-assignment / role escalation
    const user = createUser({
      id: crypto.randomUUID(),
      email,
      fullName,
      organization: organization || 'Independent Researcher',
      role: 'researcher',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    });

    const { token, expiresIn } = issueAccessToken(user);
    res.status(201).json({
      access: token,
      expiresIn,
      user: toPublicUser(user),
    });
  });

  app.post('/api/auth/login', authRateLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!EMAIL_RE.test(email) || !password) {
      res.status(400).json({ error: 'Email address and password are required.' });
      return;
    }

    const user = findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }

    const { token, expiresIn } = issueAccessToken(user);
    res.json({
      access: token,
      expiresIn,
      user: toPublicUser(user),
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) revokeAccessToken(token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: toPublicUser(req.authUser!) });
  });

  app.delete('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const confirmEmail = typeof body.confirmEmail === 'string' ? body.confirmEmail.trim().toLowerCase() : '';
    if (confirmEmail !== user.email) {
      res.status(400).json({ error: 'Type your exact account email address to confirm permanent deletion.' });
      return;
    }
    const userDatasets = listCustomDatasetsByUser(user.id);
    for (const d of userDatasets) trainedEngineCache.delete(d.id);
    if (req.authToken) revokeAccessToken(req.authToken);
    deleteUserAndData(user.id);
    logStructured('account_deleted', { userId: user.id });
    res.json({ ok: true });
  });

  app.get('/api/account/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const bundle = exportUserDataBundle(req.authUser!.id);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="petalid-account-data.json"');
    res.send(JSON.stringify(bundle, null, 2));
  });

  /* ---------- Classification & Saved Prediction History ---------- */
  app.post('/api/predict', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const datasetId = typeof body.datasetId === 'string' ? body.datasetId : 'builtin-iris';
    const user = getOptionalUser(req);
    const engine = getEngineForDataset(datasetId, user?.id);

    if (!engine) {
      res.status(datasetId === 'builtin-iris' ? 500 : 404).json({
        error: 'Dataset not found or sign in required to query this custom dataset.',
      });
      return;
    }

    const parsed = parsePredictionVector(body, engine);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const shouldSave = Boolean(body.save);
    if (shouldSave && user) {
      const idemKey = getIdempotencyKey(req, `predict:${user.id}`);
      if (idemKey) {
        const hit = getIdempotentResponse(idemKey);
        if (hit) {
          res.status(hit.status).json(hit.body);
          return;
        }
      }
    }

    const result = engine.predict(parsed.values, parsed.modelId);
    if (!shouldSave) {
      res.json({ prediction: result, savedRecord: null });
      return;
    }

    if (!user) {
      res.status(401).json({
        error: 'Your session expired or you are not signed in. Please sign in to save this prediction.',
        code: 'SESSION_EXPIRED',
        prediction: result,
      });
      return;
    }

    const agreedCount = result.consensus.filter(
      (c) => c.predictedLabel === result.predictedLabel,
    ).length;

    const record = createPrediction({
      id: crypto.randomUUID(),
      userId: user.id,
      datasetId: engine.id,
      datasetName: engine.name,
      modelId: result.modelId,
      modelName: result.modelName,
      featureLabels: engine.featureSpecs.map((f) => f.label),
      values: parsed.values,
      sepalLength: engine.id === 'builtin-iris' ? parsed.values[0] : undefined,
      sepalWidth: engine.id === 'builtin-iris' ? parsed.values[1] : undefined,
      petalLength: engine.id === 'builtin-iris' ? parsed.values[2] : undefined,
      petalWidth: engine.id === 'builtin-iris' ? parsed.values[3] : undefined,
      predictedLabel: result.predictedLabel,
      predictedSpecies: result.predictedLabel,
      confidence: result.confidence,
      probabilities: result.probabilities,
      consensusAgreement: `${agreedCount} / 4 models`,
      note: parsed.note,
      deletedAt: null,
      createdAt: new Date().toISOString(),
    });

    const responseBody = { prediction: result, savedRecord: record };
    const idemKey = getIdempotencyKey(req, `predict:${user.id}`);
    if (idemKey) storeIdempotentResponse(idemKey, 201, responseBody);
    res.status(201).json(responseBody);
  });

  app.get('/api/predictions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const species = typeof req.query.species === 'string' ? req.query.species : undefined;
    const model = typeof req.query.model === 'string' ? req.query.model : undefined;
    const dataset = typeof req.query.dataset === 'string' ? req.query.dataset : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const page = Number(req.query.page) || 1;
    const pageSize = Number(req.query.pageSize) || 12;

    const paged = listPredictionsByUser(req.authUser!.id, {
      species,
      model,
      dataset,
      search,
      page,
      pageSize,
    });
    res.json({
      count: paged.total,
      unfilteredTotal: paged.unfilteredTotal,
      page: paged.page,
      pageSize: paged.pageSize,
      totalPages: Math.max(1, Math.ceil(paged.total / paged.pageSize)),
      results: paged.results,
      fetchedAt: new Date().toISOString(),
    });
  });

  app.delete('/api/predictions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Invalid record identifier.' });
      return;
    }
    const softDeleted = softDeletePredictionById(id, req.authUser!.id);
    if (!softDeleted) {
      res.status(404).json({ error: 'Prediction record not found.' });
      return;
    }
    res.json({ ok: true, deletedId: id, recoverable: true });
  });

  app.post('/api/predictions/:id/restore', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    const restored = restorePredictionById(id, req.authUser!.id);
    if (!restored) {
      res.status(404).json({ error: 'Deleted prediction record not found.' });
      return;
    }
    res.json({ ok: true, restoredRecord: restored });
  });

  app.get('/api/predictions/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const paged = listPredictionsByUser(req.authUser!.id, { page: 1, pageSize: 5000 });
    const header = [
      'id',
      'created_at',
      'dataset_name',
      'model_name',
      'features',
      'values',
      'predicted_class',
      'confidence',
      'consensus',
      'note',
    ].join(',');

    const rows = paged.results.map((r) =>
      [
        r.id,
        r.createdAt,
        r.datasetName,
        r.modelName,
        r.featureLabels.join(' | '),
        r.values.join(' | '),
        r.predictedLabel,
        `${(r.confidence * 100).toFixed(2)}%`,
        r.consensusAgreement,
        r.note,
      ]
        .map(sanitizeCsvCell)
        .join(','),
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="petalid-predictions.csv"');
    res.send([header, ...rows].join('\n'));
  });

  /* ---------- Django REST Framework Blueprint ---------- */
  app.get('/api/django-blueprint', (_req: Request, res: Response) => {
    const baseDir = path.resolve(process.cwd(), 'django_backend');
    const files = DJANGO_BLUEPRINT_FILES.flatMap((relPath) => {
      const resolved = path.resolve(baseDir, relPath);
      if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
        return [];
      }
      return [{ path: relPath, content: fs.readFileSync(resolved, 'utf8') }];
    });
    res.json({
      framework: 'Django 5 + Django REST Framework + SimpleJWT + scikit-learn',
      files,
    });
  });

  /* ---------- Unknown API Route ---------- */
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  /* ---------- Frontend Assets / Vite Middleware ---------- */
  if (!IS_VERCEL && !IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (!IS_VERCEL) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { dotfiles: 'deny' }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Friendly global error handler (never leaks stack traces to clients)
  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    logStructured('server_error', { status, message: err.message.slice(0, 120) });
    res.status(status).json({
      error: status === 413
        ? 'The uploaded request payload is too large (limit: 2 MB).'
        : status === 400
        ? 'Malformed JSON request.'
        : 'An unexpected error occurred on the server. Please try again.',
    });
  });

  if (!IS_VERCEL) {
    app.listen(PORT, '0.0.0.0', () => {
      logStructured('server_started', { port: PORT, env: IS_PROD ? 'production' : 'development' });
    });
  }

  return app;
}

if (!IS_VERCEL) {
  createApp().catch((err) => {
    console.error('Failed to start PetalID server:', err);
    process.exit(1);
  });
}
