export function TenantField({ label, value, onChange, placeholder, testId }) {
  return (
    <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">
      {label}
      <input
        data-testid={testId}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder || ""}
        className="block mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 text-firefox-deep font-mono normal-case tracking-normal"
      />
    </label>
  );
}

export function StartingNumberField({ label, prefix, value, currentMax, onChange, testId, compact }) {
  const n = Number(value);
  const hasValue = value !== "" && value !== null && value !== undefined && !Number.isNaN(n);
  const tooLow = hasValue && currentMax > 0 && n <= currentMax;
  return (
    <label className={`text-xs font-bold uppercase tracking-widest text-firefox-deep/55 block`}>
      {label}
      <div className={`mt-1 flex items-stretch rounded-md border ${tooLow ? "border-red-400" : "border-firefox-deep/15"} overflow-hidden bg-white`}>
        <span className="px-2.5 flex items-center text-[11px] font-mono text-firefox-deep/55 bg-firefox-deep/[0.04] border-r border-firefox-deep/10">{prefix}</span>
        <input
          data-testid={testId}
          inputMode="numeric"
          pattern="[0-9]*"
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={currentMax > 0 ? `> ${currentMax}` : "—"}
          className={`flex-1 px-2.5 ${compact ? "py-1.5" : "py-2.5"} text-firefox-deep font-mono normal-case tracking-normal outline-none`}
        />
      </div>
      {tooLow ? (
        <span className="block mt-1 text-[10px] font-bold tracking-normal normal-case text-red-600">
          Must be higher than the current highest ({currentMax})
        </span>
      ) : currentMax > 0 ? (
        <span className="block mt-1 text-[10px] font-medium tracking-normal normal-case text-firefox-deep/45">
          Current highest issued: {prefix}{currentMax}
        </span>
      ) : null}
    </label>
  );
}
