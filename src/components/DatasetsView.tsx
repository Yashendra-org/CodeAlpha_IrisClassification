import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Loader2,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { api, ApiError, createIdempotencyKey, postJsonWithProgress } from '../api';
import type {
  AppTab,
  CsvPreviewResponse,
  CsvValidationResponse,
  DatasetCatalogItem,
  PublicUser,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface DatasetsViewProps {
  datasets: DatasetCatalogItem[];
  activeDatasetId: string;
  user: PublicUser | null;
  loading: boolean;
  onSelectDataset: (id: string) => void;
  onDatasetsChanged: (selectId?: string) => Promise<void>;
  onNavigate: (tab: AppTab) => void;
  onRequireAuth: (reason?: string) => void;
  onNotify: (msg: string, detail?: string, kind?: 'success' | 'error' | 'info') => void;
  onDirtyChange: (dirty: boolean) => void;
}

const MAX_BYTES = 2 * 1024 * 1024;

export function DatasetsView({
  datasets,
  activeDatasetId,
  user,
  loading,
  onSelectDataset,
  onDatasetsChanged,
  onNavigate,
  onRequireAuth,
  onNotify,
  onDirtyChange,
}: DatasetsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelUploadRef = useRef<(() => void) | null>(null);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [dragging, setDragging] = useState(false);

  // Step 1 state
  const [fileName, setFileName] = useState('custom_dataset.csv');
  const [fileSizeBytes, setFileSizeBytes] = useState(0);
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState<CsvPreviewResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelledMsg, setCancelledMsg] = useState<string | null>(null);

  // Step 2 state
  const [featureIndices, setFeatureIndices] = useState<number[]>([]);
  const [targetIndex, setTargetIndex] = useState<number>(0);
  const [validation, setValidation] = useState<CsvValidationResponse | null>(null);
  const [validating, setValidating] = useState(false);

  // Step 3 state (name & upload progress)
  const [datasetName, setDatasetName] = useState('');
  const [datasetDesc, setDatasetDesc] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadLoaded, setUploadLoaded] = useState(0);
  const [uploadTotal, setUploadTotal] = useState(0);
  const [createdDataset, setCreatedDataset] = useState<DatasetCatalogItem | null>(null);

  // Delete confirmation dialog state
  const [datasetToDelete, setDatasetToDelete] = useState<DatasetCatalogItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const isDirty = step < 4 && (csvText.trim().length > 0 || datasetName.trim().length > 0);
    onDirtyChange(isDirty);
  }, [csvText, datasetName, step, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange(false);
      cancelUploadRef.current?.();
    };
  }, [onDirtyChange]);

  const handleLoadCsv = async (text: string, name: string) => {
    setError(null);
    setCancelledMsg(null);
    if (!name.toLowerCase().endsWith('.csv')) {
      setError('Only .csv files are accepted. Please select a comma-separated values file.');
      return;
    }
    const bytes = new Blob([text]).size;
    if (bytes === 0) {
      setError('The selected file is empty.');
      return;
    }
    if (bytes > MAX_BYTES) {
      setError(`File size (${(bytes / (1024 * 1024)).toFixed(2)} MB) exceeds the 2.0 MB limit.`);
      return;
    }

    setPreviewing(true);
    setFileName(name);
    setFileSizeBytes(bytes);
    setCsvText(text);
    try {
      const res = await api.previewCsv(text, name);
      setPreview(res);
      setFeatureIndices(res.suggestedFeatureIndices);
      setTargetIndex(res.suggestedTargetIndex);
      if (!datasetName.trim()) {
        setDatasetName(
          name
            .replace(/\.csv$/i, '')
            .replace(/[_-]+/g, ' ')
            .replace(/\b\w/g, (m) => m.toUpperCase())
            .slice(0, 60),
        );
      }
      setValidation(null);
      setStep(2);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to parse CSV file.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => handleLoadCsv(String(reader.result ?? ''), file.name);
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => handleLoadCsv(String(reader.result ?? ''), file.name);
    reader.readAsText(file);
  };

  const toggleFeatureIndex = (idx: number) => {
    if (idx === targetIndex) return;
    setValidation(null);
    setFeatureIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b),
    );
  };

  const handleValidateAndAdvance = async () => {
    setError(null);
    setValidating(true);
    try {
      const res = await api.validateCsv({ csvText, featureIndices, targetIndex });
      setValidation(res);
      if (!res.ok) {
        setError(res.error || 'Please adjust the selected columns and try again.');
        return;
      }
      setStep(3);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Validation request failed.');
    } finally {
      setValidating(false);
    }
  };

  const handleTrainAndSave = async () => {
    if (!user) {
      onRequireAuth('Sign in to train and save your custom dataset privately under your account.');
      return;
    }
    if (datasetName.trim().length < 2) {
      setError('Enter a descriptive dataset name (at least 2 characters).');
      return;
    }

    setError(null);
    setCancelledMsg(null);
    setUploading(true);
    setUploadPercent(0);
    setUploadLoaded(0);
    setUploadTotal(fileSizeBytes || csvText.length);

    const { promise, cancel } = postJsonWithProgress<{
      dataset: DatasetCatalogItem;
      validationSummary: { validCount: number; skippedCount: number };
    }>(
      '/api/datasets',
      {
        name: datasetName.trim(),
        description: datasetDesc.trim(),
        csvText,
        featureIndices,
        targetIndex,
      },
      (pct, loaded, total) => {
        setUploadPercent(pct);
        setUploadLoaded(loaded);
        setUploadTotal(total);
      },
      createIdempotencyKey(),
    );

    cancelUploadRef.current = cancel;

    try {
      const res = await promise;
      setCreatedDataset(res.dataset);
      setStep(4);
      onDirtyChange(false);
      await onDatasetsChanged(res.dataset.id);
      onNotify(
        `Trained "${res.dataset.name}"`,
        `${res.validationSummary.validCount} valid rows · CV ${(res.dataset.cvMean * 100).toFixed(1)}%`,
        'success',
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CANCELLED') {
        setCancelledMsg('Upload cancelled cleanly. No dataset or model changes were saved.');
      } else if (err instanceof ApiError && err.status === 401) {
        onRequireAuth('Your session expired. Sign in again to save this dataset — your column mapping is preserved.');
      } else {
        setError(err instanceof ApiError ? err.message : 'Unable to train custom dataset.');
      }
    } finally {
      cancelUploadRef.current = null;
      setUploading(false);
    }
  };

  const resetWizard = () => {
    setStep(1);
    setCsvText('');
    setFileName('custom_dataset.csv');
    setFileSizeBytes(0);
    setPreview(null);
    setFeatureIndices([]);
    setTargetIndex(0);
    setValidation(null);
    setDatasetName('');
    setDatasetDesc('');
    setError(null);
    setCancelledMsg(null);
    setCreatedDataset(null);
    onDirtyChange(false);
  };

  const handleConfirmDelete = async () => {
    if (!datasetToDelete) return;
    setDeleting(true);
    try {
      await api.deleteDataset(datasetToDelete.id);
      const deletedName = datasetToDelete.name;
      setDatasetToDelete(null);
      await onDatasetsChanged(activeDatasetId === datasetToDelete.id ? 'builtin-iris' : undefined);
      onNotify(`Deleted "${deletedName}"`, 'All associated records removed cleanly.', 'info');
    } catch (err) {
      onNotify(
        'Could not delete dataset',
        err instanceof ApiError ? err.message : 'Please try again.',
        'error',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-10 pb-16 pt-6 lg:pt-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E2E8F0] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] sm:text-3xl">
            Dataset studio
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#475569]">
            Upload your own tabular CSV dataset to run zero-leakage stratified cross-validation
            across SVM (RBF), Logistic Regression, KNN (k=5), and Random Forest.
          </p>
        </div>
        <a
          href="/api/datasets/sample-csv"
          download="iris_sample_template.csv"
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
        >
          <Download className="h-3.5 w-3.5" />
          Download sample CSV
        </a>
      </div>

      {/* Multi-Step Upload & Training Wizard */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#F1F5F9] pb-5">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">
              Add custom dataset (Step {Math.min(step, 3)} of 3)
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {step === 1 && 'Upload a .csv file (max 2 MB) or paste comma-separated rows below.'}
              {step === 2 && 'Select 2–10 numeric feature columns and 1 categorical target column.'}
              {step === 3 && 'Review validation tally, name your dataset, and train all four pipelines.'}
              {step === 4 && 'Training completed. Your custom pipelines are ready to inspect and classify.'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className={`h-1.5 w-10 rounded-full transition-colors ${
                  step >= n ? 'bg-[#0F766E]' : 'bg-[#E2E8F0]'
                }`}
                aria-hidden="true"
              />
            ))}
          </div>
        </div>

        {/* Error & Cancelled Banners */}
        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {cancelledMsg && (
          <div
            role="status"
            className="mt-5 flex items-center justify-between gap-4 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-xs text-[#334155]"
          >
            <div className="flex items-center gap-2">
              <XCircle className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
              <span>{cancelledMsg}</span>
            </div>
            <button
              type="button"
              onClick={handleTrainAndSave}
              className="whitespace-nowrap font-medium text-[#0F766E] hover:underline"
            >
              Restart upload
            </button>
          </div>
        )}

        {/* STEP 1: Upload or Paste CSV */}
        {step === 1 && (
          <div className="mt-6 space-y-5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
                dragging
                  ? 'border-[#0F766E] bg-[#F0FDFA]'
                  : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#94A3B8]'
              }`}
            >
              <Upload className="mx-auto h-7 w-7 text-[#64748B]" aria-hidden="true" />
              <h3 className="mt-3 text-sm font-semibold text-[#0F172A]">
                Drop your CSV file here
              </h3>
              <p className="mt-1 text-xs text-[#64748B]">
                Header row required · 2–10 numeric features · 2–6 classes · max 2 MB / 2,000 rows
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileInput}
                className="hidden"
              />
              <button
                type="button"
                disabled={previewing}
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115E59] disabled:opacity-60"
              >
                {previewing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {previewing ? 'Reading CSV…' : 'Browse CSV file'}
              </button>
            </div>

            <div>
              <label htmlFor="csv-paste-area" className="block text-xs font-medium text-[#334155]">
                Or paste CSV data directly
              </label>
              <textarea
                id="csv-paste-area"
                rows={5}
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  setError(null);
                }}
                placeholder={`length,width,weight,label\n5.1,3.5,1.4,type_a\n6.4,3.2,4.5,type_b\n...`}
                className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] bg-white p-3 font-mono text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
              />
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  disabled={!csvText.trim() || previewing}
                  onClick={() => handleLoadCsv(csvText, fileName || 'pasted_dataset.csv')}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Inspect columns
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
              {!csvText.trim() && (
                <p className="mt-1 text-right text-[11px] text-[#64748B]">
                  Upload or paste CSV rows above to enable column inspection.
                </p>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: Column Mapping & Preview */}
        {step === 2 && preview && (
          <div className="mt-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
              <span className="font-mono">
                {preview.fileName} · {preview.rowCount} rows · {(fileSizeBytes / 1024).toFixed(1)} KB
              </span>
              {preview.truncated && (
                <span className="font-medium text-[#92400E]">
                  Capped at first 2,000 rows for fast training.
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold text-[#0F172A]">
                  Feature columns (numeric, select 2–10)
                </h3>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {preview.headers.map((h, i) => {
                    const selected = featureIndices.includes(i);
                    const isTarget = i === targetIndex;
                    return (
                      <button
                        key={`${h}-${i}`}
                        type="button"
                        disabled={isTarget}
                        onClick={() => toggleFeatureIndex(i)}
                        className={`rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors ${
                          isTarget
                            ? 'cursor-not-allowed border-[#E2E8F0] bg-[#F1F5F9] text-[#94A3B8] line-through'
                            : selected
                            ? 'border-[#0F766E] bg-[#F0FDFA] font-medium text-[#0F766E]'
                            : 'border-[#CBD5E1] bg-white text-[#475569] hover:border-[#0F766E]/40'
                        }`}
                      >
                        {h}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="target-col-select" className="block text-xs font-semibold text-[#0F172A]">
                  Target class column (2–6 classes)
                </label>
                <select
                  id="target-col-select"
                  value={targetIndex}
                  onChange={(e) => {
                    const nextTarget = Number(e.target.value);
                    setTargetIndex(nextTarget);
                    setFeatureIndices((prev) => prev.filter((i) => i !== nextTarget));
                    setValidation(null);
                  }}
                  className="mt-2.5 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                >
                  {preview.headers.map((h, i) => (
                    <option key={`${h}-${i}`} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[11px] text-[#64748B]">
                  Minimum 6 valid rows per class required for stratified cross-validation.
                </p>
              </div>
            </div>

            {/* Data preview table */}
            <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
              <table className="w-full min-w-[480px] text-left font-mono text-xs">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                  <tr>
                    {preview.headers.map((h, i) => (
                      <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">
                        {h}
                        {i === targetIndex
                          ? ' (target)'
                          : featureIndices.includes(i)
                          ? ' (feature)'
                          : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {preview.previewRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {preview.headers.map((_, cIdx) => (
                        <td key={cIdx} className="whitespace-nowrap px-3 py-2 tabular-nums text-[#334155]">
                          {row[cIdx] || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Partial-success diagnostics if validation ran */}
            {validation && validation.skippedCount > 0 && (
              <div className="rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] p-4 text-xs text-[#92400E]">
                <p className="font-semibold">
                  Partial validation: {validation.validCount} valid rows, {validation.skippedCount}{' '}
                  skipped rows
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  {validation.skippedRows.slice(0, 5).map((item) => (
                    <li key={item.rowNumber}>
                      Row {item.rowNumber}: {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to upload
              </button>
              <button
                type="button"
                disabled={validating || featureIndices.length < 2}
                onClick={handleValidateAndAdvance}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {validating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Validate rows & continue
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Name, Confirm & Real Upload Progress */}
        {step === 3 && validation && (
          <div className="mt-6 space-y-6">
            {/* Partial success tally */}
            <div
              className={`rounded-lg border p-4 text-xs ${
                validation.skippedCount > 0
                  ? 'border-[#F59E0B]/40 bg-[#FFFBEB] text-[#92400E]'
                  : 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span>
                  {validation.validCount} of {validation.totalRows} rows ready for training
                  {validation.skippedCount > 0 ? ` (${validation.skippedCount} skipped)` : ''}
                </span>
                <span className="font-mono">
                  {featureIndices.length} features · {validation.classLabels.length} classes
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px]">
                {validation.classLabels.map((lbl) => (
                  <span key={lbl}>
                    {lbl}: {validation.classCounts[lbl]} rows
                  </span>
                ))}
              </div>
              {validation.skippedRows.length > 0 && (
                <ul className="mt-2.5 list-disc space-y-0.5 border-t border-[#F59E0B]/20 pt-2 pl-4 text-[11px]">
                  {validation.skippedRows.slice(0, 6).map((item) => (
                    <li key={item.rowNumber}>
                      Row {item.rowNumber}: {item.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ds-name-input" className="block text-xs font-medium text-[#334155]">
                  Dataset name
                </label>
                <input
                  id="ds-name-input"
                  type="text"
                  maxLength={80}
                  value={datasetName}
                  onChange={(e) => {
                    setDatasetName(e.target.value);
                    setError(null);
                  }}
                  placeholder="e.g., Palmer Penguins Subset"
                  className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ds-desc-input" className="block text-xs font-medium text-[#334155]">
                  Description (optional)
                </label>
                <input
                  id="ds-desc-input"
                  type="text"
                  maxLength={240}
                  value={datasetDesc}
                  onChange={(e) => setDatasetDesc(e.target.value)}
                  placeholder="Source notes or measurement units"
                  className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>

            {/* Real Upload Byte Progress Bar */}
            {uploading && (
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[#0F172A]">
                  <span>
                    {uploadPercent < 100 ? `Uploading ${fileName}…` : 'Training 4 cross-validated pipelines…'}
                  </span>
                  <span className="font-mono tabular-nums">{uploadPercent}%</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                  <div
                    className="h-full rounded-full bg-[#0F766E] transition-all duration-150"
                    style={{ width: `${uploadPercent}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-[#64748B]">
                  <span className="font-mono tabular-nums">
                    {(uploadLoaded / 1024).toFixed(1)} KB / {(uploadTotal / 1024).toFixed(1)} KB
                  </span>
                  <button
                    type="button"
                    onClick={() => cancelUploadRef.current?.()}
                    className="font-medium text-[#DC2626] hover:underline"
                  >
                    Cancel upload
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to columns
              </button>
              <button
                type="button"
                disabled={uploading || datasetName.trim().length < 2}
                onClick={handleTrainAndSave}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {uploading
                  ? 'Training pipelines…'
                  : user
                  ? 'Train & activate dataset'
                  : 'Sign in to train & save'}
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: Completion State */}
        {step === 4 && createdDataset && (
          <div className="mt-6 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-6 text-center">
            <CheckCircle2 className="mx-auto h-9 w-9 text-[#0F766E]" aria-hidden="true" />
            <h3 className="mt-3 text-lg font-semibold text-[#0F172A]">
              {createdDataset.name} is live
            </h3>
            <p className="mt-1 text-sm text-[#334155]">
              {createdDataset.rowCount} valid rows · {createdDataset.featureCount} features ·{' '}
              {createdDataset.classCount} classes · Selected{' '}
              <span className="font-semibold">{createdDataset.selectedModelName}</span> (CV{' '}
              <span className="font-mono">{(createdDataset.cvMean * 100).toFixed(1)}%</span>)
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('classifier')}
                className="rounded-lg bg-[#0F766E] px-5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115E59]"
              >
                Classify with this dataset
              </button>
              <button
                type="button"
                onClick={() => onNavigate('overview')}
                className="rounded-lg border border-[#CBD5E1] bg-white px-5 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
              >
                View CV benchmarks
              </button>
              <button
                type="button"
                onClick={resetWizard}
                className="rounded-lg px-4 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
              >
                Upload another
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Saved Datasets Library */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">Available datasets</h2>
        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-[#E2E8F0]/60" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {datasets.map((ds) => {
              const isActive = ds.id === activeDatasetId;
              return (
                <article
                  key={ds.id}
                  className={`flex flex-col justify-between rounded-xl border bg-white p-5 transition-colors ${
                    isActive ? 'border-[#0F766E]' : 'border-[#E2E8F0]'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="truncate text-sm font-semibold text-[#0F172A]">{ds.name}</h3>
                      <span className="shrink-0 text-xs font-medium text-[#64748B]">
                        {isActive ? 'Active' : ds.source === 'builtin' ? 'Built-in' : 'Custom CSV'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#475569]">{ds.description}</p>
                    <p className="mt-3 font-mono text-[11px] tabular-nums text-[#64748B]">
                      {ds.rowCount} rows · {ds.featureCount} features · {ds.classCount} classes ·{' '}
                      {ds.selectedModelName} ({(ds.cvMean * 100).toFixed(1)}% CV)
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#F1F5F9] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDataset(ds.id);
                        onNotify(`Activated "${ds.name}"`, 'Overview and Classifier updated.', 'info');
                      }}
                      className={`text-xs font-medium transition-colors ${
                        isActive
                          ? 'text-[#0F766E]'
                          : 'text-[#0F172A] hover:text-[#0F766E] hover:underline'
                      }`}
                    >
                      {isActive ? 'Currently active' : 'Set as active dataset'}
                    </button>

                    {ds.source === 'custom' && (
                      <button
                        type="button"
                        onClick={() => setDatasetToDelete(ds)}
                        aria-label={`Delete dataset ${ds.name}`}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#64748B] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(datasetToDelete)}
        title={`Delete "${datasetToDelete?.name ?? ''}"?`}
        description={`This permanently removes ${datasetToDelete?.rowCount ?? 0} rows and its trained models from your account. This action cannot be undone.`}
        confirmLabel="Permanently delete dataset"
        cancelLabel="Keep dataset"
        destructive
        requireTypedText={datasetToDelete?.name}
        typedInputLabel={`Type "${datasetToDelete?.name ?? ''}" to confirm deletion`}
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDatasetToDelete(null)}
      />
    </div>
  );
}
