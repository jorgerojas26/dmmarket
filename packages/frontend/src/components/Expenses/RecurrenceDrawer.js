import { createExpenseRecurrence, createExpenseVendor, updateExpenseRecurrence } from 'api/expenses';
import { useAuth } from 'auth/context';
import { modalManager } from 'components/Modal';
import { useExpenseCategories, useExpenseVendors } from 'hooks/useExpenses';
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Offcanvas from 'react-bootstrap/Offcanvas';
import Spinner from 'react-bootstrap/Spinner';
import CreatableSelect from 'react-select/creatable';
import { amountValue, formatAmountDisplay, formatAmountInput } from 'utils/format';
import ExpenseLinesField, { emptyLine, linesTotal, newLineKey } from './ExpenseLinesField';
import { amountLabel, today } from './format';
import { useExpenseSelectStyles } from './selectStyles';
import './expenses.css';

const fromRecurrence = (recurrence) =>
    recurrence
        ? {
              nombre: recurrence.nombre,
              idProveedor: recurrence.proveedor?.id ?? null,
              descripcion: recurrence.descripcion || '',
              moneda: recurrence.moneda || 'USD',
              diaDelMes: String(recurrence.diaDelMes),
              desde: recurrence.desde,
              hasta: recurrence.hasta || '',
              activa: recurrence.activa,
              iva: recurrence.iva == null ? '' : formatAmountDisplay(String(recurrence.iva)),
              showIva: recurrence.iva != null,
              lines: recurrence.lineas?.length
                  ? recurrence.lineas.map((line) => ({
                        key: newLineKey(),
                        idCategoria: line.idCategoria,
                        amountText: formatAmountDisplay(String(line.montoBase)),
                    }))
                  : [emptyLine()],
          }
        : {
              nombre: '',
              idProveedor: null,
              descripcion: '',
              moneda: 'USD',
              diaDelMes: '1',
              desde: today(),
              hasta: '',
              activa: true,
              iva: '',
              showIva: false,
              lines: [emptyLine()],
          };

export default function RecurrenceDrawer({ recurrence = null, onClose, onSaved }) {
    const editing = Boolean(recurrence?.id);
    const initial = useMemo(() => fromRecurrence(recurrence), [recurrence]);
    const selectStyles = useExpenseSelectStyles();
    const { data: catalog, error: catalogError, mutate: reloadCatalog } = useExpenseCategories();
    const { data: vendors, mutate: reloadVendors } = useExpenseVendors();
    const [nombre, setNombre] = useState(initial.nombre);
    const [idProveedor, setIdProveedor] = useState(initial.idProveedor);
    const [descripcion, setDescripcion] = useState(initial.descripcion);
    const [moneda, setMoneda] = useState(initial.moneda);
    const [diaDelMes, setDiaDelMes] = useState(initial.diaDelMes);
    const [desde, setDesde] = useState(initial.desde);
    const [hasta, setHasta] = useState(initial.hasta);
    const [activa, setActiva] = useState(initial.activa);
    const [lines, setLines] = useState(initial.lines);
    const [ivaText, setIvaText] = useState(initial.iva);
    const [showIva, setShowIva] = useState(initial.showIva);
    const [busy, setBusy] = useState(false);
    const { runPrivileged } = useAuth();
    const [vendorBusy, setVendorBusy] = useState(false);
    const [error, setError] = useState('');
    const [dirty, setDirty] = useState(false);
    const [discard, setDiscard] = useState(false);
    const title = useRef(null);
    const errorElement = useRef(null);
    const safeChoice = useRef(null);

    useEffect(() => {
        title.current?.focus();
    }, []);

    useEffect(() => {
        if (error) errorElement.current?.focus();
    }, [error]);

    useEffect(() => {
        if (discard) safeChoice.current?.focus();
    }, [discard]);

    const categories = catalog?.data || [];
    const groups = catalog?.grupos || [];
    const vendorOptions = useMemo(
        () => (vendors?.data || []).map((vendor) => ({ value: vendor.id, label: vendor.nombre })),
        [vendors],
    );
    const vendorValue = useMemo(() => {
        if (idProveedor == null) return null;
        return (
            vendorOptions.find((row) => row.value === idProveedor) || {
                value: idProveedor,
                label: recurrence?.proveedor?.nombre || `Proveedor ${idProveedor}`,
            }
        );
    }, [idProveedor, vendorOptions, recurrence]);

    const total = linesTotal(lines);

    const touch = () => {
        setDirty(true);
        setError('');
    };

    const requestClose = () => {
        if (busy || vendorBusy) return;
        if (dirty) setDiscard(true);
        else onClose();
    };

    const createVendor = async (input) => {
        const trimmed = input.trim();
        if (!trimmed || vendorBusy) return;
        setVendorBusy(true);
        setError('');
        try {
            const created = await runPrivileged(() => createExpenseVendor(trimmed));
            await reloadVendors();
            touch();
            setIdProveedor(created.id);
        } catch (failure) {
            if (failure.name !== 'AbortError') setError(failure.message);
        } finally {
            setVendorBusy(false);
        }
    };

    const validate = () => {
        if (!catalog) return 'Espera a que carguen las categorías.';
        if (!nombre.trim()) return 'Indica el nombre de la recurrente.';
        const day = Number(diaDelMes);
        if (!Number.isInteger(day) || day < 1 || day > 31) return 'Indica un día del mes entre 1 y 31.';
        if (!desde) return 'Indica la fecha de inicio.';
        if (hasta && hasta < desde) return 'La fecha de fin no puede ser anterior al inicio.';
        const seen = new Set();
        for (const line of lines) {
            if (!line.idCategoria) return 'Selecciona una categoría en cada línea.';
            if (seen.has(line.idCategoria)) return 'Cada categoría puede aparecer una sola vez.';
            seen.add(line.idCategoria);
            if (!(Number(amountValue(line.amountText)) > 0)) return 'Indica un monto mayor que cero en cada línea.';
        }
        if (showIva && ivaText) {
            const iva = Number(amountValue(ivaText));
            if (!Number.isFinite(iva) || iva < 0) return 'Indica un IVA válido.';
            if (iva >= total) return 'El IVA debe ser menor que el monto base.';
        }
        return '';
    };

    const submit = async (event) => {
        event?.preventDefault();
        if (busy || vendorBusy) return;
        const problem = validate();
        if (problem) {
            setError(problem);
            return;
        }
        setBusy(true);
        setError('');
        const payload = {
            nombre: nombre.trim(),
            idProveedor,
            descripcion: descripcion.trim() || null,
            moneda,
            diaDelMes: Number(diaDelMes),
            desde,
            hasta: hasta || null,
            activa,
            iva: showIva && ivaText ? amountValue(ivaText) : null,
            lineas: lines.map((line) => ({ idCategoria: line.idCategoria, montoBase: amountValue(line.amountText) })),
        };
        try {
            const saved = await runPrivileged(() =>
                editing ? updateExpenseRecurrence(recurrence.id, payload) : createExpenseRecurrence(payload),
            );
            setDirty(false);
            onSaved(saved);
        } catch (failure) {
            if (failure.name !== 'AbortError') setError(failure.message);
        } finally {
            setBusy(false);
        }
    };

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
            aria-labelledby="exp-recurrence-title"
        >
            <div
                className="exp-drawer-content"
                inert={discard ? '' : undefined}
                aria-hidden={discard ? 'true' : undefined}
            >
                <Offcanvas.Header closeButton={!busy && !vendorBusy} closeLabel="Cerrar recurrente">
                    <Offcanvas.Title id="exp-recurrence-title" ref={title} tabIndex={-1}>
                        {editing ? 'Editar recurrente' : 'Nueva recurrente'}
                    </Offcanvas.Title>
                </Offcanvas.Header>
                <Offcanvas.Body>
                    {error && (
                        <Alert
                            variant="danger"
                            role="alert"
                            tabIndex={-1}
                            ref={errorElement}
                            className="exp-form-error"
                        >
                            {error}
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
                            className="exp-form"
                            onSubmit={(event) => {
                                event.preventDefault();
                                submit();
                            }}
                        >
                            <Form.Group controlId="exp-recurrence-name">
                                <Form.Label>Nombre</Form.Label>
                                <Form.Control
                                    maxLength={80}
                                    required
                                    value={nombre}
                                    placeholder="Ej.: Nómina mensual"
                                    onChange={(event) => {
                                        setNombre(event.target.value);
                                        touch();
                                    }}
                                />
                            </Form.Group>
                            <div className="exp-form-grid exp-form-grid-top">
                                <Form.Group controlId="exp-recurrence-vendor">
                                    <Form.Label>Proveedor</Form.Label>
                                    <CreatableSelect
                                        inputId="exp-recurrence-vendor"
                                        aria-label="Proveedor"
                                        isClearable
                                        isDisabled={busy || vendorBusy}
                                        isLoading={vendorBusy}
                                        options={vendorOptions}
                                        value={vendorValue}
                                        onChange={(option) => {
                                            touch();
                                            setIdProveedor(option?.value ?? null);
                                        }}
                                        onCreateOption={createVendor}
                                        placeholder="Proveedor"
                                        formatCreateLabel={(input) => `Crear «${input.trim()}»`}
                                        isValidNewOption={(input) =>
                                            input.trim().length > 0 && input.trim().length <= 120
                                        }
                                        styles={selectStyles}
                                        classNamePrefix="search-select"
                                        menuPortalTarget={document.body}
                                        menuPlacement="auto"
                                    />
                                </Form.Group>
                                <Form.Group controlId="exp-recurrence-currency">
                                    <Form.Label>Moneda</Form.Label>
                                    <fieldset className="exp-currency-toggle" aria-label="Moneda de la recurrente">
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
                                                onClick={() => {
                                                    if (option.key === moneda) return;
                                                    setMoneda(option.key);
                                                    touch();
                                                }}
                                            >
                                                {option.label}
                                            </Button>
                                        ))}
                                    </fieldset>
                                </Form.Group>
                            </div>
                            <Form.Group controlId="exp-recurrence-description">
                                <Form.Label>Descripción</Form.Label>
                                <Form.Control
                                    maxLength={255}
                                    value={descripcion}
                                    placeholder="Ej.: Nómina del mes"
                                    onChange={(event) => {
                                        setDescripcion(event.target.value);
                                        touch();
                                    }}
                                />
                            </Form.Group>
                            <div className="exp-section">
                                <span className="exp-section-label">Detalle y montos base</span>
                                <ExpenseLinesField
                                    lines={lines}
                                    onChange={(next) => {
                                        setLines(next);
                                        touch();
                                    }}
                                    categories={categories}
                                    groups={groups}
                                    extraAction={
                                        !showIva ? (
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
                                                IVA incluido
                                            </Button>
                                        ) : null
                                    }
                                />
                            </div>
                            {showIva && (
                                <div className="exp-iva">
                                    <Form.Group controlId="exp-recurrence-iva">
                                        <Form.Label>IVA incluido en el monto base</Form.Label>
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
                                            Solo informativo: las ocurrencias generadas lo conservan.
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
                                        Quitar
                                    </Button>
                                </div>
                            )}
                            <div className="exp-total">
                                <span className="exp-total-label">Monto base</span>
                                <strong>{amountLabel(total, moneda)}</strong>
                            </div>
                            <div className="exp-form-grid exp-form-grid-3">
                                <Form.Group controlId="exp-recurrence-day">
                                    <Form.Label>Día del mes</Form.Label>
                                    <Form.Control
                                        type="number"
                                        min="1"
                                        max="31"
                                        required
                                        value={diaDelMes}
                                        onChange={(event) => {
                                            setDiaDelMes(event.target.value);
                                            touch();
                                        }}
                                    />
                                </Form.Group>
                                <Form.Group controlId="exp-recurrence-since">
                                    <Form.Label>Desde</Form.Label>
                                    <Form.Control
                                        type="date"
                                        required
                                        value={desde}
                                        onChange={(event) => {
                                            setDesde(event.target.value);
                                            touch();
                                        }}
                                    />
                                </Form.Group>
                                <Form.Group controlId="exp-recurrence-until">
                                    <Form.Label>Hasta</Form.Label>
                                    <Form.Control
                                        type="date"
                                        min={desde}
                                        value={hasta}
                                        onChange={(event) => {
                                            setHasta(event.target.value);
                                            touch();
                                        }}
                                    />
                                </Form.Group>
                            </div>
                            <p className="exp-hint mt-2">
                                Si el mes tiene menos días que el indicado, se usa el último día del mes.
                            </p>
                            {editing && (
                                <Form.Check
                                    type="switch"
                                    id="exp-recurrence-active"
                                    label="Activa"
                                    checked={activa}
                                    onChange={(event) => {
                                        setActiva(event.target.checked);
                                        touch();
                                    }}
                                />
                            )}
                        </Form>
                    )}
                </Offcanvas.Body>
                <footer className="exp-drawer-footer">
                    <div className="exp-footer-actions">
                        <div className="exp-footer-left">
                            <Button
                                type="button"
                                variant="outline-secondary"
                                disabled={busy || vendorBusy}
                                onClick={requestClose}
                            >
                                Cancelar
                            </Button>
                        </div>
                        <div className="exp-footer-right">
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
                                    'Guardar recurrente'
                                )}
                            </Button>
                        </div>
                    </div>
                </footer>
            </div>
            {discard && (
                <div className="exp-discard-layer">
                    <section className="exp-discard" role="alert" aria-labelledby="exp-recurrence-discard-title">
                        <h2 id="exp-recurrence-discard-title">¿Descartar esta recurrente?</h2>
                        <p>Los datos que ingresaste no se guardarán.</p>
                        <div className="exp-footer-actions">
                            <Button ref={safeChoice} variant="primary" onClick={() => setDiscard(false)}>
                                Seguir editando
                            </Button>
                            <Button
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
        </Offcanvas>
    );
}
