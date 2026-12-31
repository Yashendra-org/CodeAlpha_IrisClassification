import { useState } from 'react';
import { ArrowRight, RefreshCw, X } from 'lucide-react';
import type { AppTab, DatasetCatalogItem, ModelsPayload, PublicUser, SpeciesName } from '../types';
import { ConfusionMatrix } from './ConfusionMatrix';
import { CvIntervalPlot } from './CvIntervalPlot';
import { SPECIES_META, SpecimenPlate } from './SpecimenPlate';

interface OverviewViewProps {
  models: ModelsPayload | null;
  datasets: DatasetCatalogItem[];
  activeDatasetId: string;
  user: PublicUser | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectDataset: (id: string) => void;
  onNavigate: (tab: AppTab) => void;
}

export function OverviewView({
  models,
  datasets,
  activeDatasetId,
  user,
  loading,
  error,
  onRetry,
  onSelectDataset,
  onNavigate,
}: OverviewViewProps) {
  const [sourceMode, setSourceMode] = useState<'sklearn' | 'live'>('sklearn');
  const [checklistDismissed, setChecklistDismissed] = useState(false);

  if (error && !models) {
    return (
      <div className="py-16">
        <div className="mx-auto max-w-md rounded-xl border border-[#E2E8F0] bg-white p-8 text-center">
          <h2 className="text-lg font-semibold text-[#0F172A]">Could not load model benchmarks</h2>
          <p className="mt-2 text-sm text-[#475569]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#115E59]"
          >
            <RefreshCw className="h-4 w-4" />
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (loading || !models) {
    return (
      <div className="space-y-8 py-10">
        <div className="h-12 w-2/3 animate-pulse rounded-lg bg-[#E2E8F0]/70" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-[#E2E8F0]/60" />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-xl bg-[#E2E8F0]/50" />
      </div>
    );
  }

  const ref = models.sklearnReference;
  const hasSklearnRef = Boolean(ref);
  const effectiveSource = hasSklearnRef ? sourceMode : 'live';
  const isSklearn = effectiveSource === 'sklearn' && ref !== null;

  const activeLiveSelected =
    models.liveBenchmarks.find((m) => m.selected) ?? models.liveBenchmarks[0];
  const cvRows = isSklearn ? ref.models : models.liveBenchmarks;
  const activeMatrix = isSklearn ? ref.confusionMatrix : activeLiveSelected.confusionMatrix;
  const activeModelName = isSklearn ? ref.selectedModelName : activeLiveSelected.name;
  const activeCvMean = isSklearn ? ref.models[0].cvMean : activeLiveSelected.cvMean;
  const activeCvStd = isSklearn ? ref.models[0].cvStd : activeLiveSelected.cvStd;
  const activeTestAcc = isSklearn ? ref.testAccuracy : activeLiveSelected.testAccuracy;
  const activeCorrectCount = isSklearn ? ref.correctCount : activeLiveSelected.correctCount;
  const activeTotalTest = isSklearn ? ref.totalTest : activeLiveSelected.totalTest;

  const spreadPts = (
    (Math.max(...cvRows.map((r) => r.cvMean)) - Math.min(...cvRows.map((r) => r.cvMean))) *
    100
  ).toFixed(1);

  const showOnboarding =
    user && !checklistDismissed && user.predictionCount === 0 && user.customDatasetCount === 0;

  return (
    <div className="space-y-12 pb-16">
      {/* First-Time User 3-step Activation Card (dismissible) */}
      {showOnboarding && (
        <section className="mt-6 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Welcome, {user.fullName}
              </h2>
              <p className="mt-0.5 text-xs text-[#334155]">
                Complete these three steps to run your first experiment or upload your own CSV.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setChecklistDismissed(true)}
              aria-label="Dismiss quick start guide"
              className="rounded p-1 text-[#64748B] hover:text-[#0F172A]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-[#99F6E4] bg-white p-3.5 text-xs">
              <div className="font-semibold text-[#0F766E]">1. Account created</div>
              <p className="mt-0.5 text-[#475569]">Private history and CSV datasets unlocked.</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('classifier')}
              className="rounded-lg border border-[#CBD5E1] bg-white p-3.5 text-left text-xs transition-colors hover:border-[#0F766E]"
            >
              <div className="font-semibold text-[#0F172A]">2. Classify a specimen →</div>
              <p className="mt-0.5 text-[#475569]">Save your first prediction to history.</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('datasets')}
              className="rounded-lg border border-[#CBD5E1] bg-white p-3.5 text-left text-xs transition-colors hover:border-[#0F766E]"
            >
              <div className="font-semibold text-[#0F172A]">3. Upload custom CSV →</div>
              <p className="mt-0.5 text-[#475569]">Train all 4 models on your own dataset.</p>
            </button>
          </div>
        </section>
      )}

      {/* Hero section */}
      <section className="border-b border-[#E2E8F0] pt-6 pb-10 lg:pt-10 lg:pb-12">
        <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#475569]">
              <span>
                {models.datasetName} · Seed {models.seed}
              </span>
              {models.fetchedAt && (
                <span className="font-mono text-[11px] text-[#64748B]">
                  · Updated {new Date(models.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 text-[#0F766E] hover:underline"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </button>
            </div>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl lg:text-[2.65rem] lg:leading-[1.12]">
              Empirical species classification with zero-leakage validation
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[#475569]">
              {models.description} Four pipelines benchmarked through stratified cross-validation
              on {models.trainCount} training rows before a single evaluation on {models.testCount}{' '}
              held-out rows.
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-start gap-3 sm:flex-row sm:items-center">
            {datasets.length > 1 && (
              <select
                aria-label="Active dataset"
                value={activeDatasetId}
                onChange={(e) => onSelectDataset(e.target.value)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 text-xs font-medium text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
              >
                {datasets.map((ds) => (
                  <option key={ds.id} value={ds.id}>
                    {ds.name} ({ds.rowCount})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => onNavigate('classifier')}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#115E59]"
            >
              Open classifier
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('datasets')}
              className="whitespace-nowrap border-b border-transparent py-1 text-sm font-medium text-[#334155] transition-colors hover:border-[#0F172A] hover:text-[#0F172A]"
            >
              Add dataset
            </button>
          </div>
        </div>

        {/* 4-column empirical KPI strip */}
        <div className="mt-10 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#E2E8F0] sm:grid-cols-2 lg:grid-cols-4">
          <div className="bg-white p-5">
            <div className="text-xs font-medium text-[#64748B]">Selected pipeline</div>
            <div className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#0F172A]">
              {activeModelName}
            </div>
            <div className="mt-1 text-xs text-[#64748B]">Highest CV mean accuracy</div>
          </div>

          <div className="bg-white p-5">
            <div className="text-xs font-medium text-[#64748B]">CV accuracy (5-fold)</div>
            <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F172A]">
              {activeCvMean.toFixed(3)}
              <span className="ml-1.5 text-xs font-normal text-[#64748B]">
                ± {activeCvStd.toFixed(3)}
              </span>
            </div>
            <div className="mt-1 text-xs text-[#64748B]">
              {spreadPts} pt spread across 4 models
            </div>
          </div>

          <div className="bg-white p-5">
            <div className="text-xs font-medium text-[#64748B]">Holdout test accuracy</div>
            <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F766E]">
              {activeTestAcc.toFixed(3)}
              <span className="ml-1.5 text-xs font-normal text-[#64748B]">
                ({activeCorrectCount} / {activeTotalTest})
              </span>
            </div>
            <div className="mt-1 text-xs text-[#64748B]">Evaluated once after selection</div>
          </div>

          <div className="bg-white p-5">
            <div className="text-xs font-medium text-[#64748B]">Dataset partition</div>
            <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F172A]">
              {models.totalCount}
              <span className="ml-1.5 text-xs font-normal text-[#64748B]">rows</span>
            </div>
            <div className="mt-1 text-xs text-[#64748B]">
              {models.trainCount} train · {models.testCount} test · {models.classLabels.length} classes
            </div>
          </div>
        </div>
      </section>

      {/* Benchmark Comparison + Confusion Matrix */}
      <section className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#0F172A]">
              Model comparison & error analysis
            </h2>
            <p className="mt-1 text-sm text-[#475569]">
              {hasSklearnRef
                ? 'Compare verified scikit-learn reference scores from main.py against live server-side computation.'
                : `Live stratified cross-validation results computed for "${models.datasetName}".`}
            </p>
          </div>

          {hasSklearnRef && (
            <div className="flex shrink-0 items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
              <button
                type="button"
                onClick={() => setSourceMode('sklearn')}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  sourceMode === 'sklearn'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                scikit-learn reference
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('live')}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  sourceMode === 'live'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Live API pipeline
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 lg:col-span-7">
            <div className="mb-4 flex items-baseline justify-between gap-4">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Cross-validation accuracy intervals
              </h3>
              <span className="font-mono text-[11px] text-[#64748B]">
                {isSklearn ? 'Python · scikit-learn' : 'TypeScript · live server'}
              </span>
            </div>
            <CvIntervalPlot
              rows={cvRows}
              caption="Stratified cross-validation accuracy with standard deviation intervals"
            />
            <p className="mt-4 border-t border-[#F1F5F9] pt-4 text-xs leading-relaxed text-[#475569]">
              The shaded band spans {spreadPts} percentage points across all four candidate means.
              Model rankings should be weighed alongside fold variance rather than point estimates
              alone.
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 lg:col-span-5">
            <h3 className="mb-1 text-sm font-semibold text-[#0F172A]">Holdout confusion matrix</h3>
            <ConfusionMatrix
              matrix={activeMatrix}
              labels={models.classLabels}
              modelName={activeModelName}
            />
            <div className="mt-4 border-t border-[#F1F5F9] pt-4 text-xs leading-relaxed text-[#475569]">
              {isSklearn && ref ? (
                <p>
                  <strong className="font-medium text-[#0F172A]">Single test error:</strong>{' '}
                  {ref.singleErrorNote}
                </p>
              ) : (
                <p>
                  <strong className="font-medium text-[#0F172A]">Holdout errors:</strong>{' '}
                  {models.misclassifiedTestSamples.length === 0
                    ? `All ${activeTotalTest} holdout samples classified correctly.`
                    : `${models.misclassifiedTestSamples.length} of ${activeTotalTest} misclassified (e.g., #${models.misclassifiedTestSamples[0].sample.id}: true ${models.misclassifiedTestSamples[0].sample.label} predicted as ${models.misclassifiedTestSamples[0].predictedLabel}).`}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          <div className="border-b border-[#E2E8F0] px-6 py-4">
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Pipeline specifications & accuracy summary
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                  <th className="px-6 py-3">Model</th>
                  <th className="px-4 py-3">Pipeline</th>
                  <th className="px-4 py-3 text-right">CV mean ± SD</th>
                  <th className="px-4 py-3 text-right">Test accuracy</th>
                  <th className="px-6 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {models.liveBenchmarks.map((live) => {
                  const refRow = ref?.models.find((r) => r.id === live.id);
                  const displayed = isSklearn && refRow ? refRow : live;
                  const displayedTest =
                    isSklearn && ref
                      ? live.id === ref.selectedModelId
                        ? ref.testAccuracy.toFixed(3)
                        : 'Not selected'
                      : live.testAccuracy.toFixed(3);

                  return (
                    <tr key={live.id} className="transition-colors hover:bg-[#F8FAFC]">
                      <td className="px-6 py-3.5 font-medium text-[#0F172A]">{live.name}</td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#475569]">
                        {live.pipeline}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#0F172A]">
                        {displayed.cvMean.toFixed(3)} ± {displayed.cvStd.toFixed(3)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#475569]">
                        {displayedTest}
                      </td>
                      <td className="px-6 py-3.5 text-right text-xs font-medium">
                        {displayed.selected ? (
                          <span className="text-[#0F766E]">Selected</span>
                        ) : (
                          <span className="text-[#64748B]">Evaluated</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Botanical plates strictly when viewing built-in Iris */}
      {models.source === 'builtin' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#0F172A]">
              Reference herbarium specimens
            </h2>
            <p className="mt-1 text-sm text-[#475569]">
              Three balanced target classes comprising 50 measured specimens each across sepal and
              petal dimensions in centimeters.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {(['setosa', 'versicolor', 'virginica'] as SpeciesName[]).map((species) => {
              const meta = SPECIES_META[species];
              return (
                <article
                  key={species}
                  className="flex h-full flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white"
                >
                  <SpecimenPlate species={species} />
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-base font-semibold italic text-[#0F172A]">
                        {meta.binomial}
                      </h3>
                      <span className="font-mono text-[11px] tabular-nums text-[#64748B]">
                        n = 50
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#64748B]">{meta.commonName}</p>
                    <p className="mt-3 text-sm leading-relaxed text-[#475569]">
                      {meta.morphology}
                    </p>
                    <div className="mt-auto border-t border-[#F1F5F9] pt-3.5 font-mono text-[11px] tabular-nums text-[#334155]">
                      {meta.petalRange}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Methodological Rationale */}
      <section className="border-t border-[#E2E8F0] pt-10">
        <h2 className="text-xl font-semibold tracking-tight text-[#0F172A]">
          Methodological notes
        </h2>
        <div className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">01. Why select on CV?</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#475569]">
              Choosing the highest stratified cross-validation mean avoids overfitting model
              selection to the small holdout split. When scores sit within ~2 points, prefer simple
              interpretability over exaggerated claims.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">02. Why use a pipeline?</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#475569]">
              Placing <span className="font-mono text-xs">StandardScaler</span> inside each fold
              guarantees mean and variance are computed solely on training partitions, eliminating
              validation leakage.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">03. Why test only once?</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#475569]">
              Once a model is chosen using test accuracy, that metric stops representing an honest
              unbiased estimate on unseen future samples.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
