interface ConfusionMatrixProps {
  matrix: number[][];
  labels: string[];
  modelName: string;
}

export function ConfusionMatrix({ matrix, labels, modelName }: ConfusionMatrixProps) {
  const maxVal = Math.max(1, ...matrix.flat());

  return (
    <div className="w-full">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <p className="text-xs text-[#475569]">
          Rows indicate true class · Columns indicate predicted class ({modelName})
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] border-separate border-spacing-1.5 text-center">
          <thead>
            <tr>
              <th className="w-24 pb-1 text-left text-[11px] font-medium text-[#64748B]">
                True / Pred
              </th>
              {labels.map((label) => (
                <th
                  key={label}
                  className="max-w-[96px] truncate pb-1 text-[11px] font-medium capitalize text-[#334155]"
                  title={label}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {labels.map((rowLabel, rIdx) => {
              const row = matrix[rIdx] ?? [];
              const rowTotal = row.reduce((a, b) => a + b, 0);
              return (
                <tr key={rowLabel}>
                  <th
                    className="max-w-[100px] truncate pr-2 text-left text-[11px] font-medium capitalize text-[#334155]"
                    title={rowLabel}
                  >
                    {rowLabel}
                  </th>
                  {labels.map((colLabel, cIdx) => {
                    const count = row[cIdx] ?? 0;
                    const isDiagonal = rIdx === cIdx;
                    const ratio = count / maxVal;
                    const recallPct = rowTotal > 0 ? Math.round((count / rowTotal) * 100) : 0;

                    let bgStyle = 'bg-[#F8FAFC] text-[#94A3B8] border border-[#E2E8F0]';
                    if (count > 0 && isDiagonal) {
                      bgStyle =
                        ratio > 0.7
                          ? 'bg-[#0F766E] text-white border border-[#0F766E]'
                          : 'bg-[#0F766E]/20 text-[#0F172A] border border-[#0F766E]/30';
                    } else if (count > 0 && !isDiagonal) {
                      bgStyle = 'bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/50';
                    }

                    return (
                      <td
                        key={`${rowLabel}-${colLabel}`}
                        className={`h-14 rounded-md px-1 transition-colors ${bgStyle}`}
                        title={`True ${rowLabel}, predicted ${colLabel}: ${count} of ${rowTotal}`}
                      >
                        <div className="font-mono text-base font-semibold tabular-nums leading-tight">
                          {count}
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                            count > 0 && isDiagonal && ratio > 0.7
                              ? 'text-white/80'
                              : count > 0 && !isDiagonal
                              ? 'text-[#92400E]/90'
                              : 'text-[#64748B]'
                          }`}
                        >
                          {recallPct}%
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
