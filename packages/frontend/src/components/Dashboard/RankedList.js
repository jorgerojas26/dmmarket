const barColors = [
    '#3b82f6',
    '#8b5cf6',
    '#06b6d4',
    '#22c55e',
    '#f59e0b',
    '#ef4444',
    '#ec4899',
    '#6366f1',
    '#14b8a6',
    '#f97316',
];

const RankedList = ({
    data = [],
    valueKey,
    valueFormat,
    nameKey,
    secondary,
    idKey = 'id',
    emptyMessage = 'Sin datos',
    onCompare,
    selectedIds = [],
    compareDisabled = false,
}) => {
    if (!data.length) {
        return <div className="ranked-empty">{emptyMessage}</div>;
    }

    const known = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
    const selected = new Set(selectedIds.map(String));
    const maxVal = Math.max(...data.filter((row) => known(row[valueKey])).map((row) => Number(row[valueKey])), 1);

    return (
        <div className="ranked-list">
            {data.map((item, i) => {
                const val = known(item[valueKey]) ? Number(item[valueKey]) : null;
                const pct = val === null ? 0 : Math.max(0, (val / maxVal) * 100);
                const secondaryText = secondary ? secondary.render(item) : null;
                const color = barColors[i % barColors.length];
                const isSelected = selected.has(String(item[idKey]));

                return (
                    <div key={item[idKey] ?? item[nameKey]} className="ranked-row">
                        <div className="ranked-top">
                            <span className="ranked-pos" style={{ color }}>
                                {i + 1}
                            </span>
                            <span className="ranked-name">{item[nameKey]}</span>
                            {onCompare && (
                                <button
                                    type="button"
                                    className={`ranked-compare-btn${isSelected ? ' selected' : ''}`}
                                    aria-label={
                                        isSelected
                                            ? `Quitar ${item[nameKey]} de la comparación`
                                            : `Comparar ${item[nameKey]}`
                                    }
                                    aria-pressed={isSelected}
                                    disabled={!isSelected && compareDisabled}
                                    title={!isSelected && compareDisabled ? 'Máximo 3 entidades' : undefined}
                                    onClick={() => onCompare(item)}
                                >
                                    {isSelected ? '✓ Comparando' : '+ Comparar'}
                                </button>
                            )}
                        </div>
                        {secondaryText && <div className="ranked-meta">{secondaryText}</div>}
                        <div className="ranked-bar-wrap">
                            <div className="ranked-bar">
                                <div className="ranked-bar-fill" style={{ width: `${pct}%`, background: color }} />
                            </div>
                            <span className="ranked-value">{val === null ? 'No disponible' : valueFormat(val)}</span>
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export default RankedList;
