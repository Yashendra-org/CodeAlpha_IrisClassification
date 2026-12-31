// server.ts
import crypto3 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
import dotenv from "dotenv";
import express from "express";

// server/auth.ts
import crypto from "node:crypto";

// server/store.ts
import fs from "node:fs";
import path from "node:path";
var DATA_DIR = process.env.VERCEL ? path.join("/tmp", ".petalid-data") : path.resolve(process.cwd(), ".data");
var STORE_PATH = path.join(DATA_DIR, "petalid_store.json");
function ensureStoreFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = { users: [], predictions: [], customDatasets: [] };
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), { mode: 384 });
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      predictions: Array.isArray(parsed.predictions) ? parsed.predictions.map((p) => ({
        ...p,
        datasetId: p.datasetId || "builtin-iris",
        datasetName: p.datasetName || "Fisher Iris Dataset",
        predictedLabel: p.predictedLabel || p.predictedSpecies || "unknown",
        deletedAt: p.deletedAt ?? null,
        featureLabels: p.featureLabels || ["Sepal length", "Sepal width", "Petal length", "Petal width"],
        values: p.values || [
          p.sepalLength ?? 0,
          p.sepalWidth ?? 0,
          p.petalLength ?? 0,
          p.petalWidth ?? 0
        ]
      })) : [],
      customDatasets: Array.isArray(parsed.customDatasets) ? parsed.customDatasets : []
    };
  } catch {
    return { users: [], predictions: [], customDatasets: [] };
  }
}
function writeStoreAtomic(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 384 });
  fs.renameSync(tmpPath, STORE_PATH);
}
var state = ensureStoreFile();
function findUserByEmail(email) {
  const normalized = email.trim().toLowerCase();
  return state.users.find((u) => u.email === normalized);
}
function findUserById(id) {
  return state.users.find((u) => u.id === id);
}
function createUser(user) {
  state.users.push(user);
  writeStoreAtomic(state);
  return user;
}
function deleteUserAndData(userId) {
  const idx = state.users.findIndex((u) => u.id === userId);
  if (idx === -1) return false;
  state.users.splice(idx, 1);
  state.predictions = state.predictions.filter((p) => p.userId !== userId);
  state.customDatasets = state.customDatasets.filter((d) => d.userId !== userId);
  writeStoreAtomic(state);
  return true;
}
function countUserPredictions(userId) {
  let count = 0;
  for (const p of state.predictions) {
    if (p.userId === userId && !p.deletedAt) count += 1;
  }
  return count;
}
function countUserDatasets(userId) {
  let count = 0;
  for (const d of state.customDatasets) {
    if (d.userId === userId) count += 1;
  }
  return count;
}
function listPredictionsByUser(userId, filters) {
  const speciesFilter = filters?.species?.trim().toLowerCase();
  const modelFilter = filters?.model?.trim().toLowerCase();
  const datasetFilter = filters?.dataset?.trim();
  const searchFilter = filters?.search?.trim().toLowerCase();
  const activeUserRecords = state.predictions.filter((p) => p.userId === userId && !p.deletedAt);
  const filtered = activeUserRecords.filter((p) => {
    if (speciesFilter && speciesFilter !== "all" && p.predictedLabel.toLowerCase() !== speciesFilter) {
      return false;
    }
    if (modelFilter && modelFilter !== "all" && p.modelId !== modelFilter) return false;
    if (datasetFilter && datasetFilter !== "all" && p.datasetId !== datasetFilter) return false;
    if (searchFilter) {
      const hay = `${p.predictedLabel} ${p.modelName} ${p.datasetName} ${p.note} ${p.values.join(" ")}`.toLowerCase();
      if (!hay.includes(searchFilter)) return false;
    }
    return true;
  }).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1);
  const pageSize = Math.max(1, Math.min(50, filters?.pageSize ?? 15));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.max(1, Math.min(totalPages, filters?.page ?? 1));
  const start = (page - 1) * pageSize;
  return {
    total: filtered.length,
    unfilteredTotal: activeUserRecords.length,
    page,
    pageSize,
    results: filtered.slice(start, start + pageSize)
  };
}
function createPrediction(record) {
  state.predictions.push(record);
  writeStoreAtomic(state);
  return record;
}
function softDeletePredictionById(id, userId) {
  const record = state.predictions.find((p) => p.id === id && p.userId === userId && !p.deletedAt);
  if (!record) return null;
  record.deletedAt = (/* @__PURE__ */ new Date()).toISOString();
  writeStoreAtomic(state);
  return record;
}
function restorePredictionById(id, userId) {
  const record = state.predictions.find((p) => p.id === id && p.userId === userId && p.deletedAt);
  if (!record) return null;
  record.deletedAt = null;
  writeStoreAtomic(state);
  return record;
}
function listCustomDatasetsByUser(userId) {
  return state.customDatasets.filter((d) => d.userId === userId).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1);
}
function findCustomDatasetById(id, userId) {
  return state.customDatasets.find((d) => d.id === id && d.userId === userId);
}
function createCustomDataset(record) {
  state.customDatasets.push(record);
  writeStoreAtomic(state);
  return record;
}
function deleteCustomDatasetById(id, userId) {
  const idx = state.customDatasets.findIndex((d) => d.id === id && d.userId === userId);
  if (idx === -1) return false;
  state.customDatasets.splice(idx, 1);
  writeStoreAtomic(state);
  return true;
}
function exportUserDataBundle(userId) {
  const user = findUserById(userId);
  if (!user) return null;
  return {
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
    account: toPublicUser(user),
    predictions: state.predictions.filter((p) => p.userId === userId && !p.deletedAt),
    customDatasets: state.customDatasets.filter((d) => d.userId === userId).map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      classLabels: d.classLabels,
      featureSpecs: d.featureSpecs,
      rowCount: d.samples.length,
      createdAt: d.createdAt
    }))
  };
}
function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    organization: user.organization,
    role: user.role,
    createdAt: user.createdAt,
    predictionCount: countUserPredictions(user.id),
    customDatasetCount: countUserDatasets(user.id)
  };
}

// server/auth.ts
var TOKEN_TTL_SECONDS = 60 * 60 * 24;
var SIGNING_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
var revokedTokenIds = /* @__PURE__ */ new Map();
function pruneRevokedTokens(nowSec) {
  for (const [jti, exp] of revokedTokenIds.entries()) {
    if (exp < nowSec) revokedTokenIds.delete(jti);
  }
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const derivedBuf = crypto.scryptSync(password, salt, expectedBuf.length);
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}
function base64UrlEncode(input) {
  return Buffer.from(input, "utf8").toString("base64url");
}
function base64UrlDecode(input) {
  return Buffer.from(input, "base64url").toString("utf8");
}
function signSegment(data) {
  return crypto.createHmac("sha256", SIGNING_SECRET).update(data).digest("base64url");
}
function issueAccessToken(user) {
  const nowSec = Math.floor(Date.now() / 1e3);
  const payload = {
    sub: user.id,
    email: user.email,
    jti: crypto.randomUUID(),
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signature = signSegment(`${headerB64}.${payloadB64}`);
  return { token: `${headerB64}.${payloadB64}.${signature}`, expiresIn: TOKEN_TTL_SECONDS };
}
function verifyAccessToken(token) {
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = segments;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;
  const expectedSig = signSegment(`${headerB64}.${payloadB64}`);
  const actualBuf = Buffer.from(signatureB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64));
    if (typeof payload.sub !== "string" || typeof payload.email !== "string" || typeof payload.jti !== "string" || typeof payload.exp !== "number" || typeof payload.iat !== "number") {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1e3);
    pruneRevokedTokens(nowSec);
    if (payload.exp <= nowSec || revokedTokenIds.has(payload.jti)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
function revokeAccessToken(token) {
  const payload = verifyAccessToken(token);
  if (payload) {
    revokedTokenIds.set(payload.jti, payload.exp);
  }
}
function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token.length > 0 ? token : null;
}
function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required. Please sign in to continue." });
    return;
  }
  const payload = verifyAccessToken(token);
  if (!payload) {
    res.status(401).json({ error: "Your session has expired or is invalid. Please sign in again." });
    return;
  }
  const user = findUserById(payload.sub);
  if (!user) {
    res.status(401).json({ error: "Account not found. Please sign in again." });
    return;
  }
  req.authUser = user;
  req.authToken = token;
  next();
}

// server/irisData.ts
var SPECIES_NAMES = ["setosa", "versicolor", "virginica"];
var RAW_IRIS_TUPLES = [
  // Iris setosa (0..49)
  [5.1, 3.5, 1.4, 0.2, 0],
  [4.9, 3, 1.4, 0.2, 0],
  [4.7, 3.2, 1.3, 0.2, 0],
  [4.6, 3.1, 1.5, 0.2, 0],
  [5, 3.6, 1.4, 0.2, 0],
  [5.4, 3.9, 1.7, 0.4, 0],
  [4.6, 3.4, 1.4, 0.3, 0],
  [5, 3.4, 1.5, 0.2, 0],
  [4.4, 2.9, 1.4, 0.2, 0],
  [4.9, 3.1, 1.5, 0.1, 0],
  [5.4, 3.7, 1.5, 0.2, 0],
  [4.8, 3.4, 1.6, 0.2, 0],
  [4.8, 3, 1.4, 0.1, 0],
  [4.3, 3, 1.1, 0.1, 0],
  [5.8, 4, 1.2, 0.2, 0],
  [5.7, 4.4, 1.5, 0.4, 0],
  [5.4, 3.9, 1.3, 0.4, 0],
  [5.1, 3.5, 1.4, 0.3, 0],
  [5.7, 3.8, 1.7, 0.3, 0],
  [5.1, 3.8, 1.5, 0.3, 0],
  [5.4, 3.4, 1.7, 0.2, 0],
  [5.1, 3.7, 1.5, 0.4, 0],
  [4.6, 3.6, 1, 0.2, 0],
  [5.1, 3.3, 1.7, 0.5, 0],
  [4.8, 3.4, 1.9, 0.2, 0],
  [5, 3, 1.6, 0.2, 0],
  [5, 3.4, 1.6, 0.4, 0],
  [5.2, 3.5, 1.5, 0.2, 0],
  [5.2, 3.4, 1.4, 0.2, 0],
  [4.7, 3.2, 1.6, 0.2, 0],
  [4.8, 3.1, 1.6, 0.2, 0],
  [5.4, 3.4, 1.5, 0.4, 0],
  [5.2, 4.1, 1.5, 0.1, 0],
  [5.5, 4.2, 1.4, 0.2, 0],
  [4.9, 3.1, 1.5, 0.2, 0],
  [5, 3.2, 1.2, 0.2, 0],
  [5.5, 3.5, 1.3, 0.2, 0],
  [4.9, 3.6, 1.4, 0.1, 0],
  [4.4, 3, 1.3, 0.2, 0],
  [5.1, 3.4, 1.5, 0.2, 0],
  [5, 3.5, 1.3, 0.3, 0],
  [4.5, 2.3, 1.3, 0.3, 0],
  [4.4, 3.2, 1.3, 0.2, 0],
  [5, 3.5, 1.6, 0.6, 0],
  [5.1, 3.8, 1.9, 0.4, 0],
  [4.8, 3, 1.4, 0.3, 0],
  [5.1, 3.8, 1.6, 0.2, 0],
  [4.6, 3.2, 1.4, 0.2, 0],
  [5.3, 3.7, 1.5, 0.2, 0],
  [5, 3.3, 1.4, 0.2, 0],
  // Iris versicolor (50..99)
  [7, 3.2, 4.7, 1.4, 1],
  [6.4, 3.2, 4.5, 1.5, 1],
  [6.9, 3.1, 4.9, 1.5, 1],
  [5.5, 2.3, 4, 1.3, 1],
  [6.5, 2.8, 4.6, 1.5, 1],
  [5.7, 2.8, 4.5, 1.3, 1],
  [6.3, 3.3, 4.7, 1.6, 1],
  [4.9, 2.4, 3.3, 1, 1],
  [6.6, 2.9, 4.6, 1.3, 1],
  [5.2, 2.7, 3.9, 1.4, 1],
  [5, 2, 3.5, 1, 1],
  [5.9, 3, 4.2, 1.5, 1],
  [6, 2.2, 4, 1, 1],
  [6.1, 2.9, 4.7, 1.4, 1],
  [5.6, 2.9, 3.6, 1.3, 1],
  [6.7, 3.1, 4.4, 1.4, 1],
  [5.6, 3, 4.5, 1.5, 1],
  [5.8, 2.7, 4.1, 1, 1],
  [6.2, 2.2, 4.5, 1.5, 1],
  [5.6, 2.5, 3.9, 1.1, 1],
  [5.9, 3.2, 4.8, 1.8, 1],
  [6.1, 2.8, 4, 1.3, 1],
  [6.3, 2.5, 4.9, 1.5, 1],
  [6.1, 2.8, 4.7, 1.2, 1],
  [6.4, 2.9, 4.3, 1.3, 1],
  [6.6, 3, 4.4, 1.4, 1],
  [6.8, 2.8, 4.8, 1.4, 1],
  [6.7, 3, 5, 1.7, 1],
  [6, 2.9, 4.5, 1.5, 1],
  [5.7, 2.6, 3.5, 1, 1],
  [5.5, 2.4, 3.8, 1.1, 1],
  [5.5, 2.4, 3.7, 1, 1],
  [5.8, 2.7, 3.9, 1.2, 1],
  [6, 2.7, 5.1, 1.6, 1],
  [5.4, 3, 4.5, 1.5, 1],
  [6, 3.4, 4.5, 1.6, 1],
  [6.7, 3.1, 4.7, 1.5, 1],
  [6.3, 2.3, 4.4, 1.3, 1],
  [5.6, 3, 4.1, 1.3, 1],
  [5.5, 2.5, 4, 1.3, 1],
  [5.5, 2.6, 4.4, 1.2, 1],
  [6.1, 3, 4.6, 1.4, 1],
  [5.8, 2.6, 4, 1.2, 1],
  [5, 2.3, 3.3, 1, 1],
  [5.6, 2.7, 4.2, 1.3, 1],
  [5.7, 3, 4.2, 1.2, 1],
  [5.7, 2.9, 4.2, 1.3, 1],
  [6.2, 2.9, 4.3, 1.3, 1],
  [5.1, 2.5, 3, 1.1, 1],
  [5.7, 2.8, 4.1, 1.3, 1],
  // Iris virginica (100..149)
  [6.3, 3.3, 6, 2.5, 2],
  [5.8, 2.7, 5.1, 1.9, 2],
  [7.1, 3, 5.9, 2.1, 2],
  [6.3, 2.9, 5.6, 1.8, 2],
  [6.5, 3, 5.8, 2.2, 2],
  [7.6, 3, 6.6, 2.1, 2],
  [4.9, 2.5, 4.5, 1.7, 2],
  [7.3, 2.9, 6.3, 1.8, 2],
  [6.7, 2.5, 5.8, 1.8, 2],
  [7.2, 3.6, 6.1, 2.5, 2],
  [6.5, 3.2, 5.1, 2, 2],
  [6.4, 2.7, 5.3, 1.9, 2],
  [6.8, 3, 5.5, 2.1, 2],
  [5.7, 2.5, 5, 2, 2],
  [5.8, 2.8, 5.1, 2.4, 2],
  [6.4, 3.2, 5.3, 2.3, 2],
  [6.5, 3, 5.5, 1.8, 2],
  [7.7, 3.8, 6.7, 2.2, 2],
  [7.7, 2.6, 6.9, 2.3, 2],
  [6, 2.2, 5, 1.5, 2],
  [6.9, 3.2, 5.7, 2.3, 2],
  [5.6, 2.8, 4.9, 2, 2],
  [7.7, 2.8, 6.7, 2, 2],
  [6.3, 2.7, 4.9, 1.8, 2],
  [6.7, 3.3, 5.7, 2.1, 2],
  [7.2, 3.2, 6, 1.8, 2],
  [6.2, 2.8, 4.8, 1.8, 2],
  [6.1, 3, 4.9, 1.8, 2],
  [6.4, 2.8, 5.6, 2.1, 2],
  [7.2, 3, 5.8, 1.6, 2],
  [7.4, 2.8, 6.1, 1.9, 2],
  [7.9, 3.8, 6.4, 2, 2],
  [6.4, 2.8, 5.6, 2.2, 2],
  [6.3, 2.8, 5.1, 1.5, 2],
  [6.1, 2.6, 5.6, 1.4, 2],
  [7.7, 3, 6.1, 2.3, 2],
  [6.3, 3.4, 5.6, 2.4, 2],
  [6.4, 3.1, 5.5, 1.8, 2],
  [6, 3, 4.8, 1.8, 2],
  [6.9, 3.1, 5.4, 2.1, 2],
  [6.7, 3.1, 5.6, 2.4, 2],
  [6.9, 3.1, 5.1, 2.3, 2],
  [5.8, 2.7, 5.1, 1.9, 2],
  [6.8, 3.2, 5.9, 2.3, 2],
  [6.7, 3.3, 5.7, 2.5, 2],
  [6.7, 3, 5.2, 2.3, 2],
  [6.3, 2.5, 5, 1.9, 2],
  [6.5, 3, 5.2, 2, 2],
  [6.2, 3.4, 5.4, 2.3, 2],
  [5.9, 3, 5.1, 1.8, 2]
];
var IRIS_DATASET = RAW_IRIS_TUPLES.map(
  ([sepalLength, sepalWidth, petalLength, petalWidth, target], index) => ({
    id: index + 1,
    sepalLength,
    sepalWidth,
    petalLength,
    petalWidth,
    target,
    species: SPECIES_NAMES[target]
  })
);

// server/ml.ts
var MODEL_IDS = [
  "svm_rbf",
  "logistic_regression",
  "knn_5",
  "random_forest"
];
var MODEL_LABELS = {
  svm_rbf: "SVM (RBF)",
  logistic_regression: "Logistic Regression",
  knn_5: "KNN (k=5)",
  random_forest: "Random Forest"
};
var PIPELINE_DESCRIPTIONS = {
  svm_rbf: 'StandardScaler -> SVC(kernel="rbf")',
  logistic_regression: "StandardScaler -> LogisticRegression(max_iter=1000)",
  knn_5: "StandardScaler -> KNeighborsClassifier(n_neighbors=5)",
  random_forest: "RandomForestClassifier(random_state=42)"
};
var SKLEARN_REFERENCE = {
  seed: 42,
  splitRatio: "80 / 20 stratified",
  trainCount: 120,
  testCount: 30,
  selectedModelId: "svm_rbf",
  selectedModelName: "SVM (RBF)",
  testAccuracy: 0.967,
  correctCount: 29,
  totalTest: 30,
  singleErrorNote: "One versicolor specimen was predicted as virginica.",
  confusionMatrix: [
    [10, 0, 0],
    [0, 9, 1],
    [0, 0, 10]
  ],
  models: [
    {
      id: "svm_rbf",
      name: "SVM (RBF)",
      pipeline: 'StandardScaler -> SVC(kernel="rbf")',
      cvMean: 0.967,
      cvStd: 0.017,
      selected: true
    },
    {
      id: "logistic_regression",
      name: "Logistic Regression",
      pipeline: "StandardScaler -> LogisticRegression(max_iter=1000)",
      cvMean: 0.958,
      cvStd: 0.026,
      selected: false
    },
    {
      id: "knn_5",
      name: "KNN (k=5)",
      pipeline: "StandardScaler -> KNeighborsClassifier(n_neighbors=5)",
      cvMean: 0.958,
      cvStd: 0.026,
      selected: false
    },
    {
      id: "random_forest",
      name: "Random Forest",
      pipeline: "RandomForestClassifier(random_state=42)",
      cvMean: 0.95,
      cvStd: 0.031,
      selected: false
    }
  ]
};
function createRng(seed) {
  let state2 = seed >>> 0;
  return () => {
    state2 = state2 + 1831565813 >>> 0;
    let t = Math.imul(state2 ^ state2 >>> 15, 1 | state2);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function fitScaler(X) {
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
function transformScaler(X, scaler) {
  return X.map((row) => row.map((val, j) => (val - scaler.mean[j]) / scaler.std[j]));
}
function transformSingle(x, scaler) {
  return x.map((val, j) => (val - scaler.mean[j]) / scaler.std[j]);
}
function softmax(logits) {
  const maxVal = Math.max(...logits);
  const exps = logits.map((v) => Math.exp(v - maxVal));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}
function argmax(probs) {
  let best = 0;
  for (let i = 1; i < probs.length; i++) {
    if (probs[i] > probs[best]) best = i;
  }
  return best;
}
function trainLogisticRegression(X, y, numClasses) {
  const scaler = fitScaler(X);
  const Xs = transformScaler(X, scaler);
  const n = Xs.length;
  const d = Xs[0].length;
  const W = Array.from({ length: numClasses }, () => Array(d).fill(0));
  const b = Array(numClasses).fill(0);
  const lr = 0.25;
  const reg = 0.08;
  for (let iter = 0; iter < 500; iter++) {
    const gW = Array.from({ length: numClasses }, () => Array(d).fill(0));
    const gb = Array(numClasses).fill(0);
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
      b[c] -= lr * gb[c] / n;
      for (let j = 0; j < d; j++) {
        W[c][j] -= lr * (gW[c][j] / n + reg * W[c][j] / n);
      }
    }
  }
  const predictProba = (x) => {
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
function rbfKernel(a, b, gamma) {
  let sq = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sq += diff * diff;
  }
  return Math.exp(-gamma * sq);
}
function trainBinaryRbfSvm(K, yBin, C = 1, seed = 42) {
  const n = K.length;
  const alphas = Array(n).fill(0);
  const f = Array(n).fill(0);
  let bias = 0;
  const rng = createRng(seed);
  const passes = n > 300 ? 8 : 18;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < n; i++) {
      const Ei = f[i] + bias - yBin[i];
      if (yBin[i] * Ei < -1e-3 && alphas[i] < C || yBin[i] * Ei > 1e-3 && alphas[i] > 0) {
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
        let ajNew = ajOld - yBin[j] * (Ei - Ej) / eta;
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
function trainSvmRbf(X, y, numClasses, seed = 42) {
  const scaler = fitScaler(X);
  const Xs = transformScaler(X, scaler);
  const n = Xs.length;
  const d = Xs[0].length;
  const gamma = 1 / d;
  const K = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const kv = rbfKernel(Xs[i], Xs[j], gamma);
      K[i][j] = kv;
      K[j][i] = kv;
    }
  }
  const svms = Array.from(
    { length: numClasses },
    (_, cls) => trainBinaryRbfSvm(
      K,
      y.map((label) => label === cls ? 1 : -1),
      1,
      seed + cls * 17
    )
  );
  const predictProba = (x) => {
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
function trainKnn(X, y, numClasses, k = 5) {
  const scaler = fitScaler(X);
  const Xs = transformScaler(X, scaler);
  const effectiveK = Math.min(k, Math.max(1, Xs.length));
  const predictProba = (x) => {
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
function classProbs(indices, y, numClasses) {
  const c = Array(numClasses).fill(0);
  for (const idx of indices) c[y[idx]] += 1;
  const n = Math.max(1, indices.length);
  return c.map((v) => v / n);
}
function gini(indices, y, numClasses) {
  const p = classProbs(indices, y, numClasses);
  return 1 - p.reduce((acc, v) => acc + v * v, 0);
}
function buildTree(X, y, indices, numClasses, rng, depth = 0, maxDepth = 7) {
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
  let bestLeft = [];
  let bestRight = [];
  const parentCount = indices.length;
  for (const feat of featureOrder) {
    const vals = Array.from(new Set(indices.map((idx) => X[idx][feat]))).sort((a, b) => a - b);
    const step = Math.max(1, Math.floor(vals.length / 24));
    for (let i = 0; i < vals.length - 1; i += step) {
      const th = 0.5 * (vals[i] + vals[Math.min(vals.length - 1, i + 1)]);
      const left = [];
      const right = [];
      for (const idx of indices) {
        if (X[idx][feat] <= th) left.push(idx);
        else right.push(idx);
      }
      if (!left.length || !right.length) continue;
      const g = left.length / parentCount * gini(left, y, numClasses) + right.length / parentCount * gini(right, y, numClasses);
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
    right: buildTree(X, y, bestRight, numClasses, rng, depth + 1, maxDepth)
  };
}
function evalTree(node, x, numClasses) {
  if (node.leaf || node.feature === void 0 || node.threshold === void 0) {
    return node.probs ?? Array(numClasses).fill(1 / numClasses);
  }
  return x[node.feature] <= node.threshold ? evalTree(node.left, x, numClasses) : evalTree(node.right, x, numClasses);
}
function trainRandomForest(X, y, numClasses, nTrees = 60, seed = 42) {
  const rng = createRng(seed);
  const n = X.length;
  const trees = [];
  for (let t = 0; t < nTrees; t++) {
    const boot = [];
    for (let i = 0; i < n; i++) boot.push(Math.floor(rng() * n));
    trees.push(buildTree(X, y, boot, numClasses, rng));
  }
  const predictProba = (x) => {
    const acc = Array(numClasses).fill(0);
    for (const tree of trees) {
      const p = evalTree(tree, x, numClasses);
      for (let c = 0; c < numClasses; c++) acc[c] += p[c];
    }
    return acc.map((v) => v / trees.length);
  };
  return { predictProba, predict: (x) => argmax(predictProba(x)) };
}
function trainById(id, X, y, numClasses, seed = 42) {
  switch (id) {
    case "svm_rbf":
      return trainSvmRbf(X, y, numClasses, seed);
    case "logistic_regression":
      return trainLogisticRegression(X, y, numClasses);
    case "knn_5":
      return trainKnn(X, y, numClasses, 5);
    case "random_forest":
      return trainRandomForest(X, y, numClasses, X.length > 250 ? 40 : 80, seed);
  }
}
function stratifiedSplit(samples, numClasses, testRatio, seed) {
  const rng = createRng(seed);
  const train = [];
  const test = [];
  for (let cls = 0; cls < numClasses; cls++) {
    const group = shuffle(
      samples.filter((d) => d.target === cls),
      rng
    );
    const nTest = Math.max(1, Math.round(group.length * testRatio));
    test.push(...group.slice(0, Math.min(group.length - 1, nTest)));
    train.push(...group.slice(Math.min(group.length - 1, nTest)));
  }
  return {
    train: train.sort((a, b) => a.id - b.id),
    test: test.sort((a, b) => a.id - b.id)
  };
}
function stratifiedKFold(train, numClasses, nSplits, seed) {
  const rng = createRng(seed);
  const folds = Array.from({ length: nSplits }, () => []);
  for (let cls = 0; cls < numClasses; cls++) {
    const group = shuffle(
      train.filter((d) => d.target === cls),
      rng
    );
    group.forEach((sample, idx) => folds[idx % nSplits].push(sample));
  }
  return folds.map((val, foldIdx) => {
    const tr = [];
    folds.forEach((f, idx) => {
      if (idx !== foldIdx) tr.push(...f);
    });
    return [tr, val];
  });
}
function meanStd(values) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}
function computeReport(yTrue, yPred, classLabels) {
  const K = classLabels.length;
  const matrix = Array.from({ length: K }, () => Array(K).fill(0));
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
    const f1 = precision + recall > 0 ? 2 * precision * recall / (precision + recall) : 0;
    return {
      label,
      precision: Number(precision.toFixed(3)),
      recall: Number(recall.toFixed(3)),
      f1: Number(f1.toFixed(3)),
      support
    };
  });
  return {
    accuracy: Number((correct / Math.max(1, yTrue.length)).toFixed(3)),
    correctCount: correct,
    totalTest: yTrue.length,
    confusionMatrix: matrix,
    classReport
  };
}
var TrainedDatasetEngine = class {
  constructor(input) {
    this.id = input.id;
    this.name = input.name;
    this.description = input.description;
    this.source = input.source;
    this.seed = input.seed ?? 42;
    this.classLabels = input.classLabels;
    this.allSamples = input.samples;
    const numClasses = input.classLabels.length;
    const minClassCount = Math.min(
      ...Array.from({ length: numClasses }, (_, c) => input.samples.filter((s) => s.target === c).length)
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
        step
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
          this.seed
        );
        const correct = fVal.reduce(
          (acc, row) => acc + (clf.predict(row.values) === row.target ? 1 : 0),
          0
        );
        return Number((correct / Math.max(1, fVal.length)).toFixed(3));
      });
      const stats = meanStd(foldScores);
      return {
        id,
        foldScores,
        cvMean: Number(stats.mean.toFixed(3)),
        cvStd: Number(stats.std.toFixed(3))
      };
    });
    const best = [...cvResults].sort((a, b) => {
      if (b.cvMean !== a.cvMean) return b.cvMean - a.cvMean;
      if (a.id === "svm_rbf") return -1;
      if (b.id === "svm_rbf") return 1;
      return a.cvStd - b.cvStd;
    })[0];
    this.selectedModelId = best.id;
    this.models = {
      svm_rbf: trainById("svm_rbf", XTrain, yTrain, numClasses, this.seed),
      logistic_regression: trainById("logistic_regression", XTrain, yTrain, numClasses, this.seed),
      knn_5: trainById("knn_5", XTrain, yTrain, numClasses, this.seed),
      random_forest: trainById("random_forest", XTrain, yTrain, numClasses, this.seed)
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
        selected: res.id === this.selectedModelId
      };
    });
    const selectedModel = this.models[this.selectedModelId];
    this.misclassifiedTestSamples = this.testSamples.map((sample) => {
      const probs = selectedModel.predictProba(sample.values);
      const pred = argmax(probs);
      const probMap = {};
      this.classLabels.forEach((lbl, idx) => {
        probMap[lbl] = Number(probs[idx].toFixed(4));
      });
      return {
        sample,
        predictedLabel: this.classLabels[pred],
        correct: pred === sample.target,
        probabilities: probMap
      };
    }).filter((row) => !row.correct).map(({ sample, predictedLabel, probabilities }) => ({
      sample,
      predictedLabel,
      probabilities
    }));
  }
  predict(values, modelId = this.selectedModelId) {
    const clf = this.models[modelId];
    const probsRaw = clf.predictProba(values);
    const predIdx = argmax(probsRaw);
    const probabilities = {};
    this.classLabels.forEach((lbl, idx) => {
      probabilities[lbl] = Number(probsRaw[idx].toFixed(4));
    });
    const scaled = transformSingle(values, this.trainScaler);
    const zScores = {};
    const featureMap = {};
    this.featureSpecs.forEach((spec, idx) => {
      zScores[spec.key] = Number(scaled[idx].toFixed(2));
      featureMap[spec.key] = Number(values[idx].toFixed(3));
    });
    const nearestNeighbors = this.trainSamples.map((sample) => {
      const sScaled = transformSingle(sample.values, this.trainScaler);
      let sq = 0;
      for (let j = 0; j < scaled.length; j++) sq += (scaled[j] - sScaled[j]) ** 2;
      return {
        id: sample.id,
        label: sample.label,
        values: sample.values,
        distance: Number(Math.sqrt(sq).toFixed(3))
      };
    }).sort((a, b) => a.distance - b.distance).slice(0, 5);
    const consensus = MODEL_IDS.map((id) => {
      const p = this.models[id].predictProba(values);
      const idx = argmax(p);
      return {
        modelId: id,
        modelName: MODEL_LABELS[id],
        predictedLabel: this.classLabels[idx],
        confidence: Number(p[idx].toFixed(4))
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
      values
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
      sklearnReference: this.source === "builtin" ? SKLEARN_REFERENCE : null,
      liveBenchmarks: this.liveBenchmarks,
      misclassifiedTestSamples: this.misclassifiedTestSamples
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
        split: this.testIds.has(s.id) ? "test" : "train"
      }))
    };
  }
};
function parseCsvMatrix(csvText) {
  const MAX_ROWS = 2e3;
  const cleaned = csvText.replace(/^\uFEFF/, "");
  const allRows = [];
  let row = [];
  let cell = "";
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
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r" && next === "\n") {
      if (ch === "\r") i += 1;
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) allRows.push(row);
      row = [];
      cell = "";
      if (allRows.length > MAX_ROWS + 1) {
        return {
          headers: allRows[0] ?? [],
          rows: allRows.slice(1, MAX_ROWS + 1),
          truncated: true
        };
      }
    } else if (ch === "\r") {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) allRows.push(row);
      row = [];
      cell = "";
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
    truncated: false
  };
}
function sanitizeFeatureKey(raw, idx) {
  const clean = raw.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  return clean || `feature_${idx + 1}`;
}
function validateCustomDatasetRows(params) {
  const { headers, rows, featureIndices, targetIndex } = params;
  if (featureIndices.length < 2 || featureIndices.length > 10) {
    return {
      ok: false,
      error: "Select between 2 and 10 numeric feature columns.",
      validSamples: [],
      skippedRows: [],
      classLabels: [],
      classCounts: {},
      featureSpecs: []
    };
  }
  if (targetIndex < 0 || targetIndex >= headers.length || featureIndices.includes(targetIndex)) {
    return {
      ok: false,
      error: "Choose a separate target class column that is not listed as a feature.",
      validSamples: [],
      skippedRows: [],
      classLabels: [],
      classCounts: {},
      featureSpecs: []
    };
  }
  const skippedRows = [];
  const rawValid = [];
  const classCounts = /* @__PURE__ */ Object.create(null);
  rows.forEach((cols, rIdx) => {
    const rowNumber = rIdx + 2;
    const rawLabel = (cols[targetIndex] ?? "").trim();
    if (!rawLabel) {
      skippedRows.push({ rowNumber, reason: "Missing target class label." });
      return;
    }
    if (rawLabel.length > 48) {
      skippedRows.push({ rowNumber, reason: "Target class label exceeds 48 characters." });
      return;
    }
    const values = [];
    for (const fi of featureIndices) {
      const cell = (cols[fi] ?? "").trim();
      const num = Number(cell);
      if (!cell || !Number.isFinite(num)) {
        skippedRows.push({
          rowNumber,
          reason: `Non-numeric or empty value "${cell.slice(0, 16)}" in "${headers[fi]}".`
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
      featureSpecs: []
    };
  }
  const labelToIdx = /* @__PURE__ */ new Map();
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
      featureSpecs: []
    };
  }
  const validSamples = rawValid.map((item) => ({
    id: item.id,
    values: item.values,
    target: labelToIdx.get(item.rawLabel),
    label: item.rawLabel
  }));
  const featureSpecs = featureIndices.map((fi, idx) => {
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
      step: range > 50 ? 1 : range > 10 ? 0.5 : range > 2 ? 0.1 : 0.05
    };
  });
  return {
    ok: true,
    validSamples,
    skippedRows,
    classLabels,
    classCounts,
    featureSpecs
  };
}
var BUILTIN_IRIS_ENGINE = new TrainedDatasetEngine({
  id: "builtin-iris",
  name: "Fisher Iris Dataset",
  description: "Classic 150-specimen botanical dataset with sepal and petal measurements in cm.",
  source: "builtin",
  seed: 42,
  classLabels: [...SPECIES_NAMES],
  featureSpecs: [
    { key: "sepalLength", label: "Sepal length (cm)", min: 4.3, max: 7.9, mean: 5.84, std: 0.83, step: 0.1 },
    { key: "sepalWidth", label: "Sepal width (cm)", min: 2, max: 4.4, mean: 3.05, std: 0.43, step: 0.1 },
    { key: "petalLength", label: "Petal length (cm)", min: 1, max: 6.9, mean: 3.76, std: 1.76, step: 0.1 },
    { key: "petalWidth", label: "Petal width (cm)", min: 0.1, max: 2.5, mean: 1.2, std: 0.76, step: 0.1 }
  ],
  samples: IRIS_DATASET.map((s) => ({
    id: s.id,
    values: [s.sepalLength, s.sepalWidth, s.petalLength, s.petalWidth],
    target: s.target,
    label: s.species
  }))
});

// server/security.ts
import crypto2 from "node:crypto";
var DANGEROUS_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function hasDangerousKeys(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousKeys(item, depth + 1));
  }
  const obj = value;
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) return true;
    if (hasDangerousKeys(obj[key], depth + 1)) return true;
  }
  return false;
}
function blockPrototypePollution(req, res, next) {
  if (hasDangerousKeys(req.body) || hasDangerousKeys(req.query)) {
    res.status(400).json({ error: "Invalid payload structure detected." });
    return;
  }
  next();
}
function applySecurityHeaders(req, res, next) {
  const isProd = process.env.NODE_ENV === "production";
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  if (isProd) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
    );
  }
  const requestId = crypto2.randomUUID();
  res.setHeader("X-Request-Id", requestId);
  req.requestId = requestId;
  next();
}
var SUSPICIOUS_PATH_PATTERNS = [
  /\/\.env(\b|\.)/i,
  /\/\.git(\b|\/)/i,
  /\/\.aws(\b|\/)/i,
  /\/\.ssh(\b|\/)/i,
  /\/wp-admin(\b|\/)/i,
  /\/wp-login\.php/i,
  /\/xmlrpc\.php/i,
  /\/phpinfo\.php/i,
  /\/server-status/i,
  /\/actuator(\b|\/)/i,
  /\/dump\.sql/i,
  /\/backup\.zip/i,
  /\.bak$/i,
  /\.\.[/\\]/
];
function blockSuspiciousProbes(req, res, next) {
  let decoded = req.path;
  try {
    decoded = decodeURIComponent(req.path);
  } catch {
    res.status(400).json({ error: "Malformed request path." });
    return;
  }
  for (const pattern of SUSPICIOUS_PATH_PATTERNS) {
    if (pattern.test(req.path) || pattern.test(decoded)) {
      logStructured("security_probe_blocked", {
        requestId: req.requestId,
        method: req.method,
        path: req.path.slice(0, 120)
      });
      res.status(404).json({ error: "Resource not found." });
      return;
    }
  }
  next();
}
function logStructured(event, data) {
  const safe = {
    ts: (/* @__PURE__ */ new Date()).toISOString(),
    event
  };
  for (const [key, val] of Object.entries(data)) {
    if (/password|token|secret|authorization|cookie/i.test(key)) continue;
    safe[key] = val;
  }
  if (process.env.NODE_ENV !== "test") {
    console.log(JSON.stringify(safe));
  }
}
function requestLogger(req, res, next) {
  if (!req.path.startsWith("/api/")) {
    next();
    return;
  }
  const start = Date.now();
  res.on("finish", () => {
    logStructured("api_request", {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - start
    });
  });
  next();
}
function createRateLimiter(options) {
  const buckets = /* @__PURE__ */ new Map();
  return (req, res, next) => {
    const now = Date.now();
    if (buckets.size > 2e3) {
      for (const [k, b] of buckets.entries()) {
        if (b.resetAt <= now) buckets.delete(k);
      }
    }
    const clientIp = (req.ip || req.socket.remoteAddress || "unknown").toString();
    const key = `${options.keyPrefix}:${clientIp}`;
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1e3));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: `Too many attempts. For security, please wait ${retryAfterSec} seconds before trying again.`,
        retryAfter: retryAfterSec
      });
      return;
    }
    existing.count += 1;
    next();
  };
}
var idempotencyCache = /* @__PURE__ */ new Map();
function getIdempotentResponse(scopeKey) {
  const now = Date.now();
  if (idempotencyCache.size > 1e3) {
    for (const [k, v] of idempotencyCache.entries()) {
      if (v.expiresAt <= now) idempotencyCache.delete(k);
    }
  }
  const hit = idempotencyCache.get(scopeKey);
  if (hit && hit.expiresAt > now) return hit;
  return void 0;
}
function storeIdempotentResponse(scopeKey, status, body) {
  idempotencyCache.set(scopeKey, {
    status,
    body,
    expiresAt: Date.now() + 1e3 * 60 * 10
    // 10 minutes
  });
}
function sanitizeCsvCell(value) {
  const str = String(value ?? "");
  const trimmed = str.replace(/\r?\n/g, " ");
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

// server.ts
dotenv.config();
var PORT = Number(process.env.PORT) || 3e3;
var IS_PROD = process.env.NODE_ENV === "production";
var IS_VERCEL = Boolean(process.env.VERCEL);
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var MAX_CSV_BYTES = 2 * 1024 * 1024;
var MAX_CUSTOM_DATASETS_PER_USER = 10;
var DJANGO_BLUEPRINT_FILES = [
  "requirements.txt",
  "manage.py",
  "petalid_project/__init__.py",
  "petalid_project/settings.py",
  "petalid_project/urls.py",
  "petalid_project/wsgi.py",
  "classifier/__init__.py",
  "classifier/models.py",
  "classifier/serializers.py",
  "classifier/ml_service.py",
  "classifier/views.py",
  "classifier/urls.py",
  "README.md"
];
var trainedEngineCache = /* @__PURE__ */ new Map();
function getEngineForDataset(datasetId, userId) {
  if (!datasetId || datasetId === "builtin-iris") return BUILTIN_IRIS_ENGINE;
  if (!userId) return null;
  const record = findCustomDatasetById(datasetId, userId);
  if (!record) return null;
  const cached = trainedEngineCache.get(record.id);
  if (cached) return cached;
  const engine = new TrainedDatasetEngine({
    id: record.id,
    name: record.name,
    description: record.description,
    source: "custom",
    seed: 42,
    featureSpecs: record.featureSpecs,
    classLabels: record.classLabels,
    samples: record.samples
  });
  trainedEngineCache.set(record.id, engine);
  return engine;
}
function getOptionalUser(req) {
  const token = extractBearerToken(req);
  if (!token) return void 0;
  const payload = verifyAccessToken(token);
  if (!payload) return void 0;
  return findUserById(payload.sub);
}
function parsePredictionVector(body, engine) {
  const rawModel = typeof body.modelId === "string" ? body.modelId : engine.selectedModelId;
  if (!MODEL_IDS.includes(rawModel)) {
    return { ok: false, error: "Unsupported model identifier." };
  }
  let values = [];
  if (Array.isArray(body.values) && body.values.length === engine.featureSpecs.length) {
    values = body.values.map((v) => Number(v));
  } else if (engine.id === "builtin-iris") {
    values = [
      Number(body.sepalLength),
      Number(body.sepalWidth),
      Number(body.petalLength),
      Number(body.petalWidth)
    ];
  } else {
    return {
      ok: false,
      error: `Expected ${engine.featureSpecs.length} numeric feature values.`
    };
  }
  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    const spec = engine.featureSpecs[i];
    if (!Number.isFinite(val) || Math.abs(val) > 1e6) {
      return { ok: false, error: `${spec.label} must be a valid finite number.` };
    }
  }
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 240) : "";
  return {
    ok: true,
    values: values.map((v) => Number(v.toFixed(3))),
    modelId: rawModel,
    note
  };
}
function getIdempotencyKey(req, scope) {
  const raw = req.headers["x-idempotency-key"];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length < 8 || trimmed.length > 128) return null;
  return `${scope}:${trimmed}`;
}
async function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(applySecurityHeaders);
  app.use(blockSuspiciousProbes);
  app.use(requestLogger);
  app.use("/api/datasets", express.json({ limit: "3mb" }));
  app.use(express.json({ limit: "64kb" }));
  app.use(blockPrototypePollution);
  const authRateLimiter = createRateLimiter({
    windowMs: 6e4,
    maxRequests: 8,
    keyPrefix: "auth"
  });
  const uploadRateLimiter = createRateLimiter({
    windowMs: 6e4,
    maxRequests: 12,
    keyPrefix: "dataset-upload"
  });
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "petalid-api",
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.get("/api/datasets", (req, res) => {
    const user = getOptionalUser(req);
    const items = [
      {
        id: BUILTIN_IRIS_ENGINE.id,
        name: BUILTIN_IRIS_ENGINE.name,
        description: BUILTIN_IRIS_ENGINE.description,
        source: "builtin",
        rowCount: BUILTIN_IRIS_ENGINE.allSamples.length,
        featureCount: BUILTIN_IRIS_ENGINE.featureSpecs.length,
        classCount: BUILTIN_IRIS_ENGINE.classLabels.length,
        classLabels: BUILTIN_IRIS_ENGINE.classLabels,
        featureSpecs: BUILTIN_IRIS_ENGINE.featureSpecs,
        selectedModelName: "SVM (RBF)",
        cvMean: BUILTIN_IRIS_ENGINE.liveBenchmarks.find((m) => m.selected)?.cvMean ?? 0.958,
        skippedCount: 0,
        createdAt: null
      }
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
          source: "custom",
          rowCount: rec.samples.length,
          featureCount: rec.featureSpecs.length,
          classCount: rec.classLabels.length,
          classLabels: rec.classLabels,
          featureSpecs: rec.featureSpecs,
          selectedModelName: best?.name ?? "SVM (RBF)",
          cvMean: best?.cvMean ?? 0,
          skippedCount: rec.skippedCount,
          createdAt: rec.createdAt
        });
      }
    }
    res.json({ datasets: items });
  });
  app.get("/api/datasets/sample-csv", (_req, res) => {
    const header = "sepal_length,sepal_width,petal_length,petal_width,species";
    const rows = BUILTIN_IRIS_ENGINE.allSamples.map(
      (s) => `${s.values.join(",")},${s.label}`
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="iris_sample_template.csv"');
    res.send([header, ...rows].join("\n"));
  });
  app.post("/api/datasets/preview", uploadRateLimiter, (req, res) => {
    const body = req.body ?? {};
    const csvText = typeof body.csvText === "string" ? body.csvText : "";
    const fileName = typeof body.fileName === "string" ? body.fileName.trim().slice(0, 120) : "dataset.csv";
    if (!fileName.toLowerCase().endsWith(".csv")) {
      res.status(400).json({ error: "Only .csv dataset files are supported." });
      return;
    }
    if (!csvText.trim()) {
      res.status(400).json({ error: "The CSV content is empty. Upload a file or paste CSV rows." });
      return;
    }
    if (Buffer.byteLength(csvText, "utf8") > MAX_CSV_BYTES) {
      res.status(413).json({ error: "CSV file exceeds the 2 MB size limit." });
      return;
    }
    const parsed = parseCsvMatrix(csvText);
    if (parsed.headers.length < 3) {
      res.status(400).json({
        error: "Dataset must contain at least 3 columns (at least 2 numeric features plus 1 target class)."
      });
      return;
    }
    if (parsed.rows.length < 12) {
      res.status(400).json({
        error: `Found only ${parsed.rows.length} data rows. Provide at least 12 rows (minimum 6 per class).`
      });
      return;
    }
    const numericScores = parsed.headers.map((_, colIdx) => {
      const sampleRows = parsed.rows.slice(0, 50);
      let valid = 0;
      for (const r of sampleRows) {
        const val = (r[colIdx] ?? "").trim();
        if (val && Number.isFinite(Number(val))) valid += 1;
      }
      return sampleRows.length > 0 ? valid / sampleRows.length : 0;
    });
    const suggestedTargetIndex = parsed.headers.length - 1;
    const suggestedFeatureIndices = parsed.headers.map((_, i) => i).filter((i) => i !== suggestedTargetIndex && numericScores[i] >= 0.7).slice(0, 10);
    res.json({
      fileName,
      headers: parsed.headers,
      rowCount: parsed.rows.length,
      truncated: parsed.truncated,
      previewRows: parsed.rows.slice(0, 8),
      numericScores,
      suggestedFeatureIndices: suggestedFeatureIndices.length >= 2 ? suggestedFeatureIndices : parsed.headers.map((_, i) => i).filter((i) => i !== suggestedTargetIndex).slice(0, 4),
      suggestedTargetIndex
    });
  });
  app.post("/api/datasets/validate", uploadRateLimiter, (req, res) => {
    const body = req.body ?? {};
    const csvText = typeof body.csvText === "string" ? body.csvText : "";
    const featureIndices = Array.isArray(body.featureIndices) ? body.featureIndices.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v >= 0) : [];
    const targetIndex = Number(body.targetIndex);
    if (!csvText.trim() || Buffer.byteLength(csvText, "utf8") > MAX_CSV_BYTES) {
      res.status(400).json({ error: "Provide a valid CSV payload under 2 MB." });
      return;
    }
    const parsed = parseCsvMatrix(csvText);
    const check = validateCustomDatasetRows({
      headers: parsed.headers,
      rows: parsed.rows,
      featureIndices,
      targetIndex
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
      featureSpecs: check.featureSpecs
    });
  });
  app.post("/api/datasets", uploadRateLimiter, requireAuth, (req, res) => {
    const user = req.authUser;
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
        error: `Maximum of ${MAX_CUSTOM_DATASETS_PER_USER} custom datasets reached. Delete an older dataset first.`
      });
      return;
    }
    const body = req.body ?? {};
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 240) : "";
    const csvText = typeof body.csvText === "string" ? body.csvText : "";
    const featureIndices = Array.isArray(body.featureIndices) ? Array.from(new Set(body.featureIndices.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v >= 0))) : [];
    const targetIndex = Number(body.targetIndex);
    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: "Dataset name must be between 2 and 80 characters." });
      return;
    }
    if (!csvText.trim() || Buffer.byteLength(csvText, "utf8") > MAX_CSV_BYTES) {
      res.status(400).json({ error: "CSV payload must be non-empty and under 2 MB." });
      return;
    }
    const parsed = parseCsvMatrix(csvText);
    const check = validateCustomDatasetRows({
      headers: parsed.headers,
      rows: parsed.rows,
      featureIndices,
      targetIndex
    });
    if (!check.ok) {
      res.status(400).json({
        error: check.error || "Dataset validation failed.",
        skippedRows: check.skippedRows.slice(0, 20)
      });
      return;
    }
    const datasetId = `ds-${crypto3.randomUUID()}`;
    const record = createCustomDataset({
      id: datasetId,
      userId: user.id,
      name,
      description: description || `Custom CSV dataset (${check.validSamples.length} valid rows)`,
      featureSpecs: check.featureSpecs,
      classLabels: check.classLabels,
      samples: check.validSamples,
      skippedCount: check.skippedRows.length,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    const engine = new TrainedDatasetEngine({
      id: record.id,
      name: record.name,
      description: record.description,
      source: "custom",
      seed: 42,
      featureSpecs: record.featureSpecs,
      classLabels: record.classLabels,
      samples: record.samples
    });
    trainedEngineCache.set(record.id, engine);
    const best = engine.liveBenchmarks.find((m) => m.selected);
    const payload = {
      dataset: {
        id: record.id,
        name: record.name,
        description: record.description,
        source: "custom",
        rowCount: record.samples.length,
        featureCount: record.featureSpecs.length,
        classCount: record.classLabels.length,
        classLabels: record.classLabels,
        featureSpecs: record.featureSpecs,
        selectedModelName: best?.name ?? "SVM (RBF)",
        cvMean: best?.cvMean ?? 0,
        skippedCount: record.skippedCount,
        createdAt: record.createdAt
      },
      models: engine.getModelsPayload(),
      validationSummary: {
        totalRows: parsed.rows.length,
        validCount: check.validSamples.length,
        skippedCount: check.skippedRows.length,
        skippedRows: check.skippedRows.slice(0, 20)
      }
    };
    if (idemKey) storeIdempotentResponse(idemKey, 201, payload);
    res.status(201).json(payload);
  });
  app.delete("/api/datasets/:id", requireAuth, (req, res) => {
    const id = String(req.params.id ?? "");
    if (id === "builtin-iris") {
      res.status(400).json({ error: "The built-in Fisher Iris dataset cannot be deleted." });
      return;
    }
    const deleted = deleteCustomDatasetById(id, req.authUser.id);
    if (!deleted) {
      res.status(404).json({ error: "Custom dataset not found." });
      return;
    }
    trainedEngineCache.delete(id);
    res.json({ ok: true, deletedId: id });
  });
  app.get("/api/models", (req, res) => {
    const datasetId = typeof req.query.datasetId === "string" ? req.query.datasetId : "builtin-iris";
    const user = getOptionalUser(req);
    const engine = getEngineForDataset(datasetId, user?.id);
    if (!engine) {
      res.status(datasetId === "builtin-iris" ? 500 : 404).json({
        error: "Dataset not found or requires sign-in."
      });
      return;
    }
    res.json({
      ...engine.getModelsPayload(),
      fetchedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.get("/api/dataset", (req, res) => {
    const datasetId = typeof req.query.datasetId === "string" ? req.query.datasetId : "builtin-iris";
    const user = getOptionalUser(req);
    const engine = getEngineForDataset(datasetId, user?.id);
    if (!engine) {
      res.status(404).json({ error: "Dataset not found or requires sign-in." });
      return;
    }
    res.json({
      ...engine.getDatasetPayload(),
      fetchedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.post("/api/auth/register", authRateLimiter, (req, res) => {
    const body = req.body ?? {};
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const organization = typeof body.organization === "string" ? body.organization.trim().slice(0, 120) : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: "Full name must be between 2 and 100 characters." });
      return;
    }
    if (!EMAIL_RE.test(email) || email.length > 160) {
      res.status(400).json({ error: "Please enter a valid email address (e.g., name@domain.com)." });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: "Password must be at least 8 characters long." });
      return;
    }
    if (findUserByEmail(email)) {
      res.status(409).json({ error: "An account with that email address already exists." });
      return;
    }
    const user = createUser({
      id: crypto3.randomUUID(),
      email,
      fullName,
      organization: organization || "Independent Researcher",
      role: "researcher",
      passwordHash: hashPassword(password),
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    const { token, expiresIn } = issueAccessToken(user);
    res.status(201).json({
      access: token,
      expiresIn,
      user: toPublicUser(user)
    });
  });
  app.post("/api/auth/login", authRateLimiter, (req, res) => {
    const body = req.body ?? {};
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!EMAIL_RE.test(email) || !password) {
      res.status(400).json({ error: "Email address and password are required." });
      return;
    }
    const user = findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: "Invalid email address or password." });
      return;
    }
    const { token, expiresIn } = issueAccessToken(user);
    res.json({
      access: token,
      expiresIn,
      user: toPublicUser(user)
    });
  });
  app.post("/api/auth/logout", (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokeAccessToken(token);
    res.json({ ok: true });
  });
  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: toPublicUser(req.authUser) });
  });
  app.delete("/api/auth/me", requireAuth, (req, res) => {
    const user = req.authUser;
    const body = req.body ?? {};
    const confirmEmail = typeof body.confirmEmail === "string" ? body.confirmEmail.trim().toLowerCase() : "";
    if (confirmEmail !== user.email) {
      res.status(400).json({ error: "Type your exact account email address to confirm permanent deletion." });
      return;
    }
    const userDatasets = listCustomDatasetsByUser(user.id);
    for (const d of userDatasets) trainedEngineCache.delete(d.id);
    if (req.authToken) revokeAccessToken(req.authToken);
    deleteUserAndData(user.id);
    logStructured("account_deleted", { userId: user.id });
    res.json({ ok: true });
  });
  app.get("/api/account/export", requireAuth, (req, res) => {
    const bundle = exportUserDataBundle(req.authUser.id);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="petalid-account-data.json"');
    res.send(JSON.stringify(bundle, null, 2));
  });
  app.post("/api/predict", (req, res) => {
    const body = req.body ?? {};
    const datasetId = typeof body.datasetId === "string" ? body.datasetId : "builtin-iris";
    const user = getOptionalUser(req);
    const engine = getEngineForDataset(datasetId, user?.id);
    if (!engine) {
      res.status(datasetId === "builtin-iris" ? 500 : 404).json({
        error: "Dataset not found or sign in required to query this custom dataset."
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
      const idemKey2 = getIdempotencyKey(req, `predict:${user.id}`);
      if (idemKey2) {
        const hit = getIdempotentResponse(idemKey2);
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
        error: "Your session expired or you are not signed in. Please sign in to save this prediction.",
        code: "SESSION_EXPIRED",
        prediction: result
      });
      return;
    }
    const agreedCount = result.consensus.filter(
      (c) => c.predictedLabel === result.predictedLabel
    ).length;
    const record = createPrediction({
      id: crypto3.randomUUID(),
      userId: user.id,
      datasetId: engine.id,
      datasetName: engine.name,
      modelId: result.modelId,
      modelName: result.modelName,
      featureLabels: engine.featureSpecs.map((f) => f.label),
      values: parsed.values,
      sepalLength: engine.id === "builtin-iris" ? parsed.values[0] : void 0,
      sepalWidth: engine.id === "builtin-iris" ? parsed.values[1] : void 0,
      petalLength: engine.id === "builtin-iris" ? parsed.values[2] : void 0,
      petalWidth: engine.id === "builtin-iris" ? parsed.values[3] : void 0,
      predictedLabel: result.predictedLabel,
      predictedSpecies: result.predictedLabel,
      confidence: result.confidence,
      probabilities: result.probabilities,
      consensusAgreement: `${agreedCount} / 4 models`,
      note: parsed.note,
      deletedAt: null,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    const responseBody = { prediction: result, savedRecord: record };
    const idemKey = getIdempotencyKey(req, `predict:${user.id}`);
    if (idemKey) storeIdempotentResponse(idemKey, 201, responseBody);
    res.status(201).json(responseBody);
  });
  app.get("/api/predictions", requireAuth, (req, res) => {
    const species = typeof req.query.species === "string" ? req.query.species : void 0;
    const model = typeof req.query.model === "string" ? req.query.model : void 0;
    const dataset = typeof req.query.dataset === "string" ? req.query.dataset : void 0;
    const search = typeof req.query.search === "string" ? req.query.search : void 0;
    const page = Number(req.query.page) || 1;
    const pageSize = Number(req.query.pageSize) || 12;
    const paged = listPredictionsByUser(req.authUser.id, {
      species,
      model,
      dataset,
      search,
      page,
      pageSize
    });
    res.json({
      count: paged.total,
      unfilteredTotal: paged.unfilteredTotal,
      page: paged.page,
      pageSize: paged.pageSize,
      totalPages: Math.max(1, Math.ceil(paged.total / paged.pageSize)),
      results: paged.results,
      fetchedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.delete("/api/predictions/:id", requireAuth, (req, res) => {
    const id = String(req.params.id ?? "");
    if (!id || id.length > 100) {
      res.status(400).json({ error: "Invalid record identifier." });
      return;
    }
    const softDeleted = softDeletePredictionById(id, req.authUser.id);
    if (!softDeleted) {
      res.status(404).json({ error: "Prediction record not found." });
      return;
    }
    res.json({ ok: true, deletedId: id, recoverable: true });
  });
  app.post("/api/predictions/:id/restore", requireAuth, (req, res) => {
    const id = String(req.params.id ?? "");
    const restored = restorePredictionById(id, req.authUser.id);
    if (!restored) {
      res.status(404).json({ error: "Deleted prediction record not found." });
      return;
    }
    res.json({ ok: true, restoredRecord: restored });
  });
  app.get("/api/predictions/export", requireAuth, (req, res) => {
    const paged = listPredictionsByUser(req.authUser.id, { page: 1, pageSize: 5e3 });
    const header = [
      "id",
      "created_at",
      "dataset_name",
      "model_name",
      "features",
      "values",
      "predicted_class",
      "confidence",
      "consensus",
      "note"
    ].join(",");
    const rows = paged.results.map(
      (r) => [
        r.id,
        r.createdAt,
        r.datasetName,
        r.modelName,
        r.featureLabels.join(" | "),
        r.values.join(" | "),
        r.predictedLabel,
        `${(r.confidence * 100).toFixed(2)}%`,
        r.consensusAgreement,
        r.note
      ].map(sanitizeCsvCell).join(",")
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="petalid-predictions.csv"');
    res.send([header, ...rows].join("\n"));
  });
  app.get("/api/django-blueprint", (_req, res) => {
    const baseDir = path2.resolve(process.cwd(), "django_backend");
    const files = DJANGO_BLUEPRINT_FILES.flatMap((relPath) => {
      const resolved = path2.resolve(baseDir, relPath);
      if (!resolved.startsWith(baseDir + path2.sep) || !fs2.existsSync(resolved)) {
        return [];
      }
      return [{ path: relPath, content: fs2.readFileSync(resolved, "utf8") }];
    });
    res.json({
      framework: "Django 5 + Django REST Framework + SimpleJWT + scikit-learn",
      files
    });
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });
  if (!IS_VERCEL && !IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else if (!IS_VERCEL) {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distDir, { dotfiles: "deny" }));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  app.use((err, _req, res, _next) => {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    logStructured("server_error", { status, message: err.message.slice(0, 120) });
    res.status(status).json({
      error: status === 413 ? "The uploaded request payload is too large (limit: 2 MB)." : status === 400 ? "Malformed JSON request." : "An unexpected error occurred on the server. Please try again."
    });
  });
  if (!IS_VERCEL) {
    app.listen(PORT, "0.0.0.0", () => {
      logStructured("server_started", { port: PORT, env: IS_PROD ? "production" : "development" });
    });
  }
  return app;
}
if (!IS_VERCEL) {
  createApp().catch((err) => {
    console.error("Failed to start PetalID server:", err);
    process.exit(1);
  });
}
export {
  createApp
};
