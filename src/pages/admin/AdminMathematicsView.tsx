import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Info,
  Package,
  Sigma,
  Table2,
  XCircle,
} from 'lucide-react';
import {
  evaluateKitCombinations,
  evaluateRamanujanCongruences,
  explorePartitions,
  formatKitBreakdown,
  formatPartitionExpression,
} from '../../utils/partitions';

type KitFilterMode = 'all' | 'fits' | 'exceeds';

const PARTITION_PRESETS = [5, 6, 10, 15, 25] as const;
const DISPLAY_CAP_OPTIONS = [25, 50, 100, 250] as const;
const CONGRUENCE_RANGE_OPTIONS = [5, 10, 15, 25] as const;

const KIT_SIZE_PRESETS = [
  { label: '1, 2, 3', value: '1, 2, 3' },
  { label: '1, 2, 5', value: '1, 2, 5' },
  { label: '1, 2, 5, 10', value: '1, 2, 5, 10' },
] as const;

function parseAllowedSizesInput(raw: string): { sizes: number[]; error: string | null } {
  const tokens = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (tokens.length === 0) {
    return { sizes: [], error: 'Enter at least one positive kit size (for example: 1, 2, 3).' };
  }

  const parsed: number[] = [];
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) {
      return { sizes: [], error: `"${token}" is not a valid positive whole number.` };
    }
    const num = Number(token);
    if (!Number.isInteger(num) || num <= 0 || num > 200) {
      return { sizes: [], error: 'Kit sizes must be whole numbers between 1 and 200.' };
    }
    parsed.push(num);
  }

  const uniqueDescending = Array.from(new Set(parsed)).sort((a, b) => b - a);
  return { sizes: uniqueDescending, error: null };
}

export function AdminMathematicsView() {
  // Section 1: Unrestricted Integer Partition Explorer
  const [nInput, setNInput] = useState<string>('6');
  const [displayCap, setDisplayCap] = useState<number>(50);

  // Section 2: Ramanujan Congruences Table
  const [congruenceMaxN, setCongruenceMaxN] = useState<number>(10);

  // Section 3: Kit Combination Explorer
  const [targetInput, setTargetInput] = useState<string>('6');
  const [sizesInput, setSizesInput] = useState<string>('1, 2, 3');
  const [stockLimitInput, setStockLimitInput] = useState<string>('10');
  const [perSizeCaps, setPerSizeCaps] = useState<Record<number, string>>({});
  const [kitFilter, setKitFilter] = useState<KitFilterMode>('all');

  // Parse & evaluate Section 1
  const partitionState = useMemo(() => {
    const trimmed = nInput.trim();
    if (!/^\d+$/.test(trimmed)) {
      return { error: 'Enter a whole number between 0 and 200.', result: null };
    }
    const value = Number(trimmed);
    if (!Number.isInteger(value) || value < 0 || value > 200) {
      return { error: 'Enter a whole number between 0 and 200.', result: null };
    }
    return {
      error: null,
      result: explorePartitions(value, displayCap),
    };
  }, [nInput, displayCap]);

  // Evaluate Section 2
  const congruenceRows = useMemo(
    () => evaluateRamanujanCongruences(congruenceMaxN),
    [congruenceMaxN]
  );

  const parsedKitSizes = useMemo(() => parseAllowedSizesInput(sizesInput), [sizesInput]);

  // Parse & evaluate Section 3
  const kitState = useMemo(() => {
    if (parsedKitSizes.error) {
      return { error: parsedKitSizes.error, result: null };
    }

    const trimmedTarget = targetInput.trim();
    if (!/^\d+$/.test(trimmedTarget)) {
      return { error: 'Target quantity must be a whole number between 0 and 80.', result: null };
    }
    const targetQuantity = Number(trimmedTarget);
    if (targetQuantity < 0 || targetQuantity > 80) {
      return { error: 'Target quantity must be a whole number between 0 and 80.', result: null };
    }

    const trimmedStock = stockLimitInput.trim();
    if (!/^\d+$/.test(trimmedStock)) {
      return { error: 'Stock limit must be a non-negative whole number.', result: null };
    }
    const availableStock = Number(trimmedStock);
    if (availableStock < 0 || availableStock > 100000) {
      return { error: 'Stock limit must be between 0 and 100,000.', result: null };
    }

    const availableKitsBySize: Record<number, number> = {};
    for (const size of parsedKitSizes.sizes) {
      const rawCap = (perSizeCaps[size] ?? '').trim();
      if (rawCap.length === 0) {
        continue;
      }
      if (!/^\d+$/.test(rawCap)) {
        return {
          error: `Max kits for size ${size} must be a non-negative whole number (or leave blank for unlimited).`,
          result: null,
        };
      }
      availableKitsBySize[size] = Number(rawCap);
    }

    return {
      error: null,
      result: evaluateKitCombinations({
        targetQuantity,
        allowedKitSizes: parsedKitSizes.sizes,
        availableStock,
        availableKitsBySize,
        maxResults: 200,
      }),
    };
  }, [parsedKitSizes, targetInput, stockLimitInput, perSizeCaps]);

  const filteredCombinations = useMemo(() => {
    if (!kitState.result) {
      return [];
    }
    if (kitFilter === 'fits') {
      return kitState.result.combinations.filter((c) => c.fits);
    }
    if (kitFilter === 'exceeds') {
      return kitState.result.combinations.filter((c) => !c.fits);
    }
    return kitState.result.combinations;
  }, [kitState.result, kitFilter]);

  const handleLoadWorkedExample = () => {
    setTargetInput('6');
    setSizesInput('1, 2, 3');
    setStockLimitInput('10');
    setPerSizeCaps({ 3: '1', 2: '2' });
    setKitFilter('all');
    const kitSection = document.getElementById('kit-explorer-heading');
    if (kitSection) {
      kitSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="border-b border-rw-border pb-5 space-y-2">
        <p className="text-xs font-medium text-rw-highlight">
          Mathematical Reference · Integer Partition Theory
        </p>
        <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text text-balance">
          Ramanujan Partition Explorer
        </h2>
        <p className="text-base sm:text-sm text-rw-text-secondary max-w-3xl">
          Count and list ways to split a quantity into smaller parts, check Ramanujan&apos;s divisibility patterns, and test relief kit combinations against available stock.
        </p>
      </div>

      {/* Explicit Separation Notice (No border-l-4; subtle surface & hairline border) */}
      <div
        role="note"
        className="rounded-xl border border-rw-border bg-rw-surface-secondary/70 p-4 sm:p-5 flex items-start gap-3 text-base sm:text-sm text-rw-text"
      >
        <Info className="h-5 w-5 text-rw-accent shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold text-rw-text">
            Important: Options vs. Allocation Fairness
          </p>
          <p className="text-rw-text-secondary">
            Partition theory generates and counts candidate kit combinations; it does not decide who receives stock. The allocation logic in the Allocations workspace separately makes all fairness and stock reservation decisions.
          </p>
        </div>
      </div>

      {/* Worked Example */}
      <section
        aria-labelledby="worked-example-heading"
        className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <h3
              id="worked-example-heading"
              className="font-heading text-base sm:text-lg font-semibold text-rw-text flex items-center gap-2"
            >
              <BookOpen className="h-5 w-5 text-rw-accent shrink-0" aria-hidden="true" />
              <span>Worked Example: Packing 6 Food Units into Kits</span>
            </h3>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Suppose a household is approved for <strong className="text-rw-text">6 food units</strong>, available kit sizes are <strong className="text-rw-text">1, 2, and 3</strong>, total stock is <strong className="text-rw-text">10 units</strong>, and the depot only has <strong className="text-rw-text">1 three-unit kit</strong> and <strong className="text-rw-text">2 two-unit kits</strong> pre-packed.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadWorkedExample}
            className="min-h-[44px] sm:min-h-[36px] w-full sm:w-auto px-3.5 rounded-lg border border-rw-border bg-rw-bg text-sm sm:text-xs font-semibold text-rw-text hover:bg-rw-surface-secondary whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            Load example in Kit Explorer
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-base sm:text-sm">
          <div className="rounded-lg border border-rw-border bg-rw-bg p-3.5 space-y-1">
            <p className="text-xs font-semibold text-rw-highlight">Step 1 · List all unique options</p>
            <p className="text-rw-text-secondary">
              There are <strong className="font-mono text-rw-text">7</strong> unique ways to make 6 from sizes 1, 2, and 3: <span className="font-mono text-rw-text">3+3</span>, <span className="font-mono text-rw-text">3+2+1</span>, <span className="font-mono text-rw-text">3+1+1+1</span>, <span className="font-mono text-rw-text">2+2+2</span>, <span className="font-mono text-rw-text">2+2+1+1</span>, <span className="font-mono text-rw-text">2+1+1+1+1</span>, and <span className="font-mono text-rw-text">1+1+1+1+1+1</span>.
            </p>
          </div>
          <div className="rounded-lg border border-rw-border bg-rw-bg p-3.5 space-y-1">
            <p className="text-xs font-semibold text-rw-highlight">Step 2 · Check against stock</p>
            <p className="text-rw-text-secondary">
              <span className="font-mono text-rw-text">3+3</span> fails (needs 2 kits of size 3; only 1 available) and <span className="font-mono text-rw-text">2+2+2</span> fails (needs 3 kits of size 2; only 2 available). The other <strong className="font-mono text-rw-text">5</strong> combinations fit within stock.
            </p>
          </div>
          <div className="sm:col-span-2 lg:col-span-1 rounded-lg border border-rw-border bg-rw-bg p-3.5 space-y-1">
            <p className="text-xs font-semibold text-rw-highlight">Step 3 · Pick a packing option</p>
            <p className="text-rw-text-secondary">
              For instance, <span className="font-mono text-rw-text">3 + 2 + 1</span> uses 3 kits total and leaves 4 units in stock. Who receives the 6 units is always decided separately in <strong className="text-rw-text">Allocations</strong>.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 1: UNRESTRICTED PARTITION EXPLORER p(n) */}
      <section
        aria-labelledby="partition-explorer-heading"
        className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <h3
              id="partition-explorer-heading"
              className="font-heading text-base sm:text-lg font-semibold text-rw-text flex items-center gap-2"
            >
              <Sigma className="h-5 w-5 text-rw-accent shrink-0" aria-hidden="true" />
              <span>01. Partition Count p(n) &amp; Ways to Split a Number</span>
            </h3>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Counts every unique way to split a whole number n into smaller positive parts (order does not matter) and lists them from largest part to smallest.
            </p>
          </div>

          {/* Quick preset buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-xs text-rw-text-secondary mr-1">Try n:</span>
            {PARTITION_PRESETS.map((preset) => {
              const isSelected = nInput.trim() === String(preset);
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNInput(String(preset))}
                  className={`min-h-[44px] sm:min-h-[36px] min-w-[44px] sm:min-w-0 px-3 rounded-md text-sm sm:text-xs font-mono tabular-nums font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                    isSelected
                      ? 'bg-rw-accent text-white'
                      : 'border border-rw-border bg-rw-bg text-rw-text hover:bg-rw-surface-secondary'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {/* Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-4 space-y-1.5">
            <label htmlFor="partition-n-input" className="block text-sm sm:text-xs font-medium text-rw-text">
              Number to split (n, 0 – 200)
            </label>
            <input
              id="partition-n-input"
              type="number"
              min={0}
              max={200}
              step={1}
              value={nInput}
              onChange={(e) => setNInput(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 font-mono tabular-nums text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
            />
          </div>

          <div className="lg:col-span-4 space-y-1.5">
            <label htmlFor="partition-cap-select" className="block text-sm sm:text-xs font-medium text-rw-text">
              Maximum partitions to display
            </label>
            <select
              id="partition-cap-select"
              value={displayCap}
              onChange={(e) => setDisplayCap(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
            >
              {DISPLAY_CAP_OPTIONS.map((cap) => (
                <option key={cap} value={cap}>
                  Up to {cap} partitions
                </option>
              ))}
            </select>
          </div>

          {partitionState.result && (
            <div className="sm:col-span-2 lg:col-span-4 flex flex-col lg:items-end justify-center min-h-[44px]">
              <p className="text-xs text-rw-text-secondary">
                Total partitions p({partitionState.result.n})
              </p>
              <p className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-rw-accent break-all">
                {partitionState.result.totalCount.toLocaleString()}
              </p>
            </div>
          )}
        </div>

        {partitionState.error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3.5 flex items-center gap-2.5 text-sm text-red-800 dark:text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{partitionState.error}</span>
          </div>
        )}

        {partitionState.result && (
          <div className="space-y-3 pt-2 border-t border-rw-border">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-rw-text-secondary">
              <span>
                Showing{' '}
                <strong className="font-mono tabular-nums text-rw-text">
                  {partitionState.result.partitions.length.toLocaleString()}
                </strong>{' '}
                of{' '}
                <strong className="font-mono tabular-nums text-rw-text">
                  {partitionState.result.totalCount.toLocaleString()}
                </strong>{' '}
                unique partitions for n = {partitionState.result.n}
              </span>
              {partitionState.result.isTruncated && (
                <span className="text-rw-highlight font-medium">
                  Output capped at {displayCap} entries to keep the browser responsive
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 max-h-80 overflow-y-auto pr-1">
              {partitionState.result.partitions.map((parts, idx) => (
                <div
                  key={`${idx}-${parts.join('-')}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-rw-border bg-rw-bg px-3 py-2 text-xs font-mono tabular-nums"
                >
                  <span className="text-rw-text-secondary shrink-0">#{idx + 1}</span>
                  <span className="text-rw-text truncate" title={formatPartitionExpression(parts)}>
                    {formatPartitionExpression(parts)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* SECTION 2: RAMANUJAN'S CONGRUENCES */}
      <section
        aria-labelledby="ramanujan-congruences-heading"
        className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <h3
              id="ramanujan-congruences-heading"
              className="font-heading text-base sm:text-lg font-semibold text-rw-text flex items-center gap-2"
            >
              <Table2 className="h-5 w-5 text-rw-accent shrink-0" aria-hidden="true" />
              <span>02. Ramanujan&apos;s Partition Congruences</span>
            </h3>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Checks Ramanujan&apos;s three divisibility patterns: p(5n + 4) is always divisible by 5, p(7n + 5) by 7, and p(11n + 6) by 11 (remainder 0).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:inline-flex sm:flex-wrap items-center gap-1 p-1 rounded-lg border border-rw-border bg-rw-surface-secondary shrink-0">
            {CONGRUENCE_RANGE_OPTIONS.map((rangeMax) => (
              <button
                key={rangeMax}
                type="button"
                onClick={() => setCongruenceMaxN(rangeMax)}
                className={`min-h-[44px] sm:min-h-[36px] px-3 rounded-md text-sm sm:text-xs font-mono tabular-nums font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                  congruenceMaxN === rangeMax
                    ? 'bg-rw-surface text-rw-text border border-rw-border'
                    : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
                }`}
              >
                n = 0..{rangeMax}
              </button>
            ))}
          </div>
        </div>

        {/* Congruence Formula Summary Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pb-2 border-b border-rw-border text-base sm:text-sm">
          <div>
            <p className="text-xs text-rw-text-secondary">Divisible by 5 (remainder 0)</p>
            <p className="font-mono tabular-nums font-semibold text-rw-text mt-0.5">
              p(5n + 4) mod 5 = 0
            </p>
          </div>
          <div>
            <p className="text-xs text-rw-text-secondary">Divisible by 7 (remainder 0)</p>
            <p className="font-mono tabular-nums font-semibold text-rw-text mt-0.5">
              p(7n + 5) mod 7 = 0
            </p>
          </div>
          <div>
            <p className="text-xs text-rw-text-secondary">Divisible by 11 (remainder 0)</p>
            <p className="font-mono tabular-nums font-semibold text-rw-text mt-0.5">
              p(11n + 6) mod 11 = 0
            </p>
          </div>
        </div>

        {/* Congruences Verification Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="border-b border-rw-border text-xs text-rw-text-secondary">
                <th className="py-2.5 pr-3 font-semibold">n</th>
                <th className="py-2.5 px-3 font-semibold text-right">5n + 4</th>
                <th className="py-2.5 px-3 font-semibold text-right">p(5n + 4)</th>
                <th className="py-2.5 px-3 font-semibold text-right">mod 5</th>
                <th className="py-2.5 px-3 font-semibold text-right">7n + 5</th>
                <th className="py-2.5 px-3 font-semibold text-right">p(7n + 5)</th>
                <th className="py-2.5 px-3 font-semibold text-right">mod 7</th>
                <th className="py-2.5 px-3 font-semibold text-right">11n + 6</th>
                <th className="py-2.5 px-3 font-semibold text-right">p(11n + 6)</th>
                <th className="py-2.5 pl-3 font-semibold text-right">mod 11</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rw-border font-mono tabular-nums">
              {congruenceRows.map((row) => (
                <tr key={row.n} className="hover:bg-rw-surface-secondary/30">
                  <td className="py-2.5 pr-3 font-semibold text-rw-text">{row.n}</td>
                  <td className="py-2.5 px-3 text-right text-rw-text-secondary">
                    {row.mod5Input}
                  </td>
                  <td className="py-2.5 px-3 text-right text-rw-text">
                    {row.mod5Value.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-700 dark:text-emerald-300 font-semibold">
                    {row.mod5Remainder.toString()}
                  </td>
                  <td className="py-2.5 px-3 text-right text-rw-text-secondary">
                    {row.mod7Input}
                  </td>
                  <td className="py-2.5 px-3 text-right text-rw-text">
                    {row.mod7Value.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-700 dark:text-emerald-300 font-semibold">
                    {row.mod7Remainder.toString()}
                  </td>
                  <td className="py-2.5 px-3 text-right text-rw-text-secondary">
                    {row.mod11Input}
                  </td>
                  <td className="py-2.5 px-3 text-right text-rw-text">
                    {row.mod11Value.toLocaleString()}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-emerald-700 dark:text-emerald-300 font-semibold">
                    {row.mod11Remainder.toString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 3: KIT COMBINATION EXPLORER */}
      <section
        aria-labelledby="kit-explorer-heading"
        className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <h3
              id="kit-explorer-heading"
              className="font-heading text-base sm:text-lg font-semibold text-rw-text flex items-center gap-2"
            >
              <Package className="h-5 w-5 text-rw-accent shrink-0" aria-hidden="true" />
              <span>03. Relief Kit Combination Explorer</span>
            </h3>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Lists every unique kit combination for a target quantity using allowed kit sizes, then checks each option against available stock with a plain reason.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-xs text-rw-text-secondary mr-1">Presets:</span>
            {KIT_SIZE_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => {
                  setSizesInput(preset.value);
                  setPerSizeCaps({});
                }}
                className={`min-h-[44px] sm:min-h-[36px] px-3 rounded-md text-sm sm:text-xs font-mono tabular-nums font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                  sizesInput.trim() === preset.value
                    ? 'bg-rw-accent text-white'
                    : 'border border-rw-border bg-rw-bg text-rw-text hover:bg-rw-surface-secondary'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Kit Explorer Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-3 space-y-1.5">
            <label htmlFor="kit-target-input" className="block text-sm sm:text-xs font-medium text-rw-text">
              Target Quantity (0 – 80)
            </label>
            <input
              id="kit-target-input"
              type="number"
              min={0}
              max={80}
              step={1}
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 font-mono tabular-nums text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
            />
          </div>

          <div className="lg:col-span-5 space-y-1.5">
            <label htmlFor="kit-sizes-input" className="block text-sm sm:text-xs font-medium text-rw-text">
              Allowed Kit Sizes (comma-separated)
            </label>
            <input
              id="kit-sizes-input"
              type="text"
              value={sizesInput}
              onChange={(e) => setSizesInput(e.target.value)}
              placeholder="e.g., 1, 2, 3"
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 font-mono text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4 space-y-1.5">
            <label htmlFor="kit-stock-input" className="block text-sm sm:text-xs font-medium text-rw-text">
              Available Stock Limit (units)
            </label>
            <input
              id="kit-stock-input"
              type="number"
              min={0}
              max={100000}
              step={1}
              value={stockLimitInput}
              onChange={(e) => setStockLimitInput(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 font-mono tabular-nums text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
            />
          </div>
        </div>

        {/* Optional Per-Size Kit Stock Caps */}
        {parsedKitSizes.sizes.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-rw-border">
            <p className="text-sm sm:text-xs text-rw-text-secondary">
              Optional per-size kit stock limits (leave blank for unlimited kits of that size):
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              {parsedKitSizes.sizes.map((size) => (
                <div key={size} className="space-y-1">
                  <label
                    htmlFor={`kit-cap-${size}`}
                    className="block text-sm sm:text-xs font-medium text-rw-text"
                  >
                    Max {size}-unit kits
                  </label>
                  <input
                    id={`kit-cap-${size}`}
                    type="number"
                    min={0}
                    step={1}
                    placeholder="Any"
                    value={perSizeCaps[size] ?? ''}
                    onChange={(e) =>
                      setPerSizeCaps((prev) => ({
                        ...prev,
                        [size]: e.target.value,
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 font-mono tabular-nums text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {kitState.error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3.5 flex items-center gap-2.5 text-base sm:text-sm text-red-800 dark:text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{kitState.error}</span>
          </div>
        )}

        {kitState.result && (
          <div className="space-y-4 pt-3 border-t border-rw-border">
            {/* Summary + Interactive Filter Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-rw-text-secondary">
                <span>
                  Total valid combinations:{' '}
                  <strong className="font-mono tabular-nums text-rw-text">
                    {kitState.result.totalValidCount.toLocaleString()}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                  {kitState.result.fittingCount} fit stock
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-red-700 dark:text-red-300 font-medium">
                  {kitState.result.nonFittingCount} do not fit
                </span>
                {kitState.result.isTruncated && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-rw-highlight font-medium">
                      Showing first {kitState.result.combinations.length}
                    </span>
                  </>
                )}
              </div>

              <div
                role="group"
                aria-label="Filter kit combinations by stock fit"
                className="grid grid-cols-1 sm:inline-flex items-center gap-1 p-1 rounded-lg border border-rw-border bg-rw-surface-secondary shrink-0"
              >
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'fits', label: 'Fits Stock' },
                    { key: 'exceeds', label: 'Does Not Fit' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setKitFilter(tab.key)}
                    className={`min-h-[44px] sm:min-h-[36px] px-3 rounded-md text-sm sm:text-xs font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                      kitFilter === tab.key
                        ? 'bg-rw-surface text-rw-text border border-rw-border'
                        : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredCombinations.length === 0 ? (
              <div className="rounded-lg border border-rw-border bg-rw-bg p-6 text-center text-sm text-rw-text-secondary">
                {kitState.result.totalValidCount === 0n
                  ? `No combination of kit sizes [${kitState.result.allowedKitSizes.join(', ')}] sums exactly to ${kitState.result.targetQuantity}.`
                  : 'No combinations match the selected stock filter.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-rw-border text-xs text-rw-text-secondary">
                      <th className="py-2.5 pr-3 font-semibold">#</th>
                      <th className="py-2.5 px-3 font-semibold">Combination</th>
                      <th className="py-2.5 px-3 font-semibold">Kit Breakdown</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Kits</th>
                      <th className="py-2.5 px-3 font-semibold">Stock Check</th>
                      <th className="py-2.5 pl-3 font-semibold">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rw-border">
                    {filteredCombinations.map((combo, idx) => (
                      <tr key={`${idx}-${combo.parts.join('-')}`} className="hover:bg-rw-surface-secondary/30">
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-xs text-rw-text-secondary">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-rw-text whitespace-nowrap">
                          {formatPartitionExpression(combo.parts)}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-rw-text-secondary">
                          {formatKitBreakdown(combo.kitCounts)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rw-text">
                          {combo.totalKits}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {combo.fits ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>Fits stock</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
                              <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>Does not fit</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pl-3 text-xs text-rw-text-secondary">
                          {combo.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
