import { approveVerifiedPayments, uploadBankStatement } from 'api/receivables';
import { useAuth } from 'auth/context';
import Modal from 'components/Modal';
import { useConciliationRun, useConciliationRuns } from 'hooks/useReceivables';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import Popover from 'react-bootstrap/Popover';
import Spinner from 'react-bootstrap/Spinner';
import { dateLabel, dateTimeLabel, money, monthDay } from './format';
import './Conciliation.css';

function statusOf(row) {
    if (row.result === 'VERIFIED') return { label: 'Verificado', tone: 'verified' };
    if (row.result === 'UNCONFIRMED')
        return { label: row.referenceMatch === 'ABSENT' ? 'Sin referencia' : 'Otra referencia', tone: 'warning' };
    if (row.result === 'UNVERIFIED') return { label: 'No está en el extracto', tone: 'warning' };
    return { label: 'Falta el extracto', tone: 'uncovered' };
}

const uploadLabels = {
    importado: { label: 'Importado', tone: 'verified' },
    duplicado: { label: 'Ya estaba importado', tone: 'uncovered' },
    invalido: { label: 'No se importó', tone: 'unverified' },
    error: { label: 'No se pudo subir', tone: 'unverified' },
};

const amountText = (values) =>
    (values || [])
        .filter((value) => value.amount)
        .map((value) => money(value.amount, value.currency))
        .join(' · ');

const sumByCurrency = (values) => {
    const cents = new Map();
    for (const value of values) {
        if (!value.amount) continue;
        cents.set(value.currency, (cents.get(value.currency) || 0) + Math.round(Number(value.amount) * 100));
    }
    return [...cents].map(([currency, total]) => ({ currency, amount: (total / 100).toFixed(2) }));
};

const rangeLabel = (from, to) => {
    if (!from || !to) return '—';
    return from === to ? dateLabel(from) : `${dateLabel(from)} a ${dateLabel(to)}`;
};

const uploadDetail = (result) => {
    if (result.estado === 'importado') {
        const lines = result.lineas === 1 ? '1 crédito' : `${result.lineas} créditos`;
        const repeated = result.repetidas ? ` · ${result.repetidas} repetidos` : '';
        return `${lines}${repeated} · ${dateLabel(result.desde)} a ${dateLabel(result.hasta)}`;
    }
    if (result.estado === 'duplicado')
        return result.desde ? `Ya conciliado · ${dateLabel(result.desde)}` : 'El archivo ya estaba importado.';
    return result.mensaje || 'Revisa el archivo e inténtalo de nuevo.';
};

function Uploads({ results }) {
    if (!results?.length) return null;
    return (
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
    );
}

const states = [
    { label: 'Verificado', text: 'el banco confirma el pago con la referencia del abono.' },
    { label: 'Sin referencia', text: 'coincide el importe, pero el abono no tiene referencia.' },
    { label: 'Otra referencia', text: 'coincide el importe, pero la referencia es distinta.' },
    { label: 'No está en el extracto', text: 'el período sí se importó y ese importe no aparece.' },
    { label: 'Falta el extracto', text: 'no se importó el extracto de ese período.' },
    { label: 'Sin abono', text: 'el banco lo cobró y no hay abono registrado.' },
];

function RunBody({ run, tab, onTab }) {
    const { can } = useAuth();
    const { statements, summary, data, deposits } = run;
    const amounts = can('amounts');
    const filters = [
        { value: 'verified', label: 'Verificados', count: summary.verified },
        {
            value: 'unverified',
            label: 'No verificados',
            count: summary.unconfirmed + summary.unverified + summary.uncovered,
        },
        {
            value: 'deposits',
            label: 'Sin abono',
            count: summary.deposits,
            title: 'Créditos del banco que no coinciden con ningún abono registrado',
        },
    ];
    const items =
        tab === 'deposits'
            ? deposits.data.map((deposit) => ({ kind: 'deposit', ...deposit }))
            : data
                  .filter((row) => (tab === 'verified' ? row.result === 'VERIFIED' : row.result !== 'VERIFIED'))
                  .map((row) => ({ kind: 'abono', ...row }));

    return (
        <>
            <ul className="cxc-conciliation-files">
                {statements.map((statement) => (
                    <li key={statement.id} title={statement.file}>
                        <span className="cxc-conciliation-bank">{statement.bank}</span>
                        <span>
                            {statement.from === statement.to
                                ? dateLabel(statement.from)
                                : `${monthDay(statement.from)} – ${dateLabel(statement.to)}`}
                        </span>
                    </li>
                ))}
            </ul>

            <div className="report-tab-nav cxc-conciliation-tabs" role="tablist" aria-label="Estado de la conciliación">
                {filters.map((filter) => (
                    <button
                        key={filter.value}
                        type="button"
                        role="tab"
                        aria-selected={tab === filter.value}
                        tabIndex={tab === filter.value ? 0 : -1}
                        title={filter.title}
                        className={`report-tab-button${tab === filter.value ? ' active' : ''}`}
                        onClick={() => onTab(filter.value)}
                        onKeyDown={(event) => {
                            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                            event.preventDefault();
                            const index = filters.findIndex((item) => item.value === tab);
                            const next =
                                event.key === 'Home'
                                    ? 0
                                    : event.key === 'End'
                                      ? filters.length - 1
                                      : event.key === 'ArrowRight'
                                        ? (index + 1) % filters.length
                                        : (index - 1 + filters.length) % filters.length;
                            onTab(filters[next].value);
                        }}
                    >
                        {filter.label}
                        <span className="cxc-conciliation-count">{filter.count}</span>
                    </button>
                ))}
            </div>

            <div className="table-container cxc-conciliation-rows">
                {items.length === 0 ? (
                    <p className="cxc-empty">No hay nada que mostrar con esta selección.</p>
                ) : (
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Fecha</th>
                                <th>{tab === 'deposits' ? 'Descripción del banco' : 'Cliente'}</th>
                                {amounts && <th>Importe</th>}
                                <th>
                                    <span className="cxc-conciliation-th">
                                        Estado
                                        <OverlayTrigger
                                            trigger="click"
                                            rootClose
                                            placement="bottom"
                                            overlay={
                                                <Popover
                                                    id="cxc-conciliation-estado-ayuda"
                                                    className="kpi-help-popover"
                                                >
                                                    <Popover.Body>
                                                        {states.map((state) => (
                                                            <div key={state.label} className="kpi-help-line">
                                                                <span className="kpi-help-k">{state.label}: </span>
                                                                {state.text}
                                                            </div>
                                                        ))}
                                                    </Popover.Body>
                                                </Popover>
                                            }
                                        >
                                            <button
                                                type="button"
                                                className="panel-help-btn"
                                                aria-label="Ayuda sobre el estado"
                                                title="Ayuda sobre el estado"
                                            >
                                                ?
                                            </button>
                                        </OverlayTrigger>
                                    </span>
                                </th>
                                <th>Respaldo del banco</th>
                            </tr>
                        </thead>
                        <tbody>
                            {items.map((item) =>
                                item.kind === 'deposit' ? (
                                    <tr key={`d-${item.date}-${item.reference}-${item.amount}`}>
                                        <td className="cxc-conciliation-when">{dateLabel(item.date)}</td>
                                        <td>{item.description || '—'}</td>
                                        {amounts && (
                                            <td className="cxc-numeric">{money(item.amount, item.currency)}</td>
                                        )}
                                        <td className="cxc-conciliation-status">
                                            <span
                                                className="cxc-conciliation-mark cxc-conciliation-mark-uncovered"
                                                aria-hidden="true"
                                            />
                                            <span className="cxc-conciliation-label cxc-conciliation-label-uncovered">
                                                Sin abono
                                            </span>
                                        </td>
                                        <td>{item.reference || '—'}</td>
                                    </tr>
                                ) : (
                                    <tr key={item.id}>
                                        <td className="cxc-conciliation-when">{dateLabel(item.date)}</td>
                                        <td>
                                            <span className="cxc-conciliation-client">{item.client.name}</span>
                                        </td>
                                        {amounts && (
                                            <td className="cxc-numeric">{money(item.amount, item.currency)}</td>
                                        )}
                                        <td className="cxc-conciliation-status">
                                            <span
                                                className={`cxc-conciliation-mark cxc-conciliation-mark-${statusOf(item).tone}`}
                                                aria-hidden="true"
                                            />
                                            <span
                                                className={`cxc-conciliation-label cxc-conciliation-label-${statusOf(item).tone}`}
                                            >
                                                {statusOf(item).label}
                                            </span>
                                            {item.result === 'VERIFIED' && item.approval === 'APPROVED' && (
                                                <span className="cxc-muted"> · aprobado</span>
                                            )}
                                        </td>
                                        <td>
                                            {item.evidence?.reference || '—'}
                                            {item.referenceFound && (
                                                <small className="cxc-conciliation-reference-found">
                                                    La referencia está en el extracto
                                                    {amounts
                                                        ? ` por ${money(item.referenceFound.amount, item.referenceFound.currency)}`
                                                        : ' con otro importe'}
                                                </small>
                                            )}
                                        </td>
                                    </tr>
                                ),
                            )}
                        </tbody>
                    </table>
                )}
            </div>
        </>
    );
}

function ConciliationModal({ initialRun = null, onClose, onChanged }) {
    const { can, runPrivileged } = useAuth();
    const picker = useRef(null);
    const zone = useRef(null);
    const [run, setRun] = useState(initialRun);
    const [step, setStep] = useState(initialRun ? 'view' : 'drop');
    const [uploads, setUploads] = useState(null);
    const [progress, setProgress] = useState(null);
    const [tab, setTab] = useState('verified');
    const [approving, setApproving] = useState(false);
    const [outcome, setOutcome] = useState(null);
    const [error, setError] = useState('');
    const detail = useConciliationRun(run);
    const busy = step === 'processing' || approving;
    const data = detail.data || null;
    const pending = (data?.data || []).filter((row) => row.result === 'VERIFIED' && row.approval === 'PENDING');
    const applied = outcome
        ? sumByCurrency(outcome.approved.map((item) => ({ currency: item.currency, amount: item.applied })))
        : [];

    const approve = async () => {
        setApproving(true);
        setError('');
        try {
            const response = await runPrivileged(() =>
                approveVerifiedPayments(
                    pending.map((row) => row.id),
                    data.run.id,
                ),
            );
            setOutcome(response);
            await detail.mutate();
            onChanged();
        } catch (failure) {
            setError(failure.message);
        } finally {
            setApproving(false);
        }
    };
    const send = async (files) => {
        if (!files.length || busy) return;
        setStep('processing');
        setUploads([]);
        const collected = [];
        let created = null;
        for (const [index, file] of files.entries()) {
            setProgress({ current: index + 1, total: files.length, name: file.name });
            try {
                const result = await uploadBankStatement(file, created);
                created = created || result.run || null;
                collected.push({ ...result, key: `${file.name}-${index}` });
            } catch (failure) {
                collected.push({
                    archivo: file.name,
                    estado: 'error',
                    mensaje: failure.message,
                    key: `${file.name}-${index}`,
                });
            }
            setUploads([...collected]);
        }
        setProgress(null);
        onChanged();
        if (created) setRun(created);
        setStep('view');
    };

    const sendRef = useRef(send);
    sendRef.current = send;

    useEffect(() => {
        const node = zone.current;
        if (!node) return undefined;
        const over = (event) => event.preventDefault();
        const drop = (event) => {
            event.preventDefault();
            sendRef.current([...event.dataTransfer.files]);
        };
        node.addEventListener('dragover', over);
        node.addEventListener('drop', drop);
        return () => {
            node.removeEventListener('dragover', over);
            node.removeEventListener('drop', drop);
        };
    }, []);

    const title =
        step === 'drop'
            ? 'Conciliar extracto bancario'
            : step === 'processing'
              ? 'Conciliando…'
              : data
                ? `Conciliación · ${data.run.files} ${data.run.files === 1 ? 'archivo' : 'archivos'}`
                : 'Conciliación';

    return (
        <Modal show onHide={busy ? undefined : onClose} centered className="cxc-modal cxc-conciliation-modal">
            <Modal.Header closeButton={!busy} closeLabel="Cerrar conciliación">
                <Modal.Title>{title}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {step === 'drop' && (
                    <div className="cxc-conciliation-drop" ref={zone}>
                        <p>Arrastra el extracto que descargaste del banco</p>
                        <Button variant="primary" onClick={() => picker.current?.click()}>
                            Seleccionar archivos
                        </Button>
                        <p className="cxc-muted">
                            .xlsx, .xls o .csv · hasta 2 MB cada uno · puedes seleccionar varios
                        </p>
                    </div>
                )}

                {step === 'processing' && (
                    <div className="cxc-conciliation-working" role="status">
                        <Spinner animation="border" />
                        <p>Conciliando los abonos con el extracto…</p>
                        {progress && (
                            <p className="cxc-muted">
                                {progress.current} de {progress.total} · {progress.name}
                            </p>
                        )}
                    </div>
                )}

                {step !== 'drop' && step !== 'processing' && <Uploads results={uploads} />}

                {outcome && (
                    <Alert variant="success" role="status" className="cxc-conciliation-notice">
                        {outcome.approved.length}{' '}
                        {outcome.approved.length === 1 ? 'abono aprobado' : 'abonos aprobados'}
                        {applied.length ? ` · ${amountText(applied)} aplicados` : ''}
                        {outcome.failed.length ? ` · ${outcome.failed.length} sin aprobar` : ''}
                    </Alert>
                )}
                {error && (
                    <Alert variant="danger" role="alert">
                        {error}
                    </Alert>
                )}

                {step === 'view' && !run && (
                    <p className="cxc-conciliation-verdict">
                        {uploads?.length && uploads.every((item) => item.estado === 'duplicado')
                            ? 'Los archivos ya estaban importados, así que no se creó una conciliación nueva.'
                            : 'No se pudo importar ningún archivo, así que no hay conciliación que mostrar.'}
                    </p>
                )}

                {step === 'view' &&
                    run &&
                    (detail.error ? (
                        <Alert variant="danger" role="alert">
                            {detail.error.message}
                        </Alert>
                    ) : !data ? (
                        <div className="cxc-conciliation-working" role="status">
                            <Spinner animation="border" size="sm" />
                            <p>Calculando el resultado…</p>
                        </div>
                    ) : (
                        <RunBody run={data} tab={tab} onTab={setTab} />
                    ))}
            </Modal.Body>
            <Modal.Footer>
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
                <Button variant="outline-secondary" onClick={onClose} disabled={busy}>
                    Cancelar
                </Button>
                {step === 'view' && pending.length > 0 && (
                    <Button variant="primary" onClick={approve} disabled={busy || !can('receivables.review')}>
                        {approving ? 'Aprobando…' : `Aprobar ${pending.length}`}
                    </Button>
                )}
                {busy && step === 'processing' && (
                    <span className="cxc-conciliation-progress" role="status">
                        <Spinner animation="border" size="sm" /> Leyendo…
                    </span>
                )}
            </Modal.Footer>
        </Modal>
    );
}

export default function Conciliation() {
    const { can } = useAuth();
    const [page, setPage] = useState(1);
    const [modal, setModal] = useState(null);
    const runs = useConciliationRuns({ page, limit: 20 });
    const data = runs.data;
    const rows = data?.data || [];
    const pages = Math.ceil((data?.total || 0) / 20);
    const amounts = can('amounts');
    const missingSchema = runs.error?.code === 'CXC_SCHEMA_UNAVAILABLE';
    const canReconcile = can('receivables.reconcile') && !missingSchema;
    const empty = Boolean(data) && rows.length === 0 && !runs.error;

    return (
        <div
            className="cxc-conciliation"
            role="tabpanel"
            id="cxc-conciliation-panel"
            aria-labelledby="cxc-view-conciliation"
        >
            {runs.error && (
                <Alert variant="danger" role="alert">
                    {missingSchema
                        ? 'La conciliación bancaria necesita que se apliquen las migraciones pendientes de la base de datos. Reinicia el servicio con bun run dev y vuelve a intentarlo.'
                        : runs.error.message}
                    <Button variant="link" size="sm" onClick={() => runs.mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}

            {empty ? (
                <div className="cxc-conciliation-empty">
                    <div className="cxc-conciliation-empty-icon" aria-hidden="true">
                        <svg
                            width="44"
                            height="44"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <title>Conciliar extracto bancario</title>
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <path d="M14 2v6h6" />
                            <path d="M12 18v-6" />
                            <path d="m9.5 14.5 2.5-2.5 2.5 2.5" />
                        </svg>
                    </div>
                    <Button
                        variant="primary"
                        className="cxc-conciliation-cta"
                        disabled={!canReconcile}
                        title={canReconcile ? undefined : 'Tu cuenta no puede importar extractos'}
                        onClick={() => setModal({ initialRun: null })}
                    >
                        Conciliar extracto
                    </Button>
                </div>
            ) : (
                <>
                    <div className="cxc-conciliation-toolbar">
                        <Button
                            variant="primary"
                            className="cxc-conciliation-cta"
                            disabled={!canReconcile}
                            title={canReconcile ? undefined : 'Tu cuenta no puede importar extractos'}
                            onClick={() => setModal({ initialRun: null })}
                        >
                            <svg
                                width="18"
                                height="18"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M12 16V4" />
                                <path d="m7 9 5-5 5 5" />
                                <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                            </svg>
                            Conciliar extracto
                        </Button>
                    </div>

                    {!data && !runs.error ? (
                        <div className="cxc-loading" role="status">
                            <Spinner animation="border" size="sm" /> Cargando conciliaciones…
                        </div>
                    ) : (
                        <div className="table-container cxc-conciliation-runs">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Fecha</th>
                                        <th>Archivos</th>
                                        <th>Período</th>
                                        <th>Verificados</th>
                                        <th>Aprobados</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((run) => (
                                        <tr
                                            key={run.id}
                                            className="table-row-clickable"
                                            onClick={() => setModal({ initialRun: run.id })}
                                        >
                                            <td>{dateTimeLabel(run.date)}</td>
                                            <td>
                                                {run.files}
                                                {run.duplicates ? (
                                                    <small className="cxc-muted"> +{run.duplicates} repetidos</small>
                                                ) : null}
                                            </td>
                                            <td className="cxc-conciliation-when">{rangeLabel(run.from, run.to)}</td>
                                            <td>
                                                <span
                                                    className={`cxc-badge cxc-badge-${run.verified ? 'verified' : 'uncovered'}`}
                                                >
                                                    {run.verified ?? 0}
                                                </span>
                                            </td>
                                            <td>
                                                {run.approved}
                                                {amounts && run.applied ? (
                                                    <small className="cxc-muted"> · {money(run.applied)}</small>
                                                ) : null}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {pages > 1 && (
                        <div className="cxc-pager">
                            <span className="cxc-muted">
                                {data.total} conciliaciones · página {page} de {pages}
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
                </>
            )}

            {modal && (
                <ConciliationModal
                    initialRun={modal.initialRun}
                    onChanged={() => runs.mutate()}
                    onClose={() => {
                        setModal(null);
                        runs.mutate();
                    }}
                />
            )}
        </div>
    );
}
