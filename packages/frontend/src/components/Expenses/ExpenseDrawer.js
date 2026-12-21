import { createExpense, createExpenseVendor, updateExpense } from 'api/expenses';
import { useAuth } from 'auth/context';
import { modalManager } from 'components/Modal';
import { useDarkSelectStyles } from 'components/selectStyles';
import { CurrencyRateContext } from 'context/currency_rate';
import { useBcvRateByDate } from 'hooks/useBcvRates';
import { useExpenseCategories, useExpenseVendors } from 'hooks/useExpenses';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Offcanvas from 'react-bootstrap/Offcanvas';
import Spinner from 'react-bootstrap/Spinner';
import CreatableSelect from 'react-select/creatable';
import { amountValue, formatAmountDisplay, formatAmountInput, formatCurrency } from 'utils/format';
import ExpenseLinesField, { emptyLine, linesFrom, linesPayload, linesTotal } from './ExpenseLinesField';
import { amountLabel, dateLabel, today } from './format';
import VoidExpenseModal from './VoidExpenseModal';
import './expenses.css';

const buildInitial = (expense, recurrence, recurrenceDate) => {
    if (expense) {
        return {
            fecha: expense.id ? expense.fecha : today(),
            idProveedor: expense.proveedor?.id ?? null,
            descripcion: expense.descripcion || '',
            moneda: expense.moneda || 'USD',
            tasa: expense.moneda === 'BsS' ? String(expense.tasa) : '',
            lines: expense.lineas?.length ? linesFrom(expense.lineas) : [emptyLine()],
            iva: expense.iva == null ? '' : formatAmountDisplay(String(expense.iva)),
            showIva: expense.iva != null,
            idRecurrencia: expense.id ? (expense.recurrencia?.id ?? null) : null,
        };
    }
    if (recurrence) {
        return {
            fecha: recurrenceDate || today(),
            idProveedor: recurrence.proveedor?.id ?? null,
            descripcion: recurrence.descripcion || '',
            moneda: recurrence.moneda || 'USD',
            tasa: '',
            lines: recurrence.lineas?.length
                ? recurrence.lineas.map((line) => ({
                      idCategoria: line.idCategoria,
                      amountText: formatAmountDisplay(String(line.montoBase)),
                  }))
                : [emptyLine()],
            iva: '',
            showIva: false,
            idRecurrencia: recurrence.id,
        };
    }
    return {
        fecha: today(),
        idProveedor: null,
        descripcion: '',
        moneda: 'USD',
        tasa: '',
        lines: [emptyLine()],
        iva: '',
        showIva: false,
        idRecurrencia: null,
    };
};

export default function ExpenseDrawer({
    expense = null,
    recurrence = null,
    recurrenceDate = null,
    onClose,
    onSaved,
    onDuplicate,
}) {
    const editing = Boolean(expense?.id);
    const annulled = expense?.estado === 'anulado';
    const initial = useMemo(
        () => buildInitial(expense, recurrence, recurrenceDate),
        [expense, recurrence, recurrenceDate],
    );
    const { can } = useAuth();
    const refRate = useContext(CurrencyRateContext)?.currencyRate?.Cambio;
    const selectStyles = useDarkSelectStyles('form');
    const { data: catalog, error: catalogError, mutate: reloadCatalog } = useExpenseCategories();
    const { data: vendors, mutate: reloadVendors } = useExpenseVendors(!annulled);
    const [fecha, setFecha] = useState(initial.fecha);
    const [idProveedor, setIdProveedor] = useState(initial.idProveedor);
    const [descripcion, setDescripcion] = useState(initial.descripcion);
    const [moneda, setMoneda] = useState(initial.moneda);
    const [tasaText, setTasaText] = useState(initial.tasa);
    const [manualRate, setManualRate] = useState(Boolean(initial.tasa));
    const [lines, setLines] = useState(initial.lines);
    const [ivaText, setIvaText] = useState(initial.iva);
    const [showIva, setShowIva] = useState(initial.showIva);
    const [idRecurrencia, setIdRecurrencia] = useState(initial.idRecurrencia);
    const [busy, setBusy] = useState(false);
    const [vendorBusy, setVendorBusy] = useState(false);
    const [error, setError] = useState('');
    const [dirty, setDirty] = useState(false);
    const [discard, setDiscard] = useState(false);
    const [savedMessage, setSavedMessage] = useState('');
    const [voidOpen, setVoidOpen] = useState(false);
    const title = useRef(null);
    const errorElement = useRef(null);
    const safeChoice = useRef(null);
    const discardChoice = useRef(null);

    const { data: bcv } = useBcvRateByDate(fecha, moneda === 'BsS' && !annulled && can('rates.read'));
    const bcvRate = bcv && Number(bcv.tasa) > 0 ? Number(bcv.tasa) : null;
    const ref = fecha === today() && Number(refRate) > 0 ? Number(refRate) : null;
    const suggestedRate = bcvRate || ref;

    useEffect(() => {
        if (annulled) return;
        title.current?.focus();
    }, [annulled]);

    useEffect(() => {
        if (error) errorElement.current?.focus();
    }, [error]);

    useEffect(() => {
        if (!discard) return;
        safeChoice.current?.focus();
    }, [discard]);

    useEffect(() => {
        if (moneda !== 'BsS' || manualRate) return;
        setTasaText(suggestedRate == null ? '' : String(Number(suggestedRate).toFixed(2)));
    }, [moneda, manualRate, suggestedRate]);

    const categories = catalog?.data || [];
    const groups = catalog?.grupos || [];
    const behaviors = catalog?.comportamientos || [];
    const vendorOptions = useMemo(
        () => (vendors?.data || []).map((vendor) => ({ value: vendor.id, label: vendor.nombre })),
        [vendors],
    );
    const vendorValue = useMemo(() => {
        if (idProveedor == null) return null;
        const option = vendorOptions.find((row) => row.value === idProveedor);
        if (option) return option;
        const nombre = expense?.proveedor?.nombre || recurrence?.proveedor?.nombre;
        return { value: idProveedor, label: nombre || `Proveedor ${idProveedor}` };
    }, [idProveedor, vendorOptions, expense, recurrence]);

    const total = linesTotal(lines);
    const tasaNumber = Number(String(tasaText).replace(',', '.'));
    const totalUsd =
        moneda === 'USD' ? total : Number.isFinite(tasaNumber) && tasaNumber > 0 ? total / tasaNumber : null;

    const touch = () => {
        setDirty(true);
        setError('');
        setSavedMessage('');
    };

    const requestClose = () => {
        if (busy || vendorBusy) return;
        if (dirty && !annulled) setDiscard(true);
        else onClose();
    };

    const changeVendor = (option) => {
        touch();
        setIdProveedor(option?.value ?? null);
        if (!option?.value) return;
        const vendor = (vendors?.data || []).find((row) => row.id === option.value);
        if (vendor?.categoriaDefecto && lines.length === 1 && !lines[0].idCategoria)
            setLines([{ ...lines[0], idCategoria: vendor.categoriaDefecto.id }]);
    };

    const createVendor = async (input) => {
        const nombre = input.trim();
        if (!nombre || vendorBusy) return;
        setVendorBusy(true);
        setError('');
        try {
            const created = await createExpenseVendor(nombre);
            await reloadVendors();
            touch();
            setIdProveedor(created.id);
        } catch (failure) {
            setError(failure.message);
        } finally {
            setVendorBusy(false);
        }
    };

    const changeCurrency = (next) => {
        if (next === moneda) return;
        touch();
        setMoneda(next);
        setManualRate(false);
        if (next === 'USD') setTasaText('');
    };

    const validate = () => {
        if (!catalog) return 'Espera a que carguen las categorías.';
        if (!fecha) return 'Indica la fecha del gasto.';
        if (fecha > today()) return 'La fecha del gasto no puede ser futura.';
        if (moneda === 'BsS' && !(tasaNumber > 0)) return 'Indica una tasa mayor que cero.';
        const seen = new Set();
        for (const line of lines) {
            if (!line.idCategoria) return 'Selecciona una categoría en cada línea.';
            if (seen.has(line.idCategoria)) {
                const category = categories.find((row) => row.id === line.idCategoria);
                return `La categoría «${category?.nombre || ''}» está repetida.`;
            }
            seen.add(line.idCategoria);
            if (!(Number(amountValue(line.amountText)) > 0)) return 'Indica un monto mayor que cero en cada línea.';
        }
        if (showIva && ivaText) {
            const iva = Number(amountValue(ivaText));
            if (!Number.isFinite(iva) || iva < 0) return 'Indica un IVA válido.';
            if (iva >= total) return 'El IVA debe ser menor que el total del gasto.';
        }
        return '';
    };

    const buildPayload = () => ({
        fecha,
        idProveedor,
        descripcion: descripcion.trim() || null,
        moneda,
        monto: total.toFixed(2),
        ...(moneda === 'BsS' ? { tasa: String(tasaText).replace(',', '.').trim() } : {}),
        iva: showIva && ivaText ? amountValue(ivaText) : null,
        idRecurrencia,
        lineas: linesPayload(lines),
    });

    const submit = async ({ keepOpen = false } = {}) => {
        if (busy || annulled) return;
        const problem = validate();
        if (problem) {
            setError(problem);
            return;
        }
        setBusy(true);
        setError('');
        setSavedMessage('');
        try {
            const saved = editing
                ? await updateExpense(expense.id, buildPayload())
                : await createExpense(buildPayload());
            setDirty(false);
            if (keepOpen) {
                setSavedMessage(`Gasto guardado · ${formatCurrency(saved.montoUsd)}`);
                setIdProveedor(null);
                setDescripcion('');
                setLines([emptyLine()]);
                setIvaText('');
                setShowIva(false);
                setTasaText('');
                setManualRate(false);
                setIdRecurrencia(null);
                onSaved(saved, { keepOpen: true });
            } else {
                onSaved(saved, { keepOpen: false });
            }
        } catch (failure) {
            setError(failure.message);
        } finally {
            setBusy(false);
        }
    };

    const annulledView = annulled ? (
        <div className="exp-annulled">
            <Alert variant="warning" role="status">
                Este gasto está anulado{expense.motivoAnulacion ? ` · ${expense.motivoAnulacion}` : ''}. No cuenta en la
                utilidad.
            </Alert>
            <dl className="exp-detail-list">
                <div>
                    <dt>Fecha</dt>
                    <dd>{dateLabel(expense.fecha)}</dd>
                </div>
                <div>
                    <dt>Proveedor</dt>
                    <dd>{expense.proveedor?.nombre || '—'}</dd>
                </div>
                {expense.descripcion && (
                    <div>
                        <dt>Descripción</dt>
                        <dd>{expense.descripcion}</dd>
                    </div>
                )}
                <div>
                    <dt>Total</dt>
                    <dd>
                        {amountLabel(expense.monto, expense.moneda)}
                        {expense.moneda !== 'USD' ? ` · ${formatCurrency(expense.montoUsd)}` : ''}
                    </dd>
                </div>
            </dl>
            <ul className="exp-detail-lines">
                {expense.lineas.map((line) => (
                    <li key={line.idCategoria}>
                        <span>{line.categoria}</span>
                        <strong>{amountLabel(line.monto, expense.moneda)}</strong>
                    </li>
                ))}
            </ul>
        </div>
    ) : null;

    const form = !annulled ? (
        <>
            {error && (
                <Alert variant="danger" role="alert" tabIndex={-1} ref={errorElement} className="exp-form-error">
                    {error}
                </Alert>
            )}
            {savedMessage && (
                <Alert variant="success" role="status" className="exp-form-success">
                    {savedMessage}
                </Alert>
            )}
            {catalogError && (
                <Alert variant="danger" role="alert">
                    No se pudieron cargar las categorías.
                    <Button variant="link" onClick={() => reloadCatalog()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
            {!catalog && !catalogError && (
                <div className="exp-loading" role="status">
                    <Spinner animation="border" size="sm" /> Cargando categorías…
                </div>
            )}
            {catalog && (
                <Form
                    onSubmit={(event) => {
                        event.preventDefault();
                        submit();
                    }}
                >
                    <div className="exp-form-grid">
                        <Form.Group controlId="exp-expense-date">
                            <Form.Label>Fecha</Form.Label>
                            <Form.Control
                                type="date"
                                required
                                max={today()}
                                value={fecha}
                                onChange={(event) => {
                                    setFecha(event.target.value);
                                    touch();
                                }}
                            />
                        </Form.Group>
                        <Form.Group controlId="exp-expense-currency">
                            <Form.Label>Moneda</Form.Label>
                            <fieldset className="exp-currency-toggle" aria-label="Moneda del gasto">
                                {[
                                    { key: 'USD', label: 'USD' },
                                    { key: 'BsS', label: 'Bs' },
                                ].map((option) => (
                                    <Button
                                        key={option.key}
                                        type="button"
                                        size="sm"
                                        variant={moneda === option.key ? 'primary' : 'outline-secondary'}
                                        aria-pressed={moneda === option.key}
                                        disabled={busy}
                                        onClick={() => changeCurrency(option.key)}
                                    >
                                        {option.label}
                                    </Button>
                                ))}
                            </fieldset>
                        </Form.Group>
                    </div>
                    <div className="exp-form-grid">
                        <Form.Group controlId="exp-expense-vendor">
                            <Form.Label>
                                Proveedor <span className="exp-optional">opcional</span>
                            </Form.Label>
                            <CreatableSelect
                                inputId="exp-expense-vendor"
                                aria-label="Proveedor"
                                isClearable
                                isDisabled={busy || vendorBusy}
                                isLoading={vendorBusy}
                                options={vendorOptions}
                                value={vendorValue}
                                onChange={changeVendor}
                                onCreateOption={createVendor}
                                placeholder="Proveedor"
                                formatCreateLabel={(input) => `Crear «${input.trim()}»`}
                                isValidNewOption={(input) => input.trim().length > 0 && input.trim().length <= 120}
                                styles={selectStyles}
                                classNamePrefix="search-select"
                                menuPortalTarget={document.body}
                                menuPlacement="auto"
                            />
                        </Form.Group>
                        {moneda === 'BsS' && (
                            <Form.Group controlId="exp-expense-rate">
                                <Form.Label>Tasa Bs/USD</Form.Label>
                                <Form.Control
                                    type="number"
                                    inputMode="decimal"
                                    required
                                    min="0.000001"
                                    step="0.000001"
                                    value={tasaText}
                                    placeholder="0,00"
                                    onChange={(event) => {
                                        setTasaText(event.target.value);
                                        setManualRate(true);
                                        touch();
                                    }}
                                />
                                <Form.Text className="exp-hint">
                                    {bcvRate
                                        ? `Tasa BCV del ${dateLabel(fecha)}.`
                                        : ref
                                          ? 'Tasa de referencia (REF) de hoy.'
                                          : 'Indica la tasa aplicada en bolívares por dólar.'}
                                    {!manualRate && suggestedRate != null ? ' Puedes cambiarla.' : ''}
                                </Form.Text>
                            </Form.Group>
                        )}
                    </div>
                    <Form.Group controlId="exp-expense-description">
                        <Form.Label>
                            Descripción <span className="exp-optional">opcional</span>
                        </Form.Label>
                        <Form.Control
                            maxLength={255}
                            value={descripcion}
                            placeholder="Ej.: Factura N.º 00123 — alquiler de octubre"
                            onChange={(event) => {
                                setDescripcion(event.target.value);
                                touch();
                            }}
                        />
                    </Form.Group>
                    <div className="exp-line-heading">
                        <span className="form-label">Líneas del gasto</span>
                    </div>
                    <ExpenseLinesField
                        lines={lines}
                        onChange={(next) => {
                            setLines(next);
                            touch();
                        }}
                        categories={categories}
                        groups={groups}
                        behaviors={behaviors}
                    />
                    {!showIva ? (
                        <Button
                            type="button"
                            variant="link"
                            size="sm"
                            className="exp-iva-toggle"
                            onClick={() => {
                                setShowIva(true);
                                touch();
                            }}
                        >
                            Agregar IVA (opcional)
                        </Button>
                    ) : (
                        <div className="exp-iva">
                            <Form.Group controlId="exp-expense-iva">
                                <Form.Label>IVA incluido en el total</Form.Label>
                                <Form.Control
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="0,00"
                                    value={ivaText}
                                    onChange={(event) => {
                                        setIvaText(formatAmountInput(event.target.value));
                                        touch();
                                    }}
                                />
                                <Form.Text className="exp-hint">
                                    Solo informativo: la utilidad usa el total del gasto.
                                </Form.Text>
                            </Form.Group>
                            <Button
                                type="button"
                                variant="link"
                                size="sm"
                                className="exp-iva-remove"
                                onClick={() => {
                                    setShowIva(false);
                                    setIvaText('');
                                    touch();
                                }}
                            >
                                Quitar IVA
                            </Button>
                        </div>
                    )}
                    <div className="exp-total" aria-live="polite">
                        <span>
                            Total
                            {moneda === 'BsS' && totalUsd != null && (
                                <small>
                                    {amountLabel(total, 'BsS')} ÷{' '}
                                    {Number(tasaText).toLocaleString('es-VE', { maximumFractionDigits: 4 })}
                                </small>
                            )}
                        </span>
                        <strong>{formatCurrency(totalUsd ?? 0)}</strong>
                    </div>
                </Form>
            )}
        </>
    ) : null;

    return (
        <Offcanvas
            manager={modalManager}
            show
            placement="end"
            backdrop
            onHide={requestClose}
            restoreFocus={false}
            keyboard={!busy && !vendorBusy}
            onEscapeKeyDown={(event) => {
                if (discard) {
                    event.preventDefault();
                    setDiscard(false);
                    return;
                }
                if (busy || vendorBusy) event.preventDefault();
            }}
            className="exp-drawer"
            aria-labelledby="exp-expense-title"
        >
            <div
                className="exp-drawer-content"
                inert={discard ? '' : undefined}
                aria-hidden={discard ? 'true' : undefined}
            >
                <Offcanvas.Header closeButton={!busy && !vendorBusy} closeLabel="Cerrar gasto">
                    <Offcanvas.Title id="exp-expense-title" ref={title} tabIndex={-1}>
                        {annulled ? 'Gasto anulado' : editing ? 'Editar gasto' : 'Registrar gasto'}
                    </Offcanvas.Title>
                </Offcanvas.Header>
                <Offcanvas.Body>
                    {annulledView}
                    {form}
                </Offcanvas.Body>
                <footer className="exp-drawer-footer">
                    {annulled ? (
                        <div className="exp-footer-actions">
                            <Button variant="outline-secondary" onClick={requestClose}>
                                Cerrar
                            </Button>
                            {onDuplicate && (
                                <Button variant="primary" onClick={() => onDuplicate(expense)}>
                                    Duplicar
                                </Button>
                            )}
                        </div>
                    ) : (
                        <div className="exp-footer-actions">
                            <div className="exp-footer-left">
                                {editing && (
                                    <Button
                                        type="button"
                                        variant="outline-danger"
                                        disabled={busy || !catalog}
                                        onClick={() => setVoidOpen(true)}
                                    >
                                        Anular
                                    </Button>
                                )}
                                {!editing && (
                                    <Button
                                        type="button"
                                        variant="outline-secondary"
                                        disabled={busy || vendorBusy}
                                        onClick={requestClose}
                                    >
                                        Cancelar
                                    </Button>
                                )}
                            </div>
                            <div className="exp-footer-right">
                                {editing && onDuplicate && (
                                    <Button
                                        type="button"
                                        variant="outline-secondary"
                                        disabled={busy || !catalog}
                                        onClick={() => onDuplicate(expense)}
                                    >
                                        Duplicar
                                    </Button>
                                )}
                                {!editing && !recurrence && (
                                    <Button
                                        type="button"
                                        variant="outline-primary"
                                        disabled={busy || vendorBusy || !catalog}
                                        onClick={() => submit({ keepOpen: true })}
                                    >
                                        Guardar y otro
                                    </Button>
                                )}
                                <Button
                                    type="button"
                                    variant="primary"
                                    disabled={busy || vendorBusy || !catalog}
                                    onClick={() => submit()}
                                >
                                    {busy ? (
                                        <Spinner animation="border" size="sm" aria-hidden="true" />
                                    ) : editing ? (
                                        'Guardar cambios'
                                    ) : (
                                        'Guardar gasto'
                                    )}
                                </Button>
                            </div>
                        </div>
                    )}
                </footer>
            </div>
            {discard && (
                <div className="exp-discard-layer">
                    <section className="exp-discard" role="alert" aria-labelledby="exp-discard-title">
                        <h2 id="exp-discard-title">¿Descartar este gasto?</h2>
                        <p>Los datos que ingresaste no se guardarán.</p>
                        <div className="exp-footer-actions">
                            <Button ref={safeChoice} variant="primary" onClick={() => setDiscard(false)}>
                                Seguir editando
                            </Button>
                            <Button
                                ref={discardChoice}
                                variant="outline-danger"
                                onClick={() => {
                                    setDiscard(false);
                                    onClose();
                                }}
                            >
                                Descartar cambios
                            </Button>
                        </div>
                    </section>
                </div>
            )}
            {voidOpen && expense && (
                <VoidExpenseModal
                    expense={expense}
                    onCancel={() => setVoidOpen(false)}
                    onAnnulled={(updated) => {
                        setVoidOpen(false);
                        setDirty(false);
                        onSaved(updated, { keepOpen: true });
                    }}
                />
            )}
        </Offcanvas>
    );
}
