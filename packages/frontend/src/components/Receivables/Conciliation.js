import { uploadBankStatement } from 'api/receivables';
import { useAuth } from 'auth/context';
import DateRangePicker from 'components/DateRangePicker';
import { darkSelectStyles } from 'components/selectStyles';
import { useConciliation } from 'hooks/useReceivables';
import { useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Spinner from 'react-bootstrap/Spinner';
import Select from 'react-select';
import { dateLabel, money } from './format';
import './Conciliation.css';

const resultOptions = [
    { value: 'all', label: 'Todos los abonos' },
    { value: 'verified', label: 'Verificados por referencia' },
    { value: 'unconfirmed', label: 'Solo coincide el importe' },
    { value: 'unverified', label: 'Sin respaldo' },
    { value: 'uncovered', label: 'Sin verificar' },
];

const outcomeLabels = {
    VERIFIED: { label: 'Cayó en el banco', tone: 'verified' },
    UNCONFIRMED: { label: 'Coincide el importe', tone: 'warning' },
    UNVERIFIED: { label: 'Sin respaldo', tone: 'unverified' },
    UNCOVERED: { label: 'Sin verificar', tone: 'uncovered' },
};

const referenceNotes = {
    ABSENT: 'El abono no tiene referencia',
    MISMATCH: 'La referencia no coincide',
};

const approvalLabels = { PENDING: 'Pendiente', APPROVED: 'Aprobado' };

const uploadLabels = {
    importado: { label: 'Importado', tone: 'verified' },
    duplicado: { label: 'Ya estaba importado', tone: 'uncovered' },
    invalido: { label: 'No se importó', tone: 'unverified' },
    error: { label: 'No se pudo subir', tone: 'unverified' },
};

const uploadDetail = (result) => {
    if (result.estado === 'importado') {
        const lines = result.lineas === 1 ? '1 crédito' : `${result.lineas} créditos`;
        const repeated = result.repetidas ? ` · ${result.repetidas} repetidos` : '';
        return `${lines}${repeated} · ${result.banco} · ${dateLabel(result.desde)} a ${dateLabel(result.hasta)}`;
    }
    if (result.estado === 'duplicado')
        return result.desde
            ? `Ya conciliado con anterioridad · ${dateLabel(result.desde)}`
            : 'El archivo ya fue importado.';
    return result.mensaje || 'Revisa el archivo e inténtalo de nuevo.';
};

const coverageLabel = (data) => {
    const coverage = data?.coverage || [];
    if (!coverage.length) return 'Sin extractos importados';
    return coverage
        .map(({ moneda, ranges }) => {
            const symbol = moneda === 'BsS' ? 'Bs' : moneda;
            const periods = ranges.map((range) => `${dateLabel(range.from)} a ${dateLabel(range.to)}`).join(' · ');
            return `${symbol}: ${periods}`;
        })
        .join(' | ');
};

export default function Conciliation() {
    const { can } = useAuth();
    const [range, setRange] = useState({ from: '', to: '' });
    const [rangeKey, setRangeKey] = useState(0);
    const [result, setResult] = useState('all');
    const [page, setPage] = useState(1);
    const [uploads, setUploads] = useState([]);
    const [busy, setBusy] = useState(false);
    const picker = useRef(null);
    const report = useConciliation({ from: range.from, to: range.to, result, page, limit: 30 });
    const data = report.data;
    const rows = data?.data || [];
    const summary = data?.summary;
    const pages = Math.ceil((data?.total || 0) / 30);
    const amounts = can('amounts');
    const missingSchema = report.error?.code === 'CXC_SCHEMA_UNAVAILABLE';
    const canReconcile = can('receivables.reconcile') && !missingSchema;

    const send = async (files) => {
        if (!files?.length) return;
        setBusy(true);
        const results = [];
        for (const [index, file] of files.entries()) {
            const key = `${file.name}-${file.lastModified}-${index}`;
            try {
                results.push({ ...(await uploadBankStatement(file)), key });
            } catch (failure) {
                results.push({ archivo: file.name, estado: 'error', mensaje: failure.message, key });
            }
        }
        setUploads(results);
        setBusy(false);
        setPage(1);
        await report.mutate();
    };

    const totals = [
        {
            label: 'Abonos del período',
            value: summary ? summary.abonos : '—',
            tone: '',
            note: coverageLabel(data),
        },
        {
            label: 'Cayeron en el banco',
            value: summary ? summary.verified : '—',
            tone: 'success',
            note: 'El importe coincide con un crédito del extracto',
        },
        {
            label: 'Solo coincide el importe',
            value: summary ? summary.unconfirmed : '—',
            tone: 'warning',
            note: 'Hay un depósito con ese importe, pero no la referencia',
        },
        {
            label: 'Sin respaldo',
            value: summary ? summary.unverified : '—',
            tone: 'danger',
            note: 'El período está importado y no aparece el dinero',
        },
        {
            label: 'Sin verificar',
            value: summary ? summary.uncovered : '—',
            tone: '',
            note: 'Falta importar el extracto de esas fechas',
        },
    ];

    return (
        <div
            className="cxc-conciliation"
            role="tabpanel"
            id="cxc-conciliation-panel"
            aria-labelledby="cxc-view-conciliation"
        >
            <div className="cxc-conciliation-toolbar">
                <div>
                    <input
                        ref={picker}
                        type="file"
                        id="cxc-statement-file"
                        className="cxc-conciliation-file"
                        multiple
                        accept=".xlsx,.xls,.csv"
                        onChange={(event) => {
                            send([...event.target.files]);
                            event.target.value = '';
                        }}
                    />
                    <Button variant="primary" disabled={busy || !canReconcile} onClick={() => picker.current?.click()}>
                        {busy ? 'Importando…' : 'Subir extractos'}
                    </Button>
                    <p className="cxc-conciliation-hint">
                        {missingSchema
                            ? 'La base de datos todavía no tiene las tablas de conciliación.'
                            : canReconcile
                              ? 'Puedes seleccionar varios archivos de distintos bancos. Máximo 2 MB por archivo.'
                              : 'Tu cuenta puede consultar la conciliación, pero no importar extractos.'}
                    </p>
                </div>
                {busy && (
                    <span className="cxc-conciliation-progress" role="status">
                        <Spinner animation="border" size="sm" /> Leyendo extractos…
                    </span>
                )}
            </div>

            {uploads.length > 0 && (
                <ul className="cxc-conciliation-uploads" aria-label="Resultado de la importación">
                    {uploads.map((upload) => {
                        const tone = uploadLabels[upload.estado] || uploadLabels.error;
                        return (
                            <li key={upload.key} className="cxc-conciliation-upload">
                                <span className={`cxc-badge cxc-badge-${tone.tone}`}>{tone.label}</span>
                                <strong>{upload.archivo}</strong>
                                <span className="cxc-muted">{uploadDetail(upload)}</span>
                            </li>
                        );
                    })}
                </ul>
            )}

            {report.error && (
                <Alert variant="danger" role="alert">
                    {missingSchema
                        ? 'La conciliación bancaria necesita que se apliquen las migraciones pendientes de la base de datos. Reinicia el servicio con bun run dev y vuelve a intentarlo.'
                        : report.error.message}
                    <Button variant="link" size="sm" onClick={() => report.mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}

            <dl className="cxc-stats cxc-stats-five" aria-busy={!data && !report.error}>
                {totals.map((card) => (
                    <div key={card.label} className={`cxc-stat cxc-stat-${card.tone || 'neutral'}`}>
                        <dt>{card.label}</dt>
                        <dd>{card.value}</dd>
                        <p className="cxc-stat-note">{card.note}</p>
                    </div>
                ))}
            </dl>

            <div className="cxc-conciliation-filters">
                <DateRangePicker
                    key={rangeKey}
                    align="left"
                    placeholder="Todo el período importado"
                    initialActive={Boolean(range.from || range.to)}
                    initialFrom={range.from || data?.from}
                    initialTo={range.to || data?.to}
                    onChange={(next) => {
                        setRange(next);
                        setPage(1);
                    }}
                />
                <Form.Group className="cxc-filter">
                    <Select
                        inputId="cxc-conciliation-result"
                        aria-label="Resultado de la conciliación"
                        options={resultOptions}
                        value={resultOptions.find((option) => option.value === result)}
                        onChange={(option) => {
                            setResult(option?.value ?? 'all');
                            setPage(1);
                        }}
                        isSearchable={false}
                        styles={darkSelectStyles}
                        classNamePrefix="search-select"
                        menuPortalTarget={document.body}
                        menuPlacement="auto"
                    />
                </Form.Group>
                {(range.from || range.to || result !== 'all') && (
                    <Button
                        variant="link"
                        className="cxc-reset-filters"
                        onClick={() => {
                            setRange({ from: '', to: '' });
                            setResult('all');
                            setPage(1);
                            setRangeKey((value) => value + 1);
                        }}
                    >
                        Restablecer filtros
                    </Button>
                )}
            </div>

            {!data && !report.error ? (
                <div className="cxc-loading" role="status">
                    <Spinner animation="border" size="sm" /> Cargando conciliación…
                </div>
            ) : rows.length === 0 ? (
                <p className="cxc-empty">
                    {!data?.statements?.length
                        ? 'Sube un extracto bancario para saber qué abonos cayeron realmente en el banco.'
                        : result === 'all'
                          ? 'No hay abonos registrados en este período.'
                          : 'No hay abonos con este resultado en el período.'}
                </p>
            ) : (
                <div className="table-container cxc-conciliation-list">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Cliente</th>
                                <th>Fecha</th>
                                {amounts && <th>Importe</th>}
                                <th>Referencia</th>
                                <th>Abono</th>
                                <th>Resultado</th>
                                <th>Evidencia del banco</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => {
                                const outcome = outcomeLabels[row.result];
                                return (
                                    <tr key={row.id}>
                                        <td>
                                            <span className="cxc-conciliation-client">{row.client.name}</span>
                                            <small className="cxc-muted">{row.bank || row.methodName}</small>
                                        </td>
                                        <td className="cxc-conciliation-when">{dateLabel(row.date)}</td>
                                        {amounts && <td className="cxc-numeric">{money(row.amount, row.currency)}</td>}
                                        <td>{row.reference || '—'}</td>
                                        <td>
                                            <span
                                                className={`cxc-badge${row.approval === 'PENDING' ? ' cxc-badge-pending' : ' cxc-badge-approved'}`}
                                            >
                                                {approvalLabels[row.approval]}
                                            </span>
                                        </td>
                                        <td>
                                            <span className={`cxc-badge cxc-badge-${outcome.tone}`}>
                                                {outcome.label}
                                            </span>
                                            {referenceNotes[row.referenceMatch] && (
                                                <small className="cxc-muted">
                                                    {referenceNotes[row.referenceMatch]}
                                                </small>
                                            )}
                                        </td>
                                        <td className="cxc-conciliation-evidence">
                                            {row.evidence ? (
                                                <>
                                                    <span>{dateLabel(row.evidence.date)}</span>
                                                    <small className="cxc-muted">
                                                        {row.evidence.reference || 'sin referencia'}
                                                    </small>
                                                    {row.evidence.description && (
                                                        <small className="cxc-muted">{row.evidence.description}</small>
                                                    )}
                                                </>
                                            ) : (
                                                '—'
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {pages > 1 && (
                <div className="cxc-pager">
                    <span className="cxc-muted">
                        {data.total} abonos · página {page} de {pages}
                    </span>
                    <div>
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            disabled={page <= 1}
                            onClick={() => setPage(page - 1)}
                        >
                            Anterior
                        </Button>
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            disabled={page >= pages}
                            onClick={() => setPage(page + 1)}
                        >
                            Siguiente
                        </Button>
                    </div>
                </div>
            )}

            {data?.deposits?.count > 0 && (
                <details className="cxc-panel cxc-conciliation-deposits">
                    <summary>
                        Depósitos sin abono registrado
                        <span className="cxc-badge cxc-badge-warning">{data.deposits.count}</span>
                    </summary>
                    <p className="cxc-muted">
                        Créditos del extracto que no coinciden con ningún abono. Revisa si falta registrar un cobro.
                    </p>
                    <div className="table-container">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Fecha</th>
                                    <th>Referencia</th>
                                    <th>Descripción</th>
                                    {amounts && <th>Importe</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {data.deposits.data.map((deposit) => (
                                    <tr key={`${deposit.date}-${deposit.reference}-${deposit.amount}`}>
                                        <td className="cxc-conciliation-when">{dateLabel(deposit.date)}</td>
                                        <td>{deposit.reference || '—'}</td>
                                        <td>{deposit.description || '—'}</td>
                                        {amounts && (
                                            <td className="cxc-numeric">{money(deposit.amount, deposit.currency)}</td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {data.deposits.count > data.deposits.data.length && (
                        <p className="cxc-muted">
                            Se muestran {data.deposits.data.length} de {data.deposits.count} depósitos sin abono.
                        </p>
                    )}
                </details>
            )}
        </div>
    );
}
