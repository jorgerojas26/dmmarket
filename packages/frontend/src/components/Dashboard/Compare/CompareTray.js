import { useCompareOptions } from 'hooks/useDashboard';
import { useEffect, useState } from 'react';
import { DIMENSION_LABELS, ENTITY_COLORS, MAX_COMPARE_ENTITIES } from './compare';
import './compare.css';

const useDebouncedValue = (value, delay = 250) => {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(value), delay);
        return () => clearTimeout(timer);
    }, [value, delay]);
    return debounced;
};

const CompareTray = ({ comparison, onAdd, onRemove, onClear, onOpen, dateRange, showNoe }) => {
    const [pickerOpen, setPickerOpen] = useState(false);
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search.trim());
    const dimension = comparison?.dimension;
    const items = comparison?.items || [];
    const maxReached = items.length >= MAX_COMPARE_ENTITIES;

    useEffect(() => {
        setPickerOpen(false);
        setSearch('');
    }, [dimension]);

    const {
        data: options,
        isLoading,
        error,
    } = useCompareOptions({
        dateRange,
        showNoe,
        dimension,
        search: debouncedSearch,
        enabled: pickerOpen && !!dimension,
    });

    if (!comparison || !items.length) return null;

    const selected = new Set(items.map((item) => item.id));
    const available = (Array.isArray(options) ? options : []).filter((option) => !selected.has(option.id));
    const label = DIMENSION_LABELS[dimension];

    return (
        <section className="compare-tray" aria-label="Comparación de entidades">
            {pickerOpen && (
                <section className="compare-picker" aria-label="Agregar entidad a la comparación">
                    <div className="compare-picker-head">
                        <input
                            type="search"
                            className="compare-picker-input"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder={`Buscar ${label.plural}…`}
                            aria-label={`Buscar ${label.plural}`}
                        />
                        <button
                            type="button"
                            className="compare-btn compare-btn-ghost"
                            onClick={() => setPickerOpen(false)}
                        >
                            Listo
                        </button>
                    </div>
                    {maxReached && (
                        <div className="compare-picker-note">
                            Máximo {MAX_COMPARE_ENTITIES} entidades por comparación.
                        </div>
                    )}
                    {error ? (
                        <div className="compare-picker-empty">No se pudieron cargar las opciones.</div>
                    ) : isLoading ? (
                        <div className="compare-picker-empty">Cargando…</div>
                    ) : available.length === 0 ? (
                        <div className="compare-picker-empty">Sin resultados.</div>
                    ) : (
                        <ul className="compare-picker-list">
                            {available.map((option) => (
                                <li key={option.id}>
                                    <button
                                        type="button"
                                        className="compare-picker-option"
                                        disabled={maxReached}
                                        onClick={() => onAdd(option)}
                                    >
                                        {option.name}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}
            <div className="compare-tray-chips">
                <span className="compare-tray-label">Comparando {label.plural}:</span>
                {items.map((item, index) => (
                    <span className="compare-chip" key={item.id}>
                        <span
                            className="compare-chip-dot"
                            style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                        />
                        {index === 0 && <span className="compare-chip-base">Base</span>}
                        <span className="compare-chip-name" title={item.name}>
                            {item.name}
                        </span>
                        <button
                            type="button"
                            className="compare-chip-remove"
                            aria-label={`Quitar ${item.name} de la comparación`}
                            onClick={() => onRemove(item.id)}
                        >
                            ×
                        </button>
                    </span>
                ))}
            </div>
            <div className="compare-tray-actions">
                <button
                    type="button"
                    className="compare-btn"
                    onClick={() => setPickerOpen((open) => !open)}
                    disabled={maxReached}
                    title={maxReached ? `Máximo ${MAX_COMPARE_ENTITIES} entidades` : undefined}
                >
                    + Agregar
                </button>
                {items.length >= 2 && (
                    <button type="button" className="compare-btn compare-btn-primary" onClick={onOpen}>
                        Ver comparación
                    </button>
                )}
                <button type="button" className="compare-btn compare-btn-ghost" onClick={onClear}>
                    Limpiar
                </button>
            </div>
        </section>
    );
};

export default CompareTray;
