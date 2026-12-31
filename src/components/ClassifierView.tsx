import { useEffect, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { api, ApiError, createIdempotencyKey } from '../api';
import {
  getClassColor,
  type DatasetCatalogItem,
  type DatasetPayload,
  type ModelId,
  type PredictionResult,
  type PublicUser,
  type SpeciesName,
} from '../types';
import { FeatureScatterPlot } from './FeatureScatterPlot';
import { SPECIES_META, SpecimenPlate } from './SpecimenPlate';

interface ClassifierViewProps {
  dataset: DatasetPayload | null;
  datasets: DatasetCatalogItem[];
  activeDatasetId: string;
  user: PublicUser | null;
  onSelectDataset: (id: string) => void;
  onRequireAuth: (reason?: string, sessionExpired?: boolean) => void;
  onSavedRecord: () => void;
  onNotify: (msg: string, detail?: string, kind?: 'success' | 'error' | 'info') => void;
  onDirtyChange: (dirty: boolean) => void;
}

const IRIS_PRESETS: { label: string; values: number[]; note: string }[] = [
  { label: 'Typical setosa', values: [5.0, 3.4, 1.5, 0.2], note: 'Representative Iris setosa sample' },
  { label: 'Typical versicolor', values: [6.0, 2.8, 4.3, 1.3], note: 'Representative Iris versicolor sample' },
  { label: 'Typical virginica', values: [6.7, 3.1, 5.6, 2.1], note: 'Representative Iris virginica sample' },
  { label: 'Boundary case', values: [6.0, 2.7, 5.1, 1.6], note: 'Versicolor near virginica boundary' },
];

const MODEL_OPTIONS: { id: ModelId; label: string; detail: string }[] = [
  { id: 'svm_rbf', label: 'SVM (RBF)', detail: 'StandardScaler + RBF kernel SVC' },
  { id: 'logistic_regression', label: 'Logistic Regression', detail: 'StandardScaler + Multinomial L2' },
  { id: 'knn_5', label: 'KNN (k=5)', detail: 'StandardScaler + Euclidean 5-NN' },
  { id: 'random_forest', label: 'Random Forest', detail: 'Gini decision-tree ensemble' },
];

function isSpeciesName(label: string): label is SpeciesName {
  return label === 'setosa' || label === 'versicolor' || label === 'virginica';
}

export function ClassifierView({
  dataset,
  datasets,
  activeDatasetId,
  user,
  onSelectDataset,
  onRequireAuth,
  onSavedRecord,
  onNotify,
  onDirtyChange,
}: ClassifierViewProps) {
  const [values, setValues] = useState<number[]>([6.0, 2.8, 4.3, 1.3]);
  const [modelId, setModelId] = useState<ModelId>('svm_rbf');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dataset) return;
    setValues(
      dataset.featureSpecs.map((f) => Number(f.mean.toFixed(2))),
    );
    setResult(null);
  }, [dataset?.id]);

  useEffect(() => {
    onDirtyChange(note.trim().length > 0);
    return () => onDirtyChange(false);
  }, [note, onDirtyChange]);

  useEffect(() => {
    if (!dataset || values.length !== dataset.featureSpecs.length) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPredicting(true);
      setError(null);
      try {
        const res = await api.predict({
          datasetId: dataset.id,
          values,
          modelId,
          save: false,
        });
        if (!cancelled) setResult(res.prediction);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Classification failed.');
        }
      } finally {
        if (!cancelled) setPredicting(false);
      }
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dataset, values, modelId]);

  const handleValueChange = (idx: number, raw: number) => {
    if (!Number.isFinite(raw)) return;
    setValues((prev) => prev.map((v, i) => (i === idx ? Number(raw.toFixed(3)) : v)));
  };

  const handleSave = async () => {
    if (!dataset || saving) return;
    if (!user) {
      onRequireAuth('Sign in to save this classification under your private research log.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await api.predict({
        datasetId: dataset.id,
        values,
        modelId,
        note,
        save: true,
        idempotencyKey: createIdempotencyKey(),
      });
      setNote('');
      onDirtyChange(false);
      onSavedRecord();
      const shortId = res.savedRecord?.id.slice(0, 8) ?? '';
      onNotify(
        `Saved ${res.prediction.predictedLabel} classification`,
        `${res.prediction.modelName} · ${(res.prediction.confidence * 100).toFixed(1)}% · Ref ${shortId}`,
        'success',
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(
          'Your session expired. Sign in again to save — your measurements and note are preserved.',
          true,
        );
      } else {
        setError(err instanceof ApiError ? err.message : 'Unable to save prediction.');
      }
    } finally {
      setSaving(false);
    }
  };

  if (!dataset) {
    return (
      <div className="space-y-6 py-10">
        <div className="h-10 w-1/2 animate-pulse rounded-lg bg-[#E2E8F0]/70" />
        <div className="h-96 animate-pulse rounded-xl bg-[#E2E8F0]/50" />
      </div>
    );
  }

  const isBuiltinIris = dataset.source === 'builtin';
  const predictedLabel = result?.predictedLabel ?? dataset.classLabels[0];
  const matchedIrisMeta =
    isBuiltinIris && isSpeciesName(predictedLabel) ? SPECIES_META[predictedLabel] : null;
  const accentHex = getClassColor(predictedLabel, dataset.classLabels);
  const agreedCount = result
    ? result.consensus.filter((c) => c.predictedLabel === result.predictedLabel).length
    : 0;

  return (
    <div className="space-y-8 pb-16 pt-6 lg:pt-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E2E8F0] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] sm:text-3xl">
            Interactive classifier
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#475569]">
            Adjust measurements for <span className="font-medium text-[#0F172A]">{dataset.name}</span>{' '}
            to inspect live predictions, probabilities, and nearest training neighbors.
          </p>
        </div>

        {datasets.length > 1 && (
          <label className="flex shrink-0 items-center gap-2 text-xs text-[#475569]">
            <span>Dataset</span>
            <select
              value={activeDatasetId}
              onChange={(e) => onSelectDataset(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
            >
              {datasets.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name} ({ds.rowCount})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        {/* Parameter Column */}
        <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0F172A]">Input features</h2>
            <button
              type="button"
              onClick={() => {
                setValues(dataset.featureSpecs.map((f) => Number(f.mean.toFixed(2))));
                setModelId('svm_rbf');
                setNote('');
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-[#64748B] hover:text-[#0F172A]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset means
            </button>
          </div>

          {isBuiltinIris && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              {IRIS_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setValues(preset.values);
                    setNote(preset.note);
                  }}
                  className="truncate rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-left text-xs font-medium text-[#334155] transition-colors hover:border-[#0F766E]/40 hover:bg-white hover:text-[#0F172A]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          <div className="mt-6 space-y-5">
            {dataset.featureSpecs.map((spec, idx) => (
              <div key={spec.key}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <label
                    htmlFor={`feat-input-${spec.key}`}
                    className="truncate text-xs font-medium text-[#334155]"
                    title={spec.label}
                  >
                    {spec.label}
                  </label>
                  <input
                    id={`feat-input-${spec.key}`}
                    type="number"
                    min={spec.min}
                    max={spec.max}
                    step={spec.step}
                    value={values[idx] ?? spec.mean}
                    onChange={(e) => handleValueChange(idx, parseFloat(e.target.value))}
                    className="w-20 rounded-md border border-[#CBD5E1] bg-white px-2 py-1 text-right font-mono text-xs tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <input
                  type="range"
                  aria-label={`${spec.label} slider`}
                  min={spec.min}
                  max={spec.max}
                  step={spec.step}
                  value={values[idx] ?? spec.mean}
                  onChange={(e) => handleValueChange(idx, parseFloat(e.target.value))}
                  className="petal-slider"
                />
                <div className="mt-1 flex justify-between font-mono text-[10px] tabular-nums text-[#94A3B8]">
                  <span>{spec.min}</span>
                  <span>{spec.max}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 border-t border-[#F1F5F9] pt-5">
            <label htmlFor="model-select" className="block text-xs font-medium text-[#334155]">
              Active classifier pipeline
            </label>
            <select
              id="model-select"
              value={modelId}
              onChange={(e) => setModelId(e.target.value as ModelId)}
              className="mt-2 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
            >
              {MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-[#64748B]">
              {MODEL_OPTIONS.find((m) => m.id === modelId)?.detail}
            </p>
          </div>

          <div className="mt-5">
            <label htmlFor="sample-note" className="block text-xs font-medium text-[#334155]">
              Research note (optional)
            </label>
            <textarea
              id="sample-note"
              rows={2}
              maxLength={240}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Field collection ID or observation..."
              className="mt-1.5 w-full resize-none rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
            >
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !result}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving
              ? 'Saving prediction…'
              : user
              ? 'Save prediction to history'
              : 'Sign in to save prediction'}
          </button>
        </section>

        {/* Analysis Stage */}
        <section className="space-y-6 lg:col-span-8">
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <div
              className={`grid grid-cols-1 items-stretch ${
                isBuiltinIris ? 'md:grid-cols-12' : ''
              }`}
            >
              {isBuiltinIris && (
                <div className="md:col-span-5">
                  {matchedIrisMeta ? (
                    <SpecimenPlate species={predictedLabel as SpeciesName} compact />
                  ) : (
                    <div className="aspect-[4/3] w-full animate-pulse bg-[#F1F5F9]" />
                  )}
                </div>
              )}

              <div className={`flex flex-col justify-between p-6 ${isBuiltinIris ? 'md:col-span-7' : ''}`}>
                <div>
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-xs font-medium text-[#64748B]">
                      Predicted class · {result?.modelName ?? 'Calculating…'}
                    </span>
                    <span className="font-mono text-[11px] text-[#64748B]">
                      {predicting ? 'Updating…' : `${agreedCount} / 4 models agree`}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-baseline gap-3">
                    <h2
                      className={`text-3xl font-semibold tracking-tight text-[#0F172A] ${
                        isBuiltinIris ? 'italic' : 'capitalize'
                      }`}
                    >
                      {matchedIrisMeta?.binomial ?? predictedLabel}
                    </h2>
                    {result && (
                      <span
                        className="font-mono text-lg font-semibold tabular-nums"
                        style={{ color: accentHex }}
                      >
                        {(result.confidence * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#64748B]">
                    {matchedIrisMeta?.commonName ?? `Dataset: ${dataset.name}`}
                  </p>
                </div>

                <div className="mt-6 space-y-3 border-t border-[#F1F5F9] pt-5">
                  {dataset.classLabels.map((label) => {
                    const prob = result?.probabilities[label] ?? 0;
                    const color = getClassColor(label, dataset.classLabels);
                    return (
                      <div key={label}>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <span className="font-medium capitalize text-[#334155]">{label}</span>
                          <span className="font-mono tabular-nums text-[#0F172A]">
                            {(prob * 100).toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                          <div
                            className="h-full rounded-full transition-all duration-200 ease-out"
                            style={{
                              width: `${Math.max(1, prob * 100)}%`,
                              backgroundColor: color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Distribution position & nearest neighbors
              </h3>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Live input plotted against all {dataset.totalCount} records from the stratified
                80/20 split.
              </p>
            </div>
            <FeatureScatterPlot
              samples={dataset.samples}
              featureSpecs={dataset.featureSpecs}
              classLabels={dataset.classLabels}
              queryValues={values}
              nearestNeighbors={result?.nearestNeighbors ?? []}
              showNeighbors
            />
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#0F172A]">Cross-model consensus</h3>
              <div className="mt-3 divide-y divide-[#F1F5F9]">
                {(result?.consensus ?? []).map((item) => (
                  <div
                    key={item.modelId}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <span
                      className={
                        item.modelId === modelId
                          ? 'font-semibold text-[#0F172A]'
                          : 'text-[#475569]'
                      }
                    >
                      {item.modelName}
                    </span>
                    <div className="flex items-center gap-3">
                      <span
                        className="font-medium capitalize"
                        style={{ color: getClassColor(item.predictedLabel, dataset.classLabels) }}
                      >
                        {item.predictedLabel}
                      </span>
                      <span className="w-12 text-right font-mono tabular-nums text-[#475569]">
                        {(item.confidence * 100).toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#0F172A]">Training-fold z-scores</h3>
              <p className="mt-0.5 text-[11px] text-[#64748B]">
                Standard deviations from the {dataset.trainCount}-row training mean.
              </p>
              <div className="mt-3 divide-y divide-[#F1F5F9]">
                {dataset.featureSpecs.map((spec) => {
                  const z = result?.zScores[spec.key] ?? 0;
                  return (
                    <div
                      key={spec.key}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <span className="truncate text-[#475569]">{spec.label}</span>
                      <div className="flex shrink-0 items-center gap-3 font-mono tabular-nums">
                        <span className="text-[11px] text-[#94A3B8]">
                          μ={spec.mean.toFixed(2)} σ={spec.std.toFixed(2)}
                        </span>
                        <span className="w-14 text-right font-medium text-[#0F172A]">
                          {z >= 0 ? `+${z.toFixed(2)}` : z.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
