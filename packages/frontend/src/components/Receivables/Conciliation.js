import { approveVerifiedPayments, uploadBankStatement } from 'api/receivables';
import { useAuth } from 'auth/context';
import { darkSelectStyles } from 'components/selectStyles';
import { useConciliation } from 'hooks/useReceivables';
import { DateTime } from 'luxon';
import { useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import Select from 'react-select';
import { dateLabel, money, today } from './format';
import './Conciliation.css';

const filterOptions = [
    { value: 'decision', label: 'Requieren decisión' },
    { value: 'verified', label: 'Listos para aprobar' },
    { value: 'unconfirmed', label: 'Solo coincide el importe' },
    { value: 'unverified', label: 'Sin respaldo' },
    { value: 'uncovered', label: 'Sin extracto' },
    { value: 'unsupported', label: 'Aprobados sin respaldo' },
    { value: 'all', label: 'Todos los abonos' },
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

const sumList = (rows) => sumByCurrency(rows.map((row) => ({ currency: row.currency, amount: row.amount })));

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

const amountText = (totals) =>
    (totals || [])
        .filter((total) => total.amount)
        .map((total) => money(total.amount, total.currency))
        .join(' · ');

const appliedTotals = (approved) =>
    sumByCurrency(approved.map((item) => ({ currency: item.currency, amount: item.applied })));

const sumByCurrency = (values) => {
    const cents = new Map();
    for (const value of values) {
        if (!value.amount) continue;
        cents.set(value.currency, (cents.get(value.currency) || 0) + Math.round(Number(value.amount) * 100));
    }
    return [...cents].map(([currency, total]) => ({ currency, amount: (total / 100).toFixed(2) }));
};

const ageLabel = (date) => {
    if (!date) return '';
    const days = Math.round(
        DateTime.fromISO(today(), { zone: 'America/Caracas' })
            .startOf('day')
            .diff(DateTime.fromISO(date, { zone: 'America/Caracas' }).startOf('day'), 'days').days,
    );
    if (days <= 0) return 'hoy';
    return days === 1 ? 'hace 1 día' : `hace ${days} días`;
};

const coverageLabel = (data) => {
    const coverage = data?.coverage || [];
    if (!coverage.length) return 'Sin extractos importados';
    return coverage
        .map(({ moneda, ranges }) => {
            const symbol = moneda === 'BsS' ? 'Bs' : moneda;
            return `${symbol}: ${ranges.map((range) => `${dateLabel(range.from)} a ${dateLabel(range.to)}`).join(' · ')}`;
        })
        .join(' | ');
};

function UploadModal({ onClose, onImported }) {
    const picker = useRef(null);
    const [sending, setSending] = useState(false);
    const [results, setResults] = useState([]);

    const send = async (files) => {
        if (!files.length || sending) return;
        setSending(true);
        const collected = [];
        for (const [index, file] of files.entries()) {
            const key = `${file.name}-${file.lastModified}-${index}`;
            try {
                collected.push({ ...(await uploadBankStatement(file)), key });
            } catch (failure) {
                collected.push({ archivo: file.name, estado: 'error', mensaje: failure.message, key });
            }
            setResults([...collected]);
        }
        setSending(false);
        await onImported();
    };

    return (
        <Modal show onHide={sending ? undefined : onClose} centered className="cxc-modal cxc-conciliation-modal">
            <Modal.Header closeButton={!sending} closeLabel="Cerrar importación">
                <Modal.Title>Importar extractos</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <fieldset
                    className="cxc-conciliation-drop"
                    aria-label="Zona para arrastrar extractos"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                        event.preventDefault();
                        send([...event.dataTransfer.files]);
                    }}
                >
                    <p>Arrastra los archivos aquí</p>
                    <Button variant="outline-primary" disabled={sending} onClick={() => picker.current?.click()}>
                        Seleccionar archivos
                    </Button>
                    <p className="cxc-muted">.xlsx, .xls o .csv · hasta 2 MB cada uno · puedes mezclar bancos</p>
                </fieldset>
                <input
                    ref={picker}
                    type="file"
                    multiple
                    accept=".xlsx,.xls,.csv"
                    className="cxc-conciliation-file"
                    onChange={(event) => {
                        send([...event.target.files]);
                        event.target.value = '';
                    }}
                />
                {results.length > 0 && (
                    <ul className="cxc-conciliation-uploads" aria-live="polite">
                        {results.map((result) => {
                            const tone = uploadLabels[result.estado] || uploadLabels.error;
                            return (
                                <li key={result.key} className="cxc-conciliation-upload">
                                    <span className={`cxc-badge cxc-badge-${tone.tone}`}>{tone.label}</span>
                                    <strong>{result.archivo}</strong>
                                    <span className="cxc-muted">{uploadDetail(result)}</span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Modal.Body>
            <Modal.Footer>
                {sending && (
                    <span className="cxc-conciliation-progress" role="status">
                        <Spinner animation="border" size="sm" /> Leyendo extractos…
                    </span>
                )}
                <Button variant="primary" disabled={sending} onClick={onClose}>
                    Ver pendientes
                </Button>
            </Modal.Footer>
        </Modal>
    );
}

function ApproveModal({ onClose, onApproved }) {
    const { can, runPrivileged } = useAuth();
    const [phase, setPhase] = useState('confirm');
    const [error, setError] = useState('');
    const [outcome, setOutcome] = useState(null);
    const list = useConciliation({ result: 'verified', limit: 200 });
    const rows = list.data?.data || [];
    const total = list.data?.total || 0;
    const clients = new Set(rows.map((row) => row.client.id)).size;
    const applied = outcome ? appliedTotals(outcome.approved) : [];

    const run = async () => {
        setPhase('running');
        setError('');
        try {
            const response = await runPrivileged(() => approveVerifiedPayments(rows.map((row) => row.id)));
            setOutcome(response);
            setPhase('done');
        } catch (failure) {
            setError(failure.message);
            setPhase('confirm');
        }
    };

    const close = () => {
        if (outcome?.approved.length) onApproved(outcome);
        onClose();
    };

    return (
        <Modal
            show
            onHide={phase === 'running' ? undefined : close}
            centered
            className="cxc-modal cxc-conciliation-modal"
        >
            <Modal.Header closeButton={phase !== 'running'} closeLabel="Cerrar aprobación">
                <Modal.Title>
                    {phase === 'done'
                        ? `${outcome.approved.length} aprobados${outcome.failed.length ? ` · ${outcome.failed.length} sin aprobar` : ''}`
                        : `Aprobar ${rows.length} abonos verificados`}
                </Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {phase === 'done' ? (
                    <>
                        <p>
                            Se aplicaron {applied.length ? amountText(applied) : 'los abonos'} a la deuda de {clients}{' '}
                            {clients === 1 ? 'cliente' : 'clientes'}.
                        </p>
                        {outcome.skipped.length > 0 && (
                            <p className="cxc-muted">
                                {outcome.skipped.length} ya {outcome.skipped.length === 1 ? 'estaba' : 'estaban'}{' '}
                                {outcome.skipped.length === 1 ? 'decidido' : 'decididos'} y no se tocaron.
                            </p>
                        )}
                        {outcome.failed.length > 0 && (
                            <ul className="cxc-conciliation-failures">
                                {outcome.failed.map((item) => (
                                    <li key={item.id}>
                                        <strong>{item.client || item.id.slice(0, 8)}</strong>
                                        <span className="cxc-muted"> {item.message}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                ) : (
                    <>
                        <p>
                            {rows.length === 0
                                ? 'No quedan abonos verificados por aprobar.'
                                : `Se aplicará ${amountText(sumList(rows)) || 'el importe'} a la deuda de ${clients} ${
                                      clients === 1 ? 'cliente' : 'clientes'
                                  }.`}
                        </p>
                        {total > rows.length && (
                            <p className="cxc-muted">
                                Hay {total} verificados; se aprobarán los {rows.length} más antiguos. Vuelve a conciliar
                                para el resto.
                            </p>
                        )}
                        {rows.length > 0 && (
                            <div className="table-container cxc-conciliation-summary">
                                <table className="data-table">
                                    <thead>
                                        <tr>
                                            <th>Cliente</th>
                                            <th>Fecha</th>
                                            <th>Importe</th>
                                            <th>Respaldo</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rows.map((row) => (
                                            <tr key={row.id}>
                                                <td className="cxc-conciliation-client">{row.client.name}</td>
                                                <td className="cxc-conciliation-when">{dateLabel(row.date)}</td>
                                                {can('amounts') && (
                                                    <td className="cxc-numeric">{money(row.amount, row.currency)}</td>
                                                )}
                                                <td>{row.evidence?.reference || '—'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                        <p className="cxc-muted">
                            No se puede deshacer. Un error se corrige anulando el abono, que conserva su historial.
                        </p>
                        {error && (
                            <Alert variant="danger" role="alert">
                                {error}
                            </Alert>
                        )}
                    </>
                )}
            </Modal.Body>
            <Modal.Footer>
                {phase === 'running' ? (
                    <span className="cxc-conciliation-progress" role="status">
                        <Spinner animation="border" size="sm" /> Aprobando…
                    </span>
                ) : phase === 'done' ? (
                    <Button variant="primary" onClick={close}>
                        Cerrar
                    </Button>
                ) : (
                    <>
                        <Button variant="outline-secondary" onClick={close}>
                            Cancelar
                        </Button>
                        <Button variant="primary" disabled={!rows.length || list.isValidating} onClick={run}>
                            Aprobar {rows.length || ''}
                        </Button>
                    </>
                )}
            </Modal.Footer>
        </Modal>
    );
}

export default function Conciliation() {
    const { can } = useAuth();
    const [filter, setFilter] = useState('decision');
    const [page, setPage] = useState(1);
    const [uploading, setUploading] = useState(false);
    const [approving, setApproving] = useState(false);
    const [notice, setNotice] = useState('');
    const report = useConciliation({ result: filter, page, limit: 30 });
    const data = report.data;
    const rows = data?.data || [];
    const summary = data?.summary;
    const pages = Math.ceil((data?.total || 0) / 30);
    const amounts = can('amounts');
    const missingSchema = report.error?.code === 'CXC_SCHEMA_UNAVAILABLE';
    const canReconcile = can('receivables.reconcile') && !missingSchema;
    const canApprove = can('receivables.review');
    const last = data?.statements?.[0];
    const blocks = summary
        ? [
              {
                  key: 'unconfirmed',
                  label: summary.unconfirmed === 1 ? 'coincide solo el importe' : 'coinciden solo el importe',
                  tone: 'warning',
                  count: summary.unconfirmed,
                  age: summary.oldest.unconfirmed,
              },
              {
                  key: 'unverified',
                  label: 'sin respaldo',
                  tone: 'danger',
                  count: summary.unverified,
                  age: summary.oldest.unverified,
              },
              {
                  key: 'uncovered',
                  label: 'sin extracto de esas fechas',
                  tone: 'muted',
                  count: summary.uncovered,
                  age: null,
              },
          ].filter((block) => block.count > 0)
        : [];
    const pending = summary ? summary.verified + blocks.reduce((total, block) => total + block.count, 0) : 0;

    const change = (value) => {
        setFilter(value);
        setPage(1);
    };

    return (
        <div
            className="cxc-conciliation"
            role="tabpanel"
            id="cxc-conciliation-panel"
            aria-labelledby="cxc-view-conciliation"
        >
            <div className="cxc-conciliation-toolbar">
                <div>
                    <Button variant="primary" disabled={!canReconcile} onClick={() => setUploading(true)}>
                        Subir extractos
                    </Button>
                    <p className="cxc-conciliation-hint">
                        {missingSchema
                            ? 'La base de datos todavía no tiene las tablas de conciliación.'
                            : canReconcile
                              ? 'Puedes seleccionar varios archivos de distintos bancos. Máximo 2 MB por archivo.'
                              : 'Tu cuenta puede consultar la conciliación, pero no importar extractos.'}
                    </p>
                </div>
                {last && (
                    <p className="cxc-muted cxc-conciliation-last">
                        Último extracto: {dateLabel(last.desde)} a {dateLabel(last.hasta)} · {last.banco}
                    </p>
                )}
            </div>

            {notice && (
                <Alert
                    variant="success"
                    role="status"
                    className="cxc-conciliation-notice"
                    dismissible
                    onClose={() => setNotice('')}
                >
                    {notice}
                </Alert>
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

            {summary && summary.verified > 0 && (
                <div className="cxc-conciliation-action">
                    <div>
                        <strong>
                            {summary.verified} {summary.verified === 1 ? 'abono verificado' : 'abonos verificados'}
                        </strong>
                        <p className="cxc-muted">
                            {amounts && amountText(summary.verifiedTotals)
                                ? `${amountText(summary.verifiedTotals)} listos para aprobar`
                                : 'Listos para aprobar'}
                        </p>
                    </div>
                    <Button
                        variant="primary"
                        disabled={!canApprove || !canReconcile}
                        title={canApprove ? undefined : 'Necesitas permiso para revisar abonos'}
                        onClick={() => setApproving(true)}
                    >
                        Aprobar los {summary.verified}
                    </Button>
                </div>
            )}

            {summary && blocks.length > 0 && (
                <ul className="cxc-conciliation-blocks" aria-label="Trabajo pendiente">
                    {blocks.map((block) => (
                        <li key={block.key}>
                            <button type="button" className="cxc-conciliation-block" onClick={() => change(block.key)}>
                                <span className={`cxc-badge cxc-badge-${block.tone}`}>{block.count}</span>
                                <span>{block.label}</span>
                                {block.age && <span className="cxc-muted">el más antiguo, {ageLabel(block.age)}</span>}
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {summary && summary.unsupported > 0 && (
                <button type="button" className="cxc-conciliation-alert" onClick={() => change('unsupported')}>
                    <span className="cxc-badge cxc-badge-unverified">{summary.unsupported}</span>
                    {summary.unsupported === 1
                        ? 'abono aprobado que el banco no respalda'
                        : 'abonos aprobados que el banco no respalda'}
                </button>
            )}

            {summary && pending === 0 && summary.unsupported === 0 && (
                <p className="cxc-empty">
                    {summary.uncovered === 0 && data?.statements?.length
                        ? 'Nada por conciliar. Todo lo registrado tiene respaldo en el banco.'
                        : 'Sube un extracto bancario para saber qué abonos cayeron realmente en el banco.'}
                </p>
            )}

            <div className="cxc-conciliation-filters">
                <Form.Group className="cxc-filter">
                    <Select
                        inputId="cxc-conciliation-filter"
                        aria-label="Qué abonos mostrar"
                        options={filterOptions}
                        value={filterOptions.find((option) => option.value === filter)}
                        onChange={(option) => change(option?.value ?? 'decision')}
                        isSearchable={false}
                        styles={darkSelectStyles}
                        classNamePrefix="search-select"
                        menuPortalTarget={document.body}
                        menuPlacement="auto"
                    />
                </Form.Group>
                <span className="cxc-muted">{coverageLabel(data)}</span>
            </div>

            {!data && !report.error ? (
                <div className="cxc-loading" role="status">
                    <Spinner animation="border" size="sm" /> Cargando conciliación…
                </div>
            ) : rows.length === 0 ? (
                <p className="cxc-empty">
                    {filter === 'decision'
                        ? 'No hay abonos pendientes de decisión.'
                        : filter === 'unsupported'
                          ? 'Ningún abono aprobado carece de respaldo.'
                          : 'No hay abonos con este resultado.'}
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
                                            {row.referenceFound && (
                                                <small className="cxc-conciliation-reference-found">
                                                    La referencia está en el extracto
                                                    {amounts
                                                        ? ` por ${money(row.referenceFound.amount, row.referenceFound.currency)}`
                                                        : ' con otro importe'}
                                                </small>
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

            {uploading && (
                <UploadModal
                    onClose={() => {
                        setUploading(false);
                        setPage(1);
                    }}
                    onImported={() => report.mutate()}
                />
            )}
            {approving && (
                <ApproveModal
                    onClose={() => setApproving(false)}
                    onApproved={(outcome) => {
                        const applied = appliedTotals(outcome.approved);
                        setNotice(
                            `${outcome.approved.length} ${outcome.approved.length === 1 ? 'abono aprobado' : 'abonos aprobados'}${applied.length ? ` · ${amountText(applied)}` : ''}`,
                        );
                        setFilter('decision');
                        setPage(1);
                        report.mutate();
                    }}
                />
            )}
        </div>
    );
}
