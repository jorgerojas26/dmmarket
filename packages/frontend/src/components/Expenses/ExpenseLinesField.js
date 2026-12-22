import { useMemo } from 'react';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Select from 'react-select';
import { amountValue, formatAmountDisplay, formatAmountInput } from 'utils/format';
import { useExpenseSelectStyles } from './selectStyles';

let lineSequence = 0;

export const newLineKey = () => {
    lineSequence += 1;
    return `exp-line-${lineSequence}`;
};

export const emptyLine = () => ({ key: newLineKey(), idCategoria: null, amountText: '' });

export const linesFrom = (lineas = []) =>
    lineas.map((line) => ({
        key: newLineKey(),
        idCategoria: line.idCategoria,
        amountText: formatAmountDisplay(String(line.monto)),
    }));

export const linesTotal = (lines) => lines.reduce((sum, line) => sum + Number(amountValue(line.amountText) || 0), 0);

export const linesPayload = (lines) =>
    lines.map((line) => ({ idCategoria: line.idCategoria, monto: amountValue(line.amountText) }));

export default function ExpenseLinesField({ lines, onChange, categories, groups, extraAction = null }) {
    const selectStyles = useExpenseSelectStyles();
    const options = useMemo(() => {
        const selected = new Set(lines.map((line) => line.idCategoria).filter(Boolean));
        return groups
            .map((group) => ({
                label: group.nombre,
                options: categories
                    .filter((row) => row.grupo === group.key && (row.activa || selected.has(row.id)))
                    .map((row) => ({
                        value: row.id,
                        label: row.activa ? row.nombre : `${row.nombre} (inactiva)`,
                    })),
            }))
            .filter((group) => group.options.length > 0);
    }, [categories, groups, lines]);

    const update = (index, patch) =>
        onChange(lines.map((line, position) => (position === index ? { ...line, ...patch } : line)));

    const categoryFor = (id) => categories.find((row) => row.id === id) || null;

    return (
        <div className="exp-lines">
            {lines.map((line, index) => {
                const number = index + 1;
                const category = categoryFor(line.idCategoria);
                return (
                    <div className="exp-line" key={line.key}>
                        <Select
                            inputId={`exp-line-category-${index}`}
                            aria-label={`Categoría de la línea ${number}`}
                            options={options}
                            value={
                                category
                                    ? {
                                          value: category.id,
                                          label: category.activa ? category.nombre : `${category.nombre} (inactiva)`,
                                      }
                                    : null
                            }
                            onChange={(option) => update(index, { idCategoria: option?.value ?? null })}
                            placeholder="Categoría"
                            styles={selectStyles}
                            classNamePrefix="search-select"
                            isClearable
                            menuPortalTarget={document.body}
                            menuPlacement="auto"
                        />
                        <Form.Control
                            className="exp-line-amount"
                            type="text"
                            inputMode="decimal"
                            aria-label={`Monto de la línea ${number}`}
                            placeholder="0,00"
                            value={line.amountText}
                            onChange={(event) => update(index, { amountText: formatAmountInput(event.target.value) })}
                        />
                        <Button
                            variant="link"
                            className="exp-line-remove"
                            aria-label={`Quitar línea ${number}`}
                            title={
                                lines.length === 1 ? 'El gasto necesita al menos una línea' : `Quitar línea ${number}`
                            }
                            disabled={lines.length === 1}
                            onClick={() => onChange(lines.filter((_, position) => position !== index))}
                        >
                            ×
                        </Button>
                    </div>
                );
            })}
            <div className="exp-lines-actions">
                <Button
                    variant="link"
                    size="sm"
                    className="exp-line-add"
                    disabled={lines.length >= 10}
                    onClick={() => onChange([...lines, emptyLine()])}
                >
                    + Agregar línea
                </Button>
                {extraAction}
            </div>
        </div>
    );
}
